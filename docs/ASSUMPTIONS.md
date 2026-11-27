# Paylo prototype assumptions

- Paylo is a local hackathon prototype, not a production financial product. Use provider test credentials and Stellar testnet only.
- PostgreSQL is accessed through Prisma. After changing `prisma/schema.prisma`, stop the server, run `npx prisma db push`, then restart it.
- Customers register with a name, Tanzania mobile number, WhatsApp number, and password. Phone numbers are stored in E.164 form with SHA-256 lookup hashes. There is no SMS/OTP verification or identity/KYC flow.
- The first authenticated inbound message from a WhatsApp number already linked to a customer account marks that WhatsApp number verified. This demonstrates control of that WhatsApp account only.
- A TZS-to-USD quote saves the market rate, spread, fixed Paylo fee, and estimated USD micro-units. Rates and fee settings come from `DEMO_RATE_TZS_PER_USD`, `DEMO_SPREAD_BPS`, and `DEMO_FEE_TZS`.
- Dashboard and WhatsApp deposit requests require explicit customer confirmation. WhatsApp supports `HELP`, `BALANCE`, `DEPOSIT`, `ADD`, and `WEKA`, with a five-minute confirmation intent and `YES`/`NDIO` or `NO`/`HAPANA` responses.
- Snippe collections require `SNIPPE_TEST_MODE=true` and configured test credentials. Signed webhook events are verified and deduplicated. A completed settlement records provider fees separately, applies the saved quote, and credits the customer's internal USD-equivalent ledger.
- Admin revenue is gross Paylo fixed fees plus an estimated rate-spread amount from completed deposits. Snippe provider fees are shown separately and excluded. These figures are before operating costs and do not represent net profit.
- The USD-equivalent customer balance is an internal ledger credit. It is not an individual USDC payment or a bank deposit. Paylo's admin overview reads shared Stellar testnet USDC as an illustrative backing indicator.
- No automated payout or customer-specific Stellar transfer is part of the deposit flow. AI is not connected.
- Meta, Snippe, and Stellar values must stay in the local `.env`; `.env` is ignored by Git. Commit `.env.example` only, with blank secret values.
