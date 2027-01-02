# Publication, listening reliability and CASH — execution order

## Pilot decision and next work

**1 January 2027 · Hold the public pilot.** [Web and Product 0.1.112](evidence/product-0.1.112-rollout-2026-12-28.md)
are the delivered testnet clients. The [December assessment](evidence/pilot-assessment-2026-12-30.md)
used local fixtures. It supplies no new participant or device evidence.
1.2.0 names the readiness goal here. It does not change a client version or
the [earlier source prerelease](https://github.com/knzeng-e/dotify/releases/tag/1.5.0).

Use [`dev` at 938e5f4b](https://github.com/knzeng-e/dotify/tree/938e5f4b7a0fc558d22a9bf018d2eeb9613cd555)
as the baseline for this assessment. The second column records what we could
test there. The final column links the candidates still to verify together.
[Dotify sprints](https://github.com/users/knzeng-e/projects/5) tracks their current status.

| Decision | Available on the baseline | Evidence still needed |
| --- | --- | --- |
| Can a song survive the loss of its serving copy? | [Catalog inventory](../../operations/artist-renewals.md#export-the-committed-w36-catalog), [offline backup check](../../operations/bulletin-track-backup.md) and [listening after a grant lapses](https://github.com/knzeng-e/dotify/pull/602) with test audio. | Refresh the [inventory](https://github.com/knzeng-e/dotify/pull/603) and [estimate](https://github.com/knzeng-e/dotify/pull/609) at the same finalized block. Recover the [media](https://github.com/knzeng-e/dotify/pull/614) with the working copy unavailable and the key recovered separately. Prove a cold listen. |
| Can an artist finish a second track without putting the first at risk? | [Studio planning](../../operations/artist-renewals.md#plan-a-track-in-studio), a [two-term quote](https://github.com/knzeng-e/dotify/pull/601) and a [two-artist rehearsal](../../operations/artist-funded-recordings.md) with generated files. The deployed Studio uses the service account. Its January 1 check found no active authorization. | Check [competing reservations](https://github.com/knzeng-e/dotify/pull/615), [return to the same draft](https://github.com/knzeng-e/dotify/pull/605) and [Host approval](https://github.com/knzeng-e/dotify/pull/617) together. Prove informed choice and independent accounts on actual devices, exact charges, catalog readback and a real renewal with the artist offline. Use the [layout comparison](https://github.com/knzeng-e/dotify/pull/604) for sizing only. |
| Did the same people complete the listening journey? | [Shared listening](https://github.com/knzeng-e/dotify/pull/599), [Room tip checks](https://github.com/knzeng-e/dotify/pull/600) and [pilot entry checks](../../operations/pilot-release-plan.md#gono-go-record). | On matching Web and Product builds, follow one verified payment through access, first sound and a shared visit. Confirm the guest hears the right recording after an interruption. Verify credits, recipient, consent, relay and rollback on separate devices. |

**First operational decision.** The [1 January check](evidence/bulletin-conservation-2027-01-01.md)
found no registered renewal for the 348 retained music blocks. Recover
renewal capacity for *street scriptures* first, then *Wakanda Anthem*.
Check the separate Product grant before it lapses. Verify fresh evidence
and explicit authority before spending any allowance.

*Adang Fobe* still had 0 of 257 dependencies retained. A cached listen
cannot establish retention. If the recording and key cannot be recovered,
ask whether the artist wants to publish again. Respect a decision to
leave it offline. Preserve the old catalog identity and reconcile access
separately before making any replacement visible. The [Studio receipt check](https://github.com/knzeng-e/dotify/pull/608)
addresses an uncertain disposable test operation only. No public Studio flow
charges a real recording to the artist’s own storage allowance.

**Outside pilot entry.** A subscription gives listening access. A copy
carries four downloads per included track across all transfers. An included
subscriber track needs no further subscription for download. A proof-gated
track still needs the current holder’s own verification. [Album tests](#albums-and-artist-access-research--2026-12-30)
and [gift review](../../design/private-gift-review.md) use simulated funds.
Keep live CASH, certificate sales and holder benefits separate from pilot
admission. Before offering verified listening, confirm how listeners
consent and how Lite and Full checks work on each supported device.

## Storage roles and verification

**29 December 2026 · direction toward 1.2.0.** The current Product delivery
is [0.1.112](evidence/product-0.1.112-rollout-2026-12-28.md). The target
below describes readiness, without changing the shipped version or declaring
a pilot date. [Project 5](https://github.com/users/knzeng-e/projects/5)
tracks workflow status. Earlier sections record decisions at their dates.

**30 December · next toward 1.2.0.** The [artist renewal candidate](../../operations/artist-renewals.md)
uses a separate artist budget for each registered Product owner. Six months
is the first planning scenario per accepted track, with one year as an option.
Dotify coordinates publication and monitors the graph. The artist must approve
the use of their own allowance. The chain processes approved recurring renewals.
Current uploads still debit the music writer. App delivery remains separate.
The [catalog check](evidence/artist-renewals-2026-12-30.md) puts *Adang Fobe*
back in scope. Prioritize the two still-retained titles by earliest expiry
while locating the authenticated backup and key for the missing track.
First [match the audio, cover and metadata backups](../../operations/bulletin-track-backup.md)
to that recording offline. Authentication, approved repair, renewed retention
and cold playback each need separate evidence.

The [local planning path](../../operations/artist-renewals.md#plan-a-track-in-studio) now checks the first and subsequent publication estimates, accepts a time-limited reservation and supports explicit extension. The artist sees reminders in Studio and on You in a signed-in session. Product storage and the native artist account still need independent verification.

The [local per-recording check](../../operations/artist-renewals.md#check-a-published-recording)
counts shared dependencies once and separates the pending first charge,
later windows and reserve. Use it during the independent account checks.

1. Run the read-only monitor for two consenting artists. Bind each native
   account to the correct registered owner. Verify independent headroom for
   store, renew and operations. Demonstrate a supported Host request, refusal,
   account change and fresh grant read without spending either service quota.
2. On disposable media prove artist-approved storage and registration for
   the full graph from the first publication. Start with the [isolated Studio test](../../operations/artist-renewals.md#verify-the-artist-signer-on-disposable-blocks).
   Check receipts, denial, recovery
   after interruption and another track sharing a cover. Observe a real cycle
   with the artist offline and the actual quota charged. Use the
   [two-artist rehearsal](../../operations/artist-funded-recordings.md)
   to [compare both review periods](../../operations/artist-funded-recordings.md#compare-terms-before-a-store)
   on the final files first, including a title with no artwork upload.
   Measure Host approval counts on device.
   Test a grant refresh,
   cancellation after the last reference, lost registration and cold recovery.
   A separate signer funded by Dotify needs its own opt-in experiment.
   The [earlier result](evidence/bulletin-roles-2026-12-29.md) established
   individual eligibility only. Restore missing catalog blocks separately.
3. Before offering a term publicly, reserve upload and renewal together,
   expose the exact term before confirmation, capture consent, deliver
   reminders outside Studio 30 and 7 days before expiry and support explicit extension.
   Qualify a yearly option after measuring the full service cost.

| Order | Work | Evidence needed to move on |
| --- | --- | --- |
| First · [#288](W33-media-edge-cache.md) | Reconcile every active app and music root, grant, expiry, registration and reserve. Alert on shortfall, missing data and stale checks. | Simulate alerts and interrupted runs. With a reviewed budget, have the artist store and register a disposable graph. Check the same artist’s quota debit, finalized receipts, expiry movement and cold solo and Room playback after an offline renewal. Deny an unauthorized key request. Rehearse loss separately. A different payer after the uploader’s grant lapses is a separate, optional sponsorship test. |
| In parallel · [#407](../bulletin-publication-admission.md), [#287](W32-streaming-encoding.md), [#532](../lagon.md) | Measure standard versus compact publication and time to first sound. Keep the two-device playback and navigation checks. | Same input and comparable networks, all blocks costed, cold Web and Product solo and Room journeys. Record failures and device builds as well as timings. |
| In parallel · [#85](../polkadot-product-readiness-and-killer-dapp-roadmap.md), [#523](../studio-publication-capacity.md) | Qualify the [artist allowance experiment](../../research/bulletin-roles-2026-12-29.md#smallest-useful-host-experiment). Keep current Studio on the music service writer. | Prove supported Host, informed choice, exact signer and receipts, denial and retry. Then run two artists, competing reservations, replenishment and same-draft recovery. Keep service publication available on Web. |
| Before the public pilot · [#158](W13-pilot-release.md), [#317](../fresh-testnet-streaming-cutover.md) | Keep the [bounded recovery exercise](#bounded-recovery-before-the-public-pilot) and matched deployment checks. | Recover independently authenticated encrypted media and its key, verify artist control, access, value flows and real shared listening. Prove ongoing monitoring and renewal on the supported inventory. |
| Conditional · [#12](W17-human-free-evidence.md), [#495](../personhood-status-policy.md) | Ask PCF about enrollment, context and consent. The [zero-address control](evidence/W17.md) only covers None. | Offer verified listening only after Lite and Full pass end to end on each supported surface. Optional after pilot. No identity requirement for Room guests. |
| Conditional · [#406](https://github.com/knzeng-e/dotify/issues/406), [#408](../product-cash-access-settlement.md), [#524](../capacity-media-feasibility.md) | Retain merchant Host and settlement gates. Compare larger encrypted works after the compact baseline. | Prove final payment, entitlement and beneficiaries before CASH. Require measured cost, cold listening and provider recovery before adding storage or video. |

The [storage decision](../../research/bulletin-roles-2026-12-29.md) separates
deployment, publication, renewal and key delivery. Existing retention
obligations continue while the experiments run.

## Full-length release and listening review — 2026-12-22

After [0.1.107](evidence/studio-0.1.107-public-asset-rollout-2026-12-22.md)
the artist confirmed full-length publication. The [listening review](listening-coherence.md)
records the catalog check, a stale access display and the client candidate.
The remaining [autonomy checks](../studio-publication-capacity.md#acceptance)
include independent artists, grant recovery and retained playback. The
publication speed, conservation and pilot gates below remain in force.

## Merchant Host qualification result — 2026-12-21

[Product 0.1.104 is delivered](evidence/product-0.1.104-rollout-2026-12-21.md).
The owner's iOS 0.10.0 (25) / Runtime 0.31.0 observation reports the ordinary
payment-status lookup recognized and merchant purse lookup unavailable. The
copied build identity matches the published source `b5f6d36f`. #406/#408 retain their live CASH
qualification gates. Publication, playback and conservation remain independent readiness work
while waiting for a compatible merchant Host; a separately approved
direct gift still requires visible recipient/units and independent receipt proof.

## Albums and artist access research — 2026-12-30

The [local edition rehearsal](../../design/artist-editions-2026-12-30.md)
tests album composition and explicit purchase inclusions, listening without
a mint, wallet-specific proof, transfer without a reset, and four initial
downloads per copy and recording. No funded test or production release.
After the publishing and storage checks, qualify [#408](../product-cash-access-settlement.md)
with verified order-to-entitlement, beneficiary and refund evidence.
Then test protected delivery, receipt replay, stale ownership and recovery.
Keep proof-gated sales conditional on [W17](W17-human-free-evidence.md).
The [local verifier](../../../contracts/evm/experiments/editions/holderBenefits.ts)
tests a reusable discount and a single admission per copy and campaign.
Real venues need a shared authority and a defined refund and dispute process.

## CASH subscription research selected — 2026-12-19

The owner selected [#408](../product-cash-access-settlement.md) for the next
implementation increment after the artist-month rehearsal. The
[reconciliation design](../../design/product-cash-access-reconciliation-2026-12-19.md)
tests the link between final payment, exact royalty allocation and canonical
access. It keeps live settlement pending the matching Host and recipient proof
under #406. Publication and conservation acceptance below remain open before
the public pilot.

## Publication and storage scope — 2026-12-06

The owner published Adang Fobe and confirmed audible solo and Room playback on
Product 0.1.94. This is one accepted artist journey on a bounded profile. The
[Polkadot storage review](../../research/polkadot-storage-and-artist-publication-2026-12-06.md)
documents the relevant network and Host distinctions.

| Phase | Issue | Next verifiable result |
| --- | --- | --- |
| Now | [#407 Publication speed](../bulletin-publication-admission.md) | #521 and #522 merged after the shared FFmpeg fix. Compare live standard and compact publication on comparable inputs, through cold solo and Room playback. |
| Next | [#523 Publication autonomy](../studio-publication-capacity.md) | Local candidate checks whole-release reservations against the finalized shared grant, limits each owner and rehearses exact-draft extension/refill. Verify the matched hosted rollout, two real artists, grant recovery and playback. |
| Next, before the public pilot | [#288 Bulletin conservation](W33-media-edge-cache.md) | Monitor and renew every required dependency. Prove playback after the writer's quota expires while the media remains retained. Existing retention obligations continue immediately. |
| Product feasibility | [#524 Parity Capacity](../capacity-media-feasibility.md) | Use the compact Bulletin result as the comparison baseline for a synthetic encrypted release. Decide using upload and cold playback times, retention costs and provider failure recovery. |

[#317](../fresh-testnet-streaming-cutover.md) coordinates the matched fresh
generation. [#287](W32-streaming-encoding.md) owns the broader streaming and
physical playback evidence. [#85](../polkadot-product-readiness-and-killer-dapp-roadmap.md)
owns shipped Host capability. [#158](W13-pilot-release.md) owns the public-pilot
decision, including the deferred real recovery exercise.

## Service reset candidate after the first artist runtime

The [standalone Product build](../../how-to/create-artist-runtime-on-product.md)
checks the accepted artist key, previews the next Paseo approval and reconciles
interrupted setup from finalized state. Product 0.1.91 was delivered and the
artist setup screen completed on the phone. A finalized Paseo read found the
runtime registered and owned by the recorded artist.

The [managed PostgreSQL reset](../../operations/shared-api-state.md#reset-a-managed-development-namespace)
prepares the empty generation and changes the managed runtime policy in one
transaction. Hosted activation and the first release remain ahead.

## Fresh-generation publication attestation candidate

The client publication guard now binds the actual factory and directory it
receives to the [reviewed fresh-core report](evidence/fresh-core-bytecode-2026-11-23.md).
Tests tie the attestation to the registry bytecode hash and exact version-4
CDM bindings. Simulated creation and interrupted setup at stages 4, 6 and 7
target that same factory. Physical signer control, artist approvals and the
matched service/client cutover remain to be verified.

## Owner decision, 23 November 2026

The [development reset policy](../../how-to/prepare-fresh-testnet-generation.md#development-reset-policy) supersedes earlier
preservation, migration and global pending-runtime discovery prerequisites.
Start each development generation with empty application state. Keep selected
artist state reconciliation and interrupted creation recovery in the onboarding
flow. Historical checkpoints below record their original scope.


## Full fresh-core bytecode readback, 2026-11-23

The [exact readback](evidence/fresh-core-bytecode-2026-11-23.md) verifies the ten
deployed contracts including embedded constructor values, with both version-4
CDM bindings at one finalized block. Apply the development reset policy when
preparing the fresh-generation publication attestation.

## Real selected-artist readback, 2026-11-23

The [clean-source observation](evidence/artist-prerequisites-2026-11-23.md) accepts the intended
account's existing mapping and absent pending/registered runtime at block
16,102,263. The candidate isolates PAPI 3.3.0 for the operator and resolves native
to canonical Ethereum block identity; the frontend dependency stays unchanged.
A separate recompiled ten-contract/core/CDM read passes. Global native pending
discovery, publication attestation, signer control and onboarding remain open;
no runtime, service/client activation or funded action occurs.


## Selected-artist prerequisite reader candidate, 2026-11-23

The [read-only operator candidate](../../how-to/check-artist-onboarding-prerequisites.md) checks the intended
Product key's existing native mapping and direct pending/registered factory
state at one finalized native/EVM block, with exact CDM and core bindings.
It distinguishes absent, pending and registered artists without EVM event-log
absence assumptions. This is one artist's state, not global pending discovery,
reviewed-bytecode attestation, signer control or publication activation. Those
remaining prerequisites still precede artist approvals; #85/#317 remain open.
No live check, delivery, service switch or funded action is recorded here.


## Artist account choice and native mapping accepted, 2026-11-22

The [source-bound 0.1.90 iPhone report](evidence/host-account-ios-0.1.90-2026-11-22.md) matches delivered
`ecba4ea0`, and the owner confirms the intended Product account (index 0).
Local SS58/H160 derivations match its key. A separate read at finalized native
block 16,093,142 finds an existing `Revive.OriginalAccount` mapping to that same
key. No new registration, signer or transaction was used. The raw report is
retained privately; public evidence binds its digest/account fingerprint.
Next are an identified signer-control context and native-aware fresh-factory
attestation/pending-runtime prerequisites before artist approvals. No repeat
account test or funded action is requested. #85 / #317 and matching service,
value/media gates remain open; CASH stays disabled.

## Native account client delivered, 2026-11-22

The [verified 0.1.90 delivery](../../operations/host-account-0.1.90-delivery-2026-11-22.md) serves source `ecba4ea0`.
Five Bulletin operations / 423,532 bytes and two zero-value native DotNS batches
finalized within the explicit new approval. Exact-source CI, actual custody
unsigned checks, independent bytes/records/fee readback and restored/stopped
custody pass. Fly's earlier idle update applied late; the snapshot was reused
and the prior blocker below is historical. The authority is now consumed.
Preserve the new future floor: 2,383 operations / 605,097,938 bytes. Next is the
owner's physical Product-account report. Native mapping, signer control,
fresh-factory/onboarding, services/value/media remain separate; #85 / #317 stay
open and CASH stays disabled. No new artist runtime or musical write is included.

## Approved account-client operation blocked by Fly, 2026-11-22

The owner approved plan #507 after green exact-source `ecba4ea0` CI. Its
[execution record](../../operations/host-account-0.1.90-execution-blocker-2026-11-22.md) shows one completed 14-day snapshot,
then repeated Fly HTTP 408 on stopped-machine idle updates. Metadata recovery
returned the original runtime configuration/stopped state. No lease remains;
no private signer was loaded, permit/journal created or blockchain write sent.
The native entry is still 0.1.89; no phone account test is requested yet.
Resolve the in-place Fly update failure, reuse the snapshot and repeat fresh
checks before the remaining approved finite publication. The snapshot allowance
is used; previous 0.1.89 authority stays consumed. #85 / #317, fresh-factory/native
mapping/signing/services/value/media gates remain open; CASH stays disabled.
Earlier same-day preparation entries retain their historical scope.

## Exact account-client delivery plan prepared, 2026-11-22

Merged #506 / `dev` `ecba4ea0` is frozen as the [0.1.90 native plan](../../operations/host-account-0.1.90-publication-plan-2026-11-22.md).
Offline CAR/byte checks, public Host/ownership/quota reads and local PAPI 3 call
round-trips/fee estimates pass. Five Bulletin operations (423,532 bytes) and two
zero-value native DotNS batches are planned; no blockchain write is performed.
Automatic review blocks temporary remote custody changes until explicit approval
of this new scope. The original configuration and stopped state are unchanged;
actual custody readiness and publication remain pending. Do not repeat the
0.1.89 phone test or request account action before identified delivery.
#85 / #317 stay open; native mapping, signing, factory prerequisites, matched
services/value/media acceptance and disabled CASH retain their separate gates.

## Account-address qualification candidate, 2026-11-22

After merged #505, the [separate 0.1.90 source candidate](../../operations/host-account-qualification-client.md)
requests the Product account only after supported Host info and an explicit
user gesture. It records public SS58/H160 derivation and optional owner
acknowledgement, not chain mapping or signer control. No new publication,
artist runtime, service activation or transaction is performed. Physical
account acceptance and fresh-factory/native discovery remain before onboarding;
#85 / #317 stay open and CASH stays disabled.

## First iPhone Host-info gate accepted, 2026-11-22

The [source-bound 0.1.89 report](evidence/host-info-ios-0.1.89-2026-11-22.md) matches delivered
source `5de0b31e` and reports Polkadot App 0.10.0 (23) / Runtime 0.31.0.
Only the non-spending `system.info` / version gate passes. Next is the selected
Polkadot artist account mapping in a separately identified context, followed by
fresh-factory prerequisites and artist-signed onboarding. Account/signing,
settlement and matched media acceptance remain open; #85 / #317 stay open and
CASH stays disabled. Earlier dated checkpoints retain their original scope.

## Read-only Host client delivered, 2026-11-21

The [native 0.1.89 delivery](../../operations/host-info-0.1.89-delivery-2026-11-21.md)
now publishes the isolated Host-info reader from merged/tested `5de0b31e` (#504).
Five Bulletin operations and two zero-value DotNS batches finalized within the
explicitly approved plan; independent receipts and byte/source readback pass.
The old publisher remains stopped and protected history is unchanged.

The next #85 gate is the real iPhone `system.info` report from this exact client.
It contains no catalogue/account/signing/API path. Account mapping and artist
onboarding need a later identified context; #317's new key/profile and coordinated
services/client activation remain pending. Native publication is not physical
Host, artist-payment or media acceptance. The operation's write authority is
consumed; CASH stays disabled.

## Metadata/CDM checkpoint, 2026-11-21

The [fresh core's Bulletin metadata and CDM version 4](../../operations/fresh-cdm-2026-11-21.md)
are finalized and read back; its pre-onboarding directory is empty. #317 remains
Now / Production spine / P1. The old custody publisher is stopped for maintenance,
with protected history retained. Prepare the identified Polkadot-app qualification
client for the owner's artist account, then complete artist onboarding, the new
key/profile domain and matched service/client activation. Hosted APIs, bootstrap
and delivered clients have not switched. Native/Host acceptance remains open;
CASH stays separate.

## Matched fresh generation preparation, 2026-11-20

Merged #501 / `dev` `146fb446` is now the source of the
[deployed and finalized fresh core](../../operations/fresh-testnet-2026-11-20.md).
The next #317 operation accepts a development maintenance interruption: create
the artist runtime through its wallet, configure its Bulletin publisher, then
start the matched services and clients. CDM, service namespace, receipts,
new-generation bootstrap and identified delivery must agree; they have not
switched at this core checkpoint. Native/Host acceptance remains open.

#483 is merged on `dev` `e109968a`, with the same tree as tested `b284260b`.
The owner now selects [#317 fresh-generation preparation](../fresh-testnet-streaming-cutover.md)
in Now / Production spine / P1. Complete default metadata installation,
signer-free core planning and exact finalized readback precede the coordinated
contracts/API/client cutover. [The procedure](../../how-to/prepare-fresh-testnet-generation.md)
owns that sequence. Source changes do not deploy or erase active state.

#85 keeps actual named-Host qualification; native payment and matched-generation
listening acceptance remain open. #406 stays Next and #408 Later. The earlier
dated observations and audit decisions below retain their original scope.

## Runtime 0.31 qualification selected, 2026-11-20

#500 is merged in tested `dev` `91da9589`. The owner now selects #85 / #483
qualification before freezing the client for the clean generation. New
[owner screenshots](evidence/product-host-ios-031-2026-11-20.md) show iPhone
Polkadot App 0.10.0 (23), Runtime 0.31.0 configured and native CASH UI. The
[updated candidate](../../design/product-sdk-045-migration.md) integrates dev;
its first device gate is an actual non-spending info report, followed by named
account/signature and matched-generation native/media acceptance.

#85 is Now / Product SDK / P1. #406 stays Next / Research, pending real support,
units, recovery and artist distribution. #408 stays Later / Research. Clean
contract deployment preparation can progress alongside qualification; native
payments and protected media must use matching contracts/API/clients. Publication,
listening, recovery and pilot gates remain open. This selects source work and
prepares a recipe, not a deployment or funded trial. Earlier dated checkpoints
below retain their original observations.

## Coordinated SDK 0.45 candidate, 2026-11-17

The owner selects a [single current-family migration](../../design/product-sdk-045-migration.md)
with legacy info correction and explicit transaction V2 compatibility checks.
The candidate requires a named 0.31.x Host before transaction/promotion acceptance;
known phone 0.26 and Desktop 0.29 cannot supply that gate. Deployed versions,
CASH, compact activation and deferred recovery keep their existing boundaries.

## Paid-access decision, 2026-11-20

The owner selected [A05 / #499](../preserve-paid-release-access.md): preserve a
prior Classic buyer's access to the same active release across mode changes;
deactivation still denies new access and reactivation restores the grant.
The [rule](../../reference/paid-release-access.md) separates paid entitlement from
humanity proof, availability and upgrade authority. The branch initially started
from tested `dev` `61007d85` and now integrates `dev` `1304dbb0`, which merged
[A08 / #498](https://github.com/knzeng-e/dotify/pull/498). A05 remains under review
in #500. Remaining native/physical, SDK/Host and recovery/pilot gates precede
the selected fresh generation. No live payment, deployment or old-state
migration occurs here.
Earlier checkpoints retain their original scope.

## Bounded directory checkpoint, 2026-11-19

#496 / A06 is merged into `dev` at `61007d85` with all executed CI checks passing
(the workflow's conditional live Project check was skipped). Next source scope:
[A08 / #497](../bounded-contract-pagination.md), a bounded directory response and
overflow-safe arithmetic with compatible API/Web/Product readers. Its
[page reference](../../reference/contracts-api.md#directory-page-bounds-a08)
defines cursor behavior and limits. A05's paid-policy decision and the remaining
native/physical acceptance gates precede the matched fresh generation. No
redeployment, migration, SDK/Host upgrade or CASH activation occurs here.
Earlier checkpoints below retain their original scope.

## Supported personhood checkpoint, 2026-11-19

#494 / A07 and NFT removal is merged into `dev` at `9767cbb6`. The next bounded
source correction is [A06 / #495](../personhood-status-policy.md): refuse unknown
or malformed evidence without letting typed diagnostics revert. Its
[reader policy](../../reference/personhood-status-policy.md) preserves supported
tiers and independent Free/Classic/artist access. A08 pagination and A05's
product decision remain next, before the selected matched fresh generation and
native/physical acceptance. This does not activate W17 or deploy/reset state.
Earlier checkpoints below retain their original scope.

## Exact-price and NFT-free checkpoint, 2026-11-19

#492 / A03 is merged into `dev` at `ba2b8f92`. The owner selected
[A07 and NFT removal / #493](../native-price-without-nft.md): exact prices for
EVM/Substrate publication and payment, releases without token minting/ownership
or holder access, and matched generated readers. The [candidate model](../../reference/native-price-without-nft.md)
defines the breaking interface and native precision configuration. A04's NFT
transfer route is removed rather than expanded. A05's access-policy decision,
A06/A08, other remaining audit corrections and Revive/physical Host acceptance
remain before the selected clean-generation rollout. No deployment/reset occurs.

## Artist authority checkpoint, 2026-11-19

#489 / A09 is merged into `dev` at `2af6d093`, with the reviewed tree. The owner
confirmed that administration transfer must not transfer artist identity.
[A03 / #490](../runtime-artist-authority.md) now separates those roles, preserves
artist publication/profile authority and requires recipient acceptance for
administration. [Its model](../../reference/runtime-artist-authority.md) adds a
fresh-generation compatibility gate; no API/contract deployment or old-state
migration is performed. A04/A06 and other audit corrections, native acceptance,
SDK/Host and recovery/pilot gates remain before activation.

## Smart-runtime audit checkpoint, 2026-11-18

The owner prioritized the payments and whole-contract audit before further CASH
research. #485 is merged into `dev` at `2198a447`; the owner selected a complete
fresh testnet generation after corrections, abandoning previous contracts,
releases and references as active state. No redeployment/reset has occurred.

[A01 / #486 runtime isolation](../catalog-runtime-isolation.md) is merged in #487
at `6ca1f50c`; its tree matches the reviewed PR head. Next source scope:
[A09 / #488 finalized key authority](../finalized-key-authority.md).
Its [reader policy](../../reference/catalog-runtime-isolation.md) keeps a broken
artist runtime from acquiring availability control over healthy discovery and
key grants. A09 now requires finalized and current positive authority, with a
retry-only pending response. Endpoint acceptance, other audit corrections and
matching delivery remain before the [fresh-generation procedure](../../operations/deployment-configuration.md#native-payment-correction-candidate-484).
The SDK/Host hold, CASH evidence and physical acceptance gates below still apply;
this checkpoint supersedes their earlier immediate-work order.

## SDK/Host research checkpoint, 2026-11-17

The [SDK/Host upgrade investigation](../../design/product-sdk-host-upgrade-decision-2026-11-17.md)
reproduces protocol limits with published codecs and records the owner's iPhone
Runtime 0.26 plus the verified Desktop 0.9.4 archive. Hold the default SDK 0.45
upgrade; #85 next selects and validates a distribution-specific candidate.
#406 CASH tips still await actual Host, amount-unit and artist-policy settlement
evidence. Production pins and deployed clients remain unchanged.

## Bounded Bulletin listening and artwork checkpoints, 2026-11-17

[The Eskapade baseline and reopening](evidence/bulletin-room-baseline-2026-11-17.md)
complete in 1.807 s and 0.842 s of media preparation on delivered 0.1.88. Owner
Pause/guest/lock/artwork checks pass on both, with first-journey end-of-track
confirmation and about 79 s of background observations on the second.
[The subsequent solo/Room track-change check](evidence/bulletin-track-change-artwork-2026-11-17.md)
also passes with owner-confirmed correct presentation and guest sound, plus
about 30 s of Room background boundary observations. Both bounded checks pass;
no extra unchanged exercise or speculative latency/artwork patch is selected.

Next advance **#406 bounded CASH-tip feasibility research**, as permitted while
remaining physical acceptance waits. #388 native controls and unobserved triggers,
broader #395/pilot criteria, #407 publication latency, compact activation and
owner-deferred real recovery retain their separate gates. These partly cached
observations do not establish cold starts, a controlled speed gain or universal
native reliability, and do not activate CASH or another funded trial.

## Bulletin-only readiness scope, 2026-11-17

The owner has excluded the older ordinary IPFS path from active acceptance and
further optimization. Use an existing accessible Bulletin release for Room,
continuity and artwork checks; Adang Fobe's IPFS traces remain historical evidence,
not Bulletin gates. Its [retirement assessment](evidence/api-cache-rollout-2026-11-16.md#adang-fobe-retirement-assessment)
records the owner-signed deactivation and public readback: Adang Fobe is inactive;
all four active releases use Bulletin.
A same-file re-upload is rejected by the registry; identity-preserving migration
would need a separate contract/publication change. No republication or storage
deletion occurs. The product-work order below and
deferred real recovery remain unchanged.

## Public API cache delivery, 2026-11-16

[The API-only delivery](evidence/api-cache-rollout-2026-11-16.md) installs #477
from frozen `72e28eba` on both public replicas. Registry/source, preserved
configuration and health/readiness checks pass; no rollback or other service
change occurs. Web/Product remain 0.1.88. Subsequent reports retain a 60.178-s
initial timeout, a 41.562-s retry using client cache, then a 29.114-s success;
owner Pause/guest checks pass. Adang Fobe still uses the older IPFS path, while
the four other active catalogue releases select Bulletin. Next measure an
existing accessible Bulletin release; these IPFS observations do not validate
that path. Cold latency, hosted memory and #395/#388 acceptance stay open;
compact/CASH and deferred recovery keep their separate gates.

## Bounded IPFS replay correction, 2026-11-16

[The server cache candidate](evidence/ipfs-rendition-cache-replay-2026-11-16.md)
removes reproduced 73-object replay churn with the same 16-MiB ciphertext payload
bound and 128 fixed entries. The existing Adang Fobe public reference uses this
reader; actual phone cache state remains unknown. Review/CI and an API-only
matching delivery precede hosted reuse acceptance. Cold pre-response latency and
#395 repeated listening remain open; no phone speed gain or artwork correction
is claimed. Web/Product stay 0.1.88; compact/CASH and deferred recovery retain
their separate gates.

## Transport-phase client delivery, 2026-11-15

[Web/Product 0.1.88 is delivered](evidence/product-0.1.88-rollout-2026-11-15.md)
from frozen `4cbdb4f4`, based on tested dev `bbfaae56` after #475. Independent
artifact/Web/retention/DotNS and unchanged custody checks pass. One matching Wi-Fi
phone opening/Pause/guest-lock/artwork check passes, with 34.857-s preparation.
Relay admission and pre-response HTTP work dominate; their upstream/network cause
remains unknown. Investigate that bounded path before a latency correction; no
speedup or artwork fix is claimed. #395/#388 stay open. Server
images remain `91f25c77`; compact/CASH and owner-deferred recovery retain their
gates. Older checkpoints retain their dated scope.

## Distinguish transport waits before retuning, 2026-11-15

[The client diagnostic candidate](evidence/room-read-phase-timings-2026-11-15.md)
separates relay/native/header/body work and settled failures in the existing
explicit support report, following the matched 36.955-second phone result.
Local checks pass without additional requests, persistence or changed resource/
access limits. Review and authorized matching delivery precede measurement;
there is no latency gain or native-artwork fix claimed. Clients remain 0.1.87;
#395/#388, compact/CASH and owner-deferred recovery keep their separate gates.

## Complete-read client delivery, 2026-11-15

[Web/Product 0.1.87 is delivered](evidence/product-0.1.87-rollout-2026-11-15.md)
from frozen `1d3ce028`, based on tested dev `54beb926` after #473. Complete
artifact/Web/retention/DotNS checks and unchanged custody restart/history pass.
The owner confirms one first opening (~36 s; matching trace 36.955 s), Pause and
audible guests through phone lock, but no lock-screen cover. Read work dominates;
different cache counts from 0.1.86 do not establish a speedup or regression.
Next: remaining bounded read-path latency and the #388 native-artwork failure;
repeated/full-track acceptance stays open. Server images remain `91f25c77`;
compact/CASH and owner-deferred real
recovery keep their separate gates. Older checkpoints retain their dated scope.

## Complete-read scheduling candidate, 2026-11-15

[The next #395 correction](evidence/room-preparation-read-scheduling-2026-11-15.md)
removes an ordered-window wait from complete Room preparation. A slow early
fragment no longer prevents spare transport capacity from collecting later
parts; final assembly retains order and access checks stay authoritative. Local checks pass,
without new capacity or deadline. Review/merge and matching delivery precede
physical latency acceptance. Web/Product remain 0.1.86; compact/CASH and the
owner-deferred recovery keep their separate gates.

## Queued-read client delivery, 2026-11-14

[Web/Product 0.1.86 is delivered](evidence/product-0.1.86-rollout-2026-11-14.md)
from frozen `61f4a452`, based on tested dev `fd56e16d` after #471. Independent
delivery and same-image custody/history checks pass. The owner confirms a first
Room opening (~29 s), Pause and guest/short-lock sound. Its matching trace measures
33.153 s with 16 cached / 57 HTTP objects: complete media reads dominate, not
authorization or assembly. Next: reduce remaining bounded read-path latency and
collect comparable starts. This single partly cached result is not a controlled
speedup or a diagnosis of the earlier timeout.
Servers stay `91f25c77`; compact/CASH and owner-deferred real recovery keep their
separate gates. Older checkpoints below describe their original state.

## Queued Room read candidate, 2026-11-14

[The next #395 slice](evidence/queued-room-ciphertext-reuse-2026-11-14.md) avoids
re-downloading ciphertext completed by solo during relay waiting. A controlled
three-request case now needs two, preserving the same cache, access and resource
bounds. This candidate is locally tested, not deployed or a measured phone
startup fix. Review and matching delivery/first-attempt acceptance remain next;
Web/Product stay 0.1.85 and the real recovery rehearsal stays owner-deferred.

## Free-track client delivery, 2026-11-14

[Web/Product 0.1.85 is delivered](evidence/product-0.1.85-rollout-2026-11-14.md)
from frozen `02ae5b31`, based on tested dev `26e3b595` after #469. Independent
application/Web/retention/DotNS checks and unchanged custody restart/history pass.
The owner reports continuous solo and, after a successful Room retry, respected
Pause plus audible guests during the requested short lock on Polkadot app
0.10.0 (20). The first opening still times out at about one minute / displayed
99%. The received 0.1.85 report shows a successful 2.14-second preparation,
with no timeout; the owner confirms it comes from another listen/session. It does
not measure the failed attempt or its immediate retry. Keep #395 open and capture
a failure report before retry/reload if it recurs, without requesting a repeat
just to replace this missing trace. Cache/network conditions are unknown, so this is not
cold-start acceptance or a controlled speedup. The server delivery remains `91f25c77`; compact,
CASH and the owner-deferred real recovery keep their separate gates. Earlier
checkpoints below retain their historical scope.

## Current listening blocker, 2026-11-14

The post-server-update check fails: Free solo playback buffers repeatedly and
Room preparation does not finish. [The matched report and candidate](evidence/free-room-loading-2026-11-14.md)
show prompt authorization and slow audio reads. Prioritize #395 transport
continuity and a matching cold/warm phone check before advancing acceptance.
No wallet requirement is added; the real recovery rehearsal remains deferred.

## Server delivery, 2026-11-14

[The merged server security/runtime fixes are delivered](evidence/service-security-rollout-2026-11-14.md)
on the five existing machines. Image/health checks and protected-state comparisons
pass; Web/Product remain 0.1.84. The failed physical follow-up is described above
and takes priority over advancing acceptance. No musical allowance, compact/CASH
activation or real recovery was added. Earlier checkpoints retain their dated scope.

## Client delivery, 2026-11-14

[Web/Product 0.1.84 is delivered](evidence/product-0.1.84-rollout-2026-11-14.md) from frozen `2f6c5cda`,
based on merged/tested dev `91f25c77`. Exact-source CI, complete Web/object and
finalized-DotNS readback pass; custody restarts once with its unchanged #426
image/configuration and preserved histories. Explicit Pause, bounded artwork
return recovery and About support/Host labels are delivered. The owner confirms
Pause through unlock/preparation, audible resume at position, guests during the
requested short lock and solo/Room covers on Polkadot app 0.10.0 (20). Repeated
full-track/rapid-change acceptance remains open. Server-side security delivery, compact
activation, startup latency and the owner-deferred real recovery keep their
separate gates. Earlier dated checkpoints below retain their historical scope.

## Combined listening delivery, 2026-11-13

[Web/Product 0.1.83 is delivered](evidence/product-0.1.83-rollout-2026-11-13.md)
from tested dev for the next physical Room/artwork checks. Exact release CI,
independent object/Web/finalized-DotNS readback and the unchanged custody image's
restart/health are verified. Physical continuity, latency and artwork acceptance
remain open. This delivery activates no compact publication and deploys no #456
server optimization. Resume the existing-track phone/guest checks; safe bounded
CASH research may proceed while device acceptance waits. Keep #407/#395/#388 open
and keep the real second-computer recovery deferred.

## Pause follow-up after phone delivery

The owner accepts the reported 0.1.83 audible preparation/short-lock guest paths,
but reports Pause overridden at Room opening and sometimes on phone unlock.
[The bounded Pause correction](evidence/explicit-pause-authority-2026-11-13.md)
is implemented for review, not delivered. Finish its matching Pause/native-control
acceptance next. #388 remains open: an immediate-lock cover failure lacks a matched
failed report; the subsequent 20-ms PNG report is a successful control. Keep these
facts separate from native-display reliability, startup speed and CASH readiness.

## Room continuity candidate, 2026-11-13

[The same-track handoff](../../adr/0059-preserve-solo-during-room-preparation.md)
keeps solo listening active during mobile Room preparation, within the existing
access and media limits. It is an independent #395 product slice, not deployment,
a measured startup speedup or physical background acceptance. Recovery remains
deferred at the owner's request; #407 and the public-pilot safety gates stay open.

## Product work first

The owner has deferred the real second-computer recovery rehearsal until after
the other product-readiness work. Resume publication latency, then Room startup,
reliable solo/Room lock-screen artwork and bounded CASH research in the order
below. Keep the prepared recovery artifacts; do not continue recovery tooling,
request its capture/key-transfer approval or run that rehearsal in this phase.

This is an execution order, not a requirement to close every parent issue before
starting the next independent task. #407 can remain open for deferred operational
acceptance while safe #395/#388 work progresses. Existing deployment/format
activation gates remain; defer an affected activation rather than waive its
safety requirements. Real recovery remains a pre-public-pilot acceptance gate,
with the bounded scope below, and is not marked complete by this deferral.

## Bounded recovery before the public pilot

Recovery protects artists from losing access to their music if the source
computer or storage service fails. It is a public-pilot gate, not a prerequisite
for every development change. The deferred slice is **one real independent
recovery**, not a general backup platform. #407 stays Now / In Progress for
publication latency; resume the rehearsal after the product work above.

When resumed, the slice ends when all of these are evidenced for one existing release:

1. Bind the backup to the selected artist, runtime and registered release
   reference. Record the trusted archive and key-version expectations separately
   from the copied files; a catalogue entry alone is insufficient.
2. Keep a verified encrypted copy on the selected second computer, independently
   of the source computer and Fly. Recover only the agreed content-key version
   through the separate private vault; disclose its full domain scope before
   export. Wallet and publication signers are excluded.
3. Reconstruct and authenticate the complete published audio offline on that
   second computer, with source inputs unavailable and the archive read-only.
   Record the artifact identities, outcome and remaining limits. Do not treat
   cryptographic authentication as an audible listening test or a service restore.

**Stop rule:** after this scenario passes, record its evidence and end this
recovery slice. Add recovery tooling only to execute this scenario
or fix a demonstrated failure/security gap. General backup scheduling, additional
recipient platforms, exhaustive fault matrices and a backup-management UI are
outside this slice; they do not become prerequisites through incidental follow-up.
If a missing capability blocks the scenario, record that exact gap and continue
independent safe work instead of extending the rehearsal indefinitely.

This bounds the development work; it does **not** waive current-history and
service/image rollback, hosted capacity, physical Web/Host listening,
Room/background continuity, conservation, access or value-flow acceptance.
The existing activation gates still apply before a new compact-format rollout;
public-pilot acceptance remains broader than this one recovery result. A
recoverable copy also does not renew Bulletin retention. No real capture,
key export, maintenance or funded trial is authorized by this plan.

### Evidence available and deferred action

Tested dev `93e99042` includes merged [#452 published-block archives](../../operations/bulletin-published-archive.md)
and [#454 explicit offline audio authentication](../../operations/bulletin-published-audio-check.md).
These preserve immutable blocks after temporary queue pruning and authenticate
against explicit reference/key inputs without activating a publisher. The
[V4 generated reader is owner-accepted on the second Mac](evidence/second-mac-v4-2026-11-13.md).
**Real data/key transfer and second-computer authentication are not yet accepted.**

After the product work, finish the concrete one-release encrypted-transfer
procedure and separate key-recovery instructions, obtain the scoped operational
agreement and run that single rehearsal. Until then, preserve the prepared
artifacts without further recovery implementation or capture. Do not repeat
accepted generated/device checks unless changed artifacts or a failure justify it. A failure must leave existing
production files, key versions and publication histories intact.

The [compact-delivery reference](../../reference/bulletin-compact-delivery.md),
[generated recovery procedure](../../operations/bulletin-generated-restore-rehearsal.md)
and [resource probe](../../operations/bulletin-resource-envelope.md) describe
implemented controls and their limits; none proves hosted or physical acceptance.
Delivery remains Web/Product/public APIs 0.1.82 / custody #426.
The separate [Room-start measurement candidate](../../how-to/measure-room-startup.md)
can progress offline; it is not a deployed startup fix. After publication latency,
the selected product order remains #395 Room startup → #388 system artwork →
#406 CASH tips → #408 CASH access.

## Listening security review, 2026-11-11

[The bounded #431 correction](../listening-security-hardening.md) keeps disconnect and grant expiry
authoritative at key delivery, rejects malformed Room input before mutation and
bounds negotiation work per socket. Shared listening, anonymous guests and free
access retain their existing policies. This is a code candidate alongside #407,
without deployment or new publication authority; physical Host/load acceptance
remains separate. Earlier dated entries retain their historical scope.

## Compact graph and durable layout binding, 2026-11-11

[The next #407 implementation](../../adr/0052-bulletin-layout-inventory-binding.md) adds a fixed 256-KiB compact graph constructor
and binds its layout to a distinct journal version before any storage intent.
Current jobs and publications keep their existing format; composition and
prepared recovery refuse compact inventories before producing an unsupported
reference. Restart/lost-acknowledgement tests preserve the same graph, generation,
nonce and attempts. Versioned references, reviewed per-identity admission,
API/Host range readers and real-media acceptance remain next; no compact switch,
service delivery or new trial is enabled. Custody stays on #426 and Web/Product/
public APIs on 0.1.82. #407 remains Now/In Progress before Room/artwork/CASH.

## Offline compact-layout study, 2026-11-11

[The reproducible #407 study](evidence/bulletin-compact-layout-2026-11-11.md) compares
unchanged standard paths with experimental per-quality segment packs. Retaining
init and the first segment separately models 108 → 60 blocks and nine → six
waves with 256-KiB chunks. The prototype preserves ciphertext/HMAC/GCM and
bounds range reads, but existing API/Host paths cannot read later packed segments.
Cold seeks can fetch extra chunks. Next: review explicit layout/reference and
per-identity persistence, then implement/test API/Host integration and real
first sound. 429 API tests pass; this checkout-only experiment changes no
production reader/writer, format, key, budget or service. No write/maintenance
is authorized. #407 stays Now/In Progress; Room/artwork/CASH keep their order.

## Post-optimization publication and listening confirmed, 2026-11-11

[The approved exact trial](evidence/bulletin-eskapade-activation-2026-11-11.md) now publishes and plays, confirmed
by the owner with approximately **7 min 46 s before the wallet prompt**. Captured
scoped reports show successful audio/cover/metadata work, 110 store calls and
cover reuse, without collection failures. Publisher clocks have different
boundaries from the owner's time; overlapping phases are not additive and this
is not a same-file speed comparison. Submit/finalize averages about 32 s per call.
#407 stays Now/In Progress: investigate fewer storage/dependency stages and
format/resolver compatibility offline, preserving proof/retention/nonce gates.
The same #426 image and Web/Product/public APIs 0.1.82 remain; no further trial,
maintenance, allowance or renewal is authorized by this acceptance. Earlier
entries describe their dated checkpoints.

## Publication round-trip optimization delivered, 2026-11-10

[The approved custody-only delivery](evidence/bulletin-round-trips-rollout-2026-11-10.md) installs #426 from tested
`8d070654`, with the same tree as merged dev `bdd6eab0`. Green merged CI, a
completed provider snapshot, compiled compatibility inspection, unchanged
protected histories and two health/readiness passes are verified. Zero Bulletin
operations, renewals, DotNS signatures or new admissions occur. Web/Product and
public APIs stay 0.1.82. Actual publication latency and hosted memory under new
work remain unmeasured; existing ready releases must not be reset for a benchmark.
#407 remains Now/In Progress, before #395, #388 and CASH research. The separate
next-source selection and exact trial budget remain ahead; the maintenance
approval is consumed. Earlier entries below are dated checkpoints.

## Publication round-trip candidate, 2026-11-10

[The next #407 slice](evidence/bulletin-round-trips-2026-11-10.md) orders remaining dependency work only when the local
wave model improves, and reuses bounded completed block-proof data while
refreshing eligibility and canonical mapping. Synthetic audio stages fall
9→8 / 13→12; cover/metadata stay 3 / 2. Graph bytes/CIDs, journal order, nonce
ownership and proof/retention gates remain. 415 API tests, typecheck and build
pass. Review, matched custody rollout and actual latency acceptance remain;
this candidate adds no live admission or musical write. Custody stays `59244da5`,
Web/Product/public APIs 0.1.82; the selected sequence is unchanged.

## Exact write-window trial activated, 2026-11-10

[The approved custody-only activation](evidence/bulletin-window-activation-2026-11-10.md) delivers #424 from
`59244da5`, identical to tested merged dev `3afd2b58`. A completed provider
snapshot, one stopped-writer apply, preserved prior state/nonces and two
health/readiness checks are verified. One owner-selected new source has a
16-store / 4-MiB write window; proof reads and previous grants remain unchanged.
The maintenance performs zero Bulletin/DotNS operations. Web/Product/public
APIs stay on 0.1.82. The owner now confirms the new release publishes and plays,
reporting about nine minutes before the wallet prompt. Scoped readback confirms
the selected window and ready assets; this different, lighter source is not a
controlled speed comparison. Acceptable latency remains open in #407 before
#395, #388 and CASH research; earlier entries are dated history.

## Direct-write window candidate, 2026-11-10

[The #407 correction](evidence/bulletin-direct-write-window-2026-11-10.md) separates a future exact release's bounded write
window (up to 16 / 4 MiB) from its unchanged proof-reader limit. Synthetic
151-block schedules use 77 legacy finalized stages versus 13 at the maximum;
these are not live timings. Profiles, existing grants/jobs, keys and budgets are
not retuned. Compatible code, reviewed activation and actual latency acceptance
remain ahead; custody stays `cd7ed569`, Web/Product/public APIs 0.1.82.

## Actual publication measurement captured, 2026-11-10

“Street scriptures” is published and audibly confirmed by the owner. Preparation
still takes about 50 minutes. [The phase diagnosis](evidence/bulletin-street-scriptures-timings-2026-11-10.md) finds repeated
finality waits across 151 direct stores with concurrency two. #407 remains the
current scope: design/test a bounded direct-write window with independent read
limits, immutable-history compatibility and offline schedule evidence before
another live trial. Do not treat the successful release or longer deadline as
acceptable latency. #395/#388/#406/#408 keep their order.

## Measurement allowance active, 2026-11-10

[The approved #422 custody activation](evidence/bulletin-street-scriptures-activation-2026-11-10.md) is complete:
one exact “Street scriptures” allowance is added without resetting the original
two claims or permanent nonce history. The artist can start the selected fresh
release through the ordinary app/wallet flow. Zero operator musical writes
occurred. Measure actual preparation, storage/finality and catalogue/sound
acceptance next; #407 remains Now/In Progress. Web/Product/public APIs stay on
0.1.82; #395/#388/#406/#408 keep their order. Earlier dated checkpoints below
retain their original meaning.

## Current execution after trial acceptance, 2026-11-11

This is the selected execution order. Project 5 owns workflow status; the
manifest owns issue/doc/priority/phase mappings. **Now** means the work to
execute; **Next** includes unfinished acceptance of already delivered code.
Earlier dated records describe their original checkpoint. Start each new
implementation branch from current tested dev; use one PR per backlog scope.

- **Delivered:** Web/Product/public APIs remain 0.1.82, with owner-confirmed
  existing-release visibility and audible Web/Desktop playback.
- **Measured:** “Street scriptures” publishes and plays but takes about
  50 minutes. The stage diagnosis identifies repeated finality waits at two
  direct writes per wave; successful publishing does not prove acceptable speed.
- **Activated on custody:** #424 from tested `59244da5`, with one separately
  approved new exact identity and a 16-store / 4-MiB window. A completed snapshot,
  stopped-writer inspection/apply, preserved histories and two healthy checks
  are verified; no operator Bulletin/DotNS operations occur during maintenance.
- **Accepted behavior:** the owner confirms the new exact release publishes
  and plays, reporting about nine minutes before the wallet prompt. Readback
  confirms the actual selected window and ready assets, with no pending outcomes.
- **Delivered next optimization:** #426 is now on custody after green merged CI,
  a completed snapshot and preserved-history/availability checks. Existing grants
  and ready jobs are unchanged; no maintenance chain writes occur.
- **Accepted behavior:** “Eskapade à engong” publishes and plays; the owner reports
  7 min 46 s before the wallet prompt. Scoped reports succeed with 110 store calls,
  cover reuse and no collection failures. Publisher clocks are separate.
- **Offline result:** the compact-layout study models 108 → 60 blocks and nine
  → six waves when packing later segments per quality at 256 KiB, keeping init
  and the first segment separate. Range/decrypt tests pass; live readers and
  root/reference semantics remain unchanged.
- **Immediate action:** resume publication latency and the selected product
  work; the [bounded recovery slice](#bounded-recovery-before-the-public-pilot)
  is deferred until afterwards. Current-history/service rollback and the
  existing activation/device/capacity gates remain separate requirements;
  generated tests do not complete them. Cold seeks can overfetch, and modeled
  percentages are not network speedups or ETAs. No deployment, old-identity
  rewrite or new funded trial is implied.

| Order              | Scope / owner ticket                                                            | Remaining deliverable and exit gate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Now            | [Publication latency and acceptance #407](../bulletin-publication-admission.md) | Admission, progress and catalogue feedback are delivered. The approximately 50-minute Street scriptures run identifies repeated finality waits. #424 is now activated on custody for one approved new exact source (16 / 4 MiB); publication and listening are now owner-confirmed (about nine minutes reported). #426 dependency-order/proof-reuse is delivered with preserved histories and zero maintenance chain writes. The separately approved “Eskapade à engong” trial now publishes and plays (owner: 7 min 46 s). The offline compact-layout study models fewer stages with startup objects retained. The explicit compact reference, ordinary Web/API/Host dispatch and exact-source admission now have a synthetic real-AAC/sample and loopback gate. Resume measured latency work and review WebKit/native limits. Defer the real recovery rehearsal until after the other product work; retain current-history/service rollback, physical-device and hosted-memory activation requirements, preserving proofs and existing playback. Acceptable latency and hosted memory under new work remain open. Keep the different source sizes and unchanged public-asset tail explicit. |
| 2 — Next           | [Room startup #395](../room-listener-audio.md)                                  | Delivery to guests works on the reported path. Diagnose the roughly 55-second mobile-host start; repeated comparable full-track starts must finish without retry and with audible Web/Desktop guests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 3 — Next           | [System artwork #388](../listening-controls-and-discovery.md), with #87         | Account access and discovery are delivered. Diagnose intermittent late lock-screen artwork in solo and Room; verify repeated locks/track changes without delaying audio or restoring stale metadata.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 4 — Next research  | [CASH tips #406](../product-cash-tip-feasibility.md), with #85/#229             | Shipped-Host/API matrix, honest contribution semantics, durable payment/receipt recovery tests and a go/no-go. Prepare a bounded pilot only if supported.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 5 — Later research | [CASH access #408](../product-cash-access-settlement.md)                        | Verified payment → exact access + royalties, replay/crash/refund design and deterministic harness before any funded validation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## Supporting acceptance gates

[#288 conservation/access/recovery](W33-media-edge-cache.md) remains a public-pilot
prerequisite alongside the sequence above. Existing retention obligations are
immediate duties, even while new feature work waits. Capacity remains research.

The cutover #317, release follow-up #269, native contributions #229, Nearby #274
and pilot #158 move from Now to Next: their delivered code is retained and their
remaining live acceptance is not closed. Use them as supporting gates for the
current sequence, not parallel implementation instructions. #85 compatibility,
#87 cover delivery and the other W13 prerequisites remain explicit; CASH does
not block existing PAS listening or contributions. Project statuses stay
In Progress where partial delivery/acceptance is already underway.

## Current implementation checkpoint, 2026-11-08

[Web/Product/API 0.1.81](evidence/product-0.1.81-rollout-2026-11-08.md) delivers
merged #409–#411 and activates the reviewed fresh v3 domain with two complete
release slots globally. Custody encrypts; both access-checking API replicas share
the same retained/new version map. Old drafts are not migrated and old read keys
and account obligations remain. App writes/records and runtime readiness pass.
Actual ordinary artist publication, wallet registration, catalogue and audible
Web/Desktop/mobile checks still keep #407 open before the Room/artwork slices.

## Evidence and measurable decisions

Product 0.1.80 is delivered; #405 records its readback and owner feedback and is
merged. The owner reports an Adang Fobe mobile-host startup without
retry in approximately 55 seconds and sound at Web/Desktop guests. This is one
approximate observation, not a phase trace or cold-cache benchmark. The new
release failure on Web/Desktop is a separate, higher-priority publication gap.

For #395, expose local sanitized diagnostics after success as well as failure.
Measure access, manifest, queued relay/object reads, authentication/collection,
packaging and media readiness with correlated attempt clocks. Do not add their
concurrent durations as wall time. Record declared network/cache conditions;
never infer them. Capture at least five comparable starts before/after the chosen
correction, report individual timings and retries, and set the latency acceptance
budget from that breakdown before promotion. Existing 60-second post-access
startup and 40 MiB clear-buffer limits remain; increasing them is not the fix.

For #388, reproduce first-load and repeated lock/unlock in both solo and Room,
rapid track changes, failed cover delivery and disconnect during preparation.
Bound prepared-image reuse by immutable cover/composition identity. Artwork must
never gate audio or restore an old track after ownership changes. Native Host/iOS
rendering is a physical acceptance gate; browser MediaMetadata tests alone do
not prove lock-screen behavior. Keep the cover plus bottom-right Dotify badge.

## Delivery rhythm and non-negotiable boundaries

Finish a narrow candidate, its meaningful tests and review first; update the
board and evidence at each merge. Code CI is not device acceptance. Prepare a
matched rollout only once a concrete candidate is reviewable, then ask for any
new live budget/maintenance/funded test that is actually needed. Planning grants
none of those actions. Keep failed drafts and previous receipts, nonce ledgers,
access checks and conservative retained obligations; no reset to make a test pass.

CASH does not block listening or native PAS. Coordinate a Host/SDK change under
#85 using installed distributions rather than latest npm alone; no opportunistic
upgrade in the reliability fixes. Capacity remains research. Conservation #288,
protected denial/interruption and off-volume recovery stay visible alongside
this order; they are not completed by successful playback or more storage quota.
