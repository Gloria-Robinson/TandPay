import { describe, expect, it } from "vitest";
import { quoteTzsToUsd } from "../src/modules/rates/rates.js";

describe("quoteTzsToUsd", () => {
  it("calculates a whole-shilling fee and USD micro-units using integer math", () => {
    const quote = quoteTzsToUsd({ tzsAmount: 100_000n, marketRateTzsPerUsd: 2_500n, spreadBps: 100, feeTzs: 500n });
    expect(quote.effectiveRateTzsPerUsd).toBe(2_525n);
    expect(quote.usdMicro).toBe(39_405_940n);
  });

  it("rejects invalid money, rate, spread, and fee", () => {
    expect(() => quoteTzsToUsd({ tzsAmount: 0n, marketRateTzsPerUsd: 2_500n, spreadBps: 0 })).toThrow();
    expect(() => quoteTzsToUsd({ tzsAmount: 1n, marketRateTzsPerUsd: 0n, spreadBps: 0 })).toThrow();
    expect(() => quoteTzsToUsd({ tzsAmount: 1n, marketRateTzsPerUsd: 1n, spreadBps: 10_000 })).toThrow();
    expect(() => quoteTzsToUsd({ tzsAmount: 1n, marketRateTzsPerUsd: 1n, spreadBps: 0, feeTzs: 1n })).toThrow();
  });
});
