# Product CASH access and royalty settlement

Issue #408 · P2 · Product SDK · Later · Research. Workflow: Project 5.

Dependencies: #406 shipped-Host tip feasibility, #85 compatibility and the existing
runtime/key-service access boundary. Preserve the dated W16 decision and native
PAS behavior. This is a new reassessment, not activation of its old prompt.

The [artist-month rehearsal](../reference/artist-month.md) exercises the proposed
listener experience and failure handling locally. It leaves the live settlement
and independent verification requirements below open.

## Deliverable and acceptance

Write a dated go/no-go design with a deterministic settlement harness. Bind exact
payer, recipient, network/asset, integer amount, release and final payment to one
runtime entitlement and correct beneficiary/royalty accounting. Decide who bears
reconciliation, refund and dispute responsibility, including payment completed
but entitlement unavailable. Compare supported trust models explicitly; a new
trusted relay requires a separate design decision.

Test wrong identity/asset/chain, reused receipt, duplicate retry, partial/unknown
payment, delayed finality/reorg, crash between payment and access, and failed
reconciliation. A Host Completed callback alone is not a listening entitlement;
the canonical runtime and signed key service remain authoritative.

A supported reviewed mechanism may lead to a disabled-by-default adapter and a
separately authorized funded rehearsal. No fake PAS/CASH conversion, funded
transaction, contract upgrade, deployment or new service follows from planning.
See [execution order](implementation/listening-and-publication-readiness.md).

## Reconciliation candidate, 2026-12-19

The [dated design](../design/product-cash-access-reconciliation-2026-12-19.md)
records the Host evidence and the preferred trust boundary. Its offline journal
binds a reviewed first month or lasting track purchase to an independently
observed payment, runtime entitlement and exact integer royalty allocation.
The candidate tests recovery, replay, expiry and current-release access.
Live receipt/beneficiary verification, authoritative entitlement issuance,
renewal, actual settlement and refund responsibilities remain open.

The [merchant compatibility check](../operations/product-devnet-deployment.md#merchant-cash-compatibility-check)
is the next #406 qualification of the CoinPayment interface declared in the
pinned SDK. A purse lookup result alone cannot authorize paid listening.
