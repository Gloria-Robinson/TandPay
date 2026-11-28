import { describe, expect, it, vi } from "vitest";
import { normalizeTanzaniaPhone, signup } from "../src/modules/dashboard/signup.js";

describe("normalizeTanzaniaPhone", () => {
  it.each([
    ["+255 712 345 678", "+255712345678"],
    ["0712-345-678", "+255712345678"],
    ["255612345678", "+255612345678"],
  ])("normalizes %s", (input, expected) => expect(normalizeTanzaniaPhone(input)).toBe(expected));

  it("rejects non-Tanzanian and invalid mobile numbers", () => {
    expect(() => normalizeTanzaniaPhone("+12025550123")).toThrow();
    expect(() => normalizeTanzaniaPhone("+255112345678")).toThrow();
  });
});

describe("signup", () => {
  it("creates a TandPay account and empty wallet, retaining phone hashes and pending verification state", async () => {
    const create = vi.fn().mockImplementation(async ({ data }) => ({
      id: "user-id", accountNumber: data.accountNumber, displayName: data.displayName,
      phoneE164: data.phoneE164, whatsappPhoneE164: data.whatsappPhoneE164,
      phoneVerifiedAt: null, whatsappVerifiedAt: null,
      wallet: { id: "wallet-id", usdMicroBalance: 0n },
    }));

    const result = await signup({ user: { create } }, {
      displayName: "  Amina Hassan ", phone: "0712345678", whatsappPhone: "+255 712 345 678",
      passwordHash: "test-password-hash",
    });

    expect(result).toMatchObject({
      id: "user-id", displayName: "Amina Hassan", phone: "+255712345678",
      whatsappPhone: "+255712345678", phoneVerified: false, whatsappVerified: false,
      wallet: { id: "wallet-id", usdMicroBalance: "0" },
    });
    expect(result.accountNumber).toMatch(/^TAND-[A-F0-9]{10}$/);
    const data = create.mock.calls[0]?.[0]?.data;
    expect(data).toBeDefined();
    if (!data) throw new Error("Expected signup store to receive user data");
    expect(data.phoneHash).toMatch(/^[a-f0-9]{64}$/);
    expect(data.whatsappPhoneHash).toBe(data.phoneHash);
    expect(data.wallet.create.usdMicroBalance).toBe(0n);
  });

  it("rejects invalid name and phone before creating an account", async () => {
    const create = vi.fn();
    await expect(signup({ user: { create } }, { displayName: "X", phone: "0712345678", whatsappPhone: "0712345678", passwordHash: "hash" })).rejects.toThrow();
    await expect(signup({ user: { create } }, { displayName: "Amina", phone: "123", whatsappPhone: "0712345678", passwordHash: "hash" })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});
