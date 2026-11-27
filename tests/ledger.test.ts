import { describe, expect, it } from "vitest";
import { balance, validateLedgerEntry } from "../src/modules/ledger/ledger.js";
import { canTransition, transition } from "../src/modules/ledger/state-machine.js";

describe("ledger", () => {
  it("sums integer entries by currency", () => {
    const entries = [
      validateLedgerEntry({ userId: "u1", transactionId: "t1", currency: "USD_MICRO", amount: 2_000_000n }),
      validateLedgerEntry({ userId: "u1", transactionId: "t2", currency: "USD_MICRO", amount: -250_000n }),
      validateLedgerEntry({ userId: "u1", transactionId: "t3", currency: "TZS", amount: 500n }),
    ];
    expect(balance(entries, "USD_MICRO")).toBe(1_750_000n);
    expect(balance(entries, "TZS")).toBe(500n);
  });

  it("rejects zero entries", () => {
    expect(() => validateLedgerEntry({ userId: "u1", transactionId: "t1", currency: "TZS", amount: 0n })).toThrow();
  });
});

describe("transaction state machine", () => {
  it("allows only defined deposit transitions", () => {
    expect(canTransition("DEPOSIT", "PENDING_CONFIRM", "COLLECTION_PENDING")).toBe(true);
    expect(canTransition("DEPOSIT", "PENDING_CONFIRM", "COMPLETED")).toBe(false);
    expect(transition("DEPOSIT", "PAID", "CONVERTED")).toBe("CONVERTED");
    expect(() => transition("DEPOSIT", "PAID", "PAID_OUT")).toThrow();
  });

  it("supports refund transition when payout fails after debit", () => {
    expect(canTransition("SEND", "PAYOUT_PENDING", "FAILED_REFUNDED")).toBe(true);
  });
});
