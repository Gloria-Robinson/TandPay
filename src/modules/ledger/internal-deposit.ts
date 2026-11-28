import type { PrismaClient } from "@prisma/client";

/** Credit the user's internal TandPay USD balance after a verified TZS collection. */
export async function creditInternalDeposit(prisma: PrismaClient, transactionId: string): Promise<void> {
  await prisma.$transaction(async (db) => {
    const transaction = await db.transaction.findUnique({ where: { id: transactionId } });
    if (!transaction) throw new Error("Deposit transaction does not exist");
    if (transaction.status === "COMPLETED") return;
    if (transaction.status !== "CONVERTED") {
      throw new Error(`Deposit is not ready for internal balance credit (status ${transaction.status})`);
    }

    // Unique(transactionId, currency) makes retries safe if an event is delivered twice.
    await db.ledgerEntry.create({ data: {
      userId: transaction.userId,
      transactionId: transaction.id,
      currency: "USD_MICRO",
      amount: transaction.usdMicro,
    } });
    await db.wallet.update({ where: { userId: transaction.userId }, data: {
      usdMicroBalance: { increment: transaction.usdMicro },
    } });
    await db.transaction.update({ where: { id: transaction.id }, data: { status: "COMPLETED" } });
  });
}
