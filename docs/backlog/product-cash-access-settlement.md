# Product CASH access and royalty settlement

Issue #408 · P2 · Product SDK · Later · Research. Workflow: Project 5.

Dependencies: #406 shipped-Host tip feasibility, #85 compatibility and the existing
runtime/key-service access boundary. Preserve the dated W16 decision and native
PAS behavior. This is a new reassessment, not activation of its old prompt.

The [artist-month rehearsal](../reference/artist-month.md) exercises the proposed
listener experience and failure handling locally. It leaves the live settlement
and independent verification requirements below open.

## Transfer and download research, 30 December 2026

The [private gift review](../design/private-gift-review.md) exercises
recipient consent, short holds and separate wallet evidence. See the
[local checks](implementation/evidence/private-gift-review-2026-12-30.md).

The [edition experiment](../design/artist-editions-2026-12-30.md) separates
the month, single, album and per-recording extension. The artist selects
purchased inclusions explicitly. Proof, quota and possession are checked
independently. A certificate can circulate with no downloads left.

The [local order book](../design/artist-editions-2026-12-30.md#from-a-signed-price-to-one-copy)
binds fictional deposits to signed orders, editions, exact splits and a
settled or cancelled issuance. The experiment exercises pending orders,
private download sessions and holder checks. It trusts local observations.
The [private DEMO journal](../design/demo-payouts-2026-12-30.md) now models
the beneficiary payout and a separately signed return of unused credit. It
holds uncertain outcomes across restarts. A live payment, independently
verified beneficiary receipt and real refund path remain unqualified.

Before live issuance, require the edition manifest and order ID, confirmed
payment, exact allocation across the purchased recordings, a unique issue
or extension receipt and independently verified current ownership. Exercise
recovery if payment completes while the certificate changes hands. Prove
that the file service, room host and holder benefits respect different scopes.
A legacy paid listening receipt must never become a downloadable copy
implicitly. Keep the existing settlement and private access gates open.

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

The [merchant compatibility observation](implementation/evidence/product-0.1.104-rollout-2026-12-21.md#physical-host-observation-21-december)
reports `unsupported` on iOS 0.10.0 (25) / Runtime 0.31.0, bound to 0.1.104
source `b5f6d36f`. Live CASH access
and subscriptions remain no-go on that target. A supported merchant read would
qualify only that operation; independently verified receipts, canonical
entitlements and royalty accounting remain necessary.
