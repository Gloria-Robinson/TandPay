# TandPay

TandPay is a Tanzania-focused WhatsApp-first money assistant prototype. Customers can create an account, request TZS collections through the dashboard or WhatsApp, and view a USD-denominated demo balance. Each completed deposit is settled to the customer's individual Stellar testnet wallet as **TANDUSD**, a valueless demo asset. Operators use a separate **TandPay Console** for payment review, reconciliation, treasury status, and estimated fee and exchange-spread revenue.

> Hackathon prototype only. Use Tembo sandbox credentials and Stellar testnet. Do not use real funds or production credentials.

## Local setup (PowerShell)

Requirements: Node.js 20+, PostgreSQL, and npm.

1. Install packages and make a local environment file:

   ```powershell
   npm install
   Copy-Item .env.example .env
   ```

2. Set `DATABASE_URL` in `.env` to your local PostgreSQL database. Configure integration variables only when you are ready to test those services.

3. Generate Prisma Client and sync the local schema:

   ```powershell
   npx prisma generate
   npx prisma db push
   ```

4. Start TandPay:

   ```powershell
   npm run dev
   ```

Open <http://localhost:3000>. Keep the server terminal running. Press `Ctrl+C` to stop it. After changing the Prisma schema, stop the server, run `npx prisma db push`, then restart TandPay.

## App areas

- `/` — customer sign-up
- `/login` — customer sign-in
- `/dashboard` — customer wallet, transactions, and exchange-rate views
- `/admin/login` and `/admin` — separate operator sign-in and TandPay Console

Set `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` in `.env` for Console access. Generate a password hash with `npm run admin:hash-password`.

## Money flow

1. TandPay quotes a TZS amount using the configured market rate, TandPay spread, and fixed TandPay fee. The customer reviews the quote and confirms.
2. TandPay asks Tembo to collect the TZS amount on the configured mobile-money network and waits for Tembo's final collection callback.
3. TandPay applies the saved quote, provisions the customer's encrypted Stellar testnet wallet and TANDUSD trustline when needed, then submits a TANDUSD payment from the treasury.
4. The deposit becomes complete only after the TANDUSD transaction is confirmed and its hash is persisted. The Console shows collection/on-chain reconciliation, treasury availability, and gross TandPay fee/spread earnings before operating costs.

The customer interface displays the balance as USD, while the technical settlement asset is TANDUSD on Stellar testnet. TANDUSD is not USDT or USDC and has no real monetary value. Tembo's documented MOMO callback does not include provider fees or net settlement, so those values are not presented as measured TandPay revenue.

## Integrations

- **WhatsApp Cloud API:** Meta webhook verification, inbound messages, and replies. See [WhatsApp setup](docs/WHATSAPP_SETUP.md). Use Meta’s test number while developing; keep App Secret and access tokens private.
- **Tembo:** collections use Tembo MOMO v2 and require the account's base URL, credentials, channel, and callback setup. See [Tembo setup](docs/TEMBO_SETUP.md).
- **Stellar:** TandPay provisions individual customer testnet wallets and sends demo TANDUSD after verified collection using Stellar RPC (no Horizon runtime dependency). See [Stellar TANDUSD setup](docs/STELLAR_TANDUSD_SETUP.md). Do not put production keys in the project.

Pricing is controlled by `DEMO_RATE_TZS_PER_USD`, `DEMO_SPREAD_BPS`, and `DEMO_FEE_TZS` in `.env`. The example values are illustrative, and the fee and spread are zero by default. Update them only to values you intend to show in your demo.

See [project assumptions](docs/ASSUMPTIONS.md) for prototype boundaries and current behavior.
See [HTTP API](docs/API.md) for the versioned settlement retry contract and the collection/settlement engine boundary.
