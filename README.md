# TandPay

TandPay is a Tanzania-focused WhatsApp-first money assistant prototype. Customers can create an account, request TZS collections through the dashboard or WhatsApp, and view a USD-denominated demo balance. Each completed deposit is settled to the customer's individual Stellar testnet wallet as **TANDUSD**, a valueless demo asset. Operators use a separate **TandPay Console** for payment review, reconciliation, treasury status, and estimated fee and exchange-spread revenue.

> Hackathon prototype only. Use controlled Snippe test payments, Kapso development credentials, and Stellar testnet. Do not present demo TANDUSD as real USD or USDC.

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
2. TandPay asks Snippe to collect the TZS amount by mobile money and waits for Snippe's verified final webhook.
3. TandPay applies the saved quote, provisions the customer's encrypted Stellar testnet wallet and TANDUSD trustline when needed, then submits a TANDUSD payment from the treasury.
4. The deposit becomes complete only after the TANDUSD transaction is confirmed and its hash is persisted. The Console shows collection/on-chain reconciliation, treasury availability, and gross TandPay fee/spread earnings before operating costs.

The customer interface displays the balance as USD, while the technical settlement asset is TANDUSD on Stellar testnet. TANDUSD is not USDT or USDC and has no real monetary value.

## Integrations

- **Kapso WhatsApp:** Kapso v2 signed webhooks receive customer messages, and Kapso's TypeScript SDK sends replies. See [WhatsApp setup](docs/WHATSAPP_SETUP.md). Keep the API key and webhook secret private.
- **Snippe:** collections use Snippe mobile-money payment requests and verified callbacks. A WhatsApp request always receives a quote and requires `YES` before TandPay asks Snippe to send a phone prompt.
- **Stellar:** TandPay provisions individual customer testnet wallets and sends demo TANDUSD after verified collection using Stellar RPC (no Horizon runtime dependency). See [Stellar TANDUSD setup](docs/STELLAR_TANDUSD_SETUP.md). Do not put production keys in the project.

Pricing is controlled by `DEMO_RATE_TZS_PER_USD`, `DEMO_SPREAD_BPS`, and `DEMO_FEE_TZS` in `.env`. The example values are illustrative, and the fee and spread are zero by default. Update them only to values you intend to show in your demo.

See [project assumptions](docs/ASSUMPTIONS.md) for prototype boundaries and current behavior.
See [HTTP API](docs/API.md) for the versioned settlement retry contract and the collection/settlement engine boundary.
