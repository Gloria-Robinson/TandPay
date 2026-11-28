import { WhatsAppClient as KapsoCloudClient } from "@kapso/whatsapp-cloud-api";

export interface WhatsAppClientConfig {
  apiKey: string;
  phoneNumberId: string;
  apiBaseUrl: string;
  graphApiVersion: string;
  fetcher?: typeof fetch;
}

function normalizeRecipient(to: string): string {
  if (!/^\+?255[67]\d{8}$/.test(to)) throw new RangeError("WhatsApp recipient must be a Tanzania mobile number");
  return `+${to.replace(/^\+/, "")}`;
}

export class WhatsAppClient {
  private readonly client: KapsoCloudClient;

  constructor(private readonly config: WhatsAppClientConfig) {
    if (!/^v\d+\.\d+$/.test(config.graphApiVersion)) throw new RangeError("Set a supported WhatsApp Graph API version");
    const baseUrl = new URL(config.apiBaseUrl);
    if (baseUrl.protocol !== "https:") throw new RangeError("Kapso API base URL must use HTTPS");
    this.client = new KapsoCloudClient({
      baseUrl: `${baseUrl.origin}/meta/whatsapp`,
      kapsoApiKey: config.apiKey,
      graphVersion: config.graphApiVersion,
      ...(config.fetcher ? { fetch: config.fetcher } : {}),
    });
  }

  async sendText(to: string, text: string): Promise<void> {
    const recipient = normalizeRecipient(to);
    if (!text.trim() || text.length > 4096) throw new RangeError("WhatsApp message must contain 1-4096 characters");
    await this.client.messages.sendText({
      phoneNumberId: this.config.phoneNumberId,
      to: recipient,
      body: text,
      previewUrl: false,
    });
  }

  async sendTemplate(to: string, name: string, language: string, bodyParameters: string[] = []): Promise<void> {
    const recipient = normalizeRecipient(to);
    if (!/^[a-z0-9_]{1,512}$/.test(name)) throw new RangeError("WhatsApp template name is invalid");
    if (!/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)) throw new RangeError("WhatsApp template language is invalid");
    if (bodyParameters.some((parameter) => !parameter || parameter.length > 1024)) throw new RangeError("WhatsApp template parameter is invalid");
    await this.client.messages.sendTemplate({
      phoneNumberId: this.config.phoneNumberId,
      to: recipient,
      template: {
        name,
        language: { code: language },
        ...(bodyParameters.length ? { components: [{ type: "body", parameters: bodyParameters.map((text) => ({ type: "text", text })) }] } : {}),
      },
    });
  }
}
