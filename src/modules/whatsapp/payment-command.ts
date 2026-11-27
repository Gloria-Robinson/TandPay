import { z } from "zod";

export type DepositIntent = { type: "DEPOSIT"; amountTzs: number };

const amountCommand = /^(?:DEPOSIT|ADD|WEKA)\s+(\d{1,9})$/i;

export function parseWhatsAppDepositCommand(text: string): DepositIntent | null {
  const match = amountCommand.exec(text.trim());
  if (!match) return null;
  const parsed = z.coerce.number().int().min(500).max(2_000_000).safeParse(match[1]);
  return parsed.success ? { type: "DEPOSIT", amountTzs: parsed.data } : null;
}

export function formatTzs(amount: number): string {
  return new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 0 }).format(amount);
}
