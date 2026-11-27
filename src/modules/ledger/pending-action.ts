export interface PendingAction<TIntent> {
  id: string;
  userId: string;
  intent: TIntent;
  expiresAt: Date;
  confirmedAt?: Date;
}

export type ConfirmationResult<TIntent> =
  | { action: PendingAction<TIntent>; confirmed: true }
  | { action: PendingAction<TIntent>; confirmed: false; reason: "WRONG_USER" | "EXPIRED" | "ALREADY_CONFIRMED" | "NOT_AFFIRMATIVE" };

const YES_WORDS = new Set(["YES", "Y", "NDIO", "NDIYO"]);
const NO_WORDS = new Set(["NO", "N", "HAPANA"]);

export function confirmPendingAction<TIntent>(input: {
  action: PendingAction<TIntent>;
  userId: string;
  reply: string;
  now?: Date;
}): ConfirmationResult<TIntent> {
  const { action, userId, reply, now = new Date() } = input;
  const normalized = reply.trim().toUpperCase();
  if (userId !== action.userId) return { action, confirmed: false, reason: "WRONG_USER" };
  if (action.confirmedAt) return { action, confirmed: false, reason: "ALREADY_CONFIRMED" };
  if (now.getTime() >= action.expiresAt.getTime()) return { action, confirmed: false, reason: "EXPIRED" };
  if (!YES_WORDS.has(normalized)) {
    return { action, confirmed: false, reason: NO_WORDS.has(normalized) ? "NOT_AFFIRMATIVE" : "NOT_AFFIRMATIVE" };
  }
  return { action: { ...action, confirmedAt: now }, confirmed: true };
}
