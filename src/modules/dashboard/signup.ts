import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

const signupSchema = z.object({
  displayName: z.string().trim().min(2).max(60),
  phone: z.string().trim().min(9).max(16),
  whatsappPhone: z.string().trim().min(9).max(16),
  passwordHash: z.string().min(1),
});

export function normalizeTanzaniaPhone(input: string): string {
  const digits = input.replace(/[\s()-]/g, "").replace(/^\+/, "");
  const normalized = digits.startsWith("0") ? `255${digits.slice(1)}` : digits;
  if (!/^255[67]\d{8}$/.test(normalized)) {
    throw new Error("Enter a valid Tanzania mobile number, such as +255712345678.");
  }
  return `+${normalized}`;
}

interface SignupStore {
  user: {
    create(args: {
      data: {
        accountNumber: string;
        displayName: string;
        phoneE164: string;
        phoneHash: string;
        whatsappPhoneE164: string;
        whatsappPhoneHash: string;
        passwordHash: string;
        wallet: { create: { usdMicroBalance: bigint } };
      };
      select: {
        id: true;
        accountNumber: true;
        displayName: true;
        phoneE164: true;
        whatsappPhoneE164: true;
        phoneVerifiedAt: true;
        whatsappVerifiedAt: true;
        wallet: { select: { id: true; usdMicroBalance: true } };
      };
    }): Promise<{
      id: string;
      accountNumber: string | null;
      displayName: string;
      phoneE164: string | null;
      whatsappPhoneE164: string | null;
      phoneVerifiedAt: Date | null;
      whatsappVerifiedAt: Date | null;
      wallet: { id: string; usdMicroBalance: bigint } | null;
    }>;
  };
}

export async function signup(store: SignupStore, input: unknown) {
  const parsed = signupSchema.parse(input);
  const phoneE164 = normalizeTanzaniaPhone(parsed.phone);
  const whatsappPhoneE164 = normalizeTanzaniaPhone(parsed.whatsappPhone);
  const phoneHash = createHash("sha256").update(phoneE164).digest("hex");
  const whatsappPhoneHash = createHash("sha256").update(whatsappPhoneE164).digest("hex");
  const user = await store.user.create({
    data: {
      accountNumber: `TAND-${randomBytes(5).toString("hex").toUpperCase()}`,
      displayName: parsed.displayName,
      phoneE164,
      phoneHash,
      whatsappPhoneE164,
      whatsappPhoneHash,
      passwordHash: parsed.passwordHash,
      wallet: { create: { usdMicroBalance: 0n } },
    },
    select: {
      id: true,
      accountNumber: true,
      displayName: true,
      phoneE164: true,
      whatsappPhoneE164: true,
      phoneVerifiedAt: true,
      whatsappVerifiedAt: true,
      wallet: { select: { id: true, usdMicroBalance: true } },
    },
  });
  if (!user.wallet || !user.accountNumber || !user.phoneE164 || !user.whatsappPhoneE164) {
    throw new Error("New account is missing required profile or wallet data");
  }
  return {
    id: user.id,
    accountNumber: user.accountNumber,
    displayName: user.displayName,
    phone: user.phoneE164,
    whatsappPhone: user.whatsappPhoneE164,
    phoneVerified: Boolean(user.phoneVerifiedAt),
    whatsappVerified: Boolean(user.whatsappVerifiedAt),
    wallet: { id: user.wallet.id, usdMicroBalance: user.wallet.usdMicroBalance.toString() },
  };
}
