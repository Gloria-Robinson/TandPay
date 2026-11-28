import {
  Asset,
  Keypair,
  Memo,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";

export const TANDUSD_ASSET_CODE = "TANDUSD";
export const STELLAR_TESTNET_RPC = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const STELLAR_TESTNET_EXPLORER = "https://stellar.expert/explorer/testnet/tx";
const FRIEND_BOT_URL = "https://friendbot.stellar.org";
const server = new rpc.Server(STELLAR_TESTNET_RPC);

export function isStellarPublicKey(value: string): boolean {
  try { return StrKey.isValidEd25519PublicKey(value); }
  catch { return false; }
}

export function stellarDecimalToMicro(balance: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(balance);
  if (!match) throw new Error("Stellar returned an invalid TANDUSD balance.");
  return BigInt(match[1]!) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0").slice(0, 6) || "0");
}

function microToStellarAmount(amountMicro: bigint): string {
  if (amountMicro <= 0n) throw new Error("TANDUSD amount must be positive.");
  return `${amountMicro / 1_000_000n}.${(amountMicro % 1_000_000n).toString().padStart(6, "0")}`;
}

export function stellarBaseUnitsToDecimal(amount: string): string {
  const units = BigInt(amount);
  const whole = units / 10_000_000n;
  const fraction = (units % 10_000_000n).toString().padStart(7, "0");
  return `${whole}.${fraction}`;
}

function accountLedgerKey(publicKey: string): xdr.LedgerKey {
  return xdr.LedgerKey.account(new xdr.LedgerKeyAccount({
    accountId: Keypair.fromPublicKey(publicKey).xdrPublicKey(),
  }));
}

function trustlineLedgerKey(publicKey: string, asset: Asset): xdr.LedgerKey {
  return xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({
    accountId: Keypair.fromPublicKey(publicKey).xdrAccountId(),
    asset: asset.toTrustLineXdrObject(),
  }));
}

async function accountExists(publicKey: string): Promise<boolean> {
  const response = await server.getLedgerEntries(accountLedgerKey(publicKey));
  return response.entries.length > 0;
}

async function readTrustlineBaseUnits(publicKey: string, asset: Asset): Promise<string | null> {
  const response = await server.getLedgerEntries(trustlineLedgerKey(publicKey, asset));
  const entry = response.entries[0];
  if (!entry) return null;
  if (entry.val.type !== "trustline") throw new Error("Stellar RPC returned an unexpected trustline ledger entry.");
  return entry.val.value.balance.toString();
}

async function waitForAccount(publicKey: string): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (await accountExists(publicKey)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Stellar RPC did not observe the funded testnet account in time.");
}

export function getTreasuryPublicKey(secret: string): string {
  return Keypair.fromSecret(secret).publicKey();
}

export async function getTandUsdBalance(publicKey: string, issuerPublicKey: string): Promise<string> {
  if (!isStellarPublicKey(publicKey) || !isStellarPublicKey(issuerPublicKey)) throw new Error("Invalid Stellar testnet account configuration.");
  const amount = await readTrustlineBaseUnits(publicKey, new Asset(TANDUSD_ASSET_CODE, issuerPublicKey));
  return amount === null ? "0.0000000" : stellarBaseUnitsToDecimal(amount);
}

async function fundWithFriendbot(publicKey: string): Promise<void> {
  const response = await fetch(`${FRIEND_BOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!response.ok) throw new Error(`Could not fund Stellar testnet account (HTTP ${response.status}).`);
}

export async function ensureTestnetAccountFunded(publicKey: string): Promise<void> {
  if (!isStellarPublicKey(publicKey)) throw new Error("Invalid Stellar testnet account public key.");
  if (await accountExists(publicKey)) return;
  await fundWithFriendbot(publicKey);
  await waitForAccount(publicKey);
}

export async function submitTestnetTransaction(transaction: Transaction, expectedHash?: string): Promise<void> {
  const hash = expectedHash ?? Buffer.from(transaction.hash()).toString("hex");
  try {
    const submission = await server.sendTransaction(transaction);
    if (submission.status === "ERROR") throw new Error("Stellar RPC rejected the transaction.");
    if (submission.status === "TRY_AGAIN_LATER") throw new Error("Stellar RPC asked TandPay to retry the transaction later.");
  } catch (error) {
    try {
      const existing = await server.getTransaction(hash);
      if (existing.status === rpc.Api.GetTransactionStatus.SUCCESS) return;
    } catch {
      // Preserve the original submission error when reconciliation is unavailable.
    }
    throw error;
  }

  const confirmation = await server.pollTransaction(hash, { attempts: 20 });
  if (confirmation.status === rpc.Api.GetTransactionStatus.SUCCESS) return;
  if (confirmation.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error("Stellar testnet transaction failed.");
  throw new Error("Stellar testnet transaction confirmation timed out.");
}

export async function ensureTandUsdTrustline(secret: string, issuerPublicKey: string): Promise<void> {
  const keypair = Keypair.fromSecret(secret);
  const asset = new Asset(TANDUSD_ASSET_CODE, issuerPublicKey);
  if (await readTrustlineBaseUnits(keypair.publicKey(), asset) !== null) return;
  const account = await server.getAccount(keypair.publicKey());
  const transaction = new TransactionBuilder(account, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset }))
    .setTimeout(180)
    .build();
  transaction.sign(keypair);
  await submitTestnetTransaction(transaction);
}

export async function buildTandUsdPayment(input: {
  treasurySecret: string;
  issuerPublicKey: string;
  destination: string;
  amountMicro: bigint;
  memo: string;
}): Promise<{ xdr: string; hash: string; source: string }> {
  if (!isStellarPublicKey(input.destination) || !isStellarPublicKey(input.issuerPublicKey)) throw new Error("Invalid Stellar TANDUSD payment configuration.");
  if (input.memo.length > 28) throw new Error("Stellar memo is too long.");
  const source = Keypair.fromSecret(input.treasurySecret);
  const asset = new Asset(TANDUSD_ASSET_CODE, input.issuerPublicKey);
  const [sourceAccount, destinationTrustline] = await Promise.all([
    server.getAccount(source.publicKey()),
    readTrustlineBaseUnits(input.destination, asset),
  ]);
  if (destinationTrustline === null) throw new Error("Customer wallet is missing its TANDUSD trustline.");
  const transaction = new TransactionBuilder(sourceAccount, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({
      destination: input.destination,
      asset,
      amount: microToStellarAmount(input.amountMicro),
    }))
    .addMemo(Memo.text(input.memo))
    .setTimeout(180)
    .build();
  transaction.sign(source);
  return { xdr: transaction.toXDR(), hash: Buffer.from(transaction.hash()).toString("hex"), source: source.publicKey() };
}

export async function submitTandUsdPayment(xdr: string, hash: string): Promise<void> {
  await submitTestnetTransaction(new Transaction(xdr, Networks.TESTNET), hash);
}
