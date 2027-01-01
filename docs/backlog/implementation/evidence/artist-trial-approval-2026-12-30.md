# A wallet approval can outlive the storage offer

[Candidate 719b686b](https://github.com/knzeng-e/dotify/commit/719b686b7a5727214273dbd86a75251cf713fdd0) from `6e1096a1`, 30 December 2026.
See the [Studio procedure](../../../operations/artist-renewals.md#when-approval-takes-time) for the operator decision.

## Local observations

On Node 22 the Web suite passed 1,608 tests across 206 files. Formatting,
lint, Web and the frozen Product DevNet build passed. A second frozen
build enabled the three opt-in artist storage switches. The existing
bundle size warning remains.

The simulated wallet returned a valid signature while a scheduled renewal
consumed capacity without moving the nonce. The Host adapter refused to
send. The same happened for a shorter retention interval, a changed
account, a late decision and a new finalized block during the last account
check. A refusal after an account switch exposed no previous reading.
Losing an acknowledgement after submission preserved the pending intent.

## Limits

Local fixtures exercised the actual decision and transaction checks. They
did not use a physical wallet or write to a network. The last finalized
read cannot reserve capacity on chain. Keep the trial disabled outside a
separately approved qualification. Measure latency and recover a lost
response on the intended Host before relying on the flow.
