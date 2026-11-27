import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1).default("postgresql://USER:PASSWORD@localhost:5432/paylo?schema=public"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  SNIPPE_API_KEY: z.string().optional(),
  SNIPPE_WEBHOOK_SECRET: z.string().optional(),
  SNIPPE_BASE_URL: z.string().url().default("https://api.snippe.sh"),
  SNIPPE_WEBHOOK_URL: z.string().url().optional(),
  SNIPPE_TEST_MODE: z.enum(["true", "false"]).default("false"),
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
