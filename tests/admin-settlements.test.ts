import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAdminSettlementRoutes } from "../src/routes/admin-settlements.js";

const apps: ReturnType<typeof Fastify>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((app) => app.close())); });

function buildApp(input: { authenticated?: boolean; deposit?: Record<string, unknown> | null } = {}) {
  const app = Fastify({ logger: false });
  apps.push(app);
  const findUnique = vi.fn().mockResolvedValue(input.deposit ?? null);
  registerAdminSettlementRoutes(app, {
    prisma: { transaction: { findUnique } } as never,
    isAdminAuthenticated: async () => input.authenticated ?? true,
    isSameOrigin: () => true,
    settlementConfig: () => ({ treasurySecret: "secret", issuerPublicKey: "issuer", encryptionKey: "key" }),
  });
  return { app, findUnique };
}

describe("versioned admin settlement API", () => {
  it("returns a completed deposit without sending it again", async () => {
    const { app } = buildApp({ deposit: {
      id: "deposit-1", kind: "DEPOSIT", status: "COMPLETED", chainTxHash: "abc123",
    } });
    const response = await app.inject({ method: "POST", url: "/api/v1/admin/deposits/deposit-1/settlement-retries" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: {
      depositId: "deposit-1", status: "COMPLETED", chainTxHash: "abc123", alreadyCompleted: true,
    } });
    expect(response.headers["x-ratelimit-limit"]).toBe("5");
  });

  it("uses a structured 401 error for unauthenticated requests", async () => {
    const { app, findUnique } = buildApp({ authenticated: false });
    const response = await app.inject({ method: "POST", url: "/api/v1/admin/deposits/deposit-1/settlement-retries" });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: {
      code: "authentication_required", message: "Admin sign-in required.",
    } });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("returns 409 when collection has not reached the settlement state", async () => {
    const { app } = buildApp({ deposit: {
      id: "deposit-1", kind: "DEPOSIT", status: "COLLECTION_PENDING", chainTxHash: null,
    } });
    const response = await app.inject({ method: "POST", url: "/api/v1/admin/deposits/deposit-1/settlement-retries" });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("invalid_deposit_state");
  });
});
