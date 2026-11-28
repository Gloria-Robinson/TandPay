# Tembo MOMO collection setup

TandPay uses Tembo's MOMO v2 collection endpoint for TZS deposits. Tembo should provide the account-specific API base URL, account ID, and secret key. Keep those values private in your local `.env`.

## Values to put in `.env`

```dotenv
TEMBO_ACCOUNT_ID=your_account_id
TEMBO_SECRET_KEY=your_secret_key
TEMBO_COLLECTIONS_ENABLED=false
TEMBO_BASE_URL=https://the-base-url-tembo-provided
TEMBO_COLLECTION_CHANNEL=TZ-VODACOM-C2B
TEMBO_COLLECTION_CALLBACK_URL=https://your-public-host/webhooks/tembo/collection
TEMBO_WEBHOOK_TOKEN=paste_a_random_64_character_hex_value
```

- Get `TEMBO_BASE_URL` from Tembo onboarding for your sandbox or live account. The app appends `/v2/collection`; do not guess whether your account uses sandbox or live.
- Choose the channel that matches the mobile-money operator on the phone number registered to the TandPay customer: `TZ-AIRTEL-C2B`, `TZ-TIGO-C2B`, `TZ-HALOTEL-C2B`, or `TZ-VODACOM-C2B`. This prototype uses one configured channel for all deposits.
- Keep `TEMBO_COLLECTIONS_ENABLED=false` until Tembo confirms the sandbox base URL and credentials. Set it to `true` only when ready to initiate sandbox collections.
- The callback base URL must be public HTTPS and end in `/webhooks/tembo/collection`. For local development, point it at your HTTPS tunnel while the server and tunnel are running.
- Generate `TEMBO_WEBHOOK_TOKEN` in PowerShell with:

  ```powershell
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```

  The application appends this value as a `token` query parameter to the callback URL Tembo receives. It is an application-side shared secret, not a Tembo-generated API secret or a Tembo cryptographic signature. The endpoint also checks Tembo's callback fields against the transaction before crediting the internal balance. The app redacts request URLs from server logs to keep this token out of logs.

## Collection behavior

When a customer confirms Add money, TandPay sends `POST /v2/collection` with `x-account-id`, `x-secret-key`, a fresh UUID `x-request-id`, an idempotency key, reference, configured channel, Tanzania MSISDN, integer TZS amount, narration, and callback URL. An initial `PENDING_ACK` response only means the request was initiated; it does not credit the customer.

TandPay waits for Tembo's final `PAYMENT_ACCEPTED`, `PAYMENT_FAILED`, or `PAYMENT_EXPIRED` callback. Only `PAYMENT_ACCEPTED` can credit the wallet, and only after matching the expected reference, amount, channel, mobile number, and idempotency key. Duplicate callbacks are deduplicated. The saved rate and TandPay fee from the customer's confirmed quote are used for the credit.

Tembo's documented MOMO callback does not include provider fee or net settlement fields, so the demo does not claim those amounts or include them as measured revenue. Its callback page does not describe a signed callback header; for production-grade payment processing, ask Tembo whether they can provide signed callbacks or an authenticated status lookup before going live.

## Apply the database changes and start

From the project directory, after stopping the running dev server:

```powershell
npx prisma generate
npx prisma db push
npm run dev
```

Start the HTTPS tunnel to port 3000 and ensure its current URL matches `TEMBO_COLLECTION_CALLBACK_URL`. Then make one small sandbox Add money request using a phone on the configured network. Verify that the customer remains pending until Tembo sends a final callback, then check the customer balance and the TandPay Console reconciliation view.

Tembo references: [MOMO collection request](https://tembo.gitbook.io/tembo/momo-collection-and-payout-api/api-reference/momo-collection-v2/initiate-momo-collection), [collection callback](https://tembo.gitbook.io/tembo/momo-collection-and-payout-api/api-reference/momo-collection-v2/webhook-notification), and [API conventions](https://tembo.gitbook.io/tembo/api-conventions).
