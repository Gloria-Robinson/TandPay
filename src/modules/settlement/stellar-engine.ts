import type { PrismaClient } from "@prisma/client";
import { ensureCustomerTestnetWallet } from "../stellar/customer-wallet.js";
import {
  buildTandUsdPayment,
  getTandUsdBalance,
  getTreasuryPublicKey,
  stellarDecimalToMicro,
  submitTandUsdPayment,
  TANDUSD_ASSET_CODE,
} from "../stellar/tandusd.js";

export interface TandUsdSettlementConfig {
  treasurySecret: string;
  issuerPublicKey: string;
  encryptionKey: string;
}

export interface StellarSettlementEngineDependencies {
  ensureCustomerWallet: typeof ensureCustomerTestnetWallet;
  buildPayment: typeof buildTandUsdPayment;
  getBalance: typeof getTandUsdBalance;
  getTreasuryPublicKey: typeof getTreasuryPublicKey;
  submitPayment: typeof submitTandUsdPayment;
  now(): Date;
}

const defaultDependencies: StellarSettlementEngineDependencies = {
  ensureCustomerWallet: ensureCustomerTestnetWallet,
  buildPayment: buildTandUsdPayment,
  getBalance: getTandUsdBalance,
  getTreasuryPublicKey,
  submitPayment: submitTandUsdPayment,
  now: () => new Date(),
};

async function recordSettlementFailure(prisma: PrismaClient, transactionId: string, explanation: string): Promise<void> {
  const existing = await prisma.riskFlag.findFirst({ where: { transactionId, code: "STELLAR_SETTLEMENT_FAILED" } });
  if (!existing) await prisma.riskFlag.create({ data: { transactionId, code: "STELLAR_SETTLEMENT_FAILED", explanation } });
}

/** Persist, submit, reconcile and record exactly one TANDUSD payment. */
export async function settleTandUsdDeposit(
  prisma: PrismaClient,
  transactionId: string,
  config: TandUsdSettlementConfig,
  dependencies: StellarSettlementEngineDependencies = defaultDependencies,
): Promise<void> {
  try {
    let deposit = await prisma.transaction.findUnique({ where: { id: transactionId } });
    if (!deposit) throw new Error("Deposit transaction does not exist.");
    if (deposit.status === "COMPLETED") return;
    if (deposit.status !== "CONVERTED") throw new Error(`Deposit is not ready for Stellar settlement (status ${deposit.status}).`);

    const destination = await dependencies.ensureCustomerWallet(prisma, deposit.userId, config);
    const treasuryPublicKey = dependencies.getTreasuryPublicKey(config.treasurySecret);
    const treasuryBalance = stellarDecimalToMicro(await dependencies.getBalance(treasuryPublicKey, config.issuerPublicKey));
    if (treasuryBalance < deposit.usdMicro) throw new Error("TANDUSD treasury balance is insufficient for this deposit.");

    if (!deposit.stellarTxXdr || !deposit.chainTxHash) {
      const payment = await dependencies.buildPayment({
        treasurySecret: config.treasurySecret,
        issuerPublicKey: config.issuerPublicKey,
        destination,
        amountMicro: deposit.usdMicro,
        memo: deposit.id.slice(0, 28),
      });
      const claimed = await prisma.transaction.updateMany({
        where: { id: deposit.id, status: "CONVERTED", stellarTxXdr: null, chainTxHash: null },
        data: {
          stellarTxXdr: payment.xdr,
          chainTxHash: payment.hash,
          stellarAssetCode: TANDUSD_ASSET_CODE,
          stellarAssetIssuer: config.issuerPublicKey,
          stellarSource: payment.source,
          stellarDestination: destination,
        },
      });
      deposit = claimed.count === 1
        ? { ...deposit, stellarTxXdr: payment.xdr, chainTxHash: payment.hash }
        : await prisma.transaction.findUnique({ where: { id: deposit.id } });
      if (!deposit?.stellarTxXdr || !deposit.chainTxHash) throw new Error("Could not persist the Stellar payment before submission.");
    }

    await dependencies.submitPayment(deposit.stellarTxXdr, deposit.chainTxHash);
    await prisma.$transaction(async (db) => {
      const current = await db.transaction.findUnique({ where: { id: deposit!.id } });
      if (!current || current.status === "COMPLETED") return;
      if (current.status !== "CONVERTED") throw new Error(`Deposit changed state before Stellar confirmation (${current.status}).`);
      await db.ledgerEntry.create({ data: {
        userId: current.userId,
        transactionId: current.id,
        currency: "TANDUSD_MICRO",
        amount: current.usdMicro,
      } });
      await db.wallet.update({ where: { userId: current.userId }, data: { usdMicroBalance: { increment: current.usdMicro } } });
      await db.transaction.update({ where: { id: current.id }, data: { status: "COMPLETED", stellarConfirmedAt: dependencies.now() } });
    });
  } catch (error) {
    await recordSettlementFailure(
      prisma,
      transactionId,
      error instanceof Error ? error.message : "Unknown Stellar settlement failure.",
    );
    throw error;
  }
}
