import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySnippeWebhook } from "../src/modules/snippe/webhook.js";

const secret = "snippe_webhook_test_secret";
const timestamp = "1795872000";
const nowMs = Number(timestamp) * 1000;
const rawBody = JSON.stringify({
  id: "evt_tandpay_123",
  type: "payment.completed",
  api_version: "2026-01-25",
  created_at: "2026-11-28T16:00:00Z",
  data: {
    reference: "snippe-payment-123",
    status: "completed",
    amount: { value: 10_000, currency: "TZS" },
    metadata: { tandpayTransactionId: "txn_123" },
  },
});

function signature(body = rawBody, at = timestamp): string {
  return createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
}

describe("Snippe webhook verification", () => {
  it("accepts a fresh signature over the unchanged raw body", () => {
    const event = verifySnippeWebhook({ rawBody, timestamp, signature: signature(), secret, nowMs });

    expect(event.type).toBe("payment.completed");
    expect(event.data.amount).toEqual({ value: 10_000, currency: "TZS" });
    expect(event.data.metadata?.tandpayTransactionId).toBe("txn_123");
  });

  it("rejects a signature when the raw body changes", () => {
    const changedBody = rawBody.replace("10000", "20000");
    expect(() => verifySnippeWebhook({
      rawBody: changedBody,
      timestamp,
      signature: signature(),
      secret,
      nowMs,
    })).toThrow("Invalid Snippe webhook signature");
  });

  it("rejects a correctly signed callback outside the five-minute replay window", () => {
    expect(() => verifySnippeWebhook({
      rawBody,
      timestamp,
      signature: signature(),
      secret,
      nowMs: nowMs + 301_000,
    })).toThrow("Stale Snippe webhook timestamp");
  });
});
