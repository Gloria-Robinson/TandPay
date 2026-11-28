import { z } from "zod";

const providerEnvelope = <T extends z.ZodTypeAny>(data: T) => z.object({
  status: z.literal("success"),
  code: z.number().int(),
  data,
});

const paymentResponseSchema = providerEnvelope(z.object({
  reference: z.string().min(1),
  status: z.enum(["pending", "completed", "failed", "voided", "expired"]),
  amount: z.object({ currency: z.literal("TZS"), value: z.number().int().nonnegative() }),
}));

const balanceResponseSchema = providerEnvelope(z.object({
  available: z.object({ currency: z.literal("TZS"), value: z.number().int().nonnegative() }),
  balance: z.object({ currency: z.literal("TZS"), value: z.number().int().nonnegative() }),
}));

const feeResponseSchema = providerEnvelope(z.object({
  amount: z.number().int().nonnegative(),
  fee_amount: z.number().int().nonnegative(),
  total_amount: z.number().int().nonnegative(),
  currency: z.literal("TZS"),
}));

const payoutResponseSchema = providerEnvelope(z.object({
  reference: z.string().min(1),
  status: z.enum(["pending", "completed", "failed", "reversed"]),
}));

export interface SnippeConfig {
  apiKey: string;
  baseUrl?: string;
  fetcher?: typeof fetch;
}

export interface CollectionRequest {
  amountTzs: number;
  phoneNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  idempotencyKey: string;
  webhookUrl: string;
  metadata?: Record<string, string>;
}

export interface PayoutRequest {
  amountTzs: number;
  recipientPhone: string;
  recipientName: string;
  idempotencyKey: string;
  webhookUrl: string;
  narration?: string;
}

export class SnippeError extends Error {
  constructor(message: string, readonly status: number, readonly providerCode?: string) {
    super(message);
    this.name = "SnippeError";
  }
}

function validateAmount(amount: number, minimum: number): void {
  if (!Number.isSafeInteger(amount) || amount < minimum) throw new RangeError(`Amount must be an integer of at least ${minimum} TZS`);
}

function validateIdempotencyKey(key: string): void {
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(key)) throw new RangeError("Idempotency key must be 1–30 safe characters");
}

function validateWebhookUrl(value: string): void {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new RangeError("Snippe webhook URL must be a valid HTTPS URL"); }
  if (url.protocol !== "https:" || value.length > 500) {
    throw new RangeError("Snippe webhook URL must use HTTPS and be no longer than 500 characters");
  }
}

function providerPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").replace(/^0/, "255");
  if (!/^255[67]\d{8}$/.test(digits)) throw new RangeError("Use a valid Tanzania mobile number");
  return digits;
}

export class SnippeClient {
  private readonly baseUrl: string;
  private readonly fetcher: typeof fetch;

  constructor(private readonly config: SnippeConfig) {
    this.baseUrl = (config.baseUrl ?? "https://api.snippe.sh").replace(/\/$/, "");
    this.fetcher = config.fetcher ?? fetch;
  }

  private async request<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
    const response = await this.fetcher(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.config.apiKey}`,
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const err = z.object({ error_code: z.string().optional(), message: z.string().optional() }).safeParse(body);
      throw new SnippeError(err.success ? err.data.message ?? "Snippe request failed" : "Snippe request failed", response.status, err.success ? err.data.error_code : undefined);
    }
    return schema.parse(body);
  }

  async createCollection(input: CollectionRequest): Promise<z.infer<typeof paymentResponseSchema>["data"]> {
    validateAmount(input.amountTzs, 500);
    validateIdempotencyKey(input.idempotencyKey);
    validateWebhookUrl(input.webhookUrl);
    const response = await this.request("/v1/payments", paymentResponseSchema, {
      method: "POST",
      headers: { "idempotency-key": input.idempotencyKey },
      body: JSON.stringify({
        payment_type: "mobile",
        details: { amount: input.amountTzs, currency: "TZS" },
        phone_number: providerPhone(input.phoneNumber),
        customer: { firstname: input.firstName, lastname: input.lastName, email: input.email },
        webhook_url: input.webhookUrl,
        ...(input.metadata ? { metadata: input.metadata } : {}),
      }),
    });
    return response.data;
  }

  async getBalance(): Promise<{ availableTzs: number; balanceTzs: number }> {
    const response = await this.request("/v1/payments/balance", balanceResponseSchema);
    return { availableTzs: response.data.available.value, balanceTzs: response.data.balance.value };
  }

  async getPayoutFee(amountTzs: number): Promise<{ amountTzs: number; feeTzs: number; totalTzs: number }> {
    validateAmount(amountTzs, 5_000);
    const response = await this.request(`/v1/payouts/fee?amount=${amountTzs}`, feeResponseSchema);
    return { amountTzs: response.data.amount, feeTzs: response.data.fee_amount, totalTzs: response.data.total_amount };
  }

  async createPayout(input: PayoutRequest): Promise<z.infer<typeof payoutResponseSchema>["data"]> {
    validateAmount(input.amountTzs, 5_000);
    validateIdempotencyKey(input.idempotencyKey);
    validateWebhookUrl(input.webhookUrl);
    const [fee, balance] = await Promise.all([this.getPayoutFee(input.amountTzs), this.getBalance()]);
    if (fee.totalTzs > balance.availableTzs) throw new RangeError("Snippe balance is insufficient for payout plus fee");
    const response = await this.request("/v1/payouts/send", payoutResponseSchema, {
      method: "POST",
      headers: { "idempotency-key": input.idempotencyKey },
      body: JSON.stringify({
        amount: input.amountTzs,
        channel: "mobile",
        recipient_phone: providerPhone(input.recipientPhone),
        recipient_name: input.recipientName,
        narration: input.narration,
        webhook_url: input.webhookUrl,
      }),
    });
    return response.data;
  }
}
