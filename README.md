# Paylo

Paylo is a Tanzania-focused money management hackathon demo. Users can explore a deposit request in Tanzanian shillings (TZS), see an indicative USD value, and review an internal ledger balance and transaction history.

**Demo boundary:** this starter contains sample data and a simulated request message only. It does not collect real money, integrate a provider, convert funds, issue USDC, or settle anything on-chain. An internal USD ledger credit is only a demo record.

## Goals and scope

- Give users a clear account, deposit, balance, and transaction-history journey.
- Make exchange rates, fees, statuses, and confirmation semantics transparent.
- Develop the end-to-end experience before provider credentials are available.
- Keep payment, WhatsApp, and stablecoin integrations behind documented boundaries.

See [the product brief](docs/product-brief.md), [user flows](docs/user-flow.md), [API contract placeholder](docs/api-contract.md), and [data model placeholder](docs/data-model.md).

## Stack

- React 19 + TypeScript
- Vite for local development and production builds
- ESLint 9 and Prettier

## Setup

Requirements: Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. The current dashboard uses local sample data and does not require an API or `.env` file.

Useful commands:

```sh
npm run lint
npm run format
npm run build
```

Copy `.env.example` to `.env` only when needed. It contains placeholder names; put real credentials in a local ignored `.env` or a secrets manager. Never commit credentials.

## Repository map

```text
docs/                 Product brief, user flows, API and data model placeholders
src/App.tsx           Demo dashboard and simulated request interaction
src/styles.css        Responsive starter styling
src/main.tsx          App entry point
```

## Integration TODOs

- **Payments:** select a TZS provider (Tembo is an evaluation candidate); implement sandbox and live configuration separately, signature verification, amount/reference checks, retries, idempotency, expiry, and reconciliation. Do not mark a request confirmed from the browser.
- **WhatsApp:** design consent and identity linking, message templates, inbound command handling, webhook verification, and opt-out behavior before integration.
- **Stablecoin / chain:** evaluate NedaPay/nTZS versus Stellar with explicit sandbox/live requirements. Do not claim token conversion or settlement until implemented and confirmed by the relevant system.
- **Backend:** implement authenticated APIs, quote snapshots, append-only ledger posting, audit events, and one-credit-per-confirmation constraints.
- **Demo simulation:** provide a server-side, development-only confirmation simulator with visible labeling and audit records. The current UI only displays an explanatory notice; it does not fake provider success.

## Role ownership: first steps

1. **Product and UX:** refine wording and demo sequence in `docs/product-brief.md` and `docs/user-flow.md`; decide rate source, fees, and failure-state behavior.
2. **Frontend:** evolve `src/App.tsx` into signup, dashboard, deposit, history, and admin-console routes; make loading, pending, failure, and confirmed states explicit.
3. **Backend:** turn `docs/api-contract.md` and `docs/data-model.md` into reviewed contracts and implement account, quote, request, and ledger services.
4. **Payments and WhatsApp:** assess Tembo and other providers, write sandbox/live runbooks, then implement verified webhooks and WhatsApp flows behind provider interfaces.
5. **Stablecoin and integration quality:** compare NedaPay/nTZS and Stellar, document evidence and environment requirements, and define checks proving the chosen integration's actual status.

## Demo data

The dashboard's TZS/USD rate and history are illustrative sample values. They are not live quotes, offers, balances, or proof of funds. Replace them with explicitly sourced and timestamped values before presenting a real payment flow.
