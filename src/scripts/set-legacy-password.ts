import { createHash } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import "../config/env.js";
import { prisma } from "../modules/dashboard/prisma.js";
import { normalizeTanzaniaPhone } from "../modules/dashboard/signup.js";
import { hashPassword } from "../modules/auth/password.js";

const phoneInput = process.argv[2];
if (!phoneInput) {
  console.error("Usage: npm run account:set-password -- +255712345678");
  process.exitCode = 1;
} else {
  void setLegacyPassword(phoneInput).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Could not set the password.");
    process.exitCode = 1;
  });
}

async function setLegacyPassword(phoneInput: string) {
  const phone = normalizeTanzaniaPhone(phoneInput);
  const phoneHash = createHash("sha256").update(phone).digest("hex");
  const userStore = prisma.user as unknown as {
    findUnique(args: { where: { phoneHash: string } }): Promise<{ id: string; passwordHash: string | null } | null>;
    updateMany(args: { where: { id: string; passwordHash: null }; data: { passwordHash: string } }): Promise<{ count: number }>;
  };
  const terminal = createInterface({ input: stdin, output: stdout });
  try {
    const user = await userStore.findUnique({ where: { phoneHash } });
    if (!user) throw new Error("No TandPay account uses that mobile number.");
    if (user.passwordHash) throw new Error("That account already has a password; use the sign-in page.");
    const password = await terminal.question("Choose a new password (10–128 characters): ");
    const passwordHash = await hashPassword(password);
    const updated = await userStore.updateMany({ where: { id: user.id, passwordHash: null }, data: { passwordHash } });
    if (updated.count !== 1) throw new Error("The account changed while setting the password. Try again.");
    console.log("Password set. Sign in at /login.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not set the password.");
    process.exitCode = 1;
  } finally {
    terminal.close();
    await prisma.$disconnect();
  }
}
