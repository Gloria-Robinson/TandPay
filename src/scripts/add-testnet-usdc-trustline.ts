import "dotenv/config";
import {
  Asset,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const issuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

async function main() {
  const secret = process.env.STELLAR_TREASURY_SECRET;
  if (!secret) throw new Error("Set STELLAR_TREASURY_SECRET in the project .env file first.");

  const treasury = Keypair.fromSecret(secret);
  const account = await horizon.loadAccount(treasury.publicKey());
  const hasTrustline = account.balances.some((balance) =>
    "asset_code" in balance && balance.asset_code === "USDC" && balance.asset_issuer === issuer,
  );
  if (hasTrustline) {
    console.log(`Treasury ${treasury.publicKey()} already has the Circle USDC testnet trustline.`);
    return;
  }

  const transaction = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.changeTrust({ asset: new Asset("USDC", issuer) }))
    .setTimeout(60)
    .build();
  transaction.sign(treasury);
  const result = await horizon.submitTransaction(transaction);
  console.log(`USDC testnet trustline added for ${treasury.publicKey()}.`);
  console.log(`Transaction: ${result.hash}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not add the Stellar testnet trustline.");
  process.exitCode = 1;
});
