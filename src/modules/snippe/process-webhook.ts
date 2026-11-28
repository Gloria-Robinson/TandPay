import type { PrismaClient } from "@prisma/client";
import { quoteTzsToUsd } from "../rates/rates.js";
import { verifySnippeWebhook, type SnippeWebhook } from "./webhook.js";

export async function processSnippeWebhook(
  prisma: PrismaClient,
  input: {
    rawBody: string; timestamp: string | undefined; signature: string | undefined; secret: string; nowMs?: number;
    demoFeeTzs?: number; settleDeposit?: (transactionId: string) => Promise<void>;
  },
): Promise<{ duplicate: boolean; event: SnippeWebhook; outcome: "settled" | "recorded" | "unmatched" | "mismatch" }> {
  const event = verifySnippeWebhook(input);
  let stored = await prisma.webhookEvent.findUnique({ where: { provider_providerEventId: { provider: "snippe", providerEventId: event.id } } });
  if (stored?.processedAt) return { duplicate: true, event, outcome: "recorded" };
  if (!stored) {
    try {
      stored = await prisma.webhookEvent.create({ data: { provider: "snippe", providerEventId: event.id, payloadJson: input.rawBody } });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        stored = await prisma.webhookEvent.findUnique({ where: { provider_providerEventId: { provider: "snippe", providerEventId: event.id } } });
      } else throw error;
    }
  }
  if (!stored) throw new Error("Could not record Snippe event");

  let outcome: "settled" | "recorded" | "unmatched" | "mismatch" = "recorded";
  if (event.type.startsWith("payment.")) {
    const metadataId = typeof event.data.metadata?.tandpayTransactionId === "string"
      ? event.data.metadata.tandpayTransactionId
      : typeof event.data.metadata?.payloTransactionId === "string" ? event.data.metadata.payloTransactionId : undefined;
    const transaction = await prisma.transaction.findUnique({ where: { providerReference: event.data.reference } }) ??
      (metadataId ? await prisma.transaction.findUnique({ where: { id: metadataId } }) : null);
    if (!transaction || transaction.kind !== "DEPOSIT") outcome = "unmatched";
    else {
      const received = event.data.amount;
      const amountMismatch = Boolean(received && (received.currency !== "TZS" || BigInt(received.value) !== transaction.tzsAmount));
      if (amountMismatch || (event.type === "payment.completed" && !received)) {
        await prisma.riskFlag.create({ data: {
          transactionId: transaction.id, code: "SNIPPE_AMOUNT_CURRENCY_MISMATCH",
          explanation: `Webhook amount/currency did not match expected TZS ${transaction.tzsAmount.toString()}.`,
        } });
        outcome = "mismatch";
      } else if (transaction.status === "COLLECTION_PENDING" && event.type === "payment.completed") {
        const settlement = event.data.settlement;
        const grossTzs = BigInt(settlement?.gross?.value ?? received!.value);
        const netTzs = BigInt(settlement?.net?.value ?? (settlement?.fees ? grossTzs - BigInt(settlement.fees.value) : grossTzs));
        const providerFeeTzs = BigInt(settlement?.fees?.value ?? (grossTzs - netTzs));
        if ((settlement?.net && settlement.net.currency !== "TZS") || (settlement?.fees && settlement.fees.currency !== "TZS") ||
            netTzs < 0n || providerFeeTzs < 0n || netTzs + providerFeeTzs !== grossTzs || grossTzs !== transaction.tzsAmount) {
          await prisma.riskFlag.create({ data: {
            transactionId: transaction.id, code: "SNIPPE_SETTLEMENT_MISMATCH",
            explanation: "Snippe gross, fee, and net settlement values are inconsistent.",
          } });
          outcome = "mismatch";
        } else {
          const quote = quoteTzsToUsd({
            // Customer quote is based on the gross deposit. Provider fees are TandPay
            // operating costs and must not reduce the amount promised in that quote.
            tzsAmount: grossTzs, marketRateTzsPerUsd: transaction.rateTzsPerUsd,
            spreadBps: transaction.spreadBps, feeTzs: BigInt(input.demoFeeTzs ?? 0),
          });
          await prisma.transaction.update({ where: { id: transaction.id }, data: {
            status: "CONVERTED", providerStatus: event.data.status ?? "completed",
            feeTzs: providerFeeTzs + BigInt(input.demoFeeTzs ?? 0),
            tandpayFeeTzs: BigInt(input.demoFeeTzs ?? 0), providerFeeTzs, usdMicro: quote.usdMicro,
          } });
          if (input.settleDeposit) await input.settleDeposit(transaction.id);
          outcome = "settled";
        }
      } else if (transaction.status === "COLLECTION_PENDING" && ["payment.failed", "payment.voided", "payment.expired"].includes(event.type)) {
        await prisma.transaction.update({ where: { id: transaction.id }, data: {
          status: event.type === "payment.expired" ? "EXPIRED" : "FAILED", providerStatus: event.data.status ?? event.type,
        } });
      } else if (transaction.status === "CONVERTED") {
        if (input.settleDeposit) await input.settleDeposit(transaction.id);
        outcome = "settled";
      }
    }
  }
  await prisma.webhookEvent.update({
    where: { provider_providerEventId: { provider: "snippe", providerEventId: event.id } },
    data: { processedAt: new Date(input.nowMs ?? Date.now()) },
  });
  return { duplicate: false, event, outcome };
}
