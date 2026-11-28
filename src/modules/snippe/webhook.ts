import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const money = z.object({ value: z.number().int().nonnegative(), currency: z.string().min(1) });
const webhookSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["payment.completed", "payment.failed", "payment.voided", "payment.expired", "payout.completed", "payout.failed", "payout.reversed"]),
  api_version: z.literal("2026-01-25"),
  created_at: z.string(),
  data: z.object({
    reference: z.string().min(1),
    status: z.string().optional(),
    amount: money.optional(),
    settlement: z.object({ gross: money.optional(), fees: money.optional(), net: money.optional() }).passthrough().optional(),
    external_reference: z.string().optional(),
    metadata: z.record(z.unknown()).optional(),
  }).passthrough(),
});

export type SnippeWebhook = z.infer<typeof webhookSchema>;

export function verifySnippeWebhook(input: {
  rawBody: string; timestamp: string | undefined; signature: string | undefined; secret: string; nowMs?: number;
}): SnippeWebhook {
  const { rawBody, timestamp, signature, secret, nowMs = Date.now() } = input;
  if (!timestamp || !/^\d{10}$/.test(timestamp) || !signature || !/^[a-f0-9]{64}$/i.test(signature)) {
    throw new Error("Missing or malformed Snippe webhook authentication headers");
  }
  const timestampMs = Number(timestamp) * 1000;
  if (Math.abs(nowMs - timestampMs) > 5 * 60 * 1000) throw new Error("Stale Snippe webhook timestamp");
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const actual = Buffer.from(signature, "hex");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error("Invalid Snippe webhook signature");
  return webhookSchema.parse(JSON.parse(rawBody));
}
