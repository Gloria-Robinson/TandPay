export interface WhatsAppClientConfig {
  accessToken: string;
  phoneNumberId: string;
  graphApiVersion: string;
  fetcher?: typeof fetch;
}

function normalizeRecipient(to: string): string {
  if (!/^\+?255[67]\d{8}$/.test(to)) throw new RangeError("WhatsApp recipient must be a Tanzania mobile number");
  return to.replace(/^\+/, "");
}

export class WhatsAppClient {
  private readonly fetcher: typeof fetch;

  constructor(private readonly config: WhatsAppClientConfig) {
    if (!/^v\d+\.\d+$/.test(config.graphApiVersion)) throw new RangeError("Set a supported WhatsApp Graph API version");
    this.fetcher = config.fetcher ?? fetch;
  }

  async sendText(to: string, text: string): Promise<void> {
    const recipient = normalizeRecipient(to);
    if (!text.trim() || text.length > 4096) throw new RangeError("WhatsApp message must contain 1-4096 characters");
    await this.send({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "text",
      text: { preview_url: false, body: text },
    });
  }

  async sendTemplate(to: string, name: string, language: string, bodyParameters: string[] = []): Promise<void> {
    const recipient = normalizeRecipient(to);
    if (!/^[a-z0-9_]{1,512}$/.test(name)) throw new RangeError("WhatsApp template name is invalid");
    if (!/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)) throw new RangeError("WhatsApp template language is invalid");
    if (bodyParameters.some((parameter) => !parameter || parameter.length > 1024)) throw new RangeError("WhatsApp template parameter is invalid");
    await this.send({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "template",
      template: {
        name,
        language: { code: language },
        ...(bodyParameters.length ? { components: [{ type: "body", parameters: bodyParameters.map((text) => ({ type: "text", text })) }] } : {}),
      },
    });
  }

  private async send(body: Record<string, unknown>): Promise<void> {
    const response = await this.fetcher(`https://graph.facebook.com/${this.config.graphApiVersion}/${encodeURIComponent(this.config.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.config.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`WhatsApp Cloud API returned HTTP ${response.status}`);
  }
}
