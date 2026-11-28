import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const messageSchema = z.object({
  id: z.string().min(1),
  type: z.string().default("text"),
  from: z.string().optional(),
  text: z.object({ body: z.string() }).optional(),
}).passthrough();

const payloadSchema = z.object({
  message: messageSchema,
  conversation: z.object({ phone_number: z.string().optional() }).passthrough().optional(),
  phone_number_id: z.string().min(1),
}).passthrough();

const batchSchema = z.object({
  batch: z.literal(true),
  data: z.array(payloadSchema),
}).passthrough();

export type KapsoInboundMessage = {
  id: string;
  from?: string;
  type: string;
  text?: { body: string };
  phoneNumberId: string;
};

export function verifyKapsoWebhookSignature(rawBody: string, signature: string | undefined, secret: string): boolean {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const actual = Buffer.from(signature, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function parseKapsoMessageWebhook(rawBody: string): KapsoInboundMessage[] {
  const parsed = JSON.parse(rawBody) as unknown;
  const payloads = typeof parsed === "object" && parsed !== null && "batch" in parsed
    ? batchSchema.parse(parsed).data
    : [payloadSchema.parse(parsed)];
  return payloads.map((payload) => ({
    id: payload.message.id,
    from: payload.message.from ?? payload.conversation?.phone_number,
    type: payload.message.type,
    text: payload.message.text,
    phoneNumberId: payload.phone_number_id,
  }));
}
