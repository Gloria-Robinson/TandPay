# Kapso WhatsApp setup

TandPay receives Kapso v2 events at `POST /webhooks/whatsapp` and sends replies through the official `@kapso/whatsapp-cloud-api` SDK.

## Configuration

Connect a WhatsApp number in Kapso, then set these private values in `.env`:

```dotenv
KAPSO_API_KEY=
KAPSO_PHONE_NUMBER_ID=597907523413541
KAPSO_WEBHOOK_SECRET=
KAPSO_WEBHOOK_URL=https://your-public-host.example/webhooks/whatsapp
KAPSO_API_BASE_URL=https://api.kapso.ai
META_GRAPH_VERSION=v24.0
WHATSAPP_DEPOSITS_ENABLED=true
```

`KAPSO_PHONE_NUMBER_ID` is the phone-number ID, not the WhatsApp Business Account ID or visible phone number. Generate a webhook secret with `openssl rand -hex 32`; do not commit it.

For local testing, start TandPay and expose it through HTTPS:

```bash
npm run dev
ngrok http 3000
```

Set `KAPSO_WEBHOOK_URL` to the current ngrok HTTPS URL plus `/webhooks/whatsapp`, restart TandPay, then register the phone-number webhook:

```bash
npm run kapso:setup-webhook
```

The setup script registers a Kapso v2 phone-number webhook for `whatsapp.message.received`. TandPay verifies `X-Webhook-Signature` against the exact raw request body and deduplicates messages by their WhatsApp message ID.

## Customer flow

- `HELP` or `MAMBO` explains the available actions.
- `BALANCE` or `SALIO` returns the account's USD display balance.
- `DEPOSIT 10000`, `WEKA 10000`, or a natural request such as `I want to get 1 USD` creates a five-minute quote.
- `YES` or `NDIO` consumes the quote once and asks Snippe to send a mobile-money prompt.
- `NO` or `HAPANA` cancels the quote.
- A successful verified Snippe webhook settles demo TANDUSD on Stellar testnet and sends a WhatsApp completion message. A pending or failed provider result never credits the wallet.

Kapso AI agents can be added as the natural-language conversation layer on the free plan. Keep balance lookup, quoting, confirmation, Snippe collection, and Stellar settlement in TandPay's backend. Do not configure both a Kapso agent and this webhook to answer the same inbound event, or customers will receive duplicate replies.

## Optional completion template

For notifications outside WhatsApp's customer-service window, configure an approved utility template:

```dotenv
WHATSAPP_DEPOSIT_TEMPLATE_NAME=tandpay_deposit_completed
WHATSAPP_DEPOSIT_TEMPLATE_LANGUAGE=en
```

If no template is configured, TandPay sends a normal text message, which WhatsApp may reject outside the service window.
