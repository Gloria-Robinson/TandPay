import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { quoteTzsToUsd } from "../rates/rates.js";

const callbackSchema = z.object({
  id: z.string().min(1).max(128),
  idempotencyKey: z.string().min(1).max(36),
  reference: z.string().min(1).max(64),
  channel: z.enum(["TZ-AIRTEL-C2B", "TZ-TIGO-C2B", "TZ-HALOTEL-C2B", "TZ-VODACOM-C2B"]),
  msisdn: z.string().regex(/^255[67]\d{8}$/),
  amount: z.number().int().positive().safe(),
  status: z.enum(["PAYMENT_ACCEPTED", "PAYMENT_FAILED", "PAYMENT_EXPIRED"]),
  statusCode: z.string().optional(),
  channelReference: z.string().nullable().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().datetime({ offset: true }).optional(),
});

export type TemboCollectionCallback = z.infer<typeof callbackSchema>;

export function verifyTemboCallbackToken(actual: unknown, expected: string): boolean {
  if (typeof actual !== "string") return false;
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export async function processTemboCollectionCallback(
  prisma: PrismaClient,
  input: { rawBody: string; expectedChannel: TemboCollectionCallback["channel"]; settleDeposit: (id: string) => Promise<void> },
): Promise<{ duplicate: boolean; event: TemboCollectionCallback; outcome: "settled" | "recorded" | "unmatched" | "mismatch" }> {
  const event = callbackSchema.parse(JSON.parse(input.rawBody) as unknown);
  const providerEventId = event.id;
  let stored = await prisma.webhookEvent.findUnique({ where: { provider_providerEventId: { provider: "tembo", providerEventId } } });
  if (stored?.processedAt) return { duplicate: true, event, outcome: "recorded" };
  if (!stored) {
    try {
      stored = await prisma.webhookEvent.create({ data: { provider: "tembo", providerEventId, payloadJson: input.rawBody } });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        stored = await prisma.webhookEvent.findUnique({ where: { provider_providerEventId: { provider: "tembo", providerEventId } } });
      } else throw error;
    }
  }
  if (!stored) throw new Error("Could not record Tembo callback");

  let outcome: "settled" | "recorded" | "unmatched" | "mismatch" = "recorded";
  const transaction = await prisma.transaction.findUnique({
    where: { idempotencyKey: event.idempotencyKey },
    include: { user: { select: { phoneE164: true } } },
  });
  if (!transaction || transaction.kind !== "DEPOSIT") outcome = "unmatched";
  else {
    const expectedMsisdn = transaction.user.phoneE164?.replace(/^\+/, "");
    const matches = transaction.providerReference === event.reference &&
      (!transaction.providerTransactionId || transaction.providerTransactionId === event.id) &&
      transaction.tzsAmount === BigInt(event.amount) && event.channel === input.expectedChannel &&
      expectedMsisdn === event.msisdn;
    if (!matches) {
      await prisma.riskFlag.create({ data: {
        transactionId: transaction.id,
        code: "TEMBO_COLLECTION_MISMATCH",
        explanation: `Tembo callback did not match reference, channel, customer number, and expected TZS ${transaction.tzsAmount.toString()}.`,
      } });
      outcome = "mismatch";
    } else {
      const callbackUpdatedAt = event.updatedAt ? new Date(event.updatedAt) : null;
      const isOlder = callbackUpdatedAt && transaction.providerUpdatedAt && callbackUpdatedAt <= transaction.providerUpdatedAt;
      if (isOlder) outcome = transaction.status === "COMPLETED" ? "settled" : "recorded";
      else if (event.status === "PAYMENT_ACCEPTED" && ["COLLECTION_PENDING", "CONVERTED", "COMPLETED"].includes(transaction.status)) {
        if (transaction.status === "COLLECTION_PENDING") {
          const quote = quoteTzsToUsd({
            tzsAmount: transaction.tzsAmount,
            marketRateTzsPerUsd: transaction.rateTzsPerUsd,
            spreadBps: transaction.spreadBps,
            feeTzs: transaction.tandpayFeeTzs,
          });
          await prisma.transaction.update({ where: { id: transaction.id }, data: {
            status: "CONVERTED", providerStatus: event.status,
            providerTransactionId: event.id,
            providerUpdatedAt: callbackUpdatedAt ?? new Date(),
            feeTzs: transaction.tandpayFeeTzs,
            providerFeeTzs: 0n,
            usdMicro: quote.usdMicro,
          } });
        }
        await input.settleDeposit(transaction.id);
        outcome = "settled";
      } else if (transaction.status === "COLLECTION_PENDING" && event.status === "PAYMENT_FAILED") {
        await prisma.transaction.update({ where: { id: transaction.id }, data: {
          status: "FAILED", providerStatus: event.status, providerTransactionId: event.id,
          providerUpdatedAt: callbackUpdatedAt ?? new Date(),
        } });
      } else if (transaction.status === "COLLECTION_PENDING" && event.status === "PAYMENT_EXPIRED") {
        await prisma.transaction.update({ where: { id: transaction.id }, data: {
          status: "EXPIRED", providerStatus: event.status, providerTransactionId: event.id,
          providerUpdatedAt: callbackUpdatedAt ?? new Date(),
        } });
      }
    }
  }
  await prisma.webhookEvent.update({
    where: { provider_providerEventId: { provider: "tembo", providerEventId } },
    data: { processedAt: new Date() },
  });
  return { duplicate: false, event, outcome };
}
