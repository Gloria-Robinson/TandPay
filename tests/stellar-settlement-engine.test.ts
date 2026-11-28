import { describe, expect, it, vi } from "vitest";
import { settleTandUsdDeposit, type StellarSettlementEngineDependencies } from "../src/modules/settlement/stellar-engine.js";

describe("Stellar settlement engine boundary", () => {
  it("treats an already completed deposit as idempotent without calling Stellar", async () => {
    const findUnique = vi.fn().mockResolvedValue({ id: "tx-1", status: "COMPLETED" });
    const dependencies: StellarSettlementEngineDependencies = {
      ensureCustomerWallet: vi.fn(),
      buildPayment: vi.fn(),
      getBalance: vi.fn(),
      getTreasuryPublicKey: vi.fn(),
      submitPayment: vi.fn(),
      now: () => new Date("2026-11-28T10:00:00.000Z"),
    };
    await settleTandUsdDeposit(
      { transaction: { findUnique } } as never,
      "tx-1",
      { treasurySecret: "secret", issuerPublicKey: "issuer", encryptionKey: "key" },
      dependencies,
    );
    expect(dependencies.ensureCustomerWallet).not.toHaveBeenCalled();
    expect(dependencies.submitPayment).not.toHaveBeenCalled();
  });

  it("sends the saved net quote amount from treasury to the customer wallet", async () => {
    const deposit = {
      id: "tx-2", userId: "user-1", status: "CONVERTED", usdMicro: 98_000_000n,
      stellarTxXdr: null, chainTxHash: null,
    };
    const ledgerCreate = vi.fn();
    const walletUpdate = vi.fn();
    const transactionUpdate = vi.fn();
    const prisma = {
      transaction: {
        findUnique: vi.fn().mockResolvedValue(deposit),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      riskFlag: { findFirst: vi.fn(), create: vi.fn() },
      $transaction: vi.fn(async (callback) => callback({
        transaction: { findUnique: vi.fn().mockResolvedValue(deposit), update: transactionUpdate },
        ledgerEntry: { create: ledgerCreate },
        wallet: { update: walletUpdate },
      })),
    };
    const dependencies: StellarSettlementEngineDependencies = {
      ensureCustomerWallet: vi.fn().mockResolvedValue("GCUSTOMER"),
      buildPayment: vi.fn().mockResolvedValue({ xdr: "signed-xdr", hash: "tx-hash", source: "GTREASURY" }),
      getBalance: vi.fn().mockResolvedValue("1000.0000000"),
      getTreasuryPublicKey: vi.fn().mockReturnValue("GTREASURY"),
      submitPayment: vi.fn(),
      now: () => new Date("2026-11-28T10:00:00.000Z"),
    };
    await settleTandUsdDeposit(
      prisma as never,
      deposit.id,
      { treasurySecret: "secret", issuerPublicKey: "GISSUER", encryptionKey: "key" },
      dependencies,
    );
    expect(dependencies.buildPayment).toHaveBeenCalledWith(expect.objectContaining({
      destination: "GCUSTOMER",
      amountMicro: 98_000_000n,
      issuerPublicKey: "GISSUER",
    }));
    expect(dependencies.submitPayment).toHaveBeenCalledWith("signed-xdr", "tx-hash");
    expect(ledgerCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ currency: "TANDUSD_MICRO", amount: 98_000_000n }) });
    expect(transactionUpdate).toHaveBeenCalledWith({ where: { id: deposit.id }, data: {
      status: "COMPLETED", stellarConfirmedAt: new Date("2026-11-28T10:00:00.000Z"),
    } });
  });
});
