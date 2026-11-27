import { Asset, Horizon, Keypair, Memo, Networks, Operation, StrKey, TransactionBuilder, Transaction } from "@stellar/stellar-sdk";

export const STELLAR_TESTNET_HORIZON = "https://horizon-testnet.stellar.org";
export const CIRCLE_TESTNET_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const server = new Horizon.Server(STELLAR_TESTNET_HORIZON);

export function isStellarPublicKey(value: string): boolean {
  try { return StrKey.isValidEd25519PublicKey(value); }
  catch { return false; }
}

/** Convert a Horizon USDC decimal balance into micro-USDC, rounding down sub-micro dust. */
export function usdcDecimalToMicro(balance: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(balance);
  if (!match) throw new Error("Stellar returned an invalid USDC balance.");
  const whole = BigInt(match[1]!);
  const fraction = (match[2] ?? "").padEnd(6, "0").slice(0, 6);
  return whole * 1_000_000n + BigInt(fraction || "0");
}

/** Read-only balance query for Circle's canonical USDC asset on Stellar testnet. */
export async function getTestnetUsdcBalance(publicKey: string): Promise<string> {
  if (!isStellarPublicKey(publicKey)) throw new Error("Enter a valid Stellar public address starting with G.");
  const account = await server.loadAccount(publicKey);
  const trustline = account.balances.find((balance) =>
    "asset_code" in balance && balance.asset_code === "USDC" && balance.asset_issuer === CIRCLE_TESTNET_USDC_ISSUER,
  );
  return trustline && "balance" in trustline ? trustline.balance : "0.0000000";
}

export async function hasTestnetUsdcTrustline(publicKey: string): Promise<boolean> {
  if (!isStellarPublicKey(publicKey)) throw new Error("Enter a valid Stellar public address starting with G.");
  const account = await server.loadAccount(publicKey);
  return account.balances.some((balance) => "asset_code" in balance && balance.asset_code === "USDC" && balance.asset_issuer === CIRCLE_TESTNET_USDC_ISSUER);
}

export function getTestnetTreasuryPublicKey(secret: string): string {
  return Keypair.fromSecret(secret).publicKey();
}

/** Build and sign a fixed Stellar testnet USDC payment. Persist its XDR before submitting. */
export async function buildTestnetUsdcPayment(input: {
  treasurySecret: string;
  destination: string;
  amountMicro: bigint;
  memo: string;
}): Promise<{ xdr: string; hash: string }> {
  if (!isStellarPublicKey(input.destination)) throw new Error("The linked Stellar address is invalid.");
  if (input.amountMicro <= 0n) throw new Error("USDC amount must be positive.");
  if (input.memo.length > 28) throw new Error("Stellar memo is too long.");
  const source = Keypair.fromSecret(input.treasurySecret);
  const sourceAccount = await server.loadAccount(source.publicKey());
  const destinationAccount = await server.loadAccount(input.destination);
  const hasTrustline = destinationAccount.balances.some((balance) => "asset_code" in balance && balance.asset_code === "USDC" && balance.asset_issuer === CIRCLE_TESTNET_USDC_ISSUER);
  if (!hasTrustline) throw new Error("The recipient must add a Circle USDC testnet trustline before a deposit can be paid.");
  const amount = `${input.amountMicro / 1_000_000n}.${(input.amountMicro % 1_000_000n).toString().padStart(6, "0")}`;
  const transaction = new TransactionBuilder(sourceAccount, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: input.destination, asset: new Asset("USDC", CIRCLE_TESTNET_USDC_ISSUER), amount }))
    .addMemo(Memo.text(input.memo))
    .setTimeout(180)
    .build();
  transaction.sign(source);
  return { xdr: transaction.toXDR(), hash: Buffer.from(transaction.hash()).toString("hex") };
}

export async function submitTestnetUsdcPayment(xdr: string, hash: string): Promise<void> {
  try {
    await server.submitTransaction(new Transaction(xdr, Networks.TESTNET));
  } catch (error) {
    // A timeout can happen after acceptance; inspect the exact persisted hash before retrying.
    try {
      await server.transactions().transaction(hash).call();
      return;
    } catch { throw error; }
  }
}
