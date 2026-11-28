import type { PrismaClient } from "@prisma/client";
import { Keypair } from "@stellar/stellar-sdk";
import { decryptStellarSecret, encryptStellarSecret } from "./secret-box.js";
import { ensureTandUsdTrustline, ensureTestnetAccountFunded, isStellarPublicKey } from "./tandusd.js";

export interface CustomerWalletConfig {
  issuerPublicKey: string;
  encryptionKey: string;
}

/** Create or finish provisioning a customer's encrypted Stellar testnet wallet. */
export async function ensureCustomerTestnetWallet(
  prisma: PrismaClient,
  userId: string,
  config: CustomerWalletConfig,
): Promise<string> {
  if (!isStellarPublicKey(config.issuerPublicKey)) throw new Error("STELLAR_TANDUSD_ISSUER_PUBLIC_KEY is invalid.");
  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  if (!wallet) throw new Error("Customer wallet record does not exist.");

  let secret: string;
  let publicKey: string;
  if (wallet.encryptedSecret && wallet.stellarPublicKey) {
    secret = decryptStellarSecret(wallet.encryptedSecret, config.encryptionKey);
    publicKey = Keypair.fromSecret(secret).publicKey();
    if (publicKey !== wallet.stellarPublicKey) throw new Error("Stored Stellar wallet keys do not match.");
  } else {
    const keypair = Keypair.random();
    secret = keypair.secret();
    publicKey = keypair.publicKey();
    await prisma.wallet.update({
      where: { userId },
      data: { stellarPublicKey: publicKey, encryptedSecret: encryptStellarSecret(secret, config.encryptionKey) },
    });
  }

  await ensureTestnetAccountFunded(publicKey);
  await ensureTandUsdTrustline(secret, config.issuerPublicKey);
  return publicKey;
}
