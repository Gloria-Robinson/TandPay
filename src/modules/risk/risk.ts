export type RiskFlagCode = "HIGH_VELOCITY" | "ROUND_NUMBER_BURST" | "NEW_RECIPIENT" | "NEAR_LIMIT";

export interface RiskFlag {
  code: RiskFlagCode;
  explanation: string;
}

export interface SendRiskContext {
  amountTzs: bigint;
  recentSendCount: number;
  recentRoundNumberCount: number;
  isNewRecipient: boolean;
  configuredLimitTzs: bigint;
}

const ROUND_NUMBER_TZS = 100_000n;

export function evaluateSendRisk(context: SendRiskContext): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (!Number.isInteger(context.recentSendCount) || context.recentSendCount < 0 ||
      !Number.isInteger(context.recentRoundNumberCount) || context.recentRoundNumberCount < 0) {
    throw new RangeError("Recent transaction counts must be non-negative integers");
  }
  if (context.amountTzs <= 0n || context.configuredLimitTzs <= 0n) {
    throw new RangeError("Amount and configured limit must be positive");
  }

  if (context.recentSendCount >= 5) {
    flags.push({ code: "HIGH_VELOCITY", explanation: "Several sends were attempted recently." });
  }
  if (context.amountTzs % ROUND_NUMBER_TZS === 0n && context.recentRoundNumberCount >= 2) {
    flags.push({ code: "ROUND_NUMBER_BURST", explanation: "This round-number send follows several similar sends." });
  }
  if (context.isNewRecipient) {
    flags.push({ code: "NEW_RECIPIENT", explanation: "This recipient has not received money from this account before." });
  }
  if (context.amountTzs * 100n >= context.configuredLimitTzs * 90n) {
    flags.push({ code: "NEAR_LIMIT", explanation: "This send is close to the configured transaction limit." });
  }
  return flags;
}
