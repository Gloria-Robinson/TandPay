# API contract placeholder

This is a design placeholder. No backend API is implemented yet. Use versioned routes, authenticated user context, request validation, and stable error codes.

## Proposed endpoints
- `POST /v1/accounts` — create demo account.
- `GET /v1/me` — current account profile.
- `GET /v1/balance` — ledger balance and currency/ledger semantics.
- `GET /v1/transactions?cursor=` — paginated transaction history.
- `POST /v1/deposit-requests` — create request with TZS amount; server returns quote snapshot, fee, expiry, and provider handoff details.
- `GET /v1/deposit-requests/{id}` — request status and history.
- `POST /v1/webhooks/{provider}` — provider callback; verify signature and persist idempotently.
- `POST /v1/demo/deposit-requests/{id}/confirm` — development-only simulated confirmation, disabled outside demo configuration and audited.

## Contract rules
- Use integer minor units for money where the currency supports them; define TZS precision explicitly. Never calculate from client-supplied USD values.
- Persist rate, source, timestamp, fee, rounding method, and quoted USD ledger amount with each request.
- Require an idempotency key for request creation and deduplicate provider events by provider event ID.
- Authenticate user routes; authorize admin routes separately; rate-limit signup and payment requests.
- Webhook handler validates provider signature, amount, currency, reference, and event state before posting a ledger credit.
- Return pending status until a valid confirmation is processed. Errors should not expose secrets or raw provider payloads.

## Example request (illustrative)
```json
{
  "amount_tzs": 10000,
  "idempotency_key": "client-generated-unique-value"
}
```

## Example response (illustrative)
```json
{
  "id": "dep_demo_123",
  "status": "pending",
  "amount_tzs": 10000,
  "rate": { "usd_tzs": "2600.00", "source": "demo-fixture", "quoted_at": "2026-01-01T00:00:00Z" },
  "fee_tzs": 0,
  "estimated_ledger_credit_usd": "3.85",
  "settlement": "not_applicable_demo"
}
```
