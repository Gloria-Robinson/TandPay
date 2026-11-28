# WhatsApp Cloud API setup

TandPay handles Meta's webhook verification at `GET /webhooks/whatsapp` and receives signed Cloud API events at `POST /webhooks/whatsapp`.

## Meta test app values

In Meta for Developers, configure the WhatsApp webhook callback as:

`https://<public-https-host>/webhooks/whatsapp`

Set its Verify Token to the same private value as `WHATSAPP_VERIFY_TOKEN` in `.env`, and subscribe to the `messages` field. For local development, use an HTTPS tunnel to the running TandPay server. Add the test recipient in WhatsApp API Setup before sending a message.

Fill these values in `.env` (do not commit them):

- `WHATSAPP_VERIFY_TOKEN`: a secret you choose and enter in Meta's webhook configuration.
- `WHATSAPP_APP_SECRET`: App Secret from the Meta app settings; used to verify `X-Hub-Signature-256` against the raw payload.
- `WHATSAPP_ACCESS_TOKEN`: access token authorized to send WhatsApp messages.
- `WHATSAPP_PHONE_NUMBER_ID`: the numeric Phone Number ID shown in WhatsApp API Setup, not the visible number, WABA ID, or an incoming message ID.
- `WHATSAPP_GRAPH_API_VERSION`: a currently supported version such as `vX.Y`.

## Behaviors implemented

- Text commands: `HELP`, `BALANCE`, `DEPOSIT <TZS>`, then `YES` or `NO` to confirm/cancel.
- Unsupported inbound media types receive a short text reply explaining which text commands to use.
- Delivery/read status-only webhooks are acknowledged and ignored as non-command events.
- Each inbound message is recorded by its Meta message ID before processing. TandPay marks it processed after successfully sending the reply; processing failures return a retryable HTTP error, and completed duplicate IDs are skipped.
- Tembo completion notices are sent only to a WhatsApp number marked verified on the TandPay account.

## Optional template for deposit completion

Create and get approval for a **utility** message template with one body variable, for example:

`Deposit complete: ${{1}} USD has been credited to your TandPay balance.`

Set the exact approved template name and language in `.env`:

```dotenv
WHATSAPP_DEPOSIT_TEMPLATE_NAME=tandpay_deposit_completed
WHATSAPP_DEPOSIT_TEMPLATE_LANGUAGE=en
```

The locale must match the approved template exactly (Meta templates commonly use a locale such as `en_US`). If these settings are empty, TandPay uses a regular text notification; that may be rejected when the customer-service reply window is closed. Meta requires a template message for a business-initiated message outside that window. [Meta message templates](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/)

## First manual test

1. Start PostgreSQL and TandPay, and start the HTTPS tunnel.
2. Enter the tunnel callback URL and verify token in the Meta app's WhatsApp webhook configuration.
3. Send `HELP` from the allowed test recipient; confirm the reply arrives.
4. Send `BALANCE`; confirm TandPay returns the account's internal USD credit.
5. Try `DEPOSIT 10000`; inspect the quote, reply `NO`, then repeat and reply `YES` only when Tembo test credentials and treasury settings are ready.

Meta's official docs cover [webhook verification and event delivery](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/) and the [WhatsApp Cloud API message endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview).
