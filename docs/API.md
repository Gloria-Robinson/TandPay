# TandPay HTTP API

TandPay's browser routes predate API versioning and remain available for compatibility. New operator APIs use the `/api/v1` prefix, JSON response envelopes, semantic HTTP status codes, input validation, authentication, and rate-limit headers.

## Retry a reviewed settlement

```http
POST /api/v1/admin/deposits/{depositId}/settlement-retries
```

Creates a synchronous retry attempt for a deposit already verified by the collection layer. This endpoint does not accept Tembo callback data and does not initiate collection; it talks only to the independent Stellar settlement engine.

Requirements:

- Authenticated TandPay Console session
- Same-origin browser request
- Deposit kind `DEPOSIT`
- Deposit status `CONVERTED`
- Complete Stellar TANDUSD configuration
- Maximum five attempts per IP per minute

Success:

```json
{
  "data": {
    "depositId": "cm...",
    "status": "COMPLETED",
    "chainTxHash": "abc123...",
    "alreadyCompleted": false
  }
}
```

An already completed deposit returns `200` with `alreadyCompleted: true` and never sends another payment.

Errors use this shape:

```json
{
  "error": {
    "code": "invalid_deposit_state",
    "message": "Deposit is not ready for Stellar settlement.",
    "details": {
      "currentStatus": "COLLECTION_PENDING",
      "requiredStatus": "CONVERTED"
    }
  }
}
```

Relevant status codes:

- `401` — admin authentication required
- `403` — origin rejected
- `404` — deposit not found
- `409` — deposit is in the wrong state
- `422` — invalid deposit ID
- `429` — retry rate exceeded; includes `Retry-After`
- `503` — engine unavailable or retry failed; includes `Retry-After`

## Engine boundary

The collection adapter owns TZS collection requests and callback validation. Once a callback is authenticated, matched, deduplicated, and accepted, it changes the deposit to `CONVERTED` and calls the Stellar settlement engine with only a TandPay transaction ID and engine configuration.

The settlement engine owns:

- Customer Stellar wallet provisioning
- TANDUSD trustlines
- Treasury availability checks
- Persisting signed XDR and deterministic transaction hash before submission
- Stellar submission and hash reconciliation
- TANDUSD ledger entry and final `COMPLETED` state
- Settlement failure review flags

It does not import Tembo modules or understand Tembo payloads.
