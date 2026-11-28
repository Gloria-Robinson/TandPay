import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1).default("postgresql://USER:PASSWORD@localhost:5432/tandpay?schema=public"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  TEMBO_ACCOUNT_ID: z.preprocess((value) => value === "" ? undefined : value, z.string().optional()),
  TEMBO_SECRET_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().optional()),
  TEMBO_COLLECTIONS_ENABLED: z.enum(["true", "false"]).default("false"),
  WHATSAPP_DEPOSITS_ENABLED: z.enum(["true", "false"]).default("false"),
  TEMBO_BASE_URL: z.preprocess((value) => value === "" ? undefined : value, z.string().url().optional()),
  TEMBO_COLLECTION_CHANNEL: z.preprocess((value) => value === "" ? undefined : value, z.enum(["TZ-AIRTEL-C2B", "TZ-TIGO-C2B", "TZ-HALOTEL-C2B", "TZ-VODACOM-C2B"]).optional()),
  TEMBO_COLLECTION_CALLBACK_URL: z.preprocess((value) => value === "" ? undefined : value, z.string().url().optional()),
  TEMBO_WEBHOOK_TOKEN: z.preprocess((value) => value === "" ? undefined : value, z.string().min(32).optional()),
  SNIPPE_API_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().optional()),
  SNIPPE_WEBHOOK_SECRET: z.preprocess((value) => value === "" ? undefined : value, z.string().optional()),
  SNIPPE_COLLECTIONS_ENABLED: z.enum(["true", "false"]).default("false"),
  SNIPPE_BASE_URL: z.preprocess((value) => value === "" ? undefined : value, z.string().url().default("https://api.snippe.sh")),
  SNIPPE_WEBHOOK_URL: z.preprocess((value) => value === "" ? undefined : value, z.string().url().optional()),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_GRAPH_API_VERSION: z.string().regex(/^v\d+\.\d+$/).optional(),
  WHATSAPP_DEPOSIT_TEMPLATE_NAME: z.string().regex(/^[a-z0-9_]{1,512}$/).optional(),
  WHATSAPP_DEPOSIT_TEMPLATE_LANGUAGE: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/).optional(),
  STELLAR_NETWORK: z.literal("testnet").default("testnet"),
  STELLAR_TREASURY_SECRET: z.string().optional(),
  DEMO_RATE_TZS_PER_USD: z.coerce.number().int().positive().default(2550),
  DEMO_SPREAD_BPS: z.coerce.number().int().min(0).max(9999).default(0),
  DEMO_FEE_TZS: z.coerce.number().int().min(0).max(499).default(0),
  ADMIN_USERNAME: z.string().min(3).optional(),
  ADMIN_PASSWORD_HASH: z.string().optional(),
});

export const env = schema.parse(process.env);
