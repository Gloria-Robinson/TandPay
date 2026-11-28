import Fastify from "fastify";
import { createHash, randomBytes } from "node:crypto";
import { env } from "./config/env.js";
import { readDashboardData } from "./modules/dashboard/dashboard-data.js";
import { normalizeTanzaniaPhone, signup } from "./modules/dashboard/signup.js";
import { prisma } from "./modules/dashboard/prisma.js";
import { WhatsAppClient } from "./modules/whatsapp/client.js";
import { verifyMetaChallenge, verifyMetaWebhookSignature } from "./modules/whatsapp/signature.js";
import { processTemboCollectionCallback, verifyTemboCallbackToken } from "./modules/tembo/process-webhook.js";
import { TemboClient, temboConfigReady, withTemboCallbackToken } from "./modules/tembo/client.js";
import { processSnippeWebhook } from "./modules/snippe/process-webhook.js";
import { SnippeClient, SnippeError } from "./modules/snippe/client.js";
import { parseWhatsAppDepositCommand, formatTzs } from "./modules/whatsapp/payment-command.js";
import { randomUUID } from "node:crypto";
import {
  getTandUsdBalance,
  getTreasuryPublicKey,
  stellarDecimalToMicro,
} from "./modules/stellar/tandusd.js";
import { ensureCustomerTestnetWallet } from "./modules/stellar/customer-wallet.js";
import { settleTandUsdDeposit } from "./modules/settlement/stellar-engine.js";
import { registerAdminSettlementRoutes } from "./routes/admin-settlements.js";
import { quoteTzsToUsd } from "./modules/rates/rates.js";
import { hashPassword, verifyPassword } from "./modules/auth/password.js";
import { z } from "zod";
import { landingHtml } from "./pages/landing.js";
import { authLogo, authStyles } from "./pages/auth-styles.js";
import { adminDashboardStyles, adminLoginStyles, tandpayAdminMark } from "./pages/admin-styles.js";

const loggerOptions = {
  level: env.LOG_LEVEL,
  redact: ["req.headers.authorization", "req.headers.cookie"],
  serializers: {
    req(request: { method?: string; url?: string; headers?: { host?: string }; remoteAddress?: string }) {
      return {
        method: request.method,
        path: request.url?.split("?", 1)[0],
        host: request.headers?.host,
        remoteAddress: request.remoteAddress,
      };
    },
  },
  ...(env.NODE_ENV === "development" ? {
    transport: {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:HH:MM:ss.l",
        ignore: "pid,hostname",
      },
    },
  } : {}),
};

export const app = Fastify({ logger: loggerOptions });

declare module "fastify" {
  interface FastifyRequest { rawBody: string | null }
}

app.decorateRequest("rawBody", null);
app.addContentTypeParser("application/json", { parseAs: "string" }, (request, body, done) => {
  const raw = typeof body === "string" ? body : body.toString("utf8");
  request.rawBody = raw;
  try { done(null, JSON.parse(raw)); }
  catch (error) { done(error instanceof Error ? error : new Error("Invalid JSON body")); }
});

app.get("/health", async () => ({ status: "ok", service: "tandpay" }));

const SESSION_DAYS = 30;
const loginFailures = new Map<string, { count: number; resetAt: number }>();
type SessionUser = { id: string; accountNumber: string | null; displayName: string; passwordHash: string | null };
type SessionRecord = { id: string; userId: string; expiresAt: Date; user: SessionUser };
const sessionStore = (prisma as unknown as { accountSession: {
  findUnique(args: { where: { tokenHash: string }; include: { user: true } }): Promise<SessionRecord | null>;
  delete(args: { where: { id: string } }): Promise<unknown>;
  create(args: { data: { userId: string; tokenHash: string; expiresAt: Date } }): Promise<unknown>;
} }).accountSession;
const adminSessionStore = (prisma as unknown as { adminSession: {
  findUnique(args: { where: { tokenHash: string } }): Promise<{ id: string; expiresAt: Date } | null>;
  delete(args: { where: { id: string } }): Promise<unknown>;
  create(args: { data: { tokenHash: string; expiresAt: Date } }): Promise<unknown>;
} }).adminSession;
async function getAccountSession(request: { headers: { cookie?: string } }) {
  const token = request.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith("tandpay_session="))?.slice("tandpay_session=".length);
  if (!token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const session = await sessionStore.findUnique({ where: { tokenHash }, include: { user: true } });
  if (!session) return null;
  if (session.expiresAt <= new Date()) {
    await sessionStore.delete({ where: { id: session.id } });
    return null;
  }
  return session;
}

async function startAccountSession(userId: string, reply: { header(name: string, value: string): unknown }) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await sessionStore.create({ data: { userId, tokenHash, expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000) } });
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  reply.header("set-cookie", `tandpay_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${secure}`);
}

function clearAccountSession(reply: { header(name: string, value: string): unknown }) {
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  reply.header("set-cookie", `tandpay_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

async function getAdminSession(request: { headers: { cookie?: string } }) {
  const token = request.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith("tandpay_admin="))?.slice("tandpay_admin=".length);
  if (!token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const session = await adminSessionStore.findUnique({ where: { tokenHash } });
  if (!session) return null;
  if (session.expiresAt <= new Date()) {
    await adminSessionStore.delete({ where: { id: session.id } });
    return null;
  }
  return session;
}

async function startAdminSession(reply: { header(name: string, value: string): unknown }) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await adminSessionStore.create({ data: { tokenHash, expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000) } });
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  reply.header("set-cookie", `tandpay_admin=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure}`);
}

function sameOrigin(request: { headers: { origin?: string; host?: string } }): boolean {
  if (!request.headers.origin) return true;
  try { return new URL(request.headers.origin).host === request.headers.host; }
  catch { return false; }
}

type TreasuryBackingStatus = {
  publicKey: string | null;
  tandUsdBalance: string | null;
  availableTandUsdMicro: string | null;
  coverageStatus: "BACKED" | "SHORTFALL" | "UNAVAILABLE";
  error: string | null;
};
let stellarBalanceCache: { publicKey: string; tandUsdBalance: string; expiresAt: number } | null = null;

function stellarSettlementConfigReady(): boolean {
  return Boolean(env.STELLAR_TREASURY_SECRET && env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY && env.STELLAR_WALLET_ENCRYPTION_KEY);
}

registerAdminSettlementRoutes(app, {
  prisma,
  isAdminAuthenticated: async (request) => Boolean(await getAdminSession(request)),
  isSameOrigin: sameOrigin,
  settlementConfig: () => stellarSettlementConfigReady() ? {
    treasurySecret: env.STELLAR_TREASURY_SECRET!,
    issuerPublicKey: env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY!,
    encryptionKey: env.STELLAR_WALLET_ENCRYPTION_KEY!,
  } : null,
});

async function readTreasuryBackingStatus(liabilitiesMicro: bigint): Promise<TreasuryBackingStatus> {
  const secret = env.STELLAR_TREASURY_SECRET;
  if (!secret) return {
    publicKey: null, tandUsdBalance: null, availableTandUsdMicro: null,
    coverageStatus: "UNAVAILABLE", error: "Treasury secret is not configured.",
  };

  let publicKey: string | null = null;
  try {
    if (!env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY) throw new Error("TANDUSD issuer is not configured.");
    publicKey = getTreasuryPublicKey(secret);
    const now = Date.now();
    if (!stellarBalanceCache || stellarBalanceCache.publicKey !== publicKey || stellarBalanceCache.expiresAt <= now) {
      stellarBalanceCache = { publicKey, tandUsdBalance: await getTandUsdBalance(publicKey, env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY), expiresAt: now + 30_000 };
    }
    const availableTandUsdMicro = stellarDecimalToMicro(stellarBalanceCache.tandUsdBalance) - liabilitiesMicro;
    return {
      publicKey, tandUsdBalance: stellarBalanceCache.tandUsdBalance,
      availableTandUsdMicro: availableTandUsdMicro.toString(),
      coverageStatus: availableTandUsdMicro >= 0n ? "BACKED" : "SHORTFALL", error: null,
    };
  } catch (error) {
    app.log.warn({ err: error }, "Could not read treasury testnet balance");
    return {
      publicKey, tandUsdBalance: null, availableTandUsdMicro: null,
      coverageStatus: "UNAVAILABLE", error: "Treasury account is unavailable on Stellar testnet.",
    };
  }
}

app.post("/webhooks/tembo/collection", async (request, reply) => {
  if (!env.TEMBO_WEBHOOK_TOKEN || !env.TEMBO_COLLECTION_CHANNEL) {
    return reply.code(503).send({ error: "Tembo collection callback is not configured." });
  }
  const token = (request.query as { token?: unknown } | undefined)?.token;
  if (!verifyTemboCallbackToken(token, env.TEMBO_WEBHOOK_TOKEN)) return reply.code(401).send({ error: "Invalid callback token." });
  try {
    if (typeof request.rawBody !== "string") throw new Error("Missing raw request body");
    const result = await processTemboCollectionCallback(prisma, {
      rawBody: request.rawBody, expectedChannel: env.TEMBO_COLLECTION_CHANNEL,
      settleDeposit: async (id) => {
        if (!stellarSettlementConfigReady()) throw new Error("TANDUSD settlement is not configured.");
        await settleTandUsdDeposit(prisma, id, {
          treasurySecret: env.STELLAR_TREASURY_SECRET!,
          issuerPublicKey: env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY!,
          encryptionKey: env.STELLAR_WALLET_ENCRYPTION_KEY!,
        });
      },
    });
    if (!result.duplicate) app.log.info({ status: result.event.status, outcome: result.outcome }, "Processed Tembo collection callback");
    if (!result.duplicate && result.outcome === "settled" && result.event.status === "PAYMENT_ACCEPTED" &&
        env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_GRAPH_API_VERSION) {
      try {
        const settled = await prisma.transaction.findUnique({
          where: { providerReference: result.event.reference },
          include: { user: { select: { whatsappPhoneE164: true, whatsappVerifiedAt: true } } },
        });
        if (settled?.status === "COMPLETED" && settled.user.whatsappPhoneE164 && settled.user.whatsappVerifiedAt) {
          const dollars = settled.usdMicro / 1_000_000n;
          const cents = (settled.usdMicro % 1_000_000n) / 10_000n;
          const messaging = new WhatsAppClient({ accessToken: env.WHATSAPP_ACCESS_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, graphApiVersion: env.WHATSAPP_GRAPH_API_VERSION });
          const amount = `${dollars}.${cents.toString().padStart(2, "0")}`;
          if (env.WHATSAPP_DEPOSIT_TEMPLATE_NAME && env.WHATSAPP_DEPOSIT_TEMPLATE_LANGUAGE) {
            await messaging.sendTemplate(settled.user.whatsappPhoneE164, env.WHATSAPP_DEPOSIT_TEMPLATE_NAME, env.WHATSAPP_DEPOSIT_TEMPLATE_LANGUAGE, [amount]);
          } else {
            await messaging.sendText(settled.user.whatsappPhoneE164, `Deposit complete: $${amount} USD is now shown in your TandPay wallet. It was settled as ${amount} demo TANDUSD on Stellar testnet and has no real monetary value.`);
          }
        }
      } catch (error) {
        app.log.warn({ err: error }, "Could not send deposit completion message");
      }
    }
    return reply.code(200).send({ received: true, duplicate: result.duplicate, outcome: result.outcome });
  } catch (error) {
    const invalid = error instanceof Error && (error.name === "ZodError" || /callback|Tembo/i.test(error.message));
    app.log[invalid ? "warn" : "error"]({ err: error }, invalid ? "Rejected Tembo callback" : "Tembo callback processing failed; retry is safe");
    return reply.code(invalid ? 400 : 503).send({ error: invalid ? "Invalid Tembo callback." : "Callback processing failed; please retry." });
  }
});

app.post("/webhooks/snippe", async (request, reply) => {
  if (!env.SNIPPE_WEBHOOK_SECRET) return reply.code(503).send({ error: "Snippe callback is not configured." });
  try {
    if (typeof request.rawBody !== "string") throw new Error("Missing raw request body");
    const timestamp = request.headers["x-webhook-timestamp"];
    const signature = request.headers["x-webhook-signature"];
    request.log.info({
      event: "snippe.webhook.received",
      bodyBytes: Buffer.byteLength(request.rawBody),
      hasTimestamp: Boolean(timestamp),
      hasSignature: Boolean(signature),
    }, "Snippe webhook received");
    const result = await processSnippeWebhook(prisma, {
      rawBody: request.rawBody,
      timestamp: Array.isArray(timestamp) ? timestamp[0] : timestamp,
      signature: Array.isArray(signature) ? signature[0] : signature,
      secret: env.SNIPPE_WEBHOOK_SECRET,
      demoFeeTzs: env.DEMO_FEE_TZS,
      settleDeposit: async (id) => {
        if (!stellarSettlementConfigReady()) throw new Error("TANDUSD settlement is not configured.");
        request.log.info({ event: "stellar.settlement.started", transactionId: id }, "Stellar settlement started");
        await settleTandUsdDeposit(prisma, id, {
          treasurySecret: env.STELLAR_TREASURY_SECRET!,
          issuerPublicKey: env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY!,
          encryptionKey: env.STELLAR_WALLET_ENCRYPTION_KEY!,
        });
        request.log.info({ event: "stellar.settlement.completed", transactionId: id }, "Stellar settlement completed");
      },
    });
    request.log.info({
      event: "snippe.webhook.processed",
      webhookEventId: result.event.id,
      providerEvent: result.event.type,
      providerReference: result.event.data.reference,
      amountTzs: result.event.data.amount?.value,
      currency: result.event.data.amount?.currency,
      settlementGrossTzs: result.event.data.settlement?.gross?.value,
      settlementFeeTzs: result.event.data.settlement?.fees?.value,
      settlementNetTzs: result.event.data.settlement?.net?.value,
      outcome: result.outcome,
      duplicate: result.duplicate,
    }, "Snippe webhook processed");
    if (!result.duplicate && result.outcome === "settled" && result.event.type === "payment.completed" &&
        env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_GRAPH_API_VERSION) {
      try {
        const settled = await prisma.transaction.findFirst({
          where: { OR: [{ providerReference: result.event.data.reference }, { id: typeof result.event.data.metadata?.tandpayTransactionId === "string" ? result.event.data.metadata.tandpayTransactionId : "" }] },
          include: { user: { select: { whatsappPhoneE164: true, whatsappVerifiedAt: true } } },
        });
        if (settled?.status === "COMPLETED" && settled.user.whatsappPhoneE164 && settled.user.whatsappVerifiedAt) {
          const dollars = settled.usdMicro / 1_000_000n;
          const cents = (settled.usdMicro % 1_000_000n) / 10_000n;
          const messaging = new WhatsAppClient({ accessToken: env.WHATSAPP_ACCESS_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, graphApiVersion: env.WHATSAPP_GRAPH_API_VERSION });
          const amount = `${dollars}.${cents.toString().padStart(2, "0")}`;
          if (env.WHATSAPP_DEPOSIT_TEMPLATE_NAME && env.WHATSAPP_DEPOSIT_TEMPLATE_LANGUAGE) {
            await messaging.sendTemplate(settled.user.whatsappPhoneE164, env.WHATSAPP_DEPOSIT_TEMPLATE_NAME, env.WHATSAPP_DEPOSIT_TEMPLATE_LANGUAGE, [amount]);
          } else {
            await messaging.sendText(settled.user.whatsappPhoneE164, `Deposit complete: $${amount} USD is now shown in your TandPay wallet. It was settled as ${amount} demo TANDUSD on Stellar testnet and has no real monetary value.`);
          }
        }
      } catch (error) {
        request.log.warn({ event: "snippe.notification.failed", err: error }, "Could not send Snippe deposit completion message");
      }
    }
    return reply.code(200).send({ received: true, duplicate: result.duplicate, outcome: result.outcome });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const invalid = error instanceof SyntaxError || (error instanceof Error && error.name === "ZodError") || /webhook|signature|timestamp|callback/i.test(message);
    request.log[invalid ? "warn" : "error"]({
      event: invalid ? "snippe.webhook.rejected" : "snippe.webhook.failed",
      err: error,
    }, invalid ? "Rejected Snippe webhook" : "Snippe webhook processing failed; retry is safe");
    return reply.code(invalid ? 400 : 503).send({ error: invalid ? "Invalid Snippe webhook." : "Webhook processing failed; please retry." });
  }
});

app.get("/api/me", async (request, reply) => {
  const session = await getAccountSession(request);
  if (!session) return reply.code(401).send({ error: "Sign in to continue." });
  return { account: { id: session.user.id, accountNumber: session.user.accountNumber, displayName: session.user.displayName } };
});

app.get("/api/dashboard", async (request, reply) => {
  const session = await getAccountSession(request);
  if (!session) return reply.code(401).send({ error: "Sign in to continue." });
  try {
    const data = await readDashboardData(prisma, session.userId);
    if (!data) return reply.code(404).send({ error: "Your TandPay account was not found." });
    const walletTotals = await prisma.wallet.aggregate({ _sum: { usdMicroBalance: true } });
    const customerLiabilities = walletTotals._sum.usdMicroBalance ?? 0n;
    const treasuryBacking = await readTreasuryBackingStatus(customerLiabilities);
    return {
      ...data,
      pricing: {
        marketRateTzsPerUsd: env.DEMO_RATE_TZS_PER_USD.toString(),
        effectiveRateTzsPerUsd: (BigInt(env.DEMO_RATE_TZS_PER_USD) * 10_000n /
          (10_000n - BigInt(env.DEMO_SPREAD_BPS))).toString(),
        spreadBps: env.DEMO_SPREAD_BPS,
        fixedFeeTzs: env.DEMO_FEE_TZS.toString(),
      },
      treasuryBacking: {
        status: treasuryBacking.coverageStatus,
        tandUsdBalance: treasuryBacking.tandUsdBalance,
        availableTandUsdMicro: treasuryBacking.availableTandUsdMicro,
        error: treasuryBacking.error,
      },
    };
  } catch (error) {
    app.log.error({ err: error }, "Account dashboard query failed");
    return reply.code(503).send({ error: "Account data is temporarily unavailable." });
  }
});

const depositQuoteSchema = z.object({ amountTzs: z.coerce.number().int().min(500).max(2_000_000) });
const depositConfirmSchema = z.object({ quoteId: z.string().min(1).max(64) });

app.post("/api/deposits/quote", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "Request origin is not allowed." });
  const session = await getAccountSession(request);
  if (!session) return reply.code(401).send({ error: "Sign in to continue." });
  const parsed = depositQuoteSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Enter a deposit amount from TZS 500 to TZS 2,000,000." });

  try {
    const amountTzs = parsed.data.amountTzs;
    const feeTzs = env.DEMO_FEE_TZS;
    if (feeTzs >= amountTzs) return reply.code(400).send({ error: "The configured fee must be lower than the deposit amount." });
    const quote = quoteTzsToUsd({
      tzsAmount: BigInt(amountTzs), marketRateTzsPerUsd: BigInt(env.DEMO_RATE_TZS_PER_USD),
      spreadBps: env.DEMO_SPREAD_BPS, feeTzs: BigInt(feeTzs),
    });
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    const pending = await prisma.pendingAction.create({ data: {
      userId: session.userId,
      intentJson: JSON.stringify({ type: "DEPOSIT", amountTzs, rateTzsPerUsd: env.DEMO_RATE_TZS_PER_USD, spreadBps: env.DEMO_SPREAD_BPS, feeTzs, usdMicro: quote.usdMicro.toString() }),
      expiresAt,
    } });
    return {
      quoteId: pending.id, amountTzs: amountTzs.toString(), feeTzs: feeTzs.toString(),
      rateTzsPerUsd: env.DEMO_RATE_TZS_PER_USD.toString(), spreadBps: env.DEMO_SPREAD_BPS,
      usdMicro: quote.usdMicro.toString(), expiresAt: expiresAt.toISOString(),
      collectionProvider: "Snippe",
      canConfirm: env.SNIPPE_COLLECTIONS_ENABLED === "true" &&
        Boolean(env.SNIPPE_API_KEY && env.SNIPPE_WEBHOOK_SECRET && env.SNIPPE_WEBHOOK_URL) &&
        stellarSettlementConfigReady(),
    };
  } catch (error) {
    app.log.error({ err: error }, "Could not create deposit quote");
    return reply.code(503).send({ error: "Could not prepare a deposit quote right now." });
  }
});

app.post("/api/deposits/confirm", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "Request origin is not allowed." });
  const session = await getAccountSession(request);
  if (!session) return reply.code(401).send({ error: "Sign in to continue." });
  const parsed = depositConfirmSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Request a fresh deposit quote and try again." });
  if (env.SNIPPE_COLLECTIONS_ENABLED !== "true" || !env.SNIPPE_API_KEY || !env.SNIPPE_WEBHOOK_SECRET || !env.SNIPPE_WEBHOOK_URL) {
    return reply.code(503).send({ error: "Snippe collection is disabled or not configured. Confirm your Snippe environment, then set the API key, webhook secret, public HTTPS webhook URL, and enable collection in .env." });
  }
  if (!stellarSettlementConfigReady()) {
    return reply.code(503).send({ error: "Deposits are not enabled until the TANDUSD issuer, treasury, and customer-wallet encryption settings are configured." });
  }

  const pending = await prisma.pendingAction.findUnique({ where: { id: parsed.data.quoteId } });
  const now = new Date();
  if (!pending || pending.userId !== session.userId || pending.confirmedAt || pending.consumedAt || pending.expiresAt <= now) {
    return reply.code(409).send({ error: "This quote has expired or was already used. Request a new quote." });
  }
  let intent: { type?: string; amountTzs?: number; rateTzsPerUsd?: number; spreadBps?: number; feeTzs?: number; usdMicro?: string };
  try { intent = JSON.parse(pending.intentJson) as typeof intent; }
  catch { return reply.code(409).send({ error: "This quote is invalid. Request a new quote." }); }
  if (intent.type !== "DEPOSIT" || !Number.isSafeInteger(intent.amountTzs) || !intent.rateTzsPerUsd || !intent.usdMicro || !/^\d+$/.test(intent.usdMicro)) {
    return reply.code(409).send({ error: "This quote is invalid. Request a new quote." });
  }

  const claim = await prisma.pendingAction.updateMany({
    where: { id: pending.id, userId: session.userId, confirmedAt: null, consumedAt: null, expiresAt: { gt: now } },
    data: { confirmedAt: now, consumedAt: now },
  });
  if (claim.count !== 1) return reply.code(409).send({ error: "This quote has expired or was already used. Request a new quote." });

  const idempotencyKey = randomUUID().replaceAll("-", "").slice(0, 30);
  const providerReference = `TP-${idempotencyKey}`;
  const transaction = await prisma.transaction.create({ data: {
    userId: session.userId, kind: "DEPOSIT", status: "COLLECTION_PENDING", tzsAmount: BigInt(intent.amountTzs!),
    rateTzsPerUsd: BigInt(intent.rateTzsPerUsd), spreadBps: intent.spreadBps ?? env.DEMO_SPREAD_BPS,
    feeTzs: BigInt(intent.feeTzs ?? env.DEMO_FEE_TZS), tandpayFeeTzs: BigInt(intent.feeTzs ?? env.DEMO_FEE_TZS),
    usdMicro: BigInt(intent.usdMicro), idempotencyKey, providerReference,
  } });
  try {
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, displayName: true, phoneE164: true } });
    if (!user?.phoneE164) throw new Error("Your account needs a mobile number before it can request a collection.");
    const [firstName = "TandPay", ...lastNames] = user.displayName.trim().split(/\s+/);
    const snippe = new SnippeClient({ apiKey: env.SNIPPE_API_KEY!, baseUrl: env.SNIPPE_BASE_URL });
    request.log.info({
      event: "snippe.collection.requested",
      transactionId: transaction.id,
      amountTzs: intent.amountTzs,
      callbackHost: new URL(env.SNIPPE_WEBHOOK_URL!).host,
    }, "Requesting Snippe mobile-money collection");
    const collection = await snippe.createCollection({
      amountTzs: intent.amountTzs!, phoneNumber: user.phoneE164,
      firstName, lastName: lastNames.join(" ") || "Customer", email: `tandpay-${user.id}@example.test`,
      idempotencyKey, webhookUrl: env.SNIPPE_WEBHOOK_URL!, metadata: { tandpayTransactionId: transaction.id },
    });
    await prisma.transaction.updateMany({ where: { id: transaction.id, status: "COLLECTION_PENDING" }, data: {
      providerReference: collection.reference, providerStatus: collection.status, providerUpdatedAt: new Date(),
    } });
    request.log.info({
      event: "snippe.collection.accepted",
      transactionId: transaction.id,
      providerReference: collection.reference,
      providerStatus: collection.status,
      amountTzs: intent.amountTzs,
    }, "Snippe collection accepted");
    const maskedPhone = `••••••${user.phoneE164.slice(-3)}`;
    return reply.code(201).send({
      transactionId: transaction.id, reference: collection.reference, status: "COLLECTION_PENDING", provider: "Snippe",
      network: "Mobile money", phoneHint: maskedPhone,
      message: "Snippe accepted your payment request. Check your phone for the mobile-money prompt and approve it with your PIN. Your TandPay balance updates after Snippe verifies the payment and TANDUSD settles on Stellar testnet.",
    });
  } catch (error) {
    const snippeFailure = error instanceof SnippeError ? error : null;
    const storedProviderStatus = snippeFailure
      ? `collection_request_failed_http_${snippeFailure.status}${snippeFailure.providerCode ? `_${snippeFailure.providerCode}` : ""}`
      : "collection_request_failed";
    await prisma.transaction.updateMany({ where: { id: transaction.id, status: "COLLECTION_PENDING" }, data: { status: "FAILED", providerStatus: storedProviderStatus } });
    request.log.error({
      event: "snippe.collection.failed",
      err: error,
      transactionId: transaction.id,
      providerStatus: storedProviderStatus,
    }, "Snippe collection request failed from dashboard");
    const message = error instanceof Error && error.message.startsWith("Your account")
      ? error.message
      : snippeFailure
        ? `Snippe rejected the request (HTTP ${snippeFailure.status}${snippeFailure.providerCode ? ` · ${snippeFailure.providerCode}` : ""}). No balance was credited.`
        : "TandPay could not confirm that the Snippe request started. Check your phone and Snippe dashboard before trying again.";
    return reply.code(502).send({ error: message });
  }
});

app.post("/api/signup", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "Request origin is not allowed." });
  try {
    const body = request.body && typeof request.body === "object" ? request.body as Record<string, unknown> : {};
    if (typeof body.password !== "string" || body.password.length < 10 || body.password.length > 128) {
      return reply.code(400).send({ error: "Choose a password between 10 and 128 characters." });
    }
    const passwordHash = await hashPassword(body.password);
    const account = await signup(prisma, { ...body, passwordHash });
    let stellarWalletStatus: "READY" | "PENDING_CONFIGURATION" | "PROVISIONING_FAILED" = "PENDING_CONFIGURATION";
    if (env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY && env.STELLAR_WALLET_ENCRYPTION_KEY) {
      try {
        await ensureCustomerTestnetWallet(prisma, account.id, {
          issuerPublicKey: env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY,
          encryptionKey: env.STELLAR_WALLET_ENCRYPTION_KEY,
        });
        stellarWalletStatus = "READY";
      } catch (error) {
        stellarWalletStatus = "PROVISIONING_FAILED";
        app.log.warn({ err: error, userId: account.id }, "Customer Stellar testnet wallet provisioning needs retry");
      }
    }
    await startAccountSession(account.id, reply);
    return reply.code(201).send({ ...account, stellarWalletStatus });
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") {
      return reply.code(400).send({ error: "Check your name, Tanzania phone numbers, and password (10–128 characters)." });
    }
    if (error instanceof Error && error.message.startsWith("Enter a valid Tanzania")) {
      return reply.code(400).send({ error: error.message });
    }
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      return reply.code(409).send({ error: "An account already uses one of those phone numbers." });
    }
    app.log.error({ err: error }, "Account signup failed");
    return reply.code(503).send({ error: "Could not create your TandPay account. Check the server terminal for details; the database schema may need updating." });
  }
});

app.post<{ Body: { phone?: string; password?: string } }>("/api/login", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "Request origin is not allowed." });
  const attemptKey = request.ip;
  const attempt = loginFailures.get(attemptKey);
  if (attempt && attempt.resetAt > Date.now() && attempt.count >= 10) {
    return reply.code(429).send({ error: "Too many sign-in attempts. Wait 15 minutes and try again." });
  }
  try {
    const phone = normalizeTanzaniaPhone(request.body?.phone ?? "");
    const password = request.body?.password ?? "";
    if (typeof password !== "string" || password.length < 1 || password.length > 128) return reply.code(401).send({ error: "Phone number or password is incorrect." });
    const phoneHash = createHash("sha256").update(phone).digest("hex");
    const user = await prisma.user.findUnique({ where: { phoneHash } }) as (Awaited<ReturnType<typeof prisma.user.findUnique>> & { passwordHash: string | null }) | null;
    if (!user || !await verifyPassword(password, user.passwordHash)) {
      const current = loginFailures.get(attemptKey);
      if (!current || current.resetAt <= Date.now()) loginFailures.set(attemptKey, { count: 1, resetAt: Date.now() + 15 * 60_000 });
      else current.count += 1;
      return reply.code(401).send({ error: "Phone number or password is incorrect." });
    }
    loginFailures.delete(attemptKey);
    await startAccountSession(user.id, reply);
    return { account: { id: user.id, accountNumber: user.accountNumber, displayName: user.displayName } };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Enter a valid Tanzania")) return reply.code(400).send({ error: error.message });
    app.log.error({ err: error }, "Account sign-in failed");
    return reply.code(503).send({ error: "Could not sign in right now." });
  }
});

app.post("/api/logout", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "Request origin is not allowed." });
  const session = await getAccountSession(request);
  if (session) await sessionStore.delete({ where: { id: session.id } });
  clearAccountSession(reply);
  return { signedOut: true };
});

const adminLoginFailures = new Map<string, { count: number; resetAt: number }>();
app.post<{ Body: { username?: string; password?: string } }>("/api/admin/login", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "Request origin is not allowed." });
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD_HASH) return reply.code(503).send({ error: "Admin access has not been configured." });
  const attempt = adminLoginFailures.get(request.ip);
  if (attempt && attempt.resetAt > Date.now() && attempt.count >= 8) return reply.code(429).send({ error: "Too many admin sign-in attempts. Try again later." });
  const usernameMatches = typeof request.body?.username === "string" && request.body.username === env.ADMIN_USERNAME;
  const passwordMatches = await verifyPassword(request.body?.password ?? "", env.ADMIN_PASSWORD_HASH);
  if (!usernameMatches || !passwordMatches) {
    const current = adminLoginFailures.get(request.ip);
    if (!current || current.resetAt <= Date.now()) adminLoginFailures.set(request.ip, { count: 1, resetAt: Date.now() + 15 * 60_000 });
    else current.count += 1;
    return reply.code(401).send({ error: "Admin username or password is incorrect." });
  }
  adminLoginFailures.delete(request.ip);
  await startAdminSession(reply);
  return { signedIn: true };
});

app.post("/api/admin/logout", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "Request origin is not allowed." });
  const session = await getAdminSession(request);
  if (session) await adminSessionStore.delete({ where: { id: session.id } });
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  reply.header("set-cookie", `tandpay_admin=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
  return { signedOut: true };
});

app.get("/api/admin/overview", async (request, reply) => {
  if (!await getAdminSession(request)) return reply.code(401).send({ error: "Admin sign-in required." });
  try {
    const [userCount, transactionCount, pendingCount, failedCount, completedDeposits, completedRevenueTransactions, recentTransactions, reconciliationTransactions, recentUsers, webhookCount, pendingWebhookCount, recentWebhooks, riskFlags, walletTotals] = await Promise.all([
      prisma.user.count(),
      prisma.transaction.count(),
      prisma.transaction.count({ where: { status: { in: ["COLLECTION_PENDING", "PAID", "CONVERTED", "USDC_DEBITED", "PAYOUT_PENDING"] } } }),
      prisma.transaction.count({ where: { status: { in: ["FAILED", "FAILED_REFUNDED", "EXPIRED"] } } }),
      prisma.transaction.aggregate({ where: { kind: "DEPOSIT", status: "COMPLETED" }, _sum: { tzsAmount: true, usdMicro: true } }),
      prisma.transaction.findMany({ where: { kind: "DEPOSIT", status: "COMPLETED" }, select: {
        tzsAmount: true, usdMicro: true, rateTzsPerUsd: true, spreadBps: true, tandpayFeeTzs: true, providerFeeTzs: true,
      } }),
      prisma.transaction.findMany({ take: 15, orderBy: { createdAt: "desc" }, include: { user: { select: { displayName: true, accountNumber: true, phoneE164: true } } } }),
      prisma.transaction.findMany({ where: { kind: "DEPOSIT" }, take: 100, orderBy: { createdAt: "desc" }, include: {
        user: { select: { displayName: true, accountNumber: true } },
        ledgerEntries: { where: { currency: "TANDUSD_MICRO" }, select: { amount: true } },
      } }),
      prisma.user.findMany({ take: 15, orderBy: { createdAt: "desc" }, select: { accountNumber: true, displayName: true, phoneE164: true, phoneVerifiedAt: true, whatsappVerifiedAt: true, createdAt: true } }),
      prisma.webhookEvent.count(),
      prisma.webhookEvent.count({ where: { processedAt: null } }),
      prisma.webhookEvent.findMany({ take: 15, orderBy: { receivedAt: "desc" }, select: { provider: true, providerEventId: true, receivedAt: true, processedAt: true } }),
      prisma.riskFlag.findMany({ take: 15, orderBy: { createdAt: "desc" }, select: { transactionId: true, code: true, explanation: true, createdAt: true } }),
      prisma.wallet.aggregate({ _sum: { usdMicroBalance: true } }),
    ]);
    const liabilitiesMicro = walletTotals._sum.usdMicroBalance ?? 0n;
    const revenue = completedRevenueTransactions.reduce((totals, transaction) => {
      const afterTandPayFee = transaction.tzsAmount - transaction.tandpayFeeTzs;
      const creditedAtMarketRateTzs = transaction.usdMicro * transaction.rateTzsPerUsd / 1_000_000n;
      const spreadRevenueTzs = transaction.spreadBps > 0 ? (afterTandPayFee - creditedAtMarketRateTzs > 0n ? afterTandPayFee - creditedAtMarketRateTzs : 0n) : 0n;
      totals.tandpayFeesTzs += transaction.tandpayFeeTzs;
      totals.spreadRevenueTzs += spreadRevenueTzs;
      return totals;
    }, { tandpayFeesTzs: 0n, spreadRevenueTzs: 0n });
    const grossRevenueTzs = revenue.tandpayFeesTzs + revenue.spreadRevenueTzs;
    const treasury = await readTreasuryBackingStatus(liabilitiesMicro);
    return {
      metrics: {
        userCount, transactionCount, pendingCount, failedCount, webhookCount, pendingWebhookCount,
        completedTzs: (completedDeposits._sum.tzsAmount ?? 0n).toString(),
        completedUsdMicro: (completedDeposits._sum.usdMicro ?? 0n).toString(),
        tandpayFeesTzs: revenue.tandpayFeesTzs.toString(),
        spreadRevenueTzs: revenue.spreadRevenueTzs.toString(),
        grossRevenueTzs: grossRevenueTzs.toString(),
        providerFeesTzs: null,
        pricing: { marketRateTzsPerUsd: env.DEMO_RATE_TZS_PER_USD, spreadBps: env.DEMO_SPREAD_BPS, fixedFeeTzs: env.DEMO_FEE_TZS },
        customerLiabilitiesMicro: liabilitiesMicro.toString(),
      },
      treasury,
      transactions: recentTransactions.map((tx) => ({
        id: tx.id, accountNumber: tx.user.accountNumber, customer: tx.user.displayName, phone: tx.user.phoneE164,
        kind: tx.kind, status: tx.status, tzsAmount: tx.tzsAmount.toString(), usdMicro: tx.usdMicro.toString(),
        feeTzs: tx.feeTzs.toString(), createdAt: tx.createdAt.toISOString(), providerReference: tx.providerReference,
        chainTxHash: tx.chainTxHash,
      })),
      reconciliation: reconciliationTransactions.map((tx) => {
        let expectedUsdMicro: bigint | null = null;
        let effectiveRateTzsPerUsd: bigint | null = null;
        try {
          const quote = quoteTzsToUsd({ tzsAmount: tx.tzsAmount, marketRateTzsPerUsd: tx.rateTzsPerUsd, spreadBps: tx.spreadBps, feeTzs: tx.tandpayFeeTzs });
          expectedUsdMicro = quote.usdMicro;
          effectiveRateTzsPerUsd = quote.effectiveRateTzsPerUsd;
        } catch { /* Invalid stored quote data is reported as a reconciliation mismatch below. */ }
        const ledgerAmount = tx.ledgerEntries.length === 1 ? tx.ledgerEntries[0]!.amount : null;
        const ledgerMatches = ledgerAmount !== null && ledgerAmount === tx.usdMicro;
        const quoteMatches = expectedUsdMicro !== null && expectedUsdMicro === tx.usdMicro;
        const providerMatches = ["completed", "payment_accepted"].includes(tx.providerStatus?.toLowerCase() ?? "");
        const stellarMatches = Boolean(tx.chainTxHash && tx.stellarConfirmedAt);
        const terminalFailure = ["FAILED", "FAILED_REFUNDED", "EXPIRED"].includes(tx.status);
        const reconciliationStatus = tx.status === "COMPLETED"
          ? providerMatches && quoteMatches && ledgerMatches && stellarMatches ? "RECONCILED" : "MISMATCH"
          : terminalFailure ? "NOT_SETTLED" : "PENDING";
        const issues = [
          ...(tx.status === "COMPLETED" && !providerMatches ? ["Provider completion status is missing or unexpected"] : []),
          ...(tx.status === "COMPLETED" && !quoteMatches ? ["Credited USD does not match the saved rate and fee"] : []),
          ...(tx.status === "COMPLETED" && !ledgerMatches ? ["USD ledger entry is missing or differs from the transaction"] : []),
          ...(tx.status === "COMPLETED" && !stellarMatches ? ["Confirmed TANDUSD transaction hash or confirmation time is missing"] : []),
        ];
        return {
          id: tx.id, customer: tx.user.displayName, accountNumber: tx.user.accountNumber,
          status: tx.status, reconciliationStatus, issues,
          tzsAmount: tx.tzsAmount.toString(), feeTzs: tx.feeTzs.toString(),
          marketRateTzsPerUsd: tx.rateTzsPerUsd.toString(), spreadBps: tx.spreadBps,
          effectiveRateTzsPerUsd: effectiveRateTzsPerUsd?.toString() ?? null,
          expectedUsdMicro: expectedUsdMicro?.toString() ?? null, creditedUsdMicro: tx.usdMicro.toString(),
          ledgerUsdMicro: ledgerAmount?.toString() ?? null, providerStatus: tx.providerStatus,
          providerReference: tx.providerReference, createdAt: tx.createdAt.toISOString(),
          chainTxHash: tx.chainTxHash, stellarConfirmedAt: tx.stellarConfirmedAt?.toISOString() ?? null,
        };
      }),
      users: recentUsers.map((user) => ({
        accountNumber: user.accountNumber, displayName: user.displayName, phone: user.phoneE164,
        phoneVerified: Boolean(user.phoneVerifiedAt), whatsappVerified: Boolean(user.whatsappVerifiedAt),
        createdAt: user.createdAt.toISOString(),
      })),
      webhooks: recentWebhooks.map((event) => ({ ...event, receivedAt: event.receivedAt.toISOString(), processedAt: event.processedAt?.toISOString() ?? null })),
      riskFlags: riskFlags.map((flag) => ({ ...flag, createdAt: flag.createdAt.toISOString() })),
    };
  } catch (error) {
    app.log.error({ err: error }, "Admin overview query failed");
    return reply.code(503).send({ error: "Admin data is temporarily unavailable." });
  }
});

app.get<{ Querystring: { "hub.mode"?: string; "hub.verify_token"?: string; "hub.challenge"?: string } }>("/webhooks/whatsapp", async (request, reply) => {
  if (!env.WHATSAPP_VERIFY_TOKEN) return reply.code(503).send("WhatsApp webhook is not configured");
  const challenge = verifyMetaChallenge({
    mode: request.query["hub.mode"],
    verifyToken: request.query["hub.verify_token"],
    expectedToken: env.WHATSAPP_VERIFY_TOKEN,
    challenge: request.query["hub.challenge"],
  });
  if (!challenge) return reply.code(403).send("Forbidden");
  return reply.type("text/plain").send(challenge);
});

app.post("/webhooks/whatsapp", async (request, reply) => {
  if (!env.WHATSAPP_APP_SECRET) {
    return reply.code(503).send({ error: "WhatsApp webhook is not configured." });
  }
  const signatureHeader = request.headers["x-hub-signature-256"];
  const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
  if (typeof request.rawBody !== "string" || !verifyMetaWebhookSignature(request.rawBody, signature, env.WHATSAPP_APP_SECRET)) {
    return reply.code(401).send({ error: "Invalid webhook signature." });
  }
  const payload = request.body as {
    entry?: Array<{ changes?: Array<{ value?: {
      messages?: Array<{ id?: string; from?: string; type?: string; text?: { body?: string } }>;
      statuses?: Array<{ id?: string; status?: string }>;
    } }> }>;
  };
  const changes = payload.entry?.flatMap((entry) => entry.changes ?? []) ?? [];
  const messages = changes.flatMap((change) => change.value?.messages ?? []);
  const statusCount = changes.reduce((count, change) => count + (change.value?.statuses?.length ?? 0), 0);
  if (messages.length === 0) {
    if (statusCount > 0) app.log.debug({ statusCount }, "Acknowledged WhatsApp delivery/read status updates");
    return reply.code(200).send({ received: true, messages: 0, statuses: statusCount });
  }
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_GRAPH_API_VERSION) {
    return reply.code(503).send({ error: "WhatsApp message sending is not configured." });
  }
  const messaging = new WhatsAppClient({ accessToken: env.WHATSAPP_ACCESS_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, graphApiVersion: env.WHATSAPP_GRAPH_API_VERSION });
  for (const message of messages) {
    if (!message.id || !message.from) continue;
    try {
      let webhookEvent: { id: string; processedAt: Date | null; payloadJson: string | null } | null = null;
      try {
        webhookEvent = await prisma.webhookEvent.create({ data: {
          provider: "whatsapp", providerEventId: message.id,
          payloadJson: JSON.stringify({ from: message.from, type: message.type ?? "text", textBody: message.text?.body ?? null }),
        } });
      } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
          webhookEvent = await prisma.webhookEvent.findUnique({
            where: { provider_providerEventId: { provider: "whatsapp", providerEventId: message.id } },
            select: { id: true, processedAt: true, payloadJson: true },
          });
          if (webhookEvent?.processedAt) continue;
          // Older app versions recorded message IDs before processing but did not store a payload.
          if (webhookEvent && !webhookEvent.payloadJson) {
            await prisma.webhookEvent.update({ where: { id: webhookEvent.id }, data: { processedAt: new Date() } });
            continue;
          }
        } else throw error;
      }
      if (!webhookEvent) throw new Error("Could not persist WhatsApp message for processing");
      const messageText = message.type === "text" ? message.text?.body : undefined;
      const normalizedPhone = `+${message.from!.replace(/^\+/, "")}`;
      const phoneHash = createHash("sha256").update(normalizedPhone).digest("hex");
      const user = await prisma.user.findUnique({
        where: { whatsappPhoneHash: phoneHash },
        select: { id: true, displayName: true, phoneE164: true, whatsappVerifiedAt: true, wallet: { select: { usdMicroBalance: true } } },
      });
      let responseText = "I couldn’t match this WhatsApp number to a TandPay account. Sign up on TandPay first.";
      if (user) {
        if (!user.whatsappVerifiedAt) {
          await prisma.user.update({ where: { id: user.id }, data: { whatsappVerifiedAt: new Date() } });
          user.whatsappVerifiedAt = new Date();
        }
        const command = messageText?.trim().toUpperCase() ?? "";
        if (!messageText) {
          responseText = "I can currently read text messages. Send HELP or BALANCE, or use Add money in the TandPay dashboard.";
        } else if (["HELP", "MAMBO", "START"].includes(command)) {
          responseText = `Hi ${user.displayName}! Try BALANCE to view your TandPay USD balance. For deposits, use Add money in the TandPay dashboard while WhatsApp collections are paused.`;
        } else if (["BALANCE", "SALIO"].includes(command)) {
          const micro = user.wallet?.usdMicroBalance ?? 0n;
          const cents = micro / 10_000n;
          responseText = `Your TandPay balance is $${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")} USD. It is settled as demo TANDUSD on Stellar testnet and has no real monetary value.`;
        } else if (["YES", "Y", "NDIO", "NDIYO"].includes(command) && !env.WHATSAPP_DEPOSITS_ENABLED) {
          responseText = "WhatsApp deposits are paused while TandPay tests Snippe. Use Add money in the dashboard; no payment was requested by this message.";
        } else if (/^(YES|Y|NDIO|NDIYO|NO|N|HAPANA)$/i.test(command)) {
          const pending = await prisma.pendingAction.findFirst({
            where: { userId: user.id, confirmedAt: null, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: "desc" },
          });
          if (!pending) responseText = "There is no active payment request to confirm. Send DEPOSIT 10000 to start a new one.";
          else if (["NO", "N", "HAPANA"].includes(command)) {
            await prisma.pendingAction.update({ where: { id: pending.id }, data: { confirmedAt: new Date() } });
            responseText = "Payment request cancelled.";
          } else {
            const intent = JSON.parse(pending.intentJson) as { type?: string; amountTzs?: number; rateTzsPerUsd?: number; spreadBps?: number; feeTzs?: number; usdMicro?: string };
            if (intent.type !== "DEPOSIT" || !Number.isSafeInteger(intent.amountTzs)) {
              responseText = "I could not verify that request. Start a new one with DEPOSIT 10000.";
            } else if (!user.whatsappVerifiedAt || !user.phoneE164) {
              responseText = "This account has no verified WhatsApp ownership, so I cannot start a collection. Account verification will be needed first.";
            } else if (!temboConfigReady({ enabled: env.TEMBO_COLLECTIONS_ENABLED === "true", accountId: env.TEMBO_ACCOUNT_ID, secretKey: env.TEMBO_SECRET_KEY, baseUrl: env.TEMBO_BASE_URL,
              channel: env.TEMBO_COLLECTION_CHANNEL, callbackUrl: env.TEMBO_COLLECTION_CALLBACK_URL, webhookToken: env.TEMBO_WEBHOOK_TOKEN }) || !stellarSettlementConfigReady()) {
              responseText = "Deposit collection is not ready: TandPay needs Tembo credentials, an HTTPS callback setup, and complete TANDUSD testnet configuration. No payment was requested.";
            } else if (!intent.rateTzsPerUsd || !intent.usdMicro) {
              responseText = "This quote is outdated. Send DEPOSIT with the amount again to get a fresh quote.";
            } else {
              const available = await getTandUsdBalance(getTreasuryPublicKey(env.STELLAR_TREASURY_SECRET!), env.STELLAR_TANDUSD_ISSUER_PUBLIC_KEY!);
              const [whole, fraction = ""] = available.split(".");
              const availableMicro = BigInt(whole || "0") * 1_000_000n + BigInt(fraction.padEnd(6, "0").slice(0, 6));
              if (availableMicro < BigInt(intent.usdMicro)) {
                responseText = "The TandPay testnet treasury does not have enough TANDUSD for that quote yet. No payment was requested.";
                await messaging.sendText(message.from!, responseText);
                await prisma.webhookEvent.update({ where: { id: webhookEvent.id }, data: { processedAt: new Date() } });
                continue;
              }
              const confirmedAt = new Date();
              const claim = await prisma.pendingAction.updateMany({
                where: { id: pending.id, userId: user.id, confirmedAt: null, expiresAt: { gt: confirmedAt } },
                data: { confirmedAt },
              });
              if (claim.count !== 1) {
                responseText = "That request has expired or was already handled. Send DEPOSIT 10000 to start a new request.";
                await messaging.sendText(message.from!, responseText);
                await prisma.webhookEvent.update({ where: { id: webhookEvent.id }, data: { processedAt: new Date() } });
                continue;
              }
              const amountTzs = intent.amountTzs!;
              const idem = randomUUID();
              const providerReference = `TP-${idem}`;
              const transaction = await prisma.transaction.create({ data: {
                userId: user.id, kind: "DEPOSIT", status: "COLLECTION_PENDING", tzsAmount: BigInt(amountTzs),
                rateTzsPerUsd: BigInt(intent.rateTzsPerUsd!), spreadBps: intent.spreadBps ?? env.DEMO_SPREAD_BPS,
                feeTzs: BigInt(intent.feeTzs ?? env.DEMO_FEE_TZS), tandpayFeeTzs: BigInt(intent.feeTzs ?? env.DEMO_FEE_TZS),
                usdMicro: BigInt(intent.usdMicro!), idempotencyKey: idem, providerReference,
              } });
              try {
                const callbackUrl = withTemboCallbackToken(env.TEMBO_COLLECTION_CALLBACK_URL!, env.TEMBO_WEBHOOK_TOKEN!);
                const tembo = new TemboClient({ accountId: env.TEMBO_ACCOUNT_ID!, secretKey: env.TEMBO_SECRET_KEY!, baseUrl: env.TEMBO_BASE_URL!,
                  channel: env.TEMBO_COLLECTION_CHANNEL!, callbackUrl });
                const collection = await tembo.createCollection({
                  amount: amountTzs, msisdn: user.phoneE164.replace(/^\+/, ""), idempotencyKey: idem,
                  reference: providerReference, narration: `TandPay deposit ${transaction.id}`,
                });
                await prisma.transaction.updateMany({ where: { id: transaction.id, status: "COLLECTION_PENDING" }, data: {
                  providerTransactionId: collection.id, providerStatus: collection.status,
                  providerUpdatedAt: collection.updatedAt ? new Date(collection.updatedAt) : new Date(),
                } });
                responseText = `Tembo has started your TZS ${formatTzs(amountTzs)} collection request (reference ${collection.reference}). Follow the mobile-money prompt. TANDUSD is sent only after Tembo and Stellar testnet both confirm.`;
              } catch (error) {
                await prisma.transaction.updateMany({ where: { id: transaction.id, status: "COLLECTION_PENDING" }, data: { status: "FAILED", providerStatus: "collection_request_failed" } });
                app.log.error({ err: error }, "Tembo collection request failed");
                responseText = "I could not start the collection. No TandPay wallet balance was changed. Please try again later.";
              }
            }
          }
        } else {
          const intent = parseWhatsAppDepositCommand(messageText);
          if (!intent) {
            responseText = "Try BALANCE or HELP. Use Add money in the TandPay dashboard to request a deposit.";
          } else if (!env.WHATSAPP_DEPOSITS_ENABLED) {
            responseText = "WhatsApp deposit requests are paused while TandPay tests Snippe. Use Add money in the dashboard; no payment was requested.";
          } else if (!user.whatsappVerifiedAt) {
            responseText = "This WhatsApp number is not verified on the account yet. We cannot start a collection until ownership is verified.";
          } else {
            const quote = quoteTzsToUsd({
              tzsAmount: BigInt(intent.amountTzs), marketRateTzsPerUsd: BigInt(env.DEMO_RATE_TZS_PER_USD),
              spreadBps: env.DEMO_SPREAD_BPS, feeTzs: BigInt(env.DEMO_FEE_TZS),
            });
            const quotedIntent = { ...intent, rateTzsPerUsd: env.DEMO_RATE_TZS_PER_USD, spreadBps: env.DEMO_SPREAD_BPS, feeTzs: env.DEMO_FEE_TZS, usdMicro: quote.usdMicro.toString() };
            const pending = await prisma.pendingAction.create({ data: {
              userId: user.id, intentJson: JSON.stringify(quotedIntent), expiresAt: new Date(Date.now() + 5 * 60_000),
            } });
            const quoteDollars = quote.usdMicro / 1_000_000n;
            const quoteCents = (quote.usdMicro % 1_000_000n) / 10_000n;
            responseText = `Review your TandPay deposit:\nTZS ${formatTzs(intent.amountTzs)}\nAgreed rate: 1 USD = ${formatTzs(env.DEMO_RATE_TZS_PER_USD)} TZS${env.DEMO_SPREAD_BPS ? ` (plus ${env.DEMO_SPREAD_BPS} bps spread)` : ""}\nEstimated fee: TZS ${formatTzs(env.DEMO_FEE_TZS)}\nEstimated demo credit: ${quoteDollars}.${quoteCents.toString().padStart(2, "0")} TANDUSD. Final credit follows Tembo collection and Stellar testnet confirmation. TANDUSD has no real monetary value.\nReply YES to request mobile-money collection or NO to cancel. This quote expires in 5 minutes. No payment is requested until YES.`;
          }
        }
      }
      await messaging.sendText(message.from, responseText);
      await prisma.webhookEvent.update({ where: { id: webhookEvent.id }, data: { processedAt: new Date() } });
    } catch (error) {
      app.log.error({ err: error, messageId: message.id }, "WhatsApp message processing failed; Meta may retry");
      return reply.code(503).send({ error: "Message processing failed; please retry." });
    }
  }
  if (statusCount > 0) app.log.debug({ statusCount }, "Acknowledged WhatsApp delivery/read status updates");
  return reply.code(200).send({ received: true, messages: messages.length, statuses: statusCount });
});

app.get("/", async (_request, reply) => {
  return reply.type("text/html; charset=utf-8").send(landingHtml);
});

app.get("/signup", async (_request, reply) => {
  if (await getAccountSession(_request)) return reply.redirect("/dashboard");
  return reply.type("text/html; charset=utf-8").send(signupHtml);
});

app.get("/login", async (_request, reply) => {
  if (await getAccountSession(_request)) return reply.redirect("/dashboard");
  return reply.type("text/html; charset=utf-8").send(loginHtml);
});

app.get("/admin/login", async (request, reply) => {
  if (await getAdminSession(request)) return reply.redirect("/admin");
  return reply.type("text/html; charset=utf-8").send(styledAdminLoginHtml);
});

app.get("/admin", async (request, reply) => {
  if (!await getAdminSession(request)) return reply.redirect("/admin/login");
  return reply.type("text/html; charset=utf-8").send(adminDashboardHtml);
});

app.get("/dashboard", async (request, reply) => {
  if (!await getAccountSession(request)) return reply.redirect("/login");
  return reply.type("text/html; charset=utf-8").send(dashboardHtml);
});

const signupHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="#f5f5f5" />
  <title>Sign up · TandPay</title><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Crect width='256' height='256' fill='%230b0d0c'/%3E%3Cpath transform='translate(40 40) scale(.6875)' d='M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z' fill='%23b9b1e6'/%3E%3C/svg%3E">
  <style>
    :root{color-scheme:light;--ink:#172a25;--muted:#728078;--line:#e5ebe6;--green:#126b50;--soft:#e8f4ee;--canvas:#f6f7f4;--amber:#8a561d;--amberbg:#fff5e8}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;background:var(--canvas);color:var(--ink);font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;display:grid;grid-template-columns:1fr 1fr}.story{background:#103f32;color:white;padding:clamp(32px,7vw,100px);display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden}.story:after,.story:before{content:"";position:absolute;border:1px solid #ffffff17;border-radius:50%;width:500px;height:500px;right:-230px;bottom:-190px}.story:before{width:380px;height:380px;right:-170px;bottom:-130px}.brand{display:flex;gap:10px;align-items:center;font-size:21px;font-weight:750;letter-spacing:-.7px;position:relative;z-index:1}.brand-mark{width:34px;height:34px;border-radius:10px;background:#f1fff7;color:#126b50;display:grid;place-items:center;font-size:18px}.story-copy{max-width:490px;position:relative;z-index:1;margin:60px 0}.story-kicker{font-size:11px;color:#b8dfca;font-weight:700;letter-spacing:1.5px;text-transform:uppercase}.story h1{font-size:clamp(34px,4.5vw,58px);line-height:1.08;letter-spacing:-2px;margin:17px 0}.story-copy p{font-size:15px;line-height:1.75;color:#d1e3d8;max-width:410px}.benefits{display:grid;gap:14px;margin-top:34px}.benefit{display:flex;gap:11px;align-items:center;font-size:13px;color:#e1eee5}.check{width:23px;height:23px;border:1px solid #ffffff45;border-radius:50%;display:grid;place-items:center;color:#b8dfca;font-size:12px}.story-foot{font-size:11px;color:#b3ccbd;position:relative;z-index:1}.right{display:grid;place-items:center;padding:38px 22px}.form-wrap{width:min(100%,440px)}.form-wrap h2{font-size:26px;letter-spacing:-.8px;margin:0 0 6px}.sub{margin:0 0 25px;color:var(--muted);font-size:13px}.field{margin:0 0 15px}.field label{display:block;font-size:12px;font-weight:650;margin-bottom:6px}.field input{width:100%;height:45px;padding:0 12px;background:white;border:1px solid var(--line);border-radius:9px;font:inherit;color:var(--ink);outline:none}.field input:focus{border-color:#72a58c;box-shadow:0 0 0 3px #126b5014}.field small{display:block;color:var(--muted);font-size:10px;margin-top:5px}.submit{width:100%;height:46px;border:0;border-radius:9px;background:var(--green);color:white;font:inherit;font-weight:700;cursor:pointer;margin-top:5px}.submit:hover{background:#0f5c45}.submit:disabled{opacity:.65;cursor:wait}.notice{display:flex;gap:9px;padding:11px 12px;border-radius:9px;background:var(--amberbg);color:var(--amber);font-size:11px;line-height:1.5;margin:17px 0}.notice b{font-size:14px}.error{min-height:20px;color:#b44646;font-size:12px;margin:9px 0 0}.existing{margin-top:19px;text-align:center;color:var(--muted);font-size:12px}.existing a{color:var(--green);font-weight:650;text-decoration:none}.secure{display:flex;justify-content:center;gap:7px;align-items:center;margin-top:24px;color:#86928b;font-size:10px}
    @media(max-width:760px){body{grid-template-columns:1fr}.story{display:none}.right{padding:30px 20px;min-height:100vh}.form-wrap{max-width:460px}.form-wrap:before{content:"T  TandPay";display:block;color:var(--green);font-size:20px;font-weight:750;letter-spacing:-.6px;margin-bottom:40px}.form-wrap h2{font-size:25px}}
  </style>
  ${authStyles}
</head>
<body class="auth-page signup-page">
  <section class="story auth-visual" aria-label="About TandPay">
    <a href="/" aria-label="TandPay home">${authLogo}</a>
    <div class="story-copy auth-visual-copy">
      <div class="story-kicker auth-kicker">Tanzania-focused money management</div>
      <h1>Your shillings.<br/>In dollar view.</h1>
      <p>Start with TZS, review the rate and fees, then follow every step into a simple USD wallet balance.</p>
      <div class="auth-proof"><span>Transparent pricing</span><span>WhatsApp updates</span><span>Stellar testnet demo</span></div>
    </div>
    <div class="story-foot auth-visual-foot">Hackathon prototype · Testnet only · No real monetary value</div>
  </section>
  <main class="right auth-form-pane">
    <div class="form-wrap auth-form">
      <a class="auth-mobile-logo" href="/" aria-label="TandPay home">${authLogo}</a>
      <h2>Create your account</h2>
      <p class="sub">Enter your details to get your TandPay account number.</p>
      <form id="signupForm">
        <div class="field"><label for="displayName">Full name</label><input id="displayName" name="displayName" autocomplete="name" minlength="2" maxlength="60" required placeholder="e.g. Amina Hassan" /></div>
        <div class="field"><label for="phone">Mobile number</label><input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="+255 712 345 678" /><small>Use a Tanzania mobile number.</small></div>
        <div class="field"><label for="whatsappPhone">WhatsApp number</label><input id="whatsappPhone" name="whatsappPhone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="+255 712 345 678" /><small>Enter the number you want to chat with TandPay from. It can be the same number.</small></div>
        <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required /><small>Use at least 10 characters. TandPay stores a password hash, not your password.</small></div>
        <button class="submit" id="submitSignup" type="submit">Create TandPay account</button>
        <div class="error" id="signupError" role="alert" aria-live="polite"></div>
      </form>
      <div class="notice"><b>!</b><span>Phone ownership is not yet verified. Never reuse a password from another account.</span></div>
      <div class="existing">Already have a TandPay account? <a href="/login">Sign in</a></div>
      <div class="secure">◈ &nbsp;Your number is used for account setup and future verification.</div>
    </div>
  </main>
  <script>
    document.getElementById('signupForm').addEventListener('submit', async event => {
      event.preventDefault();
      const button = document.getElementById('submitSignup'); const error = document.getElementById('signupError');
      button.disabled = true; button.textContent = 'Creating your account…'; error.textContent = '';
      try {
        const response = await fetch('/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
          displayName: document.getElementById('displayName').value,
          phone: document.getElementById('phone').value,
          whatsappPhone: document.getElementById('whatsappPhone').value,
          password: document.getElementById('password').value,
        }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not create your account. Please try again.');
        sessionStorage.setItem('tandpayWelcome', JSON.stringify({ accountNumber: result.accountNumber, displayName: result.displayName }));
        window.location.assign('/dashboard');
      } catch (err) {
        error.textContent = err.message;
        button.disabled = false; button.textContent = 'Create TandPay account';
      }
    });
  </script>
</body>
</html>`;

const loginHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f5f5"><title>Sign in · TandPay</title><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Crect width='256' height='256' fill='%230b0d0c'/%3E%3Cpath transform='translate(40 40) scale(.6875)' d='M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z' fill='%23b9b1e6'/%3E%3C/svg%3E">
<style>:root{--ink:#172a25;--muted:#728078;--line:#e5ebe6;--green:#126b50;--canvas:#f6f7f4}*{box-sizing:border-box}</style>${authStyles}</head>
<body class="auth-page login-layout"><section class="auth-visual" aria-label="About TandPay"><a href="/" aria-label="TandPay home">${authLogo}</a><div class="auth-visual-copy"><div class="auth-kicker">Your TandPay wallet</div><h1>Welcome<br>back.</h1><p>Return to your USD wallet view, recent activity and transparent TZS deposit quotes.</p><div class="auth-proof"><span>USD wallet view</span><span>Transparent rate</span><span>Testnet demo</span></div></div><div class="auth-visual-foot">TandPay · Tanzania</div></section><main class="card auth-form-pane"><div class="auth-form"><a class="auth-mobile-logo" href="/" aria-label="TandPay home">${authLogo}</a><h1>Sign in</h1><p class="sub">Access your TandPay wallet.</p><form id="loginForm"><div class="field"><label for="phone">Mobile number</label><input id="phone" type="tel" inputmode="tel" autocomplete="username" required placeholder="+255 712 345 678"></div><div class="field"><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required maxlength="128"></div><button class="submit" id="submitLogin">Sign in</button><div class="error" id="error" role="alert" aria-live="polite"></div></form><div class="foot">New to TandPay? <a href="/signup">Create an account</a>.</div></div></main>
<script>document.getElementById('loginForm').addEventListener('submit',async event=>{event.preventDefault();const button=document.getElementById('submitLogin'),error=document.getElementById('error');button.disabled=true;button.textContent='Signing in…';error.textContent='';try{const response=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({phone:document.getElementById('phone').value,password:document.getElementById('password').value})});const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not sign in.');window.location.assign('/dashboard')}catch(err){error.textContent=err.message;button.disabled=false;button.textContent='Sign in'}});</script></body></html>`;

const adminLoginHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TandPay Console | Sign in</title><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%234659c8'/%3E%3Ctext x='32' y='45' font-family='Arial,sans-serif' font-size='43' font-weight='700' text-anchor='middle' fill='white'%3ET%3C/text%3E%3C/svg%3E"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f2f4f8;color:#172033;font:14px/1.5 system-ui,sans-serif;padding:20px}.card{width:min(100%,410px);background:white;border:1px solid #e1e7e2;border-radius:15px;padding:30px}.brand{color:#4659c8;font-weight:750;font-size:20px;margin-bottom:28px}.badge{font-size:10px;color:#8a561d;background:#e8ecff;color:#4053bd;border-radius:20px;padding:5px 8px;margin-left:8px}h1{font-size:24px;margin:0}.sub{font-size:13px;color:#728078;margin:5px 0 22px}label{display:block;font-size:12px;font-weight:650;margin:15px 0 6px}input{width:100%;height:44px;padding:0 11px;border:1px solid #dce4dd;border-radius:8px;font:inherit;box-sizing:border-box}button{width:100%;height:44px;margin-top:18px;background:#4659c8;color:#fff;border:0;border-radius:8px;font-weight:700;font-size:14px;cursor:pointer}.error{min-height:22px;color:#b44646;font-size:12px;margin-top:8px}</style></head><body><main class="card"><div class="brand">TandPay Console <span class="badge">OPERATOR ACCESS</span></div><h1>Sign in to Console</h1><p class="sub">Separate credentials for TandPay operators.</p><form id="form"><label for="username">Admin username</label><input id="username" autocomplete="username" required><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required><button id="submit">Sign in</button><div id="error" class="error" role="alert"></div></form></main><script>document.getElementById('form').addEventListener('submit',async e=>{e.preventDefault();const b=document.getElementById('submit'),err=document.getElementById('error');b.disabled=true;b.textContent='Signing in…';err.textContent='';try{const r=await fetch('/api/admin/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:document.getElementById('username').value,password:document.getElementById('password').value})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Sign in failed.');location.assign('/admin')}catch(x){err.textContent=x.message;b.disabled=false;b.textContent='Sign in'}});</script></body></html>`;

const styledAdminLoginHtml = adminLoginHtml
  .replace("</head>", `${adminLoginStyles}</head>`)
  .replace('<div class="brand">TandPay Console ', `<div class="brand">${tandpayAdminMark}<span>TandPay Console</span> `);

let adminDashboardHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f5f5"><meta name="description" content="TandPay operations dashboard for account, payment and treasury activity."><title>TandPay Console</title><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Crect width='256' height='256' fill='%230b0d0c'/%3E%3Cpath transform='translate(40 40) scale(.6875)' d='M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z' fill='%23b9b1e6'/%3E%3C/svg%3E"><style>
:root{--ink:#182721;--muted:#748078;--line:#e3e9e4;--green:#126b50;--bg:#f4f6f4;--amber:#925b18;--red:#a7443f}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:13px/1.45 system-ui,sans-serif}.wrap{max-width:1500px;margin:auto;padding:26px}.head{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px}.brand{font-size:21px;font-weight:750}.badge{font-size:10px;background:#fff2df;color:var(--amber);padding:5px 8px;border-radius:18px;margin-left:7px}button{font:inherit;cursor:pointer}.btn{border:1px solid var(--line);background:#fff;padding:8px 12px;border-radius:8px}.title{margin:0;font-size:24px}.intro{margin:5px 0 20px;color:var(--muted)}.metrics{display:grid;grid-template-columns:repeat(6,minmax(130px,1fr));gap:12px;margin:18px 0}.metric,.panel{background:#fff;border:1px solid var(--line);border-radius:12px}.metric{padding:15px}.metric span{display:block;color:var(--muted);font-size:11px}.metric strong{display:block;margin-top:7px;font-size:22px;letter-spacing:-.4px}.panel{padding:16px;margin:14px 0}.panel h2{font-size:15px;margin:0 0 12px}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;border-top:1px solid #edf0ed;padding:9px 8px;font-size:11px;vertical-align:top}th{color:var(--muted);font-weight:650}td small{display:block;color:var(--muted);font-size:10px;margin-top:2px}.status{font-weight:700}.failed,.unprocessed{color:var(--red)}.pending{color:var(--amber)}.ok{color:var(--green)}.empty{color:var(--muted);padding:16px 0}.error{color:var(--red);padding:10px 0}@media(max-width:1050px){.metrics{grid-template-columns:repeat(3,1fr)}}@media(max-width:620px){.wrap{padding:16px}.metrics{grid-template-columns:repeat(2,1fr)}.metric strong{font-size:18px}.head{align-items:flex-start}}
.admin-shell{display:grid;grid-template-columns:250px minmax(0,1fr);min-height:100vh;transition:grid-template-columns .26s cubic-bezier(.2,.7,.2,1)}.admin-sidebar{position:sticky;top:0;height:100vh;padding:25px 16px;background:#fbfcfa;border-right:1px solid var(--line);display:flex;flex-direction:column}.admin-brand{display:flex;align-items:center;gap:10px;font-size:19px;font-weight:750;padding:0 9px 34px}.admin-mark{width:32px;height:32px;display:grid;place-items:center;background:var(--green);color:white;border-radius:10px}.admin-nav-label{padding:0 10px;color:#98a19b;font-size:10px;font-weight:700;letter-spacing:1px;margin-bottom:9px}.admin-nav{display:grid;gap:4px}.admin-nav a{display:flex;gap:12px;align-items:center;padding:11px 10px;border-radius:9px;color:#66736b;text-decoration:none}.admin-nav a:hover,.admin-nav a.active{background:#e8f4ee;color:var(--green);font-weight:650}.admin-nav-icon{width:34px;height:34px;flex:0 0 34px;display:grid;place-items:center;border-radius:9px;background:#f0f3f0;color:#758078;transition:background .18s ease,color .18s ease}.admin-nav a:hover .admin-nav-icon,.admin-nav a.active .admin-nav-icon{background:#d5ebe0;color:var(--green)}.admin-nav-icon svg{display:block;width:18px;height:18px}.admin-sidebar{transition:padding .24s ease}.admin-nav a{transition:color .18s ease,background .18s ease,padding .24s ease,gap .24s ease}.metric-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.admin-shell .metric .metric-icon{width:30px;height:30px;flex:0 0 30px;border-radius:9px;background:#e8f4ee;color:var(--green);display:grid;place-items:center}.admin-shell .metric .metric-icon svg{display:block;width:16px;height:16px}.admin-side-foot{margin-top:auto;border-top:1px solid var(--line);padding:15px 10px 0;color:var(--muted);font-size:11px}.admin-toggle{border:1px solid var(--line);background:#fff;border-radius:8px;width:36px;height:36px;color:var(--muted);margin-right:9px}.admin-title-wrap{display:flex;align-items:center;gap:8px}.admin-shell.collapsed{grid-template-columns:78px minmax(0,1fr)}.admin-shell.collapsed .admin-sidebar{padding-left:11px;padding-right:11px}.admin-shell.collapsed .admin-brand{justify-content:center;padding-left:0;padding-right:0}.admin-shell.collapsed .admin-brand-name,.admin-shell.collapsed .admin-nav-text{opacity:0;visibility:hidden;max-width:0;overflow:hidden;transition:opacity .18s ease,max-width .24s ease}.admin-shell.collapsed .admin-nav-label,.admin-shell.collapsed .admin-side-foot{opacity:0;visibility:hidden;max-height:0;margin:0;padding-top:0;padding-bottom:0;overflow:hidden;transition:opacity .18s ease,max-height .24s ease}.admin-shell.collapsed .admin-nav a{justify-content:center;padding-left:8px;padding-right:8px}.admin-shell.collapsed .admin-nav-icon{width:auto}.admin-shell.collapsed .admin-brand-name,.admin-shell.collapsed .admin-nav-text{opacity:0;visibility:hidden;max-width:0;overflow:hidden;transition:opacity .18s ease,max-width .24s ease}.admin-shell[data-page="overview"] [data-admin-view]:not([data-admin-view="overview"]),.admin-shell[data-page="transactions"] [data-admin-view]:not([data-admin-view="transactions"]),.admin-shell[data-page="reconciliation"] [data-admin-view]:not([data-admin-view="reconciliation"]),.admin-shell[data-page="customers"] [data-admin-view]:not([data-admin-view="customers"]),.admin-shell[data-page="webhooks"] [data-admin-view]:not([data-admin-view="webhooks"]),.admin-shell[data-page="flags"] [data-admin-view]:not([data-admin-view="flags"]){display:none!important}.admin-shell .wrap{max-width:none;width:100%;padding:32px clamp(20px,3.3vw,52px)}.admin-shell .title{font-size:29px;letter-spacing:-.8px}.admin-shell .panel{box-shadow:0 8px 28px #1b352308;border-radius:14px;padding:19px}.admin-shell .metric{box-shadow:0 5px 18px #1b352306}.admin-shell .metrics{grid-template-columns:repeat(4,minmax(0,1fr));gap:13px}.admin-shell .metric strong{font-size:21px}.admin-shell table{min-width:820px}.admin-shell .intro{line-height:1.6}
.admin-shell .finance-panel{padding:0;overflow:hidden}.finance-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding:22px 24px 17px}.finance-head h2{margin:0 0 4px!important;font-size:16px!important}.finance-head p{margin:0;color:var(--muted);font-size:12px}.finance-tag{display:inline-flex;align-items:center;gap:7px;padding:6px 10px;border-radius:20px;background:#edf5f0;color:var(--green);font-size:10px;font-weight:700;white-space:nowrap}.finance-tag:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}.finance-tag.failed{background:#fff0ed;color:var(--red)}.finance-tag.pending{background:#fff5e8;color:var(--amber)}.finance-primary{margin:0 24px 17px;padding:17px 19px;border:1px solid #e4eee7;border-radius:12px;background:linear-gradient(110deg,#f5faf6,#fff);display:flex;align-items:center;justify-content:space-between;gap:18px}.finance-primary-label{font-size:11px;color:var(--muted)}.finance-primary strong{display:block;margin-top:3px;font-size:27px;letter-spacing:-.7px}.finance-primary small{display:block;color:var(--muted);font-size:10px;margin-top:3px}.finance-primary-icon{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;background:#e5f2e9;color:var(--green);font-size:19px;flex:none}.finance-breakdown{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:0 24px 18px}.finance-stat{padding:12px 13px;border:1px solid var(--line);border-radius:10px;background:#fff}.finance-stat span{display:block;color:var(--muted);font-size:10px;line-height:1.4}.finance-stat strong{display:block;margin-top:5px;font-size:15px;letter-spacing:-.2px}.finance-stat span small{font-size:9px}.finance-note{margin:0 24px;padding:13px 0 17px;border-top:1px solid #edf0ed;color:var(--muted);font-size:10px;line-height:1.6}.finance-note strong{color:var(--ink);font-weight:650}.treasury-layout{display:grid;grid-template-columns:minmax(220px,.85fr) minmax(0,1.5fr);gap:20px;padding:0 24px 21px}.treasury-amount{padding:18px;border-radius:12px;background:linear-gradient(145deg,#f1f8f3,#fbfdfb);border:1px solid #e4eee7}.treasury-amount span{display:block;font-size:10px;color:var(--muted)}.treasury-amount strong{display:block;font-size:26px;letter-spacing:-.6px;margin-top:5px}.treasury-amount small{font-size:11px;color:var(--muted)}.treasury-details{display:grid;grid-template-columns:1fr 1fr;gap:10px}.treasury-detail{padding:11px 12px;background:#fafbfa;border:1px solid #edf0ed;border-radius:9px;min-width:0}.treasury-detail span{display:block;color:var(--muted);font-size:10px}.treasury-detail strong{display:block;margin-top:4px;font-size:13px;overflow-wrap:anywhere}.treasury-address{grid-column:1/-1}.treasury-address code{font-size:10px;color:#59655d;word-break:break-all}.treasury-foot{margin:0 24px;padding:12px 0 17px;border-top:1px solid #edf0ed;color:var(--muted);font-size:10px;line-height:1.6}.treasury-error{margin:0 24px 14px;padding:9px 11px;background:#fff6e9;border-radius:8px;color:var(--amber);font-size:11px}
@media(max-width:700px){.finance-head{padding:18px 17px 14px}.finance-primary{margin:0 17px 13px;padding:14px}.finance-breakdown{grid-template-columns:1fr;padding:0 17px 14px;gap:7px}.finance-stat{display:flex;justify-content:space-between;align-items:center;gap:12px}.finance-stat strong{margin:0;text-align:right}.finance-note{margin:0 17px;padding:11px 0 14px}.treasury-layout{grid-template-columns:1fr;padding:0 17px 14px;gap:10px}.treasury-details{grid-template-columns:1fr 1fr}.treasury-foot{margin:0 17px;padding-bottom:14px}.treasury-error{margin-left:17px;margin-right:17px}}

@media(max-width:850px){.admin-shell{grid-template-columns:210px minmax(0,1fr)}.admin-shell.collapsed{grid-template-columns:78px minmax(0,1fr)}.admin-shell .metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.admin-shell .wrap{padding:24px 18px}}
@media(max-width:650px){.admin-shell{display:block}.admin-sidebar{display:flex;position:fixed;z-index:11;left:0;top:0;bottom:0;width:260px;transform:translateX(-105%);visibility:hidden;box-shadow:12px 0 36px #18272122;transition:transform .24s ease,visibility .24s}.admin-shell.mobile-open .admin-sidebar{transform:translateX(0);visibility:visible}.admin-shell:after{content:"";position:fixed;inset:0;background:#172a2555;z-index:10;opacity:0;visibility:hidden;transition:opacity .2s ease,visibility .2s}.admin-shell.mobile-open:after{opacity:1;visibility:visible}.admin-shell.collapsed .admin-brand-name,.admin-shell.collapsed .admin-nav-text{opacity:1;visibility:visible;max-width:200px}.admin-shell.collapsed .admin-nav-label,.admin-shell.collapsed .admin-side-foot{opacity:1;visibility:visible;max-height:40px;margin-bottom:9px;padding-top:0;padding-bottom:0}.admin-shell.collapsed .admin-brand{justify-content:flex-start;padding:0 9px 34px}.admin-shell.collapsed .admin-nav a{justify-content:flex-start;padding:11px 10px}.admin-shell .wrap{padding:20px 14px}.admin-shell .metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.admin-shell .head{align-items:center}.admin-shell .title{font-size:25px}}<style>
:root{--ink:#172033;--muted:#657189;--line:#e0e5ed;--green:#4659c8;--bg:#f2f4f8;--amber:#8f591a;--red:#a7444b}
body{background:#f2f4f8;color:#172033;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
.admin-sidebar{background:#111b31;border-right-color:#27344c;color:#eef2ff}
.admin-brand{color:#fff;letter-spacing:-.3px}
.admin-mark{background:#5368dc;border-radius:9px;box-shadow:0 5px 15px #080f2540}
.admin-nav-label{color:#8491ab}
.admin-nav a{color:#bcc7da}
.admin-nav a:hover,.admin-nav a.active{background:#263451;color:#fff}
.admin-nav-icon{background:#1a2840;color:#aab8d0}
.admin-nav a:hover .admin-nav-icon,.admin-nav a.active .admin-nav-icon{background:#4c61cf;color:#fff}
.admin-side-foot{border-top-color:#2a3850;color:#96a3bb}
.admin-shell .wrap{max-width:1600px;padding:32px 40px}
.admin-shell .head{padding-bottom:17px;border-bottom:1px solid #e0e5ed;margin-bottom:29px}
.admin-shell .badge{background:#e8ecff;color:#3f52b7;letter-spacing:.7px}
.console-kicker{font-size:10px;font-weight:750;letter-spacing:1.4px;color:#5264c4;margin:0 0 5px}
.admin-shell .title{font-size:32px;letter-spacing:-1.1px;color:#172033}
.admin-shell .intro{color:#69758a}
.admin-shell .metric,.admin-shell .panel{border-color:#e1e6ef;border-radius:15px;box-shadow:0 5px 22px #24314b08}
.admin-shell .metric{padding:18px}
.admin-shell .metric strong{color:#172033}
.admin-shell .metric .metric-icon{background:#edf0ff;color:#4c5fc4}
.admin-shell .panel{padding:20px;margin:16px 0}
.admin-shell .panel h2{font-size:16px;letter-spacing:-.2px}
.admin-shell table th{background:#f6f7fb;color:#59657c;border-color:#e9ecf2}
.admin-shell table td{border-color:#edf0f4}
.admin-shell .btn,.admin-shell .admin-toggle{border-color:#dfe4ed;color:#34415a;border-radius:9px}
.admin-shell .btn:hover,.admin-shell .admin-toggle:hover{background:#eef1f7}
.admin-shell .admin-nav a:focus-visible,.admin-shell button:focus-visible{outline:3px solid #98a7ff;outline-offset:2px}
</style></head><body><div class="admin-shell" id="adminShell" data-page="overview"><aside class="admin-sidebar"><div class="admin-brand"><span class="admin-mark">T</span><span class="admin-brand-name">Console</span></div><div class="admin-nav-label">OPERATIONS</div><nav class="admin-nav"><a class="active" href="#overview"><span class="admin-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg></span><span class="admin-nav-text">Overview</span></a><a href="#transactions"><span class="admin-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h15m0 0-3-3m3 3-3 3M20 16H5m0 0 3 3m-3-3 3-3"/></svg></span><span class="admin-nav-text">Transactions</span></a><a href="#reconciliation"><span class="admin-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7h-9a4 4 0 0 0-4 4v2m0 0 3-3m-3 3-3-3M4 17h9a4 4 0 0 0 4-4v-2m0 0-3 3m3-3 3 3"/></svg></span><span class="admin-nav-text">Reconciliation</span></a><a href="#customers"><span class="admin-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="8" r="3"/><path d="M3.5 20c.5-3.1 2.4-5 5.5-5s5 1.9 5.5 5M16 5.5a3 3 0 0 1 0 5.5m1 4c2 .6 3.2 2.1 3.5 4.5"/></svg></span><span class="admin-nav-text">Customers</span></a><a href="#webhooks"><span class="admin-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 8 4 12l4 4m8-8 4 4-4 4M14 5l-4 14"/></svg></span><span class="admin-nav-text">Webhooks</span></a><a href="#flags"><span class="admin-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/></svg></span><span class="admin-nav-text">Review flags</span></a></nav><div class="admin-side-foot">INTERNAL OPERATIONS · TANDPAY</div></aside><main class="wrap"><header class="head"><div class="brand">TandPay Console <span class="badge">INTERNAL</span></div><div><button class="admin-toggle" id="adminSidebarToggle" aria-label="Toggle navigation" title="Toggle navigation">&#9776;</button><button class="btn" id="refresh">Refresh data</button> <button class="btn" id="logout">Sign out</button></div></header><div class="console-kicker" data-admin-view="overview">INTERNAL OPERATIONS</div><h1 class="title" id="overview" data-admin-view="overview">Console overview</h1><p class="intro" data-admin-view="overview">Monitor TandPay activity, pricing, collections, and treasury coverage.</p><div id="error" class="error"></div><section class="metrics" id="metrics" data-admin-view="overview"><div class="metric"><span>Loading admin data</span><strong>…</strong></div></section><section class="panel finance-panel" id="revenue" data-admin-view="overview"><div class="finance-head"><div><h2>TandPay earnings</h2><p>Completed deposit revenue and current pricing</p></div><span class="finance-tag">Completed deposits</span></div><div id="revenueInfo" aria-live="polite"><p class="empty">Loading completed-deposit revenue?</p></div></section><section class="panel finance-panel" id="treasury" data-admin-view="overview"><div class="finance-head"><div><h2>Treasury position</h2><p>Shared Stellar testnet backing and customer liabilities</p></div><span class="finance-tag" id="treasuryBadge">Loading status</span></div><div id="treasuryInfo" aria-live="polite"><p class="empty">Loading treasury status?</p></div></section><section class="panel" id="transactions" data-admin-view="transactions"><h2>Recent transactions</h2><div class="scroll" id="transactionTable"></div></section><section class="panel" id="reconciliation" data-admin-view="reconciliation"><h2>Deposit reconciliation</h2><p class="intro" id="reconciliationSummary">Compare Tembo confirmations, saved quote calculations and internal USD ledger credits. Showing the latest 100 deposits.</p><div class="scroll" id="reconciliationTable"></div></section><section class="panel" id="customers" data-admin-view="customers"><h2>Recent customer accounts</h2><div class="scroll" id="users"></div></section><section class="panel" id="webhooks" data-admin-view="webhooks"><h2>Recent webhook events</h2><div class="scroll" id="webhookTable"></div></section><section class="panel" id="flags" data-admin-view="flags"><h2>Risk and review flags</h2><div class="scroll" id="flagTable"></div></section></main></div><script>
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtUsd=m=>'$'+(Number(BigInt(m)/10000n)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtTzs=m=>Number(BigInt(m)).toLocaleString('en-US')+' TZS';
const fmtUsdc=v=>v===null?'Unavailable':Number(v).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
function table(headers,rows){if(!rows.length)return '<div class="empty">No records yet.</div>';return '<table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>'}
const metricIcons=['<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><path d="M3.5 20c.5-3.1 2.4-5 5.5-5s5 1.9 5.5 5M16 5.5a3 3 0 0 1 0 5.5m1 4c2 .6 3.2 2.1 3.5 4.5"/></svg>','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h15m0 0-3-3m3 3-3 3M20 16H5m0 0 3 3m-3-3 3-3"/></svg>','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="9"/></svg>','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 9h8M8 13h5"/></svg>','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18m5-13c0-1.7-2.2-3-5-3S7 6.3 7 8s2.2 3 5 3 5 1.3 5 3-2.2 3-5 3-5-1.3-5-3"/></svg>','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19h16M6 16l4-5 3 2 5-7"/></svg>','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18m-9-9c3 3.5 3 14.5 0 18m0-18c-3 3.5-3 14.5 0 18"/></svg>'];async function load(){const error=document.getElementById('error');error.textContent='';try{const r=await fetch('/api/admin/overview');if(r.status===401){location.assign('/admin/login');return}const d=await r.json();if(!r.ok)throw new Error(d.error||'Could not load admin data.');const m=d.metrics;const treasuryClass=d.treasury.coverageStatus==='BACKED'?'ok':d.treasury.coverageStatus==='SHORTFALL'?'failed':'pending';const treasuryLabel=d.treasury.coverageStatus==='BACKED'?'Backing sufficient':d.treasury.coverageStatus==='SHORTFALL'?'Backing shortfall':'Status unavailable';document.getElementById('treasuryBadge').className='finance-tag '+treasuryClass;document.getElementById('treasuryBadge').textContent=treasuryLabel;document.getElementById('treasuryInfo').innerHTML='<div class="treasury-layout"><div class="treasury-amount"><span>On-chain treasury USDC</span><strong>'+esc(fmtUsdc(d.treasury.usdcBalance))+'</strong><small>Stellar testnet</small></div><div class="treasury-details"><div class="treasury-detail"><span>Customer liabilities</span><strong>'+esc(fmtUsd(m.customerLiabilitiesMicro))+'</strong></div><div class="treasury-detail"><span>Available after liabilities</span><strong>'+(d.treasury.availableUsdcMicro===null?'Unavailable':esc(fmtUsd(d.treasury.availableUsdcMicro)))+'</strong></div><div class="treasury-detail treasury-address"><span>Treasury address</span><code>'+esc(d.treasury.publicKey||'Not configured')+'</code></div></div></div>'+(d.treasury.error?'<div class="treasury-error">'+esc(d.treasury.error)+'</div>':'')+'<p class="treasury-foot">Customer USD credits are internal ledger entries. Treasury USDC is a shared testnet backing indicator; no individual on-chain transfer is sent. Settlement balance feed is not available from the provider in this prototype.</p>';document.getElementById('metrics').innerHTML=[['Customers',m.userCount],['Transactions',m.transactionCount],['Pending',m.pendingCount],['Failed / expired',m.failedCount],['Completed TZS collections',fmtTzs(m.completedTzs)],['USD credited',fmtUsd(m.completedUsdMicro)],['Customer liabilities',fmtUsd(m.customerLiabilitiesMicro)],['Treasury USDC',fmtUsdc(d.treasury.usdcBalance)],['Gross TandPay revenue',fmtTzs(m.grossRevenueTzs)]].map(([a,b],i)=>'<article class="metric"><div class="metric-head"><span>'+esc(a)+'</span><span class="metric-icon" aria-hidden="true">'+metricIcons[i%metricIcons.length]+'</span></div><strong>'+esc(b)+'</strong></article>').join('');document.getElementById('revenueInfo').innerHTML='<div class="finance-primary"><div><span class="finance-primary-label">Estimated gross TandPay earnings</span><strong>'+esc(fmtTzs(m.grossRevenueTzs))+'</strong><small>From completed deposits ? before operating costs</small></div><span class="finance-primary-icon" aria-hidden="true">?</span></div><div class="finance-breakdown"><div class="finance-stat"><span>Fixed TandPay fees</span><strong>'+esc(fmtTzs(m.tandpayFeesTzs))+'</strong></div><div class="finance-stat"><span>Estimated rate spread</span><strong>'+esc(fmtTzs(m.spreadRevenueTzs))+'</strong></div><div class="finance-stat"><span>Provider fees</span><strong>'+(m.providerFeesTzs===null?'Not reported':esc(fmtTzs(m.providerFeesTzs)))+'</strong></div></div><div class="finance-note"><strong>Current customer quote</strong> ? 1 USD = '+esc(Number(m.pricing.marketRateTzsPerUsd).toLocaleString('en-US'))+' TZS market rate ? '+esc(m.pricing.spreadBps)+' bps TandPay spread ? '+esc(fmtTzs(m.pricing.fixedFeeTzs))+' fixed TandPay fee per deposit. Revenue is recorded only when a deposit completes.</div>';document.getElementById('transactionTable').innerHTML=table(['Created','Customer','Mobile','Type','Status','TZS','USD credited','Fee','Provider ref'],d.transactions.map(t=>'<tr><td>'+esc(new Date(t.createdAt).toLocaleString())+'</td><td>'+esc(t.customer)+'<small>'+esc(t.accountNumber)+'</small></td><td>'+esc(t.phone)+'</td><td>'+esc(t.kind)+'</td><td class="status '+(/FAILED|EXPIRED/.test(t.status)?'failed':/PENDING|PAID|DEBITED/.test(t.status)?'pending':'ok')+'">'+esc(t.status)+'</td><td>'+esc(fmtTzs(t.tzsAmount))+'</td><td>'+esc(fmtUsd(t.usdMicro))+'</td><td>'+esc(fmtTzs(t.feeTzs))+'</td><td>'+esc(t.providerReference)+'</td></tr>'));
const reconciliation=d.reconciliation||[];const recCounts={RECONCILED:0,MISMATCH:0,PENDING:0,NOT_SETTLED:0};reconciliation.forEach(x=>recCounts[x.reconciliationStatus]=(recCounts[x.reconciliationStatus]||0)+1);document.getElementById('reconciliationSummary').textContent=recCounts.RECONCILED+' reconciled · '+recCounts.MISMATCH+' mismatches · '+recCounts.PENDING+' pending · '+recCounts.NOT_SETTLED+' failed/expired · latest '+reconciliation.length+' deposits shown.';document.getElementById('reconciliationTable').innerHTML=table(['Created','Customer','Provider ref / status','Collection','Fee','Saved effective rate','Expected USD','Ledger USD','Reconciliation'],reconciliation.map(x=>{const state=x.reconciliationStatus;const cls=state==='RECONCILED'?'ok':state==='MISMATCH'?'failed':'pending';const expected=x.expectedUsdMicro===null?'—':fmtUsd(x.expectedUsdMicro);const ledger=x.ledgerUsdMicro===null?'—':fmtUsd(x.ledgerUsdMicro);const rate=x.effectiveRateTzsPerUsd?'1 USD = '+esc(x.effectiveRateTzsPerUsd)+' TZS':'Unavailable';const details=x.issues.length?x.issues.join('; '):state==='RECONCILED'?'Provider, quote and ledger agree':state==='PENDING'?'Awaiting verified payment completion':state==='NOT_SETTLED'?'Payment did not complete':'Review required';return '<tr><td>'+esc(new Date(x.createdAt).toLocaleString())+'</td><td>'+esc(x.customer)+'<small>'+esc(x.accountNumber)+'</small></td><td>'+esc(x.providerReference)+'<small>'+esc(x.providerStatus||'No provider status')+'</small></td><td>'+esc(fmtTzs(x.tzsAmount))+'</td><td>'+esc(fmtTzs(x.feeTzs))+'</td><td>'+rate+'<small>Market '+esc(x.marketRateTzsPerUsd)+' · spread '+esc(x.spreadBps)+' bps</small></td><td>'+esc(expected)+'</td><td>'+esc(ledger)+'</td><td class="'+cls+'">'+esc(state.replace('_',' '))+'<small>'+esc(details)+'</small></td></tr>'}));document.getElementById('users').innerHTML=table(['Account','Name','Mobile','Phone verified','WhatsApp verified','Created'],d.users.map(u=>'<tr><td>'+esc(u.accountNumber)+'</td><td>'+esc(u.displayName)+'</td><td>'+esc(u.phone)+'</td><td>'+ (u.phoneVerified?'Yes':'No')+'</td><td>'+ (u.whatsappVerified?'Yes':'No')+'</td><td>'+esc(new Date(u.createdAt).toLocaleString())+'</td></tr>'));
document.getElementById('webhookTable').innerHTML='<p class="intro">'+esc(m.webhookCount)+' total events · '+esc(m.pendingWebhookCount)+' unprocessed</p>'+table(['Received','Provider','Event ID','Processed'],d.webhooks.map(w=>'<tr><td>'+esc(new Date(w.receivedAt).toLocaleString())+'</td><td>'+esc(w.provider)+'</td><td>'+esc(w.providerEventId)+'</td><td class="'+(w.processedAt?'ok':'unprocessed')+'">'+(w.processedAt?esc(new Date(w.processedAt).toLocaleString()):'Needs review')+'</td></tr>'));
document.getElementById('flagTable').innerHTML=table(['Created','Transaction','Code','Details'],d.riskFlags.map(f=>'<tr><td>'+esc(new Date(f.createdAt).toLocaleString())+'</td><td>'+esc(f.transactionId)+'</td><td class="pending">'+esc(f.code)+'</td><td>'+esc(f.explanation)+'</td></tr>'));
}catch(e){error.textContent=e.message}}document.getElementById('adminSidebarToggle').addEventListener('click',()=>{const shell=document.getElementById('adminShell');if(window.matchMedia('(max-width: 650px)').matches)shell.classList.toggle('mobile-open');else{shell.classList.toggle('collapsed');localStorage.setItem('tandpayAdminSidebarCollapsed',String(shell.classList.contains('collapsed')))}});if(localStorage.getItem('tandpayAdminSidebarCollapsed')==='true')document.getElementById('adminShell').classList.add('collapsed');const adminNavLinks=[...document.querySelectorAll('.admin-nav a')];function showAdminPage(page,writeHash=true){if(!adminNavLinks.some(link=>link.hash==='#'+page))page='overview';const shell=document.getElementById('adminShell');shell.dataset.page=page;adminNavLinks.forEach(link=>{const active=link.hash==='#'+page;link.classList.toggle('active',active);if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current')});shell.classList.remove('mobile-open');window.scrollTo({top:0,behavior:'smooth'});if(writeHash)history.replaceState(null,'','#'+page)}adminNavLinks.forEach(link=>link.addEventListener('click',event=>{event.preventDefault();showAdminPage(link.hash.slice(1))}));showAdminPage(location.hash.slice(1),false);document.getElementById('refresh').addEventListener('click',load);document.getElementById('logout').addEventListener('click',async()=>{await fetch('/api/admin/logout',{method:'POST'});location.assign('/admin/login')});load();</script></body></html>`;

adminDashboardHtml = adminDashboardHtml
  .replaceAll("d.treasury.usdcBalance", "d.treasury.tandUsdBalance")
  .replaceAll("d.treasury.availableUsdcMicro", "d.treasury.availableTandUsdMicro")
  .replaceAll("On-chain treasury USDC", "On-chain treasury TANDUSD")
  .replaceAll("Treasury USDC", "Treasury TANDUSD")
  .replaceAll("Customer USD credits are internal ledger entries. Treasury USDC is a shared testnet backing indicator; no individual on-chain transfer is sent.", "Customer wallets display USD while each completed deposit is settled individually as demo TANDUSD on Stellar testnet.")
  .replaceAll("Compare Tembo confirmations, saved quote calculations and internal USD ledger credits.", "Compare Tembo confirmations, saved quote calculations, TANDUSD ledger entries and Stellar confirmations.")
  .replaceAll("Ledger USD", "TANDUSD ledger")
  .replaceAll("Tembo, quote and ledger agree", "Tembo, quote, Stellar and ledger agree");

adminDashboardHtml = adminDashboardHtml
  .replace("</head>", `${adminDashboardStyles}</head>`)
  .replace('<span class="admin-mark">T</span>', `<span class="admin-mark">${tandpayAdminMark}</span>`);

const dashboardHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="#f5f5f5" />
  <meta name="description" content="View your TandPay balance, account details and recent activity." />
  <title>TandPay | Money, made simple</title><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Crect width='256' height='256' fill='%230b0d0c'/%3E%3Cpath transform='translate(40 40) scale(.6875)' d='M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z' fill='%23b9b1e6'/%3E%3C/svg%3E">
  <style>.shell[data-page="overview"] [data-user-views]:not([data-user-views~="overview"]),.shell[data-page="transactions"] [data-user-views]:not([data-user-views~="transactions"]),.shell[data-page="wallet"] [data-user-views]:not([data-user-views~="wallet"]),.shell[data-page="exchange-rate"] [data-user-views]:not([data-user-views~="exchange-rate"]){display:none!important}.shell[data-page="transactions"] .activity,.shell[data-page="exchange-rate"] .rate-card{grid-column:1/-1}</style>

  <style>
    .deposit-dialog{width:min(94vw,500px);max-height:88vh;overflow:auto;border:1px solid var(--line);border-radius:20px;padding:26px;background:#fff;color:var(--ink);box-shadow:0 24px 80px #14291f35}.deposit-dialog::backdrop{background:#172a2566;backdrop-filter:blur(3px)}.deposit-dialog-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.deposit-dialog-head .eyebrow{font-size:10px}.deposit-dialog h2{font-size:22px;letter-spacing:-.5px;margin:0}.deposit-close{width:36px;height:36px;border:1px solid var(--line);border-radius:10px;background:#fff;font-size:20px;line-height:1;cursor:pointer}.deposit-copy{font-size:12px;line-height:1.6;color:var(--muted);margin:10px 0 20px}.deposit-label{display:block;font-weight:650;font-size:12px;margin-bottom:7px}.deposit-input-wrap{height:46px;display:flex;align-items:center;gap:10px;padding:0 12px;border:1px solid var(--line);border-radius:9px}.deposit-input-wrap span{font-size:11px;color:var(--muted);font-weight:650}.deposit-input-wrap input{min-width:0;width:100%;height:100%;border:0;outline:0;font:inherit;color:var(--ink);background:transparent}.deposit-hint{display:block;color:var(--muted);font-size:10px;margin-top:6px}.deposit-primary,.deposit-secondary{min-height:42px;border-radius:10px;padding:0 16px;font-size:12px;font-weight:650;cursor:pointer}.deposit-primary{border:1px solid var(--green);background:var(--green);color:white}.deposit-primary:disabled{opacity:.5;cursor:not-allowed}.deposit-dialog form>.deposit-primary{width:100%;margin-top:17px}.quote-panel{border-top:1px solid var(--line);margin-top:20px;padding-top:17px}.quote-panel h3{font-size:14px;margin:0 0 11px}.quote-row{display:flex;justify-content:space-between;gap:15px;padding:9px 0;border-bottom:1px solid #f0f2ef;font-size:12px}.quote-row span{color:var(--muted)}.quote-row strong{text-align:right}.quote-total{font-size:14px;color:var(--green)}.quote-total span{color:var(--ink)}.quote-footnote{font-size:10px;line-height:1.6;color:var(--muted);margin:12px 0}.quote-feedback{min-height:18px;color:var(--amber);font-size:11px;line-height:1.5;margin:8px 0}.deposit-dialog-actions{display:flex;justify-content:flex-end;gap:8px}.deposit-secondary{border:1px solid var(--line);background:#fff}.deposit-success{padding:14px 2px 0}.success-mark{width:52px;height:52px;display:grid;place-items:center;border-radius:16px;background:var(--soft);color:var(--green);margin-bottom:18px}.success-mark svg{width:25px;height:25px}.success-kicker{font-size:10px;font-weight:700;letter-spacing:.1em;color:var(--green);margin:0 0 7px}.deposit-success h3{font-size:23px;line-height:1.2;letter-spacing:-.5px;margin:0}.success-intro{font-size:13px;line-height:1.65;color:var(--muted);margin:9px 0 19px}.success-status{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;background:#fff8e9;border:1px solid #f4e5c4;border-radius:12px;margin-bottom:14px}.success-status span{font-size:12px;color:#72541c}.success-status strong{font-size:11px;color:#72541c;background:#ffefc8;padding:5px 9px;border-radius:999px}.success-details{border:1px solid var(--line);border-radius:13px;padding:2px 14px}.success-detail{display:flex;justify-content:space-between;align-items:center;gap:14px;min-height:44px;border-bottom:1px solid #f0f2ef;font-size:12px}.success-detail:last-child{border-bottom:0}.success-detail>span{color:var(--muted)}.success-detail>strong{text-align:right}.success-reference{display:flex;align-items:center;gap:8px;max-width:68%}.success-reference code{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}.copy-reference{border:0;background:var(--soft);color:var(--green);font:inherit;font-size:10px;font-weight:700;padding:6px 9px;border-radius:7px;cursor:pointer}.success-note{font-size:11px;line-height:1.55;color:var(--muted);margin:14px 0 20px}.success-actions{display:flex;justify-content:flex-end}.status.pending{background:var(--amber-bg);color:var(--amber)}.status.failed{background:var(--red-bg);color:var(--red)}
  </style>
  <style>
    :root{color-scheme:light;--ink:#172a25;--muted:#72807a;--line:#e8ece8;--paper:#fff;--canvas:#f6f7f4;--green:#126b50;--soft:#e8f4ee;--amber:#a15c16;--amber-bg:#fff5e8;--red:#b44646;--red-bg:#fff0ed;--shadow:0 10px 35px #1b35230b}
    *{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:14px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}button{font:inherit;color:inherit}.shell{max-width:1440px;margin:auto;min-height:100vh;display:grid;grid-template-columns:238px minmax(0,1fr);transition:grid-template-columns .26s cubic-bezier(.2,.7,.2,1)}
    aside{border-right:1px solid var(--line);padding:26px 16px;background:#fbfcfa;display:flex;flex-direction:column}.brand{display:flex;align-items:center;gap:10px;font-size:20px;font-weight:750;letter-spacing:-.7px;padding:0 12px 34px}.brand-mark{width:31px;height:31px;border-radius:10px;background:var(--green);display:grid;place-items:center;color:white;font-size:17px}.nav-label{padding:0 12px;color:#98a19b;text-transform:uppercase;font-size:10px;font-weight:700;letter-spacing:1.1px;margin:10px 0}.nav-item{border:0;background:transparent;width:100%;text-align:left;padding:11px 12px;border-radius:9px;display:flex;align-items:center;gap:12px;color:#68756e;margin:2px 0;cursor:pointer}.nav-item.active{color:var(--green);background:var(--soft);font-weight:650}.nav-icon{width:34px;height:34px;flex:0 0 34px;display:grid;place-items:center;border-radius:9px;background:#f0f3f0;color:#758078;font-size:16px;transition:background .18s ease,color .18s ease}.nav-item:hover .nav-icon,.nav-item.active .nav-icon{background:#d5ebe0;color:var(--green)}.side-bottom{margin-top:auto}.profile{display:flex;gap:10px;align-items:center;border-top:1px solid var(--line);padding:18px 8px 0}.avatar{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#dfece4;color:var(--green);font-weight:700}.profile-name{font-weight:650;font-size:12px}.profile-sub{font-size:11px;color:var(--muted)}main{padding:27px clamp(22px,4.5vw,64px) 52px;min-width:0}.topbar{display:flex;align-items:center;justify-content:space-between;margin-bottom:34px}.crumb{color:var(--muted);font-size:13px}.top-actions{display:flex;gap:10px;align-items:center}.icon-button{width:38px;height:38px;border-radius:10px;background:white;border:1px solid var(--line);cursor:pointer;position:relative}.dot{position:absolute;right:8px;top:8px;width:7px;height:7px;background:#e8a14e;border:1px solid white;border-radius:50%}.account-chip{font-size:11px;color:var(--amber);background:var(--amber-bg);border-radius:20px;padding:7px 11px;font-weight:650;letter-spacing:.1px}
    .welcome{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:23px}.eyebrow{color:var(--green);font-weight:700;font-size:12px;margin-bottom:7px}.welcome h1{font-size:clamp(25px,3vw,32px);letter-spacing:-1.1px;margin:0;font-weight:680}.welcome p{color:var(--muted);margin:7px 0 0}.date-pill{white-space:nowrap;padding:7px 10px;border:1px solid var(--line);background:#fff;border-radius:9px;color:#526159;font-size:12px}.date-pill select{border:0;background:transparent;color:var(--ink);font:inherit;font-weight:600;max-width:210px;outline:none}
    .grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:17px}.card{background:var(--paper);border:1px solid var(--line);border-radius:14px;box-shadow:var(--shadow)}.balance-card{grid-column:span 7;padding:22px 24px;min-height:215px;position:relative;overflow:hidden;background:linear-gradient(128deg,#fff 45%,#f1f8f3)}.balance-card:after{content:"";position:absolute;width:260px;height:260px;border:1px solid #dcebe1;border-radius:50%;right:-93px;top:-123px;box-shadow:0 0 0 27px #edf6ef,0 0 0 55px #f3f8f3}.card-head{display:flex;align-items:center;justify-content:space-between;position:relative;z-index:1}.card-label{font-size:12px;color:var(--muted);font-weight:550}.eye{border:0;background:transparent;color:#718078;cursor:pointer;font-size:15px}.balance-amount{font-size:38px;letter-spacing:-1.5px;font-weight:700;margin-top:20px;position:relative;z-index:1}.balance-currency{font-size:15px;letter-spacing:0;color:#728078;font-weight:550;margin-left:5px}.balance-change{margin-top:5px;color:var(--green);font-size:12px;position:relative;z-index:1}.balance-bottom{position:absolute;z-index:1;left:24px;right:24px;bottom:18px;display:flex;gap:8px;align-items:center;color:var(--muted);font-size:11px}.balance-bottom strong{color:var(--ink);font-weight:600}.balance-bottom .sep{color:#c3cac4}.actions{grid-column:span 5;padding:21px 22px;min-height:215px}.section-heading{font-size:14px;font-weight:680;margin:0}.section-note{font-size:11px;color:var(--muted);margin:4px 0 15px}.action-list{display:grid;grid-template-columns:1fr 1fr;gap:10px}.action-btn{border:1px solid var(--line);border-radius:10px;background:#fff;padding:12px;display:flex;align-items:center;gap:10px;text-align:left;cursor:pointer;transition:.15s}.action-btn:hover{border-color:#b8d5c3;background:#fbfefc;transform:translateY(-1px)}.action-icon{width:33px;height:33px;border-radius:9px;display:grid;place-items:center;color:var(--green);background:var(--soft);font-size:16px}.action-icon.out{color:#5374a4;background:#edf2fa}.action-icon.chat{color:#a15c16;background:#fff5e8}.action-btn strong{display:block;font-size:12px}.action-btn small{display:block;color:var(--muted);font-size:10px;margin-top:2px}
    .rate-card{grid-column:span 4;padding:20px 21px}.rate-top{display:flex;justify-content:space-between;align-items:center}.live-dot{display:flex;gap:6px;align-items:center;font-size:10px;color:var(--green);font-weight:650}.live-dot i{width:6px;height:6px;border-radius:50%;background:#3da878}.rate-value{font-size:27px;font-weight:700;letter-spacing:-.8px;margin:19px 0 3px}.rate-caption{font-size:11px;color:var(--muted)}.rate-foot{border-top:1px solid var(--line);margin-top:17px;padding-top:12px;display:flex;justify-content:space-between;color:var(--muted);font-size:11px}.rate-foot strong{color:var(--ink);font-weight:600}.activity{grid-column:span 8;padding:20px 20px 4px}.activity-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}.text-button{border:0;background:none;color:var(--green);font-size:11px;font-weight:650;cursor:pointer}.transaction{display:grid;grid-template-columns:minmax(150px,1.3fr) minmax(120px,1fr) minmax(90px,.7fr) auto;gap:12px;align-items:center;padding:13px 0;border-top:1px solid #f0f2ef}.tx-main{display:flex;align-items:center;gap:10px}.tx-icon{height:34px;width:34px;border-radius:10px;display:grid;place-items:center;background:#edf6f0;color:var(--green);font-size:15px}.tx-icon.send{background:#eff2f8;color:#5b7199}.tx-icon.alert{background:#fff3e3;color:#a15c16}.tx-name{font-size:12px;font-weight:640}.tx-date{font-size:10px;color:var(--muted);margin-top:2px}.tx-method{font-size:11px;color:#637168}.amount{text-align:right;font-size:12px;font-weight:650}.amount small{display:block;color:var(--muted);font-size:10px;font-weight:450;margin-top:2px}.status{justify-self:end;font-size:10px;font-weight:650;padding:5px 8px;border-radius:20px;background:#eaf5ef;color:var(--green);white-space:nowrap}.status.review{background:var(--amber-bg);color:var(--amber)}
    .insight{grid-column:span 4;padding:20px;background:linear-gradient(145deg,#f1f7f2,#fff)}.insight-icon{width:34px;height:34px;border-radius:10px;background:#deeee3;color:var(--green);display:grid;place-items:center;font-size:17px}.insight h3{font-size:14px;margin:13px 0 5px}.insight p{font-size:11px;color:#66766e;margin:0;line-height:1.65}.insight strong{color:var(--ink)}.insight-foot{border-top:1px solid #e2ece4;margin-top:15px;padding-top:11px;color:var(--muted);font-size:10px}.backing-status{display:inline-flex;align-items:center;gap:7px;border-radius:20px;padding:7px 10px;font-size:11px;font-weight:650;margin:12px 0 6px}.backing-status:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}.backing-status.covered{color:#126b50;background:#e8f4ee}.backing-status.shortfall{color:#a7443f;background:#fff0ed}.backing-status.unavailable{color:#925b18;background:#fff5e8}.insight .backing-detail{font-size:11px;color:var(--muted);margin:2px 0 0;line-height:1.6}
    .empty-state{border-top:1px solid #f0f2ef;padding:20px 0;color:var(--muted);font-size:12px;line-height:1.6}
    dialog{border:1px solid var(--line);border-radius:16px;padding:24px;width:min(420px,calc(100% - 32px));box-shadow:0 25px 80px #10241a35;color:var(--ink)}dialog::backdrop{background:#10241a66;backdrop-filter:blur(3px)}.dialog-title{margin:0;font-size:19px;letter-spacing:-.4px}.dialog-copy{margin:7px 0 20px;color:var(--muted);font-size:12px;line-height:1.55}.field-label{display:block;font-size:12px;font-weight:650;margin-bottom:7px}.text-input{width:100%;border:1px solid var(--line);border-radius:9px;padding:11px 12px;font:inherit;outline:none}.text-input:focus{border-color:#65a287;box-shadow:0 0 0 3px #126b5018}.dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px}.dialog-button{padding:9px 13px;border-radius:9px;border:1px solid var(--line);background:#fff;cursor:pointer;font-size:12px;font-weight:650}.dialog-button.primary{background:var(--green);border-color:var(--green);color:white}.dialog-button:disabled{opacity:.6;cursor:wait}.setup-note{font-size:10px;color:var(--muted);margin-top:12px}
    .toast{position:fixed;bottom:22px;left:50%;transform:translate(-50%,20px);background:#173b2d;color:white;padding:12px 16px;border-radius:10px;box-shadow:0 10px 35px #152c2240;font-size:12px;opacity:0;pointer-events:none;transition:.22s;z-index:5}.toast.show{opacity:1;transform:translate(-50%,0)}.mobile-menu{display:inline-grid;place-items:center;width:36px;height:36px;border:1px solid var(--line);border-radius:9px;background:#fff;cursor:pointer;margin-right:10px}.sidebar-toggle{color:var(--muted)}.brand-word{transition:opacity .15s}.nav-item{text-decoration:none}.nav-item:hover{background:#f1f5f2;color:var(--green)}.side-bottom .nav-label{margin-top:0}.shell.sidebar-collapsed{grid-template-columns:76px minmax(0,1fr)}.sidebar-collapsed aside{padding-left:11px;padding-right:11px}.shell aside{transition:padding .24s ease}.nav-item{transition:color .18s ease,background .18s ease,padding .24s ease,gap .24s ease}.nav-icon svg{display:block;width:18px;height:18px}.sidebar-collapsed .brand{padding-left:10px;padding-right:10px;justify-content:center}.sidebar-collapsed .brand-word,.sidebar-collapsed .nav-item .nav-text,.sidebar-collapsed .profile-copy{opacity:0;visibility:hidden;max-width:0;overflow:hidden;transition:opacity .18s ease,max-width .24s ease}.sidebar-collapsed .nav-label{opacity:0;visibility:hidden;max-height:0;margin:0;overflow:hidden;transition:opacity .18s ease,max-height .24s ease}.sidebar-collapsed .nav-item{justify-content:center;padding-left:8px;padding-right:8px}.sidebar-collapsed .nav-icon{width:auto}.sidebar-collapsed .profile{justify-content:center;padding-left:0;padding-right:0}.sidebar-collapsed .avatar{flex:0 0 34px}
    @media(max-width:1000px){.shell{grid-template-columns:205px minmax(0,1fr)}main{padding-left:28px;padding-right:28px}.balance-card{grid-column:span 7}.actions{grid-column:span 5}.rate-card{grid-column:span 5}.activity{grid-column:span 7}.insight{grid-column:span 5}.transaction{grid-template-columns:minmax(130px,1.3fr) minmax(80px,.8fr) auto}.tx-method{display:none}}
    @media(max-width:700px){.shell{display:block}.shell aside{display:flex;position:fixed;z-index:10;left:0;top:0;bottom:0;width:265px;transform:translateX(-105%);visibility:hidden;box-shadow:15px 0 40px #18272122;transition:transform .24s ease,visibility .24s}.shell.mobile-open aside{transform:translateX(0);visibility:visible}.shell:after{content:"";position:fixed;inset:0;background:#172a2555;z-index:9;opacity:0;visibility:hidden;transition:opacity .2s ease,visibility .2s}.shell.mobile-open:after{opacity:1;visibility:visible}.sidebar-collapsed aside{padding:26px 16px}.sidebar-collapsed .brand-word,.sidebar-collapsed .nav-item .nav-text,.sidebar-collapsed .profile-copy{opacity:1;visibility:visible;max-width:220px}.sidebar-collapsed .nav-label{opacity:1;visibility:visible;max-height:30px;margin:10px 0}.sidebar-collapsed .brand{justify-content:flex-start}.sidebar-collapsed .nav-item{justify-content:flex-start;padding:11px 12px}.sidebar-collapsed .profile{justify-content:flex-start;padding:18px 8px 0}main{padding:18px 16px 38px}.topbar{margin-bottom:25px}.crumb-wrap{display:flex;align-items:center}.welcome{align-items:flex-start;flex-direction:column;margin-bottom:18px}.welcome h1{font-size:26px}.grid{gap:12px}.balance-card,.actions,.rate-card,.activity,.insight{grid-column:1/-1}.balance-card{min-height:204px}.actions{min-height:0}.rate-card{padding:17px 19px}.rate-value{margin-top:12px}.activity{padding:18px 15px 3px}.transaction{grid-template-columns:minmax(115px,1fr) auto auto;gap:8px}.tx-icon{width:31px;height:31px}.amount{font-size:11px}.status{font-size:9px;padding:4px 7px}.tx-date{font-size:9px}.insight{padding:18px}.account-chip{font-size:10px;padding:6px 8px}.icon-button{width:35px;height:35px}}
    @media(max-width:370px){.balance-amount{font-size:32px}.action-list{gap:7px}.action-btn{padding:9px 7px;gap:7px}.action-icon{width:29px;height:29px}.transaction{grid-template-columns:minmax(100px,1fr) auto}.transaction .status{display:none}}
  </style>
<style>
:root{--canvas:#f4f7f4;--paper:#fff;--line:#e5ebe6;--shadow:0 14px 40px #183a2808}
body{background:radial-gradient(ellipse at 80% 0%,#e8f2eb 0,transparent 34%),var(--canvas)}
.shell{max-width:1600px;grid-template-columns:252px minmax(0,1fr)}aside{background:#fbfcfb;border-color:#e5ebe6;padding:30px 17px}main{padding:28px clamp(24px,4.2vw,68px) 60px}.topbar{margin-bottom:38px}.welcome{margin-bottom:28px}.welcome h1{font-size:clamp(26px,3.1vw,36px);letter-spacing:-1.25px}.welcome p{font-size:14px}.eyebrow{font-size:10px;letter-spacing:1px}.date-pill{border-radius:10px;padding:9px 12px}
.grid{gap:18px}.card{border-radius:18px;box-shadow:0 14px 40px #183a2808}.balance-card{grid-column:span 7;min-height:235px;padding:25px 27px;color:#fff;border:0;background:linear-gradient(130deg,#0d634b 0%,#105541 56%,#143e38 100%)}.balance-card:after{width:290px;height:290px;right:-84px;top:-133px;border-color:#ffffff1a;box-shadow:0 0 0 30px #ffffff0a,0 0 0 62px #ffffff07}.balance-card .card-label,.balance-card .balance-currency,.balance-card .balance-bottom{color:#d4e9df}.balance-card .balance-bottom strong{color:#fff}.balance-card .balance-change{color:#a2e7c0!important}.balance-card #accountStatus{color:#c0ded0!important}.balance-amount{font-size:clamp(38px,4vw,48px);margin-top:25px}.balance-bottom{left:27px;right:27px;bottom:21px}.eye{display:grid;place-items:center;width:36px;height:36px;border:1px solid #ffffff32;border-radius:10px;background:#ffffff12;color:#fff;position:relative;z-index:2}.eye:hover{background:#ffffff20}.eye svg{width:18px;height:18px;display:block}
.actions{grid-column:span 5;min-height:235px;padding:23px}.section-heading{font-size:15px;letter-spacing:-.2px}.section-note{font-size:12px;margin:5px 0 17px}.action-list{gap:11px}.action-btn{min-height:72px;padding:12px;border-radius:13px}.action-btn strong{font-size:12px}.action-btn small{font-size:10px;line-height:1.4}.action-icon{width:36px;height:36px;flex:0 0 36px;border-radius:11px}.action-icon svg{display:block;width:17px;height:17px}.coming-soon{position:relative;padding-right:28px;text-align:left}.coming-soon>span:nth-child(2){min-width:0}.coming-soon .action-icon.bill{background:#fff3e6;color:#a76719}.coming-soon .action-icon.airtime{background:#edf1fb;color:#586fa8}.action-arrow{position:absolute;right:11px;color:#a4afa8;font-size:15px}.coming-soon:hover{background:#fff;border-color:#dce5de;transform:translateY(-1px)}.action-list{grid-template-columns:1fr 1fr}
.rate-card{grid-column:span 4;padding:22px 23px;background:linear-gradient(150deg,#eef7f0 0%,#fff 78%);border-color:#dfebe2}.rate-top{align-items:flex-start}.rate-eyebrow{font-size:9px;letter-spacing:1px;font-weight:750;color:var(--green);margin-bottom:5px}.rate-value{display:flex;align-items:baseline;gap:7px;white-space:nowrap;margin:21px 0 8px;letter-spacing:-.6px}.rate-value>span:first-child{font-size:15px;font-weight:650}.rate-value>b{color:#a9b6ae;font-size:15px}.rate-value strong{font-size:clamp(24px,2.5vw,31px);letter-spacing:-1px}.rate-value .rate-currency{font-size:12px;color:var(--muted);font-weight:600}.rate-caption{font-size:11px;line-height:1.65;min-height:66px}.rate-foot{align-items:center;margin-top:15px}.rate-foot strong{color:var(--green)}.live-dot{padding:5px 8px;background:#e2f1e7;border-radius:20px;font-size:9px}
.activity{grid-column:span 8;padding:22px 23px 5px}.activity-head{margin-bottom:13px}.transaction{padding:14px 0}.text-button{font-size:11px}.empty-state{padding:22px 0;font-size:12px}.status{padding:5px 9px}
@media(max-width:1000px){.shell{grid-template-columns:218px minmax(0,1fr)}main{padding-left:26px;padding-right:26px}.balance-card{grid-column:span 7}.actions{grid-column:span 5}.rate-card{grid-column:span 5}.activity{grid-column:span 7}}
@media(max-width:700px){.shell{display:block}main{padding:18px 16px 38px}.topbar{margin-bottom:24px}.welcome{gap:12px;margin-bottom:19px}.welcome h1{font-size:27px;line-height:1.14}.date-pill{white-space:normal;font-size:10px}.grid{gap:12px}.balance-card,.actions,.rate-card,.activity{grid-column:1/-1}.balance-card{min-height:216px;padding:21px}.balance-bottom{left:21px;right:21px;bottom:17px}.actions{min-height:0;padding:19px}.action-btn{min-height:70px}.rate-card{padding:18px 19px}.rate-value{margin:15px 0 7px}.rate-value strong{font-size:29px}.rate-caption{min-height:0}.activity{padding:18px 15px 3px}.transaction{grid-template-columns:minmax(110px,1fr) auto auto;gap:8px}.tx-icon{width:31px;height:31px}.amount{font-size:11px}.status{font-size:9px;padding:4px 7px}.tx-date{font-size:9px}}
@media(max-width:370px){.balance-amount{font-size:34px}.action-list{grid-template-columns:1fr}.transaction{grid-template-columns:minmax(90px,1fr) auto}.transaction .status{display:none}}
.top-actions{gap:8px}.account-chip{display:inline-flex;align-items:center;min-height:38px;padding:0 13px;background:#fff;border:1px solid var(--line);color:#42534a;border-radius:11px;font-size:11px;font-weight:650;letter-spacing:.15px;font-variant-numeric:tabular-nums}.top-icon-button{display:grid;place-items:center;width:38px;height:38px;border:1px solid var(--line);border-radius:11px;background:#fff;color:#59685f;cursor:pointer;transition:background .16s ease,border-color .16s ease,color .16s ease,transform .16s ease}.top-icon-button svg{display:block;width:17px;height:17px}.copy-icon-button:hover{background:#edf6f0;border-color:#cfe4d5;color:var(--green);transform:translateY(-1px)}.signout-icon-button{color:#9a4c42;background:#fff;border-color:#eee1df}.signout-icon-button:hover{background:#fff1ef;border-color:#e9c9c4;color:#a23930;transform:translateY(-1px)}.top-icon-button:focus-visible{outline:3px solid #126b5030;outline-offset:2px}.date-pill{color:var(--muted);font-weight:600}@media(max-width:700px){.top-actions{gap:6px}.account-chip{min-height:35px;padding:0 9px;font-size:10px}.top-icon-button{width:35px;height:35px}}
</style>
<style>
/* Landing-page design system shared by the authenticated customer dashboard. */
:root{--ink:#101211;--muted:#686d69;--line:rgba(16,18,17,.11);--paper:#fff;--canvas:#f5f5f5;--green:#101211;--soft:#eeecf8;--lavender:#b9b1e6;--violet:#2b2644;--amber:#8b5b19;--amber-bg:#fff2d5;--red:#a94137;--red-bg:#fff0ed;--shadow:0 16px 50px rgba(16,18,17,.055)}
html,body,button,input,select{font-family:"Avenir Next","Helvetica Neue",Inter,ui-sans-serif,system-ui,-apple-system,sans-serif}
body{background:var(--canvas);color:var(--ink);font-weight:450;-webkit-font-smoothing:antialiased}
.shell{max-width:none;margin:0;grid-template-columns:252px minmax(0,1fr);background:var(--canvas)}
aside{margin:12px 0 12px 12px;height:calc(100vh - 24px);position:sticky;top:12px;border:0;border-radius:24px;padding:26px 17px;background:#111312;color:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.06)}
.brand{gap:11px;padding:0 11px 35px;font-size:21px;font-weight:600;letter-spacing:-.045em}.brand-mark{width:31px;height:31px;border-radius:0;background:transparent;color:var(--lavender)}.brand-mark svg{display:block;width:100%;height:100%}.brand-word{color:#fff}
.nav-label{color:rgba(255,255,255,.36);font-size:9px;font-weight:600;letter-spacing:.14em}
.nav-item{min-height:50px;padding:8px 10px;border-radius:14px;color:rgba(255,255,255,.56);font-weight:500;transition-property:color,background-color,padding,gap;transition-duration:150ms}
.nav-item:hover{background:rgba(255,255,255,.07);color:#fff}.nav-item.active{background:var(--lavender);color:#151714;font-weight:600}
.nav-icon{width:34px;height:34px;flex-basis:34px;border-radius:10px;background:rgba(255,255,255,.07);color:rgba(255,255,255,.62);transition-property:color,background-color;transition-duration:150ms}
.nav-item:hover .nav-icon{background:rgba(255,255,255,.1);color:#fff}.nav-item.active .nav-icon{background:rgba(16,18,17,.1);color:#151714}
.profile{border-color:rgba(255,255,255,.1)}.avatar{background:var(--lavender);color:#171917}.profile-name{color:#fff;font-weight:600}.profile-sub{color:rgba(255,255,255,.42)}
main{padding:30px clamp(24px,4vw,66px) 64px}.topbar{margin-bottom:47px}.crumb{font-size:12px;color:rgba(16,18,17,.46)}.mobile-menu,.top-icon-button,.account-chip{background:rgba(255,255,255,.72);border-color:rgba(16,18,17,.09);box-shadow:0 5px 18px rgba(16,18,17,.035)}
.account-chip{color:#383d39;border-radius:999px;min-height:40px;padding:0 16px;font-weight:600}.top-icon-button{border-radius:50%;width:40px;height:40px;transition-property:color,background-color,transform;transition-duration:150ms}.top-icon-button:active,.mobile-menu:active{transform:scale(.96)}.copy-icon-button:hover{background:#fff;color:#111;border-color:rgba(16,18,17,.16);transform:none}.signout-icon-button{color:#686d69}.signout-icon-button:hover{background:#fff;color:var(--red);border-color:rgba(169,65,55,.2);transform:none}
.welcome{margin-bottom:31px}.eyebrow,.rate-eyebrow{color:#686d69;font-size:10px;font-weight:600;letter-spacing:.14em}.welcome h1{font-size:clamp(34px,4vw,54px);line-height:.98;letter-spacing:-.055em;font-weight:600}.welcome p{font-size:14px;color:var(--muted);margin-top:11px}.date-pill{border:0;background:transparent;padding:0;color:var(--muted);font-size:12px}
.grid{gap:17px}.card{border:0;border-radius:22px;box-shadow:var(--shadow),0 0 0 1px rgba(0,0,0,.045)}
.balance-card{min-height:260px;padding:28px 30px;color:#fff;background:linear-gradient(130deg,#17151f 0%,#242039 62%,#332d55 100%);border:0}
.balance-card:before{content:"";position:absolute;width:190px;height:190px;right:36px;bottom:-92px;border-radius:50%;background:var(--lavender);filter:blur(1px);opacity:.92}.balance-card:after{width:260px;height:260px;right:-84px;top:-124px;border-color:rgba(255,255,255,.1);box-shadow:0 0 0 30px rgba(255,255,255,.035),0 0 0 62px rgba(255,255,255,.02)}
.balance-card .card-label,.balance-card .balance-currency,.balance-card .balance-bottom{color:rgba(255,255,255,.6)}.balance-card .balance-bottom strong{color:#fff}.balance-card #accountStatus{color:rgba(255,255,255,.58)!important}.balance-card .balance-change{color:rgba(255,255,255,.58)!important}
.balance-amount{font-size:clamp(44px,5vw,64px);line-height:1;letter-spacing:-.055em;font-weight:600;margin-top:30px}.balance-currency{font-size:14px;font-weight:500}.balance-bottom{left:30px;right:30px;bottom:23px}.eye{width:38px;height:38px;border-radius:50%;border-color:rgba(255,255,255,.17);background:rgba(255,255,255,.08);transition-property:background-color,transform;transition-duration:150ms}.eye:hover{background:rgba(255,255,255,.15)}.eye:active{transform:scale(.96)}
.actions{min-height:260px;padding:27px}.section-heading{font-size:17px;font-weight:600;letter-spacing:-.025em}.section-note{font-size:12px;margin:6px 0 18px}.action-list{gap:10px}.action-btn{min-height:78px;border:0;border-radius:16px;background:#f5f5f1;padding:13px;box-shadow:inset 0 0 0 1px rgba(16,18,17,.055);transition-property:background-color,transform,box-shadow;transition-duration:150ms}.action-btn:hover{border-color:transparent;background:#efefe8;transform:none;box-shadow:inset 0 0 0 1px rgba(16,18,17,.09)}.action-btn:active{transform:scale(.96)}.action-btn:first-child{background:var(--lavender);box-shadow:none}.action-btn:first-child:hover{background:#cbc4f2}.action-icon,.action-icon.out,.coming-soon .action-icon.bill,.coming-soon .action-icon.airtime{width:39px;height:39px;flex-basis:39px;border-radius:50%;background:#fff;color:#151714;box-shadow:0 3px 12px rgba(16,18,17,.07)}.action-btn strong{font-size:12px;font-weight:600}.action-btn small{font-size:10px}.action-arrow{display:none}
.rate-card{padding:25px 26px;background:var(--violet);color:#fff;border:0}.rate-eyebrow{color:rgba(255,255,255,.43)}.rate-card .section-heading{color:#fff}.live-dot{background:rgba(185,177,230,.14);color:#d4cef5;padding:6px 9px}.live-dot i{background:#d4cef5}.rate-value{margin:25px 0 11px}.rate-value>b{color:rgba(255,255,255,.25)}.rate-value strong{font-size:clamp(28px,3vw,38px);font-weight:600}.rate-value .rate-currency,.rate-caption{color:rgba(255,255,255,.57)}.rate-foot{border-color:rgba(255,255,255,.12);color:rgba(255,255,255,.5)}.rate-foot strong{color:#d4cef5}
.activity{padding:25px 26px 7px}.transaction{padding:16px 0;border-color:rgba(16,18,17,.075)}.tx-icon,.tx-icon.send{border-radius:50%;background:#eeecf8;color:#2b2644}.tx-name{font-weight:600}.text-button{color:#32372f;text-decoration:underline;text-underline-offset:2px}.status{background:#eeecf8;color:#4a416f}.status.pending{background:var(--amber-bg);color:var(--amber)}.status.failed{background:var(--red-bg);color:var(--red)}.backing-status.covered{color:#4a416f;background:#eeecf8}
.empty-state{border-color:rgba(16,18,17,.075)}
.deposit-dialog{border:0;border-radius:24px;padding:28px;background:var(--paper);box-shadow:0 30px 100px rgba(16,18,17,.26)}.deposit-dialog::backdrop{background:rgba(16,18,17,.62);backdrop-filter:blur(5px)}.deposit-dialog h2{font-size:28px;line-height:1.05;letter-spacing:-.04em;font-weight:600}.deposit-close{width:38px;height:38px;border:0;border-radius:50%;background:#f0f0eb;transition-property:background-color,transform;transition-duration:150ms}.deposit-close:hover{background:#e5e5df}.deposit-close:active{transform:scale(.96)}.deposit-copy{font-size:13px}.deposit-input-wrap{height:54px;border-color:rgba(16,18,17,.13);border-radius:14px;background:#f8f8f5}.deposit-input-wrap:focus-within{box-shadow:0 0 0 3px rgba(16,18,17,.1);border-color:#555}.deposit-primary,.deposit-secondary{min-height:48px;border-radius:999px;padding:0 20px;font-size:13px;font-weight:600;transition-property:background-color,transform,opacity;transition-duration:150ms}.deposit-primary{border:0;background:#111312;color:#fff}.deposit-primary:hover:not(:disabled){background:#333633}.deposit-secondary{border:0;background:#efefe9}.deposit-secondary:hover{background:#e4e4dc}.deposit-primary:active:not(:disabled),.deposit-secondary:active{transform:scale(.96)}.quote-total{color:#111;font-size:15px}.quote-row{border-color:rgba(16,18,17,.075)}
.toast{border-radius:999px;background:#111312;color:#fff;padding:13px 20px;transition-property:opacity,transform;transition-duration:220ms}
button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid rgba(16,18,17,.2);outline-offset:3px}
.shell.sidebar-collapsed{grid-template-columns:84px minmax(0,1fr)}
@media(max-width:1000px){.shell{grid-template-columns:220px minmax(0,1fr)}.balance-card,.actions{grid-column:1/-1}.rate-card{grid-column:span 5}.activity{grid-column:span 7}}
@media(max-width:700px){.shell{display:block}.shell aside{margin:0;height:100vh;top:0;border-radius:0;width:275px;background:#111312;padding:26px 17px}.shell.mobile-open aside{transform:translateX(0)}main{padding:18px 14px 40px}.topbar{margin-bottom:30px}.welcome{margin-bottom:23px}.welcome h1{font-size:36px}.date-pill{font-size:11px}.grid{gap:12px}.balance-card,.actions,.rate-card,.activity{grid-column:1/-1}.balance-card{min-height:245px;padding:24px}.balance-card:before{width:145px;height:145px;right:20px;bottom:-77px}.balance-bottom{left:24px;right:24px;bottom:18px;line-height:1.4}.balance-amount{font-size:47px}.actions{padding:21px}.action-list{grid-template-columns:1fr 1fr}.action-btn{min-height:76px}.rate-card{padding:22px}.activity{padding:21px 17px 4px}.account-chip{max-width:138px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.deposit-dialog{padding:23px}.deposit-dialog-actions{flex-direction:column-reverse}.deposit-dialog-actions button{width:100%}}
@media(max-width:390px){.action-list{grid-template-columns:1fr}.balance-bottom .sep{display:none}.balance-bottom{flex-direction:column;align-items:flex-start;gap:2px}.topbar .crumb{display:none}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}.toast,.nav-item,.nav-icon,.action-btn,.top-icon-button,.deposit-primary,.deposit-secondary,.deposit-close,.eye{transition-duration:0ms!important}}
</style>

</head>
<body>
  <div class="shell" data-page="overview">
    <aside aria-label="Main navigation">
      <div class="brand"><span class="brand-mark"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z"/></svg></span><span class="brand-word">TandPay</span></div>
      <div class="nav-label">ACCOUNT</div>
      <a class="nav-item active" href="#overview"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg></span><span class="nav-text">Overview</span></a>
      <a class="nav-item" href="#transactions"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h15m0 0-3-3m3 3-3 3M20 16H5m0 0 3 3m-3-3 3-3"/></svg></span><span class="nav-text">Transactions</span></a>
      <a class="nav-item" href="#wallet"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 9h18m-5 5h2"/></svg></span><span class="nav-text">Wallet</span></a>
      <a class="nav-item" href="#exchange-rate"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h15m0 0-3-3m3 3-3 3M20 16H5m0 0 3 3m-3-3 3-3"/></svg></span><span class="nav-text">Exchange rate</span></a>
      <div class="side-bottom"><div class="profile"><div class="avatar" id="profileAvatar">T</div><div class="profile-copy"><div class="profile-name">TandPay account</div><div class="profile-sub">Account holder</div></div></div></div>
    </aside>
    <main>
      <header class="topbar">
        <div class="crumb-wrap"><button class="mobile-menu sidebar-toggle" id="sidebarToggle" aria-label="Toggle navigation" title="Toggle navigation">☰</button><span class="crumb">Workspace&nbsp; / &nbsp;<strong style="color:#263930;font-weight:600">Overview</strong></span></div>
        <div class="top-actions"><span class="account-chip" id="accountChip">Account loading</span><button class="top-icon-button copy-icon-button" id="copyAccountIcon" type="button" aria-label="Copy account number" title="Copy account number"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button><button class="top-icon-button signout-icon-button" id="signOut" type="button" aria-label="Sign out" title="Sign out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg></button></div>
      </header>
      <section class="welcome"><div><div class="eyebrow">ACCOUNT OVERVIEW</div><h1 id="greeting">Your TandPay wallet <span aria-hidden="true">✳</span></h1><p id="pageDescription">Track your balance and recent account activity.</p></div><div class="date-pill">Personal account</div></section>
      <section class="grid" aria-label="Account overview">
        <article class="card balance-card" data-user-views="overview wallet">
          <div class="card-head"><span class="card-label">TandPay balance</span><button class="eye" id="toggleBalance" type="button" aria-label="Hide balance" aria-pressed="false" title="Hide balance"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg></button></div>
          <div class="balance-amount" id="balance">—<span class="balance-currency">USD</span></div>
          <div class="balance-change" id="accountStatus" style="color:var(--muted)">Loading your balance…</div>
          <div class="balance-bottom"><span>Backed by demo TANDUSD on Stellar Testnet</span><span class="sep">•</span><strong>No real monetary value</strong></div>
        </article>
        <article class="card actions" data-user-views="overview wallet">
          <h2 class="section-heading">Quick actions</h2><p class="section-note">Move money or get help from TandPay.</p>
          <div class="action-list">
  <button class="action-btn" id="openDeposit"><span class="action-icon">+</span><span><strong>Add money</strong><small>Request a TZS deposit</small></span></button>
  <button class="action-btn coming-soon" type="button" data-coming-soon="Send money"><span class="action-icon out" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg></span><span><strong>Send money</strong><small>Coming soon</small></span><span class="action-arrow" aria-hidden="true">?</span></button>
  <button class="action-btn coming-soon" type="button" data-coming-soon="Pay bills"><span class="action-icon bill" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/></svg></span><span><strong>Pay bills</strong><small>Coming soon</small></span><span class="action-arrow" aria-hidden="true">?</span></button>
  <button class="action-btn coming-soon" type="button" data-coming-soon="Buy airtime"><span class="action-icon airtime" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M10 5.5h4m-3 12.5h2"/></svg></span><span><strong>Buy airtime</strong><small>Coming soon</small></span><span class="action-arrow" aria-hidden="true">?</span></button>
</div></article>
        <article class="card rate-card" id="exchange-rate" data-user-views="overview exchange-rate">
  <div class="rate-top"><div><div class="rate-eyebrow">CURRENT TANDPAY RATE</div><h2 class="section-heading">USD to TZS</h2></div><span class="live-dot"><i></i> INDICATIVE</span></div>
  <div class="rate-value"><span>1 USD</span><b>=</b><strong id="currentRate">Loading…</strong><span class="rate-currency">TZS</span></div>
  <div class="rate-caption" id="currentRateNote">Your deposit quote uses this rate. Review the fee and final USD credit before confirming.</div>
  <div class="rate-foot"><span>Fixed deposit fee</span><strong id="currentRateFee">Shown in quote</strong></div>
</article>
        <article class="card activity" id="activity" data-user-views="overview transactions">
          <div class="activity-head"><div><h2 class="section-heading">Recent activity</h2><p class="section-note" style="margin-bottom:0">Your latest account transactions</p></div></div>
          <div id="transactions"><div class="empty-state">Loading transactions…</div></div>
        </article>
      </section>
    </main>
  </div>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <dialog class="deposit-dialog" id="depositDialog" aria-labelledby="depositTitle">
    <form id="depositForm">
      <div class="deposit-dialog-head"><div><div class="eyebrow">ADD MONEY</div><h2 id="depositTitle">Request a deposit</h2></div><button class="deposit-close" type="button" id="closeDeposit" aria-label="Close">×</button></div>
      <p class="deposit-copy">Choose the TZS amount. Review the fee, rate and estimated USD credit before requesting a mobile-money prompt.</p>
      <label class="deposit-label" for="depositAmount">Amount in TZS</label><div class="deposit-input-wrap"><span>TZS</span><input id="depositAmount" name="amountTzs" type="number" inputmode="numeric" min="500" max="2000000" step="1" required placeholder="10,000"></div>
      <small class="deposit-hint">Minimum TZS 500 · Maximum TZS 2,000,000</small>
      <button class="deposit-primary" id="getDepositQuote" type="submit">Show deposit quote</button>
    </form>
    <section class="quote-panel" id="quotePanel" hidden aria-live="polite">
      <h3>Review your deposit</h3>
      <div class="quote-row"><span>You will pay</span><strong id="quoteAmount"></strong></div>
      <div class="quote-row"><span>Collection provider</span><strong id="quoteChannel">Snippe</strong></div>
      <div class="quote-row"><span>TandPay fee</span><strong id="quoteFee"></strong></div>
      <div class="quote-row"><span>Agreed rate</span><strong id="quoteRate"></strong></div>
      <div class="quote-row quote-total"><span>Estimated USD balance</span><strong id="quoteUsd"></strong></div>
      <p class="quote-footnote" id="quoteFootnote">Snippe will send a payment prompt to your registered mobile number. The demo USD balance updates only after Snippe collection and TANDUSD settlement on Stellar testnet both confirm.</p>
      <p class="quote-feedback" id="quoteFeedback" role="status" aria-live="polite"></p>
      <div class="deposit-dialog-actions"><button class="deposit-secondary" id="editDeposit" type="button">Change amount</button><button class="deposit-primary" id="confirmDeposit" type="button" disabled>Confirm and send prompt</button></div>
    </section>
    <section class="deposit-success" id="depositSuccess" aria-live="polite" hidden>
      <div class="success-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg></div>
      <p class="success-kicker">MOBILE MONEY REQUEST</p>
      <h3>Prompt sent to your phone</h3>
      <p class="success-intro">Approve the USSD prompt on your phone with your mobile-money PIN. Your balance will update after Snippe confirms the payment and TANDUSD settles on Stellar testnet.</p>
      <div class="success-status"><span>Waiting for your approval</span><strong>Pending</strong></div>
      <div class="success-details">
        <div class="success-detail"><span>Amount to pay</span><strong id="successAmount"></strong></div>
        <div class="success-detail"><span>Estimated USD balance</span><strong id="successCredit"></strong></div>
        <div class="success-detail"><span>Prompt sent to</span><strong id="successPhone"></strong></div>
        <div class="success-detail"><span>Reference</span><div class="success-reference"><code id="successReference"></code><button class="copy-reference" id="copyDepositReference" type="button">Copy</button></div></div>
      </div>
      <p class="success-note">The deposit is not complete yet. Keep the reference if you need help, and avoid starting another request for this payment.</p>
      <div class="success-actions"><button class="deposit-primary" id="finishDeposit" type="button">Done</button></div>
    </section>
  </dialog>

  <script>
    const usd = value => '$' + (Number(BigInt(value) / 10000n) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let currentUserPage = 'overview'; let accountFirstName = ''; let accountNumberValue = '';
    function renderCustomerPage(page, writeHash = true) {
      const validPages = ['overview', 'transactions', 'wallet', 'exchange-rate'];
      currentUserPage = validPages.includes(page) ? page : 'overview';
      const shell = document.querySelector('.shell'); shell.dataset.page = currentUserPage;
      document.querySelectorAll('.nav-item').forEach(link => {
        const active = link.hash === '#' + currentUserPage; link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
      });
      const hour = new Date().getHours(); const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      const titles = { overview: accountFirstName ? greeting + ', ' + accountFirstName : 'Your TandPay wallet', transactions: 'Transactions', wallet: 'Wallet', 'exchange-rate': 'Exchange rate' };
      const descriptions = { overview: 'Track your balance and recent account activity.', transactions: 'Review deposits and other activity on your TandPay account.', wallet: 'View your TandPay balance and add money to your account.', 'exchange-rate': 'Review the conversion information shown before you confirm a deposit.' };
      document.getElementById('greeting').textContent = titles[currentUserPage];
      document.getElementById('pageDescription').textContent = descriptions[currentUserPage];
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (writeHash) history.replaceState(null, '', '#' + currentUserPage);
    }
    const tzs = value => Number(BigInt(value)).toLocaleString('en-US') + ' TZS';
    const safeText = value => String(value).replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]);
    async function loadDashboard() {
      try {
        const response = await fetch('/api/dashboard');
        const data = await response.json();
        if (response.status === 401) { window.location.assign('/login'); return; }
        if (!response.ok) throw new Error(data.error || 'Account data unavailable.');
        document.getElementById('currentRate').textContent = Number(data.pricing.effectiveRateTzsPerUsd).toLocaleString('en-US');
        document.getElementById('currentRateNote').textContent = 'TandPay spread: ' + data.pricing.spreadBps + ' bps. Reference: 1 USD = ' + Number(data.pricing.marketRateTzsPerUsd).toLocaleString('en-US') + ' TZS. Review your final quote before paying.';
        document.getElementById('currentRateFee').textContent = tzs(data.pricing.fixedFeeTzs);
        const balanceElement = document.getElementById('balance');
        balanceElement.dataset.value = data.usdMicroBalance;
        if (balanceElement.dataset.hidden !== 'true') balanceElement.innerHTML = safeText(usd(data.usdMicroBalance)) + '<span class="balance-currency">USD</span>';
        document.getElementById('accountStatus').textContent = 'USD display balance · settled as demo TANDUSD on Stellar Testnet';
        accountNumberValue = data.account.accountNumber || '';
        const accountShort = accountNumberValue.length > 12 ? accountNumberValue.slice(0, 7) + '\u2026' + accountNumberValue.slice(-4) : accountNumberValue;
        document.getElementById('accountChip').textContent = accountShort ? 'Account ' + accountShort : 'TandPay account';
        document.querySelector('.profile-name').textContent = data.account.displayName;
        document.querySelector('.profile-sub').textContent = 'Account holder';
        document.getElementById('profileAvatar').textContent = data.account.displayName.trim().split(/\\s+/).map(name => name[0]).slice(0, 2).join('').toUpperCase();
        accountFirstName = String(data.account.displayName || '').trim().split(/\\s+/)[0];
        renderCustomerPage(currentUserPage, false);
        const list = document.getElementById('transactions');
        if (data.recentTransactions.length === 0) { list.innerHTML = '<div class="empty-state">No transactions for your account yet.</div>'; return; }
        list.innerHTML = data.recentTransactions.map(tx => {
          const deposit = tx.kind === 'DEPOSIT';
          const completed = tx.status === 'COMPLETED';
          const failed = ['FAILED', 'EXPIRED', 'FAILED_REFUNDED'].includes(tx.status);
          const statusLabels = { COLLECTION_PENDING: 'Awaiting payment', COMPLETED: 'Credited', FAILED: 'Failed', EXPIRED: 'Expired', FAILED_REFUNDED: 'Refunded' };
          const status = safeText(statusLabels[tx.status] || tx.status.replaceAll('_', ' ').toLowerCase().replace(/\\b\\w/g, letter => letter.toUpperCase()));
          const date = new Date(tx.createdAt).toLocaleString();
          const amount = deposit ? (completed ? '+' + usd(tx.usdMicro) : failed ? 'Not credited' : 'Pending') : '−' + usd(tx.usdMicro);
          const statusClass = completed ? '' : failed ? ' failed' : ' pending';
          const explorer = tx.chainTxHash ? '<a class="text-button" target="_blank" rel="noopener noreferrer" href="https://stellar.expert/explorer/testnet/tx/' + encodeURIComponent(tx.chainTxHash) + '">View testnet transaction</a>' : '';
          return '<div class="transaction"><div class="tx-main"><span class="tx-icon ' + (deposit ? '' : 'send') + '">' + (deposit ? '↓' : '↗') + '</span><span><span class="tx-name">' + (deposit ? completed ? 'USD balance added' : 'Deposit request' : 'Send / cash out') + '</span><span class="tx-date">' + safeText(date) + ' ' + explorer + '</span></span></div><span class="tx-method">' + safeText(tx.kind) + '</span><span class="amount">' + amount + '<small>' + tzs(tx.tzsAmount) + '</small></span><span class="status' + statusClass + '">' + status + '</span></div>';
        }).join('');
      } catch (error) {
        document.getElementById('accountStatus').textContent = error.message;
        document.getElementById('transactions').innerHTML = '<div class="empty-state">Could not load your account. ' + safeText(error.message) + '</div>';
      }
    }
    loadDashboard();
    window.setInterval(loadDashboard, 10000);
    const toast = document.getElementById('toast'); let toastTimer;
    const depositDialog = document.getElementById('depositDialog');
    let activeQuote = null;
    let collectionStarted = false;
    const depositFeedback = document.getElementById('quoteFeedback');
    document.getElementById('openDeposit').addEventListener('click', () => {
      activeQuote = null;
      collectionStarted = false;
      document.getElementById('depositForm').hidden = false;
      document.getElementById('quotePanel').hidden = true;
      document.getElementById('depositSuccess').hidden = true;
      document.getElementById('depositTitle').textContent = 'Request a deposit';
      document.getElementById('depositAmount').value = '';
      document.getElementById('confirmDeposit').disabled = true;
      document.getElementById('confirmDeposit').textContent = 'Confirm and send prompt';
      document.getElementById('editDeposit').textContent = 'Change amount';
      depositFeedback.classList.remove('success');
      depositFeedback.textContent = '';
      document.getElementById('copyDepositReference').textContent = 'Copy';
      depositDialog.showModal();
    });
    document.getElementById('closeDeposit').addEventListener('click', () => depositDialog.close());
    document.getElementById('finishDeposit').addEventListener('click', () => depositDialog.close());
    document.getElementById('copyDepositReference').addEventListener('click', async () => {
      const reference = document.getElementById('successReference').textContent;
      try {
        await navigator.clipboard.writeText(reference);
        document.getElementById('copyDepositReference').textContent = 'Copied';
      } catch {
        toast.textContent = 'Payment reference: ' + reference; toast.classList.add('show'); clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
      }
    });
    document.getElementById('editDeposit').addEventListener('click', () => {
      if (collectionStarted) { depositDialog.close(); return; }
      activeQuote = null;
      document.getElementById('quotePanel').hidden = true;
      document.getElementById('confirmDeposit').disabled = true;
      depositFeedback.textContent = '';
      document.getElementById('depositAmount').focus();
    });
    document.getElementById('depositForm').addEventListener('submit', async event => {
      event.preventDefault();
      const button = document.getElementById('getDepositQuote');
      button.disabled = true; button.textContent = 'Preparing quote…'; depositFeedback.textContent = '';
      try {
        const response = await fetch('/api/deposits/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amountTzs: Number(document.getElementById('depositAmount').value) }) });
        const quote = await response.json();
        if (!response.ok) throw new Error(quote.error || 'Could not prepare a deposit quote.');
        activeQuote = quote;
        document.getElementById('quoteAmount').textContent = tzs(quote.amountTzs);
        document.getElementById('quoteChannel').textContent = quote.collectionProvider || 'Snippe';
        document.getElementById('quoteFee').textContent = tzs(quote.feeTzs);
        const rate = Number(quote.rateTzsPerUsd).toLocaleString('en-US');
        document.getElementById('quoteRate').textContent = '1 USD = ' + rate + ' TZS' + (quote.spreadBps ? ' · includes TandPay spread' : '');
        document.getElementById('quoteUsd').textContent = usd(quote.usdMicro);
        const expiry = new Date(quote.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        document.getElementById('quoteFootnote').textContent = 'Quote expires at ' + expiry + '. Snippe will request payment on your TandPay mobile number. Your demo USD balance updates after Snippe confirms payment and TANDUSD settles on Stellar testnet.';
        document.getElementById('quotePanel').hidden = false;
        document.getElementById('confirmDeposit').disabled = !quote.canConfirm;
        if (!quote.canConfirm) depositFeedback.textContent = 'Deposits require complete Snippe collection and TANDUSD testnet configuration.';
      } catch (error) { depositFeedback.textContent = error.message; }
      finally { button.disabled = false; button.textContent = 'Show deposit quote'; }
    });
    document.getElementById('confirmDeposit').addEventListener('click', async event => {
      if (!activeQuote) return;
      const button = event.currentTarget; button.disabled = true; button.textContent = 'Requesting payment…'; depositFeedback.textContent = '';
      try {
        const response = await fetch('/api/deposits/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteId: activeQuote.quoteId }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not start the payment request.');
        collectionStarted = true;
        const sentQuote = activeQuote;
        activeQuote = null;
        document.getElementById('depositForm').hidden = true;
        document.getElementById('quotePanel').hidden = true;
        document.getElementById('depositTitle').textContent = 'Payment request sent';
        document.getElementById('successAmount').textContent = tzs(sentQuote.amountTzs);
        document.getElementById('successCredit').textContent = usd(sentQuote.usdMicro);
        document.getElementById('successPhone').textContent = 'Ending ' + String(result.phoneHint || '').slice(-3);
        document.getElementById('successReference').textContent = result.reference || 'Unavailable';
        document.getElementById('depositSuccess').hidden = false;
        document.getElementById('copyDepositReference').textContent = 'Copy';
        depositDialog.scrollTop = 0;
        loadDashboard();
      } catch (error) { depositFeedback.textContent = error.message; button.disabled = false; }
      finally { if (!collectionStarted) button.textContent = 'Confirm and send prompt'; }
    });
    document.getElementById('sidebarToggle').addEventListener('click', () => {
      const shell = document.querySelector('.shell');
      if (window.matchMedia('(max-width: 700px)').matches) shell.classList.toggle('mobile-open');
      else { shell.classList.toggle('sidebar-collapsed'); localStorage.setItem('tandpaySidebarCollapsed', String(shell.classList.contains('sidebar-collapsed'))); }
    });
    if (localStorage.getItem('tandpaySidebarCollapsed') === 'true') document.querySelector('.shell').classList.add('sidebar-collapsed');
    document.querySelectorAll('.nav-item').forEach(link => link.addEventListener('click', event => { event.preventDefault(); document.querySelector('.shell').classList.remove('mobile-open'); renderCustomerPage(link.hash.slice(1)); })); renderCustomerPage(location.hash.slice(1), false);
    document.querySelector('.shell').addEventListener('click', event => { if (event.target === event.currentTarget && window.matchMedia('(max-width: 700px)').matches) event.currentTarget.classList.remove('mobile-open'); });

    document.getElementById('signOut').addEventListener('click', async () => {
      await fetch('/api/logout', { method: 'POST' }); window.location.assign('/login');
    });
    const welcome = sessionStorage.getItem('tandpayWelcome');
    if (welcome) {
      try {
        const account = JSON.parse(welcome);
        toast.textContent = 'Welcome to TandPay, ' + account.displayName + '. Your account number is ' + account.accountNumber + '.';
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 5000);
      } finally { sessionStorage.removeItem('tandpayWelcome'); }
    }
    document.querySelectorAll('[data-message]').forEach(button => button.addEventListener('click', () => {
      toast.textContent = button.dataset.message; toast.classList.add('show'); clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
    }));
    const eyeOpen = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>';
    const eyeClosed = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 3 18 18M10.6 6.2A10.5 10.5 0 0 1 12 6c6.4 0 10 6 10 6a15 15 0 0 1-3.1 3.6M6.2 6.2C3.5 7.8 2 12 2 12s3.6 6 10 6c1.2 0 2.3-.2 3.3-.6"/></svg>';
    document.getElementById('toggleBalance').addEventListener('click', event => {
      const balance = document.getElementById('balance'); const hidden = balance.dataset.hidden === 'true';
      balance.innerHTML = hidden ? safeText(usd(balance.dataset.value || '0')) + '<span class="balance-currency">USD</span>' : '\\u2022\\u2022\\u2022\\u2022\\u2022\\u2022<span class="balance-currency">USD</span>';
      balance.dataset.hidden = String(!hidden);
      event.currentTarget.setAttribute('aria-label', hidden ? 'Hide balance' : 'Show balance');
      event.currentTarget.setAttribute('title', hidden ? 'Hide balance' : 'Show balance');
      event.currentTarget.setAttribute('aria-pressed', String(!hidden));
      event.currentTarget.innerHTML = hidden ? eyeOpen : eyeClosed;
    });
    async function copyAccountNumber() {
      if (!accountNumberValue) { toast.textContent = 'Account number is still loading.'; }
      else {
        try { await navigator.clipboard.writeText(accountNumberValue); toast.textContent = 'Account number copied.'; }
        catch { toast.textContent = 'Your account number is ' + accountNumberValue; }
      }
      toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
    }
    document.getElementById('copyAccountIcon').addEventListener('click', copyAccountNumber);
    document.querySelectorAll('[data-coming-soon]').forEach(button => button.addEventListener('click', () => { toast.textContent = button.dataset.comingSoon + ' is coming soon.'; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2600); }));
  </script>
</body>
</html>`;

if (process.env.NODE_ENV !== "test") {
  app.listen({ host: env.HOST, port: env.PORT }).catch((error: unknown) => {
    app.log.error(error);
    process.exit(1);
  });
}
