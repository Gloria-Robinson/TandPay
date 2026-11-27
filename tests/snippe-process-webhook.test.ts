import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { processSnippeWebhook } from "../src/modules/snippe/process-webhook.js";

const secret = "test-webhook-secret";
const timestamp = "1795776000";
const rawBody = JSON.stringify({
  id: "evt_demo",
  type: "payment.completed",
  api_version: "2026-01-25",
  created_at: "2026-11-27T00:00:00Z",
  data: { reference: "pay_demo", status: "completed", amount: 10000, currency: "TZS" },
});
const signature = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");

describe("Snippe webhook processing", () => {
  it("marks a matching pending collection paid without crediting a wallet", async () => {
    const transactionUpdate = vi.fn().mockResolvedValue({});
    const webhookEvent = { create: vi.fn().mockResolvedValue({}), update: vi.fn().mockResolvedValue({}) };
    const transaction = { findUnique: vi.fn().mockResolvedValue({ id: "tx1", kind: "DEPOSIT", status: "COLLECTION_PENDING" }), update: transactionUpdate };
    const prisma = { webhookEvent, transaction } as never;
    const result = await processSnippeWebhook(prisma, { rawBody, timestamp, signature, secret, nowMs: Number(timestamp) * 1000 });
    expect(result.duplicate).toBe(false);
    expect(transactionUpdate).toHaveBeenCalledWith({ where: { id: "tx1" }, data: { status: "PAID" } });
    expect(webhookEvent.create).toHaveBeenCalledOnce();
  });

  it("acknowledges an already recorded provider event without repeating effects", async () => {
    const transaction = { findUnique: vi.fn(), update: vi.fn() };
    const prisma = {
      webhookEvent: { create: vi.fn().mockRejectedValue({ code: "P2002" }), update: vi.fn() },
      transaction,
    } as never;
    const result = await processSnippeWebhook(prisma, { rawBody, timestamp, signature, secret, nowMs: Number(timestamp) * 1000 });
    expect(result.duplicate).toBe(true);
    expect(transaction.findUnique).not.toHaveBeenCalled();
  });
});
