# User flows and screen requirements

## Primary demo journey
1. **Landing / signup:** explain the demo, collect minimum account details, state that a demo account is not a financial account.
2. **Dashboard:** show internal USD ledger balance, equivalent TZS only when a rate is available, latest activity, rate timestamp, and demo banner.
3. **Deposit request:** enter TZS amount; display rate, fee, estimated USD ledger credit, provider, and expiry before confirmation.
4. **Payment handoff:** show provider instructions or a clearly labeled simulated checkout. Never show success before verified confirmation.
5. **Pending state:** explain that the request is waiting for provider confirmation and provide a reference.
6. **Confirmation:** verified provider event (or clearly labeled simulator action) changes status and appends one idempotent ledger entry.
7. **History:** show timestamps, TZS amount, rate, fee, USD ledger credit, provider reference, and status.

## Admin console journey
- Find a deposit request by internal ID/provider reference.
- Inspect state transitions and webhook delivery attempts.
- For demo simulation only, trigger a test confirmation with a visible simulator label and audit actor.
- Do not provide an admin control that can fabricate a real provider confirmation in live mode.

## UI requirements
- Plain language and accessible labels; support mobile layouts.
- Separate estimates from confirmed values and pending from completed states.
- Show the rate source/time and fees before a payment is requested.
- Distinguish demo/sample data from account data.
- Never call the internal ledger credit USDC or imply on-chain activity.

## Failure states to design
- Invalid or below-minimum amount; unavailable/stale rate; provider handoff failure; pending timeout; duplicate callback; signature failure; provider reversal/refund; ledger posting conflict.
