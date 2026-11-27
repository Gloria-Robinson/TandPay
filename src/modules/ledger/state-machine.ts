import { z } from "zod";

export const transactionStatusSchema = z.enum([
  "PENDING_CONFIRM", "QUOTED", "COLLECTION_PENDING", "PAID", "CONVERTED", "COMPLETED",
  "CONFIRMED", "USDC_DEBITED", "PAYOUT_PENDING", "PAID_OUT",
  "FAILED", "EXPIRED", "FAILED_REFUNDED",
]);
export type TransactionStatus = z.infer<typeof transactionStatusSchema>;
export type TransactionKind = "DEPOSIT" | "SEND";

const transitions: Record<TransactionKind, Partial<Record<TransactionStatus, readonly TransactionStatus[]>>> = {
  DEPOSIT: {
    PENDING_CONFIRM: ["COLLECTION_PENDING", "FAILED", "EXPIRED"],
    COLLECTION_PENDING: ["PAID", "FAILED", "EXPIRED"],
    PAID: ["CONVERTED", "FAILED"],
    CONVERTED: ["COMPLETED", "FAILED"],
  },
  SEND: {
    QUOTED: ["CONFIRMED", "FAILED", "EXPIRED"],
    CONFIRMED: ["USDC_DEBITED", "FAILED", "EXPIRED"],
    USDC_DEBITED: ["PAYOUT_PENDING", "FAILED_REFUNDED"],
    PAYOUT_PENDING: ["PAID_OUT", "FAILED_REFUNDED"],
  },
};

export function canTransition(kind: TransactionKind, from: TransactionStatus, to: TransactionStatus): boolean {
  return transitions[kind][from]?.includes(to) ?? false;
}

export function transition(kind: TransactionKind, from: TransactionStatus, to: TransactionStatus): TransactionStatus {
  if (!canTransition(kind, from, to)) throw new Error(`Invalid ${kind.toLowerCase()} transition: ${from} -> ${to}`);
  return to;
}
