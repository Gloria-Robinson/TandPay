import { describe, expect, it } from "vitest";
import { confirmPendingAction, type PendingAction } from "../src/modules/ledger/pending-action.js";

const action: PendingAction<{ kind: string }> = {
  id: "a1", userId: "u1", intent: { kind: "send" }, expiresAt: new Date("2030-01-01T00:00:00Z"),
};
const now = new Date("2029-12-31T23:00:00Z");

describe("pending action confirmation", () => {
  it.each(["YES", "NDIO", " ndiyo "]) ("accepts explicit affirmative %s", (reply) => {
    expect(confirmPendingAction({ action, userId: "u1", reply, now }).confirmed).toBe(true);
  });

  it("refuses another user's confirmation", () => {
    expect(confirmPendingAction({ action, userId: "u2", reply: "YES", now })).toMatchObject({ confirmed: false, reason: "WRONG_USER" });
  });

  it("refuses an expired action, a negative reply, and a previously confirmed action", () => {
    expect(confirmPendingAction({ action, userId: "u1", reply: "YES", now: new Date("2030-01-01T00:00:00Z") })).toMatchObject({ confirmed: false, reason: "EXPIRED" });
    expect(confirmPendingAction({ action, userId: "u1", reply: "HAPANA", now })).toMatchObject({ confirmed: false, reason: "NOT_AFFIRMATIVE" });
    expect(confirmPendingAction({ action: { ...action, confirmedAt: now }, userId: "u1", reply: "YES", now })).toMatchObject({ confirmed: false, reason: "ALREADY_CONFIRMED" });
    expect(confirmPendingAction({ action, userId: "u1", reply: "YES PLEASE", now })).toMatchObject({ confirmed: false, reason: "NOT_AFFIRMATIVE" });
  });
});
