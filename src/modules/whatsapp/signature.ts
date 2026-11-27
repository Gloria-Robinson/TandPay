import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyMetaWebhookSignature(rawBody: string, signature: string | undefined, appSecret: string): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  const actual = Buffer.from(signature.slice("sha256=".length), "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function verifyMetaChallenge(input: {
  mode?: string;
  verifyToken?: string;
  expectedToken: string;
  challenge?: string;
}): string | null {
  if (input.mode !== "subscribe" || !input.verifyToken || input.verifyToken !== input.expectedToken || !input.challenge) return null;
  return input.challenge;
}
