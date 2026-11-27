# Paylo

Paylo is a Tanzania-focused WhatsApp-first money assistant prototype. Customers can create an account, request TZS collections through the dashboard or WhatsApp, and view an internal USD-equivalent wallet balance. Operators use a separate **Paylo Console** for payment review, reconciliation, treasury backing, and estimated fee and exchange-spread revenue.

> Hackathon prototype only. Use Snippe test credentials and Stellar testnet. Do not use real funds or production credentials.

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

4. Start Paylo:

   ```powershell
   npm run dev
   ```

Open <http://localhost:3000>. Keep the server terminal running. Press `Ctrl+C` to stop it. After changing the Prisma schema, stop the server, run `npx prisma db push`, then restart Paylo.

## App areas

- `/` — customer sign-up
- `/login` — customer sign-in
- `/dashboard` — customer wallet, transactions, and exchange-rate views
- `/admin/login` and `/admin` — separate operator sign-in and Paylo Console

Set `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` in `.env` for Console access. Generate a password hash with `npm run admin:hash-password`.

## Money flow

1. Paylo quotes a TZS amount using the configured market rate, Paylo spread, and fixed Paylo fee. The customer reviews the quote and confirms.
2. In test mode, Paylo asks Snippe to collect the TZS amount and waits for a verified Snippe webhook.
3. On confirmed settlement, Paylo records the provider fee separately, applies the saved quote, and credits the customer’s internal USD-equivalent wallet ledger.
4. The Console shows completed collections, customer liabilities, shared Stellar testnet treasury coverage, and gross Paylo fee/spread earnings before operating costs.

Paylo does not send an individual Stellar transfer for each deposit. The USD balance is an internal ledger credit with shared testnet treasury backing for the prototype. Revenue figures are estimates based on completed deposits; Snippe provider fees are excluded from Paylo earnings.

## Integrations

- **WhatsApp Cloud API:** Meta webhook verification, inbound messages, and replies. See [WhatsApp setup](docs/WHATSAPP_SETUP.md). Use Meta’s test number while developing; keep App Secret and access tokens private.
- **Snippe:** collections are gated by `SNIPPE_TEST_MODE=true` and test credentials. See [Snippe setup](docs/SNIPPE_SETUP.md).
- **Stellar:** Paylo reads shared treasury USDC backing on Stellar testnet. Do not put production keys in the project.

Pricing is controlled by `DEMO_RATE_TZS_PER_USD`, `DEMO_SPREAD_BPS`, and `DEMO_FEE_TZS` in `.env`. The example values are illustrative, and the fee and spread are zero by default. Update them only to values you intend to show in your demo.

See [project assumptions](docs/ASSUMPTIONS.md) for prototype boundaries and current behavior.
