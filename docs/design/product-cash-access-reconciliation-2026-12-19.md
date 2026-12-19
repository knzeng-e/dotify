# CASH listening access and royalty reconciliation

Decision, 19 December 2026 · [#408](https://github.com/knzeng-e/dotify/issues/408)

**Go for offline reconciliation research. No-go for live CASH purchases or
subscriptions.** The Product Host can request a payment and consult its saved
reference. Dotify still needs an independently verifiable settlement linked to
the artist runtime, and a private way to reconcile each beneficiary's share.

## Available evidence

The tested `dev` base is `682302c2` (#545). Its lockfile pins Product SDK
0.45.0, Host SDK 0.34.0 and TrUAPI 0.31.0. In the installed Host SDK declaration,
`requestPayment` takes a request with a caller-provided 32-byte ID and returns
after approval. The status subscription includes completed, partially claimed
and failed outcomes. These interfaces supply recovery references and status
observations. They provide no runtime entitlement or beneficiary accounting.
The [Product SDK Host reference](https://paritytech.github.io/product-sdk/api/host/)
and [Parity payment method documentation](https://paritytech.github.io/parity-docs/apps/reference/protocol/truapi/payment/)
describe the Host capability and transaction lifecycle. Their published example
signatures differ from the installed declaration, so the pinned declaration
is the executable contract for Dotify's current build.

The [0.1.99 iPhone observation](https://github.com/knzeng-e/dotify/pull/536)
reports 0.01 pUSD in the prompt on Polkadot App 0.10.0 (25). The receiving
account was absent from the confirmation screen. The operator declined, and
the reference lookup returned missing. This qualifies the displayed amount
for that particular request and leaves transfer, recipient delivery, exact
units and durable settlement unverified. #406 owns the next direct-gift
qualification using the [reviewed procedure](../operations/product-devnet-deployment.md#direct-cash-rehearsal).
The [September decision](product-cash-settlement-decision.md) remains dated
evidence for the earlier protocol and network. Do not copy its asset IDs or
decimal assumptions into a new deployment.

## Settlement boundary

The listener reviews the artist, offer revision, payment recipient, exact
atomic amount, covered release or monthly selection, and accepted beneficiary
allocation. The reserve step records one opaque payment reference and the
terms before any request could occur. A restart recovers that reference. A
changed quote or an unresolved order cannot result in another charge for
the same title or first month.

```mermaid
flowchart TD
  Q[Reviewed terms and payment reference] --> J[Private committed journal]
  J --> H[Host approval and status]
  H --> P{Independent payment evidence}
  P -->|Missing or partial| W[Await payment or review]
  P -->|Exact finalized payment| R[Commit receipt binding]
  R --> E{Finalized and current runtime entitlement}
  E -->|Missing| A[Paid, awaiting access]
  E -->|Mismatch or unavailable| S[Review required]
  E -->|Valid and active for this release| C[Access confirmed in rehearsal]
```

The [offline journal](../../web/scripts/cash-access-reconciliation.mjs)
models the order and two independent readers. Their synthetic network and
asset configuration is deliberately separate from any Host denomination.
The payment reader binds the Product, opaque ID, quote digest, payer, receiving account,
network, asset, integer amount, approval time, finality and a unique settlement
identity. The runtime reader binds the same receipt to the exact runtime,
derived Product H160, release selection, offer revision, grant identity and
beneficiary allocation. It reads access for a specific requested release.
Both proofs must still agree after committing the receipt. A lost Host response
can be recovered using independent evidence. A contradictory terminal failure or
partial result stays under review even if a matching receipt later appears. The
journal preserves that receipt and terminal observation for reconciliation. The journal stores
the grant identity only after checking the runtime and successful persistence.
Missing, changed or reused evidence requires reconciliation.

The first-month model starts the calendar month at confirmed issuance, using
UTC and clamping a missing day in short months. The end instant is exclusive.
A separately verified track purchase remains eligible after month expiry if
the runtime still permits the release. A withdrawn release loses access at the
current runtime check. The model fixes the reviewed monthly selection. Early
renewal, canonical additions during a paid month, and refund-backed reopening
of a rejected or unresolved order require their own canonical state evidence.
The local UI rehearsal in [#546](https://github.com/knzeng-e/dotify/pull/546)
already explores these interactions with fictional balances and rights.

### Value and privacy

Allocate integer units using the accepted basis-point shares. Payable shares
sum to the quoted gross amount, with residue assigned to the primary recipient.
For example, 2,000,003 synthetic atomic units at 75/25 yield 1,500,003 and
500,000; these numbers imply no CASH conversion. The runtime reader must
return the exact allocation. The allocation records what beneficiaries are
owed. Actual beneficiary receipt, withdrawal, refund and dispute settlement
still need independently authenticated evidence and a durable accounting design.
An initial gift to a single destination cannot demonstrate the split.

Keep the recovery reference, terms and beneficiary records private to the
authenticated payer, authorized artist/beneficiary and approved reconciliation
roles. The journal contains identities and terms and would require private
transactional storage, access controls, retention, recovery and an audit of
disclosure before handling real data. Public Bulletin, catalogue, Room chat
and public analytics must never receive this journal or correlate its payment
reference to a listener. See [artist rights and privacy](../research/artist-rights-and-product-privacy-2026-12-10.md).
The synthetic `allowsPlayback` bit is only a rehearsal assertion. The actual
signed key service must still check the canonical current and finalized runtime
access, including existing revocation and release activity rules. Already
delivered keys cannot be recalled.

## Trust and operational decision

| Mechanism | Required authority and outcome |
| --- | --- |
| Host status alone | Useful for recovery. No proof of the exact final payment or matching runtime entitlement. Reject for paid listening. |
| Public CASH/native transfer plus a correlated PAS purchase | Introduces a conversion and links payment to public listening relationships. No supported conversion or consented disclosure path is established. Reject. |
| Dotify-operated settlement relay | Requires a new trusted issuer and custody/fee/refund duties, private receipts, replay-safe transactional state and explicit approval of the trust model. Defer. |
| Product-confirmed payment proof and artist-runtime entitlement | Preferred because the artist's runtime can retain authority. Requires a supported privacy-preserving proof of exact settlement, independently verifiable binding and unique entitlement plus verified royalty accounting. No such end-to-end mechanism is established. |
| Native PAS purchase | Existing executable runtime access path. Preserve the canonical access and rights rules. |

If the payment is uncertain, the payment reference must be reconciled before
another request is offered. If payment has finalized and entitlement is absent,
the UI should show the paid-but-pending state and offer a private recovery
reference. The eventual payment provider must verify delivery or a refund.
The artist/runtime authority resolves an entitlement or rights dispute. Dotify
support can facilitate reconciliation with purpose-limited evidence, while any
relay that takes custody must itself accept and document accounting, refund,
security and incident responsibilities. These responsibilities need agreement
before live payments. The reference model issues neither payment nor refund.

## Verification and next gate

Run the existing static settlement guard and the new state-machine tests with
`npm --prefix web run test:product-cash-settlement`. They are also part of
the Web CI Product guard suite. The tests simulate persisted snapshots and
read failures, including failed writes after receipt or grant read. No Host,
RPC, wallet, runtime write or real key participates. The production implementation
would need an atomic multi-process journal with unique payment, settlement and
grant identities, authenticated proof readers, and server-side freshness and
authorization. The pinned SDK/Host pair and actual payment proof remain #406 /
#85 prerequisites. Qualify an independently verified matching direct receipt
and a recipient-confirming consent screen first. Then establish the canonical
payment-to-entitlement path and the associated disclosure and royalty rules
before any bounded funded subscription rehearsal.
