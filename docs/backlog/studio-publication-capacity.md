# Let registered artists publish and recover capacity in Studio

[Issue #523](https://github.com/knzeng-e/dotify/issues/523)

## Outcome

Any artist who controls a registered Dotify space can publish without asking an operator to add an address or release to a list. A usable storage grant and a per-draft reservation determine when preparation can start.

## Storage account choice

The [local per-recording reservation](../operations/artist-renewals.md#plan-a-track-in-studio) protects a rolling reserve during planning. Delivery still requires an eligible payer, a fresh observation and the existing publication admission check.

The [artist-funded pilot](../operations/artist-renewals.md) targets artist
approval of both initial storage and recurring renewal. Dotify deploys the
application, coordinates publication and checks the resulting registrations.
The monitor only reads chain data. Studio can show the first and subsequent publication estimates and request a Product allocation
after an explicit choice on supported accounts. Verify which account received it. Before offering a term, prove
the actual signer and payer on target, reserve both capacities for the same
draft and let the artist recover without a second publication. A sponsor
requires an independent policy and its own grant. Never change payer silently.
Keep #523 open until this works for two artists.

The service writer is still responsible for current uploads. The Studio
candidate explains whether Dotify needs a grant or capacity, and preserves
the draft. A Host allocation cannot replenish that writer. Follow the
[bounded Product experiment](../research/bulletin-roles-2026-12-29.md#smallest-useful-host-experiment)
with #85 before offering a personal allowance. Keep the original account,
graph, reservation and receipts together on retry. Do not silently switch
writers or borrow the deployment pool.

The [disposable-block candidate](../operations/artist-renewals.md#verify-the-artist-signer-on-disposable-blocks) isolates the artist signer in Studio Overview. Verify consent, a shared block, a real offline cycle and retirement on both accounts. Retain the current music writer for actual titles until the full encrypted path passes.

Include a lost reply in that check. Use the [same-device receipt
procedure](../operations/artist-renewals.md#recover-a-missing-test-receipt)
with one authorized operation. Confirm that a second signature is never
requested during recovery. Record whether the target Host can read recent
history and whether incomplete evidence keeps the artist's record pending.

The [full recording rehearsal](../operations/artist-funded-recordings.md)
exercises two isolated artist writers, interruption, a shared cover and
partial withdrawal. [Compare six months and a year](../operations/artist-funded-recordings.md#compare-terms-before-a-store)
on the exact final files in custody, with or without uploaded artwork.
The live service writer still needs its own pre-upload preparation boundary.
Check the [whole period](../operations/artist-funded-recordings.md#read-the-budget)
before any signature. [Review the portfolio](../operations/artist-funded-recordings.md#check-the-portfolio-between-visits)
between visits and get a new decision before extending the planning period.
An open draft with an unknown receipt prevents a complete funding estimate.
[Results](implementation/evidence/artist-funded-recordings-2026-12-30.md)
separate local signatures from actual Host approval and renewal.

## Scope

- Build on canonical admission in #522. Check the actual writer, network and finalized Bulletin counters, then reserve bytes and transactions atomically for the draft, with per-artist bounds and headroom for existing renewal obligations.
- For a registered artist whose prepared audio, cover or metadata graph exceeds its initial part allowance, check and reserve the complete measured graph in the existing claim before any write. Preserve the graph and offer an explicit same-draft retry with the required quota shortfall. See the [audio recovery](implementation/evidence/studio-prepared-audio-capacity-2026-12-22.md) and [public-asset reservation candidate](implementation/evidence/studio-public-asset-capacity-2026-12-22.md).
- Keep artist approval on the artist's runtime. Start with a bounded shared writer on Products Devnet. Detect separately a writer shortfall, a declined or unavailable Host permission, and a temporary status failure.
- Preserve the draft, verify finalized grant/readback and reconcile previous writes before retry. Offer a network-specific grant action only where the actual writer can use it. A refill for a shared service belongs to the service, and an operator-handled refill remains a pilot limitation.
- Document the production authorizer, signer and sponsorship constraints before promising a self-service purchase. Keep an artist-owned writer as a candidate pending the exact Host write/read and retention checks. Pricing, a paid badge and recurring charges are outside this work.

## Acceptance

- Two previously unlisted artists start concurrently. One exhausts an independently enforced budget, regains capacity through the supported route and resumes the same draft without duplicate writes or charges. The other can finish.
- Compare a granted and an unavailable/exhausted writer grant with a finalized read. Confirm that wallet-free listeners can still play a previously published fixture during the fixture's retention window when the grant expires.
- Record deployed environment and signer, grant source, artist approval and catalogue readback. Distinguish a local rehearsal from verified self-service.

### When two drafts are waiting

When the writer is idle, an artist already waiting goes before a draft returning after a capacity shortfall. An explicit retry joins the end of the queue, including when Studio sends the same draft again. The worker keeps the original job, its prepared audio and its reservation. The order survives a restart. Leaving the draft alone never requests a refill or starts a retry.

The shared writer records `activeJob` through final verification. This can happen when a reply is lost or a publication runs out of capacity partway through. That job takes priority until it finishes or an operator resolves the interruption. Other drafts wait without spending attempts. If a cover or metadata write takes the writer during audio preparation and leaves a different job active, the worker returns the prepared audio to the queue without charging the attempt. The worker stops on an invalid idle owner record. See [the queue tests](../../services/api/src/services/streamingJobs.test.ts) and [the writer rehearsal](../../services/api/src/services/bulletinReleasePublication.test.ts) for the local restart and lost-reply cases.

### Return after a capacity shortfall

The [private preparation rehearsal](../operations/artist-funded-recordings.md#reopen-a-protected-draft-before-the-first-store)
lets each registered artist return to the same encrypted recording, choose
a term and reserve the reviewed work in a private queue. Two simulated
accounts exercise independent grants, one refused signature, lost replies
and cold retrieval with uploaded and generated artwork. Both use the
standard layout. A blocked draft with generated artwork keeps the original
credits and two source graphs through review and reservation.
Studio still needs a supported Host grant request, artist approval on a
physical device and finalized storage and catalog readback for both artists.

## Artist allowance candidate — 2026-12-19

The [21 December rehearsal](implementation/evidence/studio-artist-capacity-2026-12-21.md)
enforces one base release per
verified owner by default, with an optional configured limit. It reserves
remaining storage and renewal capacity for already admitted drafts plus the
new release using a finalized writer read. Existing profiles keep their
binding and historical claims. Synthetic integration exercises two unlisted
owners concurrently, an exhausted artist allowance, a stopped-writer exact
extension, completion and retry of the same draft, as well as an expired or
insufficient Bulletin authorization and recovery after a refill.

The [registered-artist profile](../operations/bulletin-fresh-development.md#select-artist-admission)
explains the reservation; the [Studio procedure](../operations/bulletin-artist-publication.md#resume-after-a-capacity-stop)
explains the distinct refill/extension feedback. The shared writer's grant and
exact extensions remain operator actions. Live rollout on the existing v6
profile, two real artists, actual grant recovery, artist approvals, catalogue
readback and device playback remain open. No live storage operation follows
from these tests.

## Coordinated delivery — 2026-12-22

The [0.1.105 rollout](implementation/evidence/studio-0.1.105-server-rollout-2026-12-22.md)
verifies matching Web, Product, custody and edge APIs with the retained v6
profile, historical claim and finalized musical quota. The owner-level
admission and recovery feedback are now deployed. The existing claim remains
charged. Reconcile its draft, qualify two real verified owners, exercise the
exact extension and same-draft retry, and record actual wallet approvals,
independent catalogue identities and audible solo/Room playback before closure.
The earlier evidence records the dated candidate state.

## Prepared audio recovery activation — 2026-12-22

The [0.1.106 recovery rollout](implementation/evidence/studio-0.1.106-recovery-rollout-2026-12-22.md)
verifies the matched Web, Product and custody/edge update, preserved failed
audio job and the required shared grant. A read-only check on the new server
confirms capacity for the prepared graph and a second base allowance. Actual
same-draft retry, wallet approval and physical listening remain open.

Related work includes [live latency](bulletin-publication-admission.md), [catalogue retention](implementation/W33-media-edge-cache.md), [Host qualification](polkadot-product-readiness-and-killer-dapp-roadmap.md) and [fresh-generation acceptance](fresh-testnet-streaming-cutover.md). See the [Polkadot storage review](../research/polkadot-storage-and-artist-publication-2026-12-06.md) for grant sources and the two independent expiry clocks.

## Public-asset recovery activation — 2026-12-22

The [22 December public-asset diagnosis](implementation/evidence/studio-public-asset-capacity-2026-12-22.md)
confirms that 0.1.106 recovered the complete encrypted audio. It identifies the
fixed cover allowance as the next blocker and records the 0.1.107 candidate for
measured public-asset admission. The [0.1.107 coordinated rollout](implementation/evidence/studio-0.1.107-public-asset-rollout-2026-12-22.md)
confirms matching custody, API, Web and Product builds, ready audio retention
and capacity for the measured cover. The artist subsequently confirmed publication.
The [catalog read and access follow-up](implementation/listening-coherence.md)
record the active release. Audible solo and Room playback, concurrent
independent artists and grant recovery remain open.

## Test consent before choosing a file

Use the [local Studio rehearsal](../how-to/rehearse-artist-funding.md) to
check that the artist can name the payer, distinguish the first renewal
from the reserve, compare the cost of six and twelve months, and see
a shortfall before storage begins. After a lost reply, confirm the
original receipt and show any renewals already paid. Declining the
remaining work preserves the confirmed part and its renewal.
The exercise uses a generated example and cannot activate a writer.
