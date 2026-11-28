import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { WhatsAppClient } from "../src/modules/whatsapp/client.js";
import { parseKapsoMessageWebhook, verifyKapsoWebhookSignature } from "../src/modules/whatsapp/kapso-webhook.js";

describe("Kapso WhatsApp integration", () => {
  it("verifies the exact raw webhook body", () => {
    const body = JSON.stringify({ message: { id: "wamid.1", type: "text" }, phone_number_id: "123" });
    const secret = "kapso-test-secret";
    const signature = createHmac("sha256", secret).update(body).digest("hex");
    expect(verifyKapsoWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyKapsoWebhookSignature(`${body} `, signature, secret)).toBe(false);
    expect(verifyKapsoWebhookSignature(body, `sha256=${signature}`, secret)).toBe(false);
  });

  it("parses a v2 received-message payload and its conversation phone fallback", () => {
    const messages = parseKapsoMessageWebhook(JSON.stringify({
      message: { id: "wamid.1", type: "text", text: { body: "BALANCE" } },
      conversation: { phone_number: "255712345678" },
      phone_number_id: "phone-1",
    }));
    expect(messages).toEqual([{ id: "wamid.1", from: "255712345678", type: "text", text: { body: "BALANCE" }, phoneNumberId: "phone-1" }]);
  });

  it("sends text through the Kapso proxy SDK", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      messaging_product: "whatsapp",
      contacts: [{ input: "255712345678", wa_id: "255712345678" }],
      messages: [{ id: "wamid.sent" }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new WhatsAppClient({
      apiKey: "kapso_test_key",
      phoneNumberId: "phone-1",
      apiBaseUrl: "https://api.kapso.ai",
      graphApiVersion: "v24.0",
      fetcher,
    });
    await client.sendText("+255712345678", "Your balance is $1.00 USD.");
    expect(fetcher).toHaveBeenCalledOnce();
    const call = fetcher.mock.calls[0];
    expect(call).toBeDefined();
    const [url, init] = call!;
    expect(String(url)).toContain("api.kapso.ai/meta/whatsapp/v24.0/phone-1/messages");
    expect(init?.headers).toMatchObject({ "X-API-Key": "kapso_test_key" });
    expect(JSON.parse(String(init?.body))).toMatchObject({ to: "+255712345678", type: "text", text: { body: "Your balance is $1.00 USD." } });
  });
});
