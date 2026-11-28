import { randomUUID } from "node:crypto";

export type TemboChannel = "TZ-AIRTEL-C2B" | "TZ-TIGO-C2B" | "TZ-HALOTEL-C2B" | "TZ-VODACOM-C2B";

export interface TemboCollectionConfig {
  accountId: string;
  secretKey: string;
  baseUrl: string;
  channel: TemboChannel;
  callbackUrl: string;
  fetcher?: typeof fetch;
}

export interface TemboCollectionRequest {
  idempotencyKey: string;
  reference: string;
  msisdn: string;
  amount: number;
  narration: string;
}

export interface TemboCollectionResponse {
  id: string;
  idempotencyKey: string;
  reference: string;
  channel: TemboChannel;
  msisdn: string;
  amount: number;
  status: string;
  statusCode?: string;
  channelReference?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export class TemboClient {
  private readonly fetcher: typeof fetch;
  private readonly baseUrl: string;

  constructor(private readonly config: TemboCollectionConfig) {
    const base = new URL(config.baseUrl);
    if (base.protocol !== "https:" && base.hostname !== "localhost") throw new RangeError("Tembo API URL must use HTTPS");
    if (!config.accountId.trim() || !config.secretKey.trim()) throw new RangeError("Tembo account credentials are required");
    const callback = new URL(config.callbackUrl);
    if (callback.protocol !== "https:" && callback.hostname !== "localhost") throw new RangeError("Tembo callback URL must use HTTPS");
    this.baseUrl = base.toString().replace(/\/$/, "");
    this.fetcher = config.fetcher ?? fetch;
  }

  async createCollection(input: TemboCollectionRequest): Promise<TemboCollectionResponse> {
    if (!/^[A-Za-z0-9-]{1,36}$/.test(input.idempotencyKey)) throw new RangeError("Tembo idempotency key must contain at most 36 letters, digits, or hyphens");
    if (!input.reference.trim() || input.reference.length > 64) throw new RangeError("Tembo reference must contain 1-64 characters");
    if (!/^255[67]\d{8}$/.test(input.msisdn)) throw new RangeError("Tembo requires a Tanzania mobile number beginning with 255");
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new RangeError("Tembo collection amount must be a positive whole number of TZS");

    const requestId = randomUUID();
    const response = await this.fetcher(`${this.baseUrl}/v2/collection`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-account-id": this.config.accountId,
        "x-secret-key": this.config.secretKey,
        "x-request-id": requestId,
      },
      body: JSON.stringify({
        idempotencyKey: input.idempotencyKey,
        reference: input.reference,
        channel: this.config.channel,
        msisdn: input.msisdn,
        amount: input.amount,
        narration: input.narration,
        callbackUrl: this.config.callbackUrl,
      }),
    });
    const payload = await response.json().catch(() => null) as unknown;
    if (!response.ok) {
      // Keep diagnostics useful without logging/returning the response body, which may contain PII.
      const reason = payload && typeof payload === "object" && "reason" in payload &&
        typeof payload.reason === "string" && /^[A-Z0-9_]{1,64}$/.test(payload.reason)
        ? payload.reason
        : undefined;
      throw new Error(`Tembo collection request failed (HTTP ${response.status}${reason ? `; ${reason}` : ""}; request ${requestId})`);
    }
    const parsed = parseCollection(payload);
    if (!parsed) throw new Error("Tembo returned an invalid collection response");
    if (parsed.idempotencyKey !== input.idempotencyKey || parsed.reference !== input.reference || parsed.amount !== input.amount || parsed.msisdn !== input.msisdn || parsed.channel !== this.config.channel) {
      throw new Error("Tembo collection response did not match the request");
    }
    return parsed;
  }
}

function parseCollection(payload: unknown): TemboCollectionResponse | null {
  if (!payload || typeof payload !== "object") return null;
  const value = payload as Record<string, unknown>;
  const channels: TemboChannel[] = ["TZ-AIRTEL-C2B", "TZ-TIGO-C2B", "TZ-HALOTEL-C2B", "TZ-VODACOM-C2B"];
  if (typeof value.id !== "string" || !value.id || typeof value.idempotencyKey !== "string" ||
      typeof value.reference !== "string" || typeof value.msisdn !== "string" || !Number.isSafeInteger(value.amount) ||
      typeof value.status !== "string" || typeof value.channel !== "string" || !channels.includes(value.channel as TemboChannel)) return null;
  return {
    id: value.id, idempotencyKey: value.idempotencyKey, reference: value.reference,
    channel: value.channel as TemboChannel, msisdn: value.msisdn, amount: value.amount as number,
    status: value.status, statusCode: typeof value.statusCode === "string" ? value.statusCode : undefined,
    channelReference: typeof value.channelReference === "string" ? value.channelReference : null,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : undefined,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : undefined,
  };
}

export function temboConfigReady(config: {
  enabled?: boolean; accountId?: string; secretKey?: string; baseUrl?: string; channel?: string; callbackUrl?: string; webhookToken?: string;
}): config is { enabled: true; accountId: string; secretKey: string; baseUrl: string; channel: TemboChannel; callbackUrl: string; webhookToken: string } {
  return Boolean(config.enabled && config.accountId && config.secretKey && config.baseUrl && config.channel && config.callbackUrl && config.webhookToken);
}

export function withTemboCallbackToken(callbackUrl: string, token: string): string {
  const url = new URL(callbackUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new RangeError("Tembo callback URL must use HTTPS");
  url.searchParams.set("token", token);
  return url.toString();
}
