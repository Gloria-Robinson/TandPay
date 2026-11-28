# Snippe collection setup

The dashboard's **Add money** flow now creates a Snippe mobile-money payment request. Snippe sends a USSD prompt to the account phone number. TandPay waits for a signed Snippe webhook before crediting the internal TandPay USD ledger. The request does not move USDC from the Stellar treasury to a customer wallet.

## Before enabling collection

1. Revoke and replace any Snippe API key or webhook secret shared in chat or screenshots. Keep replacements only in your local `.env`.
2. In Snippe, confirm whether your account/key is in a sandbox or production environment. The docs list `https://api.snippe.sh` as the API base; this app's enable flag is only a local guard and does not turn a production key into a sandbox key.
3. Create an API key with the `collection:create` scope.
4. Start the app and an HTTPS tunnel to port 3000. Use the current tunnel hostname; free tunnel hostnames can change.
5. Set these local environment values:

   ```env
   SNIPPE_API_KEY=<new key>
   SNIPPE_WEBHOOK_SECRET=<new signing secret>
   SNIPPE_BASE_URL=https://api.snippe.sh
   SNIPPE_WEBHOOK_URL=https://<current-public-host>/webhooks/snippe
   SNIPPE_COLLECTIONS_ENABLED=false
   TEMBO_COLLECTIONS_ENABLED=false
   WHATSAPP_DEPOSITS_ENABLED=false
   ```

6. Only after confirming the Snippe environment and intending to send a real USSD prompt, change `SNIPPE_COLLECTIONS_ENABLED=true` and restart `npm run dev`.
7. Sign in to TandPay, choose **Add money**, request a quote, and confirm. Approve the USSD prompt on the number registered to the TandPay account. Keep the server and tunnel online so Snippe can deliver the callback.

The webhook is checked using its raw request body, timestamp, and HMAC signature. Repeated event IDs are deduplicated. The deposit is credited only if the callback amount and currency match the saved quote. Failed, cancelled, or expired requests do not credit the ledger.

Snippe's documentation describes mobile-money USSD prompts, TZS collection, API-key scopes, idempotency keys, and signed webhooks in its [Payments](https://docs.snippe.sh/docs/2026-01-25/payments/mobile-money), [Authentication](https://docs.snippe.sh/docs/2026-01-25/authentication), and [Webhooks](https://docs.snippe.sh/docs/2026-01-25/webhooks) guides.
