import { describe, expect, it } from "vitest";
import { validateDepositRequest, validatePayoutRequest } from "../src/modules/risk/limits.js";
import { evaluateSendRisk } from "../src/modules/risk/risk.js";

describe("request limits", () => {
  it("allows a deposit at the minimum and rejects one below it", () => {
    expect(validateDepositRequest({ amountTzs: 500n, phone: "+255712345678" }).amountTzs).toBe(500n);
    expect(() => validateDepositRequest({ amountTzs: 499n, phone: "+255712345678" })).toThrow("Deposit minimum");
  });

  it("enforces payout minimum and Tanzania phone format", () => {
    expect(validatePayoutRequest({ amountTzs: 5_000n, phone: "255712345678" }).amountTzs).toBe(5_000n);
    expect(() => validatePayoutRequest({ amountTzs: 4_999n, phone: "+255712345678" })).toThrow("Payout minimum");
    expect(() => validateDepositRequest({ amountTzs: 5_000n, phone: "0712345678" })).toThrow();
  });
});

describe("deterministic send risk", () => {
  it("returns stable flags for velocity, round bursts, new recipients, and near-limit amounts", () => {
    expect(evaluateSendRisk({
      amountTzs: 900_000n,
      recentSendCount: 5,
      recentRoundNumberCount: 2,
      isNewRecipient: true,
      configuredLimitTzs: 1_000_000n,
    }).map((flag) => flag.code)).toEqual(["HIGH_VELOCITY", "ROUND_NUMBER_BURST", "NEW_RECIPIENT", "NEAR_LIMIT"]);
  });

  it("does not flag activity below thresholds", () => {
    expect(evaluateSendRisk({
      amountTzs: 50_000n,
      recentSendCount: 2,
      recentRoundNumberCount: 1,
      isNewRecipient: false,
      configuredLimitTzs: 1_000_000n,
    })).toEqual([]);
  });
});
