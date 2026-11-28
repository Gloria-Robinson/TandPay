import { z } from "zod";

export type DepositIntent = { type: "DEPOSIT"; amountTzs: number; requestedUsd?: string };

const amountCommand = /^(?:DEPOSIT|ADD|WEKA)\s+(\d{1,9})$/i;

export function parseWhatsAppDepositCommand(text: string, pricing?: { rateTzsPerUsd: number; spreadBps: number; feeTzs: number }): DepositIntent | null {
  const match = amountCommand.exec(text.trim());
  if (match) {
    const parsed = z.coerce.number().int().min(500).max(2_000_000).safeParse(match[1]);
    return parsed.success ? { type: "DEPOSIT", amountTzs: parsed.data } : null;
  }
  if (!pricing) return null;
  const usdMatch = /\b(\d{1,4}(?:\.\d{1,2})?)\s*(?:USD|US\s*DOLLARS?|DOLLARS?)\b/i.exec(text);
  if (!usdMatch) return null;
  const requestedUsd = usdMatch[1];
  if (!requestedUsd) return null;
  const [whole = "0", fraction = ""] = requestedUsd.split(".");
  const usdCents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (usdCents <= 0n) return null;
  const effectiveRate = BigInt(pricing.rateTzsPerUsd) * 10_000n / (10_000n - BigInt(pricing.spreadBps));
  const netTzs = (usdCents * effectiveRate + 99n) / 100n;
  const amountTzs = netTzs + BigInt(pricing.feeTzs);
  if (amountTzs < 500n || amountTzs > 2_000_000n) return null;
  return { type: "DEPOSIT", amountTzs: Number(amountTzs), requestedUsd };
}

export function formatTzs(amount: number): string {
  return new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 0 }).format(amount);
}
