import { z } from "zod";

export const ledgerEntrySchema = z.object({
  userId: z.string().min(1),
  transactionId: z.string().min(1),
  currency: z.enum(["TZS", "USD_MICRO", "TANDUSD_MICRO"]),
  amount: z.bigint(),
}).refine((entry) => entry.amount !== 0n, "Ledger entries cannot be zero");
export type LedgerEntryInput = z.infer<typeof ledgerEntrySchema>;

export function validateLedgerEntry(input: LedgerEntryInput): LedgerEntryInput {
  return ledgerEntrySchema.parse(input);
}

export function balance(entries: readonly LedgerEntryInput[], currency: LedgerEntryInput["currency"]): bigint {
  return entries.filter((entry) => entry.currency === currency).reduce((total, entry) => total + entry.amount, 0n);
}
