# Paylo product brief

## Product
Paylo is a Tanzania-focused money management hackathon demo. A user can create an account, request a deposit in Tanzanian shillings (TZS), review a transparent indicative USD estimate and applicable fees, and see a transaction record after a payment provider confirms collection.

The USD amount is an **internal ledger credit** for the demo. It must not be called USDC and must not be presented as converted, redeemed, or settled on-chain unless a real integration has been implemented and independently confirmed.

## Audience and problem
People in Tanzania need a clear way to understand the status and estimated value of a deposit request. The demo should make the amount, exchange rate, fee, payment status, and resulting ledger entry easy to inspect.

## Demo goals
- Show a clear signup-to-deposit journey.
- Explain the TZS-to-USD estimate and fee before a user proceeds.
- Demonstrate a simulated provider-confirmation path without implying that money moved.
- Show ledger balance and transaction history with explicit demo labeling.
- Keep provider and blockchain integrations replaceable and auditable.

## Out of scope
- Production custody, money transmission, or financial advice.
- Claims of an actual exchange, stablecoin issuance, wallet transfer, or blockchain settlement.
- Real collections until provider credentials, webhook verification, and operational checks are in place.
- WhatsApp automation until consent, identity, and message flows are reviewed.

## Terminology
- **Deposit request:** user's request to pay a TZS amount.
- **Provider confirmation:** verified callback that collection succeeded; simulated confirmations must be labeled.
- **Ledger credit:** internal record of the estimated USD value. It is not a token or proof of settlement.
- **Rate and fee:** the disclosed inputs used to calculate the estimate.

## Ownership
1. Product and UX: journeys, screens, wording, demo script.
2. Frontend: signup, dashboard, deposit, history, admin console.
3. Backend: API, schema, accounts, ledger, calculations.
4. Payments and WhatsApp: provider assessment, collection and webhook handling, retries, idempotency, WhatsApp flows.
5. Stablecoin and integration quality: compare NedaPay/nTZS and Stellar, sandbox/live criteria, integration checks.

## Open product decisions
- Choose source and refresh cadence for the displayed FX rate.
- Agree fee model, rounding rules, and whether users see fee separately.
- Define supported provider states, cancellation, expiry, refunds, and dispute handling.
- Decide account verification and admin permissions for the demo.
