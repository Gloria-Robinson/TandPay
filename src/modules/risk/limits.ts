import { z } from "zod";

export const MIN_DEPOSIT_TZS = 500n;
export const MIN_PAYOUT_TZS = 5_000n;

export const moneyRequestSchema = z.object({
  amountTzs: z.bigint().positive(),
  phone: z.string().regex(/^\+?255(?:\d{9})$/, "Use a Tanzanian phone number, for example +255712345678"),
});

export type MoneyRequest = z.infer<typeof moneyRequestSchema>;

export function validateDepositRequest(input: MoneyRequest): MoneyRequest {
  const request = moneyRequestSchema.parse(input);
  if (request.amountTzs < MIN_DEPOSIT_TZS) {
    throw new RangeError(`Deposit minimum is ${MIN_DEPOSIT_TZS} TZS`);
  }
  return request;
}

export function validatePayoutRequest(input: MoneyRequest): MoneyRequest {
  const request = moneyRequestSchema.parse(input);
  if (request.amountTzs < MIN_PAYOUT_TZS) {
    throw new RangeError(`Payout minimum is ${MIN_PAYOUT_TZS} TZS`);
  }
  return request;
}
