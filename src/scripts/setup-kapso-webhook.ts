import "dotenv/config";

async function main(): Promise<void> {
  const apiKey = process.env.KAPSO_API_KEY;
  const phoneNumberId = process.env.KAPSO_PHONE_NUMBER_ID;
  const secret = process.env.KAPSO_WEBHOOK_SECRET;
  const webhookUrl = process.env.KAPSO_WEBHOOK_URL;
  const apiBaseUrl = process.env.KAPSO_API_BASE_URL ?? "https://api.kapso.ai";

  if (!apiKey || !phoneNumberId || !secret || !webhookUrl) {
    throw new Error("Set KAPSO_API_KEY, KAPSO_PHONE_NUMBER_ID, KAPSO_WEBHOOK_SECRET, and KAPSO_WEBHOOK_URL before setup.");
  }
  const endpoint = new URL(`/platform/v1/whatsapp/phone_numbers/${encodeURIComponent(phoneNumberId)}/webhooks`, apiBaseUrl);
  const destination = new URL(webhookUrl);
  if (destination.protocol !== "https:") throw new Error("KAPSO_WEBHOOK_URL must use HTTPS.");

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      whatsapp_webhook: {
        kind: "kapso",
        url: destination.toString(),
        events: ["whatsapp.message.received"],
        secret_key: secret,
        payload_version: "v2",
        active: true,
        buffer_enabled: false,
      },
    }),
  });

  const body = await response.text();
  if (!response.ok) throw new Error(`Kapso webhook setup failed with HTTP ${response.status}: ${body.slice(0, 500)}`);
  console.log(`Kapso WhatsApp webhook configured for phone number ${phoneNumberId}.`);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
