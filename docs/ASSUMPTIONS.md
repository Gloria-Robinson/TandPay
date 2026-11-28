# TandPay prototype assumptions

- TandPay is a local hackathon prototype, not a production financial product. Use provider test credentials and Stellar testnet only.
- PostgreSQL is accessed through Prisma. After changing `prisma/schema.prisma`, stop the server, run `npx prisma db push`, then restart it.
- Customers register with a name, Tanzania mobile number, WhatsApp number, and password. Phone numbers are stored in E.164 form with SHA-256 lookup hashes. There is no SMS/OTP verification or identity/KYC flow.
- The first authenticated inbound message from a WhatsApp number already linked to a customer account marks that WhatsApp number verified. This demonstrates control of that WhatsApp account only.
- A TZS-to-USD quote saves the market rate, spread, fixed TandPay fee, and estimated USD micro-units. Rates and fee settings come from `DEMO_RATE_TZS_PER_USD`, `DEMO_SPREAD_BPS`, and `DEMO_FEE_TZS`.
- Dashboard and WhatsApp deposit requests require explicit customer confirmation. WhatsApp supports `HELP`, `BALANCE`, `DEPOSIT`, `ADD`, and `WEKA`, with a five-minute confirmation intent and `YES`/`NDIO` or `NO`/`HAPANA` responses.
- Tembo MOMO collections require the account ID, secret key, API base URL, supported channel, public HTTPS callback URL, and an app-generated callback token. Final callbacks are deduplicated and matched against the saved request before TandPay begins Stellar settlement.
- Tembo's documented MOMO callback does not include provider fees or net settlement. The prototype does not treat those values as known; admin revenue is estimated TandPay fixed fees plus rate-spread from completed deposits, before operating costs.
- The customer interface displays USD, but completed deposits are technically represented by customer-specific TANDUSD payments on Stellar testnet. TANDUSD is a valueless demo asset, not USDT, USDC, bank USD, or legal tender.
- A deposit remains `CONVERTED` after Tembo acceptance while Stellar settlement is pending. It becomes `COMPLETED` only after the TANDUSD transaction is confirmed and recorded. Failed settlement creates an admin review flag and is safe to retry using the persisted transaction XDR/hash.
- Customer Stellar secrets are AES-256-GCM encrypted at rest. They are never included in API responses or logs. AI is not connected.
- Meta, Tembo, and Stellar values must stay in the local `.env`; `.env` is ignored by Git. Commit `.env.example` only, with blank secret values.
