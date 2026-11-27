export const BPS_DENOMINATOR = 10_000n;
export const USD_MICRO_UNITS = 1_000_000n;

export interface RateQuote {
  marketRateTzsPerUsd: bigint;
  spreadBps: number;
  effectiveRateTzsPerUsd: bigint;
  feeTzs: bigint;
  tzsAmount: bigint;
  usdMicro: bigint;
}

export function quoteTzsToUsd(input: {
  tzsAmount: bigint;
  marketRateTzsPerUsd: bigint;
  spreadBps: number;
  feeTzs?: bigint;
}): RateQuote {
  const { tzsAmount, marketRateTzsPerUsd, spreadBps, feeTzs = 0n } = input;
  if (tzsAmount <= 0n) throw new RangeError("TZS amount must be positive");
  if (marketRateTzsPerUsd <= 0n) throw new RangeError("Market rate must be positive");
  if (!Number.isInteger(spreadBps) || spreadBps < 0 || spreadBps >= 10_000) {
    throw new RangeError("Spread must be an integer from 0 to 9999 basis points");
  }
  if (feeTzs < 0n || feeTzs >= tzsAmount) throw new RangeError("Fee must be non-negative and less than the amount");

  const netTzs = tzsAmount - feeTzs;
  const effectiveRateTzsPerUsd = marketRateTzsPerUsd * BPS_DENOMINATOR /
    (BPS_DENOMINATOR - BigInt(spreadBps));
  const usdMicro = netTzs * USD_MICRO_UNITS / effectiveRateTzsPerUsd;
  return { marketRateTzsPerUsd, spreadBps, effectiveRateTzsPerUsd, feeTzs, tzsAmount, usdMicro };
}
