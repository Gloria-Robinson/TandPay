import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyMetaChallenge, verifyMetaWebhookSignature } from "../src/modules/whatsapp/signature.js";
import { formatTzs, parseWhatsAppDepositCommand } from "../src/modules/whatsapp/payment-command.js";

describe("Meta WhatsApp webhook authentication", () => {
  it("returns the challenge only for the configured token and subscribe mode", () => {
    expect(verifyMetaChallenge({ mode: "subscribe", verifyToken: "verify-me", expectedToken: "verify-me", challenge: "123" })).toBe("123");
    expect(verifyMetaChallenge({ mode: "subscribe", verifyToken: "wrong", expectedToken: "verify-me", challenge: "123" })).toBeNull();
  });

  it("validates the exact raw-body SHA-256 signature", () => {
    const body = '{"entry":[]}';
    const secret = "meta-test-secret";
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    expect(verifyMetaWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyMetaWebhookSignature(body + " ", signature, secret)).toBe(false);
    expect(verifyMetaWebhookSignature(body, undefined, secret)).toBe(false);
  });
});

describe("WhatsApp deposit commands", () => {
  it("parses supported TZS deposit commands within prototype limits", () => {
    expect(parseWhatsAppDepositCommand("DEPOSIT 10000")).toEqual({ type: "DEPOSIT", amountTzs: 10_000 });
    expect(parseWhatsAppDepositCommand("weka 500")).toEqual({ type: "DEPOSIT", amountTzs: 500 });
    expect(parseWhatsAppDepositCommand("ADD 499")).toBeNull();
    expect(parseWhatsAppDepositCommand("DEPOSIT 2000001")).toBeNull();
    expect(parseWhatsAppDepositCommand("DEPOSIT 1e4")).toBeNull();
    expect(parseWhatsAppDepositCommand("I want to get 1 USD", { rateTzsPerUsd: 2550, spreadBps: 0, feeTzs: 0 }))
      .toEqual({ type: "DEPOSIT", amountTzs: 2550, requestedUsd: "1" });
    expect(parseWhatsAppDepositCommand("Can I buy 2.50 dollars?", { rateTzsPerUsd: 2550, spreadBps: 0, feeTzs: 100 }))
      .toEqual({ type: "DEPOSIT", amountTzs: 6475, requestedUsd: "2.50" });
    expect(formatTzs(10_000)).toMatch(/10,000/);
  });
});
