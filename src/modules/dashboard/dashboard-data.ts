export interface DashboardAccount {
  id: string;
  accountNumber: string | null;
  displayName: string;
  phoneVerified: boolean;
  whatsappVerified: boolean;
}

export interface DashboardTransaction {
  id: string;
  kind: "DEPOSIT" | "SEND";
  status: string;
  tzsAmount: string;
  usdMicro: string;
  createdAt: string;
}

export interface DashboardData {
  source: "database";
  account: DashboardAccount;
  usdMicroBalance: string;
  recentTransactions: DashboardTransaction[];
}

export interface DashboardStore {
  user: {
    findMany(args: {
      orderBy: { createdAt: "desc" };
      select: { id: true; accountNumber: true; displayName: true; phoneVerifiedAt: true; whatsappVerifiedAt: true };
    }): Promise<Array<{
      id: string;
      accountNumber: string | null;
      displayName: string;
      phoneVerifiedAt: Date | null;
      whatsappVerifiedAt: Date | null;
    }>>;
    findUnique(args: {
      where: { id: string };
      select: { id: true; accountNumber: true; displayName: true; phoneVerifiedAt: true; whatsappVerifiedAt: true };
    }): Promise<{
      id: string;
      accountNumber: string | null;
      displayName: string;
      phoneVerifiedAt: Date | null;
      whatsappVerifiedAt: Date | null;
    } | null>;
  };
  wallet: {
    findUnique(args: { where: { userId: string }; select: { usdMicroBalance: true } }): Promise<{ usdMicroBalance: bigint } | null>;
  };
  transaction: {
    findMany(args: {
      where: { userId: string };
      take: number;
      orderBy: { createdAt: "desc" };
      select: { id: true; kind: true; status: true; tzsAmount: true; usdMicro: true; createdAt: true };
    }): Promise<Array<{ id: string; kind: "DEPOSIT" | "SEND"; status: string; tzsAmount: bigint; usdMicro: bigint; createdAt: Date }>>;
  };
}

export async function readDashboardAccounts(store: DashboardStore): Promise<DashboardAccount[]> {
  const users = await store.user.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, accountNumber: true, displayName: true, phoneVerifiedAt: true, whatsappVerifiedAt: true },
  });
  return users.map((user) => ({
    id: user.id,
    accountNumber: user.accountNumber,
    displayName: user.displayName,
    phoneVerified: Boolean(user.phoneVerifiedAt),
    whatsappVerified: Boolean(user.whatsappVerifiedAt),
  }));
}

export async function readDashboardData(store: DashboardStore, userId: string): Promise<DashboardData | null> {
  const user = await store.user.findUnique({
    where: { id: userId },
    select: { id: true, accountNumber: true, displayName: true, phoneVerifiedAt: true, whatsappVerifiedAt: true },
  });
  if (!user) return null;

  const [wallet, transactions] = await Promise.all([
    store.wallet.findUnique({ where: { userId }, select: { usdMicroBalance: true } }),
    store.transaction.findMany({
      where: { userId },
      take: 8,
      orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, status: true, tzsAmount: true, usdMicro: true, createdAt: true },
    }),
  ]);

  return {
    source: "database",
    account: {
      id: user.id,
      accountNumber: user.accountNumber,
      displayName: user.displayName,
      phoneVerified: Boolean(user.phoneVerifiedAt),
      whatsappVerified: Boolean(user.whatsappVerifiedAt),
    },
    usdMicroBalance: (wallet?.usdMicroBalance ?? 0n).toString(),
    recentTransactions: transactions.map((transaction) => ({
      ...transaction,
      tzsAmount: transaction.tzsAmount.toString(),
      usdMicro: transaction.usdMicro.toString(),
      createdAt: transaction.createdAt.toISOString(),
    })),
  };
}
