import type { PrismaClient } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { settleTandUsdDeposit, type TandUsdSettlementConfig } from "../modules/settlement/stellar-engine.js";

const paramsSchema = z.object({ id: z.string().min(1).max(64) });
const attempts = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;

interface AdminSettlementRouteDependencies {
  prisma: PrismaClient;
  isAdminAuthenticated(request: FastifyRequest): Promise<boolean>;
  isSameOrigin(request: FastifyRequest): boolean;
  settlementConfig(): TandUsdSettlementConfig | null;
}

function errorBody(code: string, message: string, details?: unknown) {
  return { error: { code, message, ...(details === undefined ? {} : { details }) } };
}

function applyRateLimit(request: FastifyRequest, reply: { header(name: string, value: string | number): unknown }): boolean {
  const now = Date.now();
  const key = request.ip;
  let current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    current = { count: 0, resetAt: now + RATE_WINDOW_MS };
    attempts.set(key, current);
  }
  const remaining = Math.max(0, RATE_LIMIT - current.count);
  reply.header("x-ratelimit-limit", RATE_LIMIT);
  reply.header("x-ratelimit-remaining", remaining);
  reply.header("x-ratelimit-reset", Math.ceil(current.resetAt / 1000));
  if (current.count >= RATE_LIMIT) return false;
  current.count += 1;
  return true;
}

/** Register versioned operator APIs for reviewed Stellar settlement retries. */
export function registerAdminSettlementRoutes(app: FastifyInstance, dependencies: AdminSettlementRouteDependencies): void {
  app.post<{ Params: { id: string } }>("/api/v1/admin/deposits/:id/settlement-retries", async (request, reply) => {
    if (!dependencies.isSameOrigin(request)) {
      return reply.code(403).send(errorBody("forbidden_origin", "Request origin is not allowed."));
    }
    if (!await dependencies.isAdminAuthenticated(request)) {
      return reply.code(401).send(errorBody("authentication_required", "Admin sign-in required."));
    }
    if (!applyRateLimit(request, reply)) {
      reply.header("retry-after", 60);
      return reply.code(429).send(errorBody("rate_limit_exceeded", "Too many settlement retries. Try again in 60 seconds."));
    }
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(422).send(errorBody("validation_error", "Deposit ID is invalid.", parsed.error.issues));
    }
    const config = dependencies.settlementConfig();
    if (!config) {
      reply.header("retry-after", 30);
      return reply.code(503).send(errorBody("settlement_unavailable", "TANDUSD settlement is not configured."));
    }
    const deposit = await dependencies.prisma.transaction.findUnique({ where: { id: parsed.data.id } });
    if (!deposit || deposit.kind !== "DEPOSIT") {
      return reply.code(404).send(errorBody("deposit_not_found", "Deposit was not found."));
    }
    if (deposit.status === "COMPLETED") {
      return reply.code(200).send({ data: {
        depositId: deposit.id,
        status: deposit.status,
        chainTxHash: deposit.chainTxHash,
        alreadyCompleted: true,
      } });
    }
    if (deposit.status !== "CONVERTED") {
      return reply.code(409).send(errorBody("invalid_deposit_state", "Deposit is not ready for Stellar settlement.", {
        currentStatus: deposit.status,
        requiredStatus: "CONVERTED",
      }));
    }
    try {
      await settleTandUsdDeposit(dependencies.prisma, deposit.id, config);
      const settled = await dependencies.prisma.transaction.findUnique({ where: { id: deposit.id } });
      return reply.code(200).send({ data: {
        depositId: deposit.id,
        status: settled?.status ?? "CONVERTED",
        chainTxHash: settled?.chainTxHash ?? null,
        alreadyCompleted: false,
      } });
    } catch (error) {
      request.log.error({ err: error, transactionId: deposit.id }, "Manual TANDUSD settlement retry failed");
      reply.header("retry-after", 30);
      return reply.code(503).send(errorBody(
        "settlement_retry_failed",
        "Settlement retry did not complete. Review the transaction flag before trying again.",
      ));
    }
  });
}
