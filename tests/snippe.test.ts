import { describe, expect, it, vi } from "vitest";
import { SnippeClient } from "../src/modules/snippe/client.js";
import { verifySnippeWebhook } from "../src/modules/snippe/webhook.js";
import { createHmac } from "node:crypto";

const ok = (data: unknown, code = 200) => new Response(JSON.stringify({ status: "success", code, data }), { status: code });

describe("Snippe typed client", () => {
  it("creates a TZS collection with the documented payload and idempotency header", async () => {
    const fetcher = vi.fn().mockResolvedValue(ok({ reference: "pi_123", status: "pending", amount: { currency: "TZS", value: 10_000 } }, 201));
    const client = new SnippeClient({ apiKey: "test-key", testMode: true, fetcher });
    await expect(client.createCollection({
      amountTzs: 10_000, phoneNumber: "+255712345678", firstName: "Amina", lastName: "Hassan",
      email: "demo@example.test", idempotencyKey: "dep-123", webhookUrl: "https://example.test/webhook",
    })).resolves.toMatchObject({ reference: "pi_123", status: "pending" });
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.snippe.sh/v1/payments");
    expect(new Headers(init.headers).get("idempotency-key")).toBe("dep-123");
    expect(JSON.parse(String(init.body))).toMatchObject({ payment_type: "mobile", details: { amount: 10_000, currency: "TZS" }, phone_number: "255712345678" });
  });

  it("preflights payout fee and balance before sending the payout", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(ok({ amount: 5_000, fee_amount: 1_000, total_amount: 6_000, currency: "TZS" }))
      .mockResolvedValueOnce(ok({ available: { currency: "TZS", value: 10_000 }, balance: { currency: "TZS", value: 10_000 } }))
      .mockResolvedValueOnce(ok({ reference: "po_123", status: "pending" }, 201));
    const client = new SnippeClient({ apiKey: "test-key", testMode: true, fetcher });
    await expect(client.createPayout({
      amountTzs: 5_000, recipientPhone: "0712345678", recipientName: "Amina Hassan",
      idempotencyKey: "pay-123", webhookUrl: "https://example.test/webhook",
    })).resolves.toEqual({ reference: "po_123", status: "pending" });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("/v1/payouts/fee?amount=5000");
    expect(String(fetcher.mock.calls[1]?.[0])).toContain("/v1/payments/balance");
    expect(String(fetcher.mock.calls[2]?.[0])).toContain("/v1/payouts/send");
  });

  it("does not create payout when preflight funds are insufficient", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(ok({ amount: 5_000, fee_amount: 1_000, total_amount: 6_000, currency: "TZS" }))
      .mockResolvedValueOnce(ok({ available: { currency: "TZS", value: 5_999 }, balance: { currency: "TZS", value: 5_999 } }));
    const client = new SnippeClient({ apiKey: "test-key", testMode: true, fetcher });
    await expect(client.createPayout({
      amountTzs: 5_000, recipientPhone: "0712345678", recipientName: "Amina Hassan",
      idempotencyKey: "pay-123", webhookUrl: "https://example.test/webhook",
    })).rejects.toThrow("insufficient");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("enforces provider minima and idempotency key length locally", async () => {
    const client = new SnippeClient({ apiKey: "test-key", testMode: true, fetcher: vi.fn() });
    await expect(client.createCollection({ amountTzs: 499, phoneNumber: "+255712345678", firstName: "A", lastName: "B", email: "a@b.test", idempotencyKey: "dep1", webhookUrl: "https://example.test" })).rejects.toThrow();
    await expect(client.getPayoutFee(4_999)).rejects.toThrow();
    await expect(client.createCollection({ amountTzs: 500, phoneNumber: "+255712345678", firstName: "A", lastName: "B", email: "a@b.test", idempotencyKey: "x".repeat(31), webhookUrl: "https://example.test" })).rejects.toThrow("Idempotency key");
  });
});

describe("Snippe webhook verification", () => {
  const rawBody = JSON.stringify({ id: "evt_1", type: "payment.completed", api_version: "2026-01-25", created_at: "2026-11-27T00:00:00Z", data: { reference: "pi_1" } });
  const timestamp = "1795776000";
  const secret = "webhook-test-secret";
  const signature = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");

  it("accepts a valid recent signature", () => {
    expect(verifySnippeWebhook({ rawBody, timestamp, signature, secret, nowMs: Number(timestamp) * 1000 }).id).toBe("evt_1");
  });

  it("rejects tampering, stale timestamps, and unsigned events", () => {
    expect(() => verifySnippeWebhook({ rawBody: rawBody + " ", timestamp, signature, secret, nowMs: Number(timestamp) * 1000 })).toThrow("signature");
    expect(() => verifySnippeWebhook({ rawBody, timestamp, signature, secret, nowMs: (Number(timestamp) + 301) * 1000 })).toThrow("Stale");
    expect(() => verifySnippeWebhook({ rawBody, timestamp, signature: undefined, secret, nowMs: Number(timestamp) * 1000 })).toThrow("headers");
  });
});
