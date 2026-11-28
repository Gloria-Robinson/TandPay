import "dotenv/config";
import { Asset, Keypair, Networks, Operation, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import {
  STELLAR_TESTNET_RPC,
  TANDUSD_ASSET_CODE,
  ensureTandUsdTrustline,
  ensureTestnetAccountFunded,
  getTandUsdBalance,
  submitTestnetTransaction,
} from "../modules/stellar/tandusd.js";

const issuerSecret = process.env.STELLAR_TANDUSD_ISSUER_SECRET;
const configuredIssuer = process.env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY;
const treasurySecret = process.env.STELLAR_TREASURY_SECRET;
const supply = process.env.STELLAR_TANDUSD_INITIAL_SUPPLY ?? "1000000";
if (!issuerSecret || !configuredIssuer || !treasurySecret) {
  throw new Error("Set STELLAR_TANDUSD_ISSUER_SECRET, STELLAR_TANDUSD_ISSUER_PUBLIC_KEY, and STELLAR_TREASURY_SECRET before setup.");
}
if (!/^\d+(?:\.\d{1,7})?$/.test(supply) || Number(supply) <= 0) throw new Error("STELLAR_TANDUSD_INITIAL_SUPPLY must be a positive Stellar amount.");

const issuer = Keypair.fromSecret(issuerSecret);
const treasury = Keypair.fromSecret(treasurySecret);
if (issuer.publicKey() !== configuredIssuer) throw new Error("The configured TANDUSD issuer public key does not match the setup secret.");
if (issuer.publicKey() === treasury.publicKey()) throw new Error("TANDUSD issuer and treasury must be separate accounts.");
const server = new rpc.Server(STELLAR_TESTNET_RPC);

async function main(): Promise<void> {
  await ensureTestnetAccountFunded(issuer.publicKey());
  await ensureTestnetAccountFunded(treasury.publicKey());
  await ensureTandUsdTrustline(treasury.secret(), issuer.publicKey());

  if (Number(await getTandUsdBalance(treasury.publicKey(), issuer.publicKey())) === 0) {
    const issuerAccount = await server.getAccount(issuer.publicKey());
    const issue = new TransactionBuilder(issuerAccount, { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({
        destination: treasury.publicKey(),
        asset: new Asset(TANDUSD_ASSET_CODE, issuer.publicKey()),
        amount: supply,
      }))
      .setTimeout(180)
      .build();
    issue.sign(issuer);
    await submitTestnetTransaction(issue);
  }

  console.log(`TANDUSD testnet setup complete through Stellar RPC. Issuer: ${issuer.publicKey()} Treasury: ${treasury.publicKey()}`);
  console.log("Remove STELLAR_TANDUSD_ISSUER_SECRET from the runtime environment now.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "TANDUSD testnet setup failed.");
  process.exitCode = 1;
});
