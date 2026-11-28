# Data model placeholder

## Proposed entities
- **User:** `id`, `email/phone`, `created_at`, `status`. Store only necessary personal data.
- **Account:** `id`, `user_id`, `ledger_currency` (demo USD), `created_at`, `status`.
- **DepositRequest:** `id`, `account_id`, `amount_tzs`, `fee_tzs`, `rate_usd_tzs`, `rate_source`, `rate_at`, `estimated_credit_usd_minor`, `provider`, `provider_reference`, `status`, `expires_at`, `created_at`.
- **ProviderEvent:** `id`, `provider`, `provider_event_id`, `deposit_request_id`, `signature_verified`, `received_at`, `payload_digest`, `processing_status`. Keep sensitive raw payload retention minimal.
- **LedgerEntry:** `id`, `account_id`, `deposit_request_id`, `currency` (internal ledger USD), `amount_minor`, `entry_type`, `created_at`. Entries are append-only; corrections use compensating entries.
- **AuditEvent:** `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `created_at`, `metadata`.

## Invariants
- At most one credit entry per confirmed deposit request.
- Every credit references a provider event that passed verification, or an explicitly marked demo simulation event.
- A request's quote is immutable after creation; changes require a new quote/request.
- Never describe an internal USD ledger entry as USDC or settled funds.
- Use database transactions/constraints to couple confirmation state transition and ledger posting.

## Status sketch
`created -> pending -> confirmed` with explicit terminal/error branches such as `expired`, `failed`, `cancelled`, and `reversed`. Define allowed transitions per provider before implementation.
