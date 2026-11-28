import { describe, expect, it, vi } from "vitest";
import { readDashboardAccounts, readDashboardData } from "../src/modules/dashboard/dashboard-data.js";

const userRow = {
  id: "u1", accountNumber: "PAY-0123456789", displayName: "Amina",
  phoneVerifiedAt: null, whatsappVerifiedAt: null, wallet: { stellarPublicKey: null },
};

describe("account-scoped dashboard data", () => {
  it("lists demo accounts without exposing their phone numbers", async () => {
    const findMany = vi.fn().mockResolvedValue([{ ...userRow, createdAt: new Date("2026-11-27T10:00:00.000Z") }]);
    const store = { user: { findMany } } as never;

    await expect(readDashboardAccounts(store)).resolves.toEqual([{
      id: "u1", accountNumber: "PAY-0123456789", displayName: "Amina", phoneVerified: false, whatsappVerified: false,
      stellarPublicKey: null,
    }]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: { createdAt: "desc" } }));
  });

  it("returns the selected user's balance and transactions only", async () => {
    const userFindUnique = vi.fn().mockResolvedValue(userRow);
    const walletFindUnique = vi.fn().mockResolvedValue({ usdMicroBalance: 248_600_000n });
    const transactionFindMany = vi.fn().mockResolvedValue([{
      id: "tx1", kind: "DEPOSIT", status: "COMPLETED", tzsAmount: 100_000n,
      usdMicro: 39_200_000n, createdAt: new Date("2026-11-27T10:42:00.000Z"), chainTxHash: null,
    }]);
    const store = {
      user: { findUnique: userFindUnique },
      wallet: { findUnique: walletFindUnique },
      transaction: { findMany: transactionFindMany },
    } as never;

    await expect(readDashboardData(store, "u1")).resolves.toEqual({
      source: "database",
      account: { id: "u1", accountNumber: "PAY-0123456789", displayName: "Amina", phoneVerified: false, whatsappVerified: false, stellarPublicKey: null },
      usdMicroBalance: "248600000",
      recentTransactions: [{
        id: "tx1", kind: "DEPOSIT", status: "COMPLETED", tzsAmount: "100000",
        usdMicro: "39200000", createdAt: "2026-11-27T10:42:00.000Z", chainTxHash: null,
      }],
    });
    expect(walletFindUnique).toHaveBeenCalledWith({ where: { userId: "u1" }, select: { usdMicroBalance: true } });
    expect(transactionFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1" }, take: 8 }));
  });

  it("does not query wallet or transactions for an unknown user ID", async () => {
    const walletFindUnique = vi.fn();
    const transactionFindMany = vi.fn();
    const store = {
      user: { findUnique: vi.fn().mockResolvedValue(null) },
      wallet: { findUnique: walletFindUnique },
      transaction: { findMany: transactionFindMany },
    } as never;

    await expect(readDashboardData(store, "missing")).resolves.toBeNull();
    expect(walletFindUnique).not.toHaveBeenCalled();
    expect(transactionFindMany).not.toHaveBeenCalled();
  });
});
