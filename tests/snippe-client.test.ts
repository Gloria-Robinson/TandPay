import { describe, expect, it, vi } from "vitest";
import { SnippeClient } from "../src/modules/snippe/client.js";

const webhookUrl = "https://velocity-tactful-approval.ngrok-free.dev/webhooks/snippe";

describe("SnippeClient collections", () => {
  it("sends the configured webhook URL and TandPay transaction metadata", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      status: "success",
      code: 201,
      data: {
        reference: "snippe-payment-123",
        status: "pending",
        amount: { currency: "TZS", value: 10_000 },
      },
    }), { status: 201, headers: { "content-type": "application/json" } }));
    const client = new SnippeClient({ apiKey: "snp_test", fetcher });

    await client.createCollection({
      amountTzs: 10_000,
      phoneNumber: "+255719677575",
      firstName: "Gloria",
      lastName: "Lembo",
      email: "gloria@example.test",
      idempotencyKey: "tandpay-deposit-123",
      webhookUrl,
      metadata: { tandpayTransactionId: "txn_123" },
    });

    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://api.snippe.sh/v1/payments");
    expect(new Headers(init?.headers).get("idempotency-key")).toBe("tandpay-deposit-123");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      payment_type: "mobile",
      details: { amount: 10_000, currency: "TZS" },
      phone_number: "255719677575",
      webhook_url: webhookUrl,
      metadata: { tandpayTransactionId: "txn_123" },
    });
  });

  it("rejects a non-HTTPS webhook URL before calling Snippe", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = new SnippeClient({ apiKey: "snp_test", fetcher });

    await expect(client.createCollection({
      amountTzs: 10_000,
      phoneNumber: "+255719677575",
      firstName: "Gloria",
      lastName: "Lembo",
      email: "gloria@example.test",
      idempotencyKey: "tandpay-deposit-124",
      webhookUrl: "http://localhost:3000/webhooks/snippe",
    })).rejects.toThrow("must use HTTPS");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
