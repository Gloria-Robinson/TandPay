# Snippe setup for Paylo

This config prepares Paylo for **test-mode TZS collections**. It does not enable live payments or require payout credentials.

## Values to obtain from Snippe

1. **API key** — In the Snippe dashboard, open **Settings → API Keys** and create a key with `collection:create` and `collection:read` scopes. The key is shown once; copy it into `SNIPPE_API_KEY` in your local `.env`.
2. **Webhook signing key** — In **Settings → Webhook Secret**, copy the signing key into `SNIPPE_WEBHOOK_SECRET`. It is different from the API key.
3. **Public callback URL** — Set `SNIPPE_WEBHOOK_URL` to the public HTTPS address ending in `/webhooks/snippe`. For local development, expose port 3000 through a tunnel such as ngrok and use its HTTPS URL. Keep the tunnel running while testing.
4. **Test key confirmation** — Confirm in the Snippe dashboard that the API key is a test key. Then set `SNIPPE_TEST_MODE=true`. Paylo keeps its Snippe routes gated until this is enabled and the API key, signing key, and callback URL are present.

`SNIPPE_BASE_URL` defaults to `https://api.snippe.sh`. The current public docs mention test keys but do not list a separate sandbox base URL, so do not invent or substitute one. Keep the API key and signing key in `.env`; never paste them into source code or commit them.

## Paylo integration details

- Paylo sends a TZS mobile-money collection request to `POST /v1/payments` and supplies the callback URL with the request. For the current deposit flow, collection scopes are sufficient; do not grant disbursement scopes.
- Snippe requires an idempotency key of at most 30 characters. Paylo creates a transaction-backed key for each confirmed deposit.
- The webhook endpoint verifies the timestamped HMAC against the **raw request body**, rejects stale signatures, and deduplicates event IDs before processing. Use the signing key from the same Snippe account that sends the events.
- The documented collection minimum is TZS 500. Customer payment authorization occurs through a mobile-money USSD push.
- A successful collection webhook updates Paylo's transaction and internal USD ledger flow. It does not send a per-customer Stellar transfer.

## Enable and verify

1. Copy the four `SNIPPE_*` values from `.env.example` into `.env`, then fill in the two secrets and callback URL.
2. Confirm the key is for testing, set `SNIPPE_TEST_MODE=true`, and restart `npm.cmd run dev` so environment changes load.
3. In Paylo, request and confirm a small deposit using a test phone supported by Snippe.
4. Confirm the USSD prompt, callback delivery, matching Snippe reference and amount, and resulting Paylo transaction in the app and server logs.

Do not switch to any live credentials for this hackathon build. The current docs show collection payment expiry as four hours in the Payments page but describe the webhook expiry default as one hour; confirm the behavior for the account/test environment rather than relying on either value.

## Official references

- [Snippe authentication and key scopes](https://docs.snippe.sh/docs/2026-01-25/authentication)
- [Snippe TZS payments and idempotency](https://docs.snippe.sh/docs/2026-01-25/payments)
- [Snippe webhook signatures and payloads](https://docs.snippe.sh/docs/2026-01-25/webhooks)
