# Dotify Production Backlog

[December publication and storage scope](implementation/listening-and-publication-readiness.md#publication-and-storage-scope--2026-12-06) is the current map for #407, #523, #288 and #524. The older rollout paragraphs below are dated checkpoints.

The [metadata/CDM checkpoint](../operations/fresh-cdm-2026-11-21.md) records
finalized Bulletin metadata and exact version 4 for the #317 fresh core.
Coordinated service/client activation and native/device acceptance remain ahead;
the old custody publisher is stopped for maintenance. The selected
development cutover accepts an interruption: artist-wallet runtime creation,
Bulletin configuration, then matched service/client startup. The
[selected sequence](implementation/listening-and-publication-readiness.md)
owns the execution order.

The [relational-experience roadmap](relational-experience-roadmap.md) preserves the longer-range Rooms → Imprints → Resonance Gardens vision with explicit community checkpoints. It is **proposed design**, not another active work queue or a change to Project 5 priorities; the selected production-readiness sequence below remains authoritative.

The [selected sequence](implementation/listening-and-publication-readiness.md#bounded-recovery-before-the-public-pilot)
prioritizes publication latency, Room startup, lock-screen artwork and bounded
CASH research. The owner has deferred the real independent release/key rehearsal
until afterwards. Archive/authentication code is merged; real recovery remains
open before the public pilot. General backup-platform expansion is outside this
slice; activation safety gates remain.


Current execution and code/deployment boundaries are in the
[selected sequence](implementation/listening-and-publication-readiness.md).
The #407 compact delivery/admission and synthetic AAC checks are documented there;
physical-device and recovery acceptance remain before activation. Dated entries below
retain their original checkpoints.

## Paid-access decision, 2026-11-20

[A05 / #499](preserve-paid-release-access.md) implements the owner's selected
active-release paid entitlement across policy changes, with deactivation and
payment history preserved. [The reference](../reference/paid-release-access.md)
defines the boundaries. [A08 / #498](https://github.com/knzeng-e/dotify/pull/498)
is merged in `dev` `1304dbb0` and integrated into #500; A05 review and matched
fresh-generation native acceptance remain before rollout. No deployment or old-state import is performed.

## Native payment correction candidate, 2026-11-18

The owner requested native PAS payment verification before further CASH work.
[#484](native-payment-settlement-parity.md) adds bounded relative payout budgets,
finalized Product royalty claims, verified native royalty history and clear
beneficiary/self-payment presentation. The [bounded audit](implementation/evidence/payment-settlement-audit-2026-11-17.md)
proves settlement for nine historical payments; it does not clear every payment.
The owner selected a complete fresh testnet generation after the audit fixes,
replacing the earlier facet-only plan; previous releases/references are abandoned
as active state. Matched delivery and native Revive/Host acceptance remain ahead.

[A01 / #486](catalog-runtime-isolation.md) is merged in #487: isolate
an incompatible artist runtime from healthy catalogue discovery and key grants.
[A09 / #488](finalized-key-authority.md) is merged in #489 and requires positive
finalized and current evidence before irreversible key delivery. Merged [A03 / #490](runtime-artist-authority.md) separates stable artist
authority from two-step technical administration.
[A07 and NFT removal / #493](native-price-without-nft.md) is merged in #494,
with exact native-compatible prices and no token-based publication or access.
[A06 / #495](personhood-status-policy.md) is merged in #496, aligning supported
personhood diagnostics and access. Next, [A08 / #497](bounded-contract-pagination.md)
bounds directory pages; A05 remains a separate product decision.
[Reader policy and recovery](../reference/catalog-runtime-isolation.md) define its
boundaries. Other audit corrections remain before the fresh deployment.

## Listening security review, 2026-11-11

[The bounded #431 correction](listening-security-hardening.md) keeps disconnect and grant expiry
authoritative at key delivery, rejects malformed Room input before mutation and
bounds negotiation work per socket. Shared listening, anonymous guests and free
access retain their existing policies. This is a code candidate alongside #407,
without deployment or new publication authority; physical Host/load acceptance
remains separate. Earlier dated entries retain their historical scope.

## Compact graph and durable layout binding, 2026-11-11

[The next #407 implementation](../adr/0052-bulletin-layout-inventory-binding.md) adds a fixed 256-KiB compact graph constructor
and binds its layout to a distinct journal version before any storage intent.
Current jobs and publications keep their existing format; composition and
prepared recovery refuse compact inventories before producing an unsupported
reference. Restart/lost-acknowledgement tests preserve the same graph, generation,
nonce and attempts. Versioned references, reviewed per-identity admission,
API/Host range readers and real-media acceptance remain next; no compact switch,
service delivery or new trial is enabled. Custody stays on #426 and Web/Product/
public APIs on 0.1.82. #407 remains Now/In Progress before Room/artwork/CASH.

## Offline compact-layout study, 2026-11-11

[The reproducible #407 study](implementation/evidence/bulletin-compact-layout-2026-11-11.md) compares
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

[The approved exact trial](implementation/evidence/bulletin-eskapade-activation-2026-11-11.md) now publishes and plays, confirmed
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

[The approved custody-only delivery](implementation/evidence/bulletin-round-trips-rollout-2026-11-10.md) installs #426 from tested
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

[The next #407 slice](implementation/evidence/bulletin-round-trips-2026-11-10.md) orders remaining dependency work only when the local
wave model improves, and reuses bounded completed block-proof data while
refreshing eligibility and canonical mapping. Synthetic audio stages fall
9→8 / 13→12; cover/metadata stay 3 / 2. Graph bytes/CIDs, journal order, nonce
ownership and proof/retention gates remain. 415 API tests, typecheck and build
pass. Review, matched custody rollout and actual latency acceptance remain;
this candidate adds no live admission or musical write. Custody stays `59244da5`,
Web/Product/public APIs 0.1.82; the selected sequence is unchanged.

## Exact write-window trial activated, 2026-11-10

[The approved custody-only activation](implementation/evidence/bulletin-window-activation-2026-11-10.md) delivers #424 from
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

[The #407 correction](implementation/evidence/bulletin-direct-write-window-2026-11-10.md) separates a future exact release's bounded write
window (up to 16 / 4 MiB) from its unchanged proof-reader limit. Synthetic
151-block schedules use 77 legacy finalized stages versus 13 at the maximum;
these are not live timings. Profiles, existing grants/jobs, keys and budgets are
not retuned. Compatible code, reviewed activation and actual latency acceptance
remain ahead; custody stays `cd7ed569`, Web/Product/public APIs 0.1.82.

## Next measured release candidate, 2026-11-10

#421 is merged. The owner supplied a different source/cover and selected an
existing artist. [An exact admission extension](implementation/evidence/bulletin-admission-extension-2026-11-10.md)
prepares one bounded new identity while preserving the key domain, original
claims and journals. Local sizing is 151 audio and 10 cover blocks, not a live
publication benchmark. Review/merge, matched custody rollout, maintenance and
new musical allowance approval remain before the actual #407 measurement.
The selected #407 → #395 → #388 → #406 → #408 order remains unchanged.

## Current delivered checkpoint, 2026-11-09

[Web/Product/API 0.1.82](implementation/evidence/product-0.1.82-rollout-2026-11-09.md) supersedes the activation-time
0.1.81 checkpoint below. The owner confirms existing-release artist visibility
and audible playback on Web and Desktop. Bounded new-domain publication is
active; no new admission is granted by this record. Long-preparation acceptance
and publication/indexing latency remain open in #407 before the following
Room/artwork slices. Earlier dated pending gates describe their original phase.

## Current execution, 2026-11-09

Follow the [selected publication/listening/CASH sequence](implementation/listening-and-publication-readiness.md):
**#407 publication latency → #395 Room startup → #388 artwork → #406 CASH-tip
research → #408 CASH-access research.** [#418 is delivered to custody](implementation/evidence/bulletin-parallel-rollout-2026-11-09.md); prepare
a useful, separately admitted bounded publication measurement before claiming
faster end-to-end publishing. The [offline timing reader candidate](implementation/evidence/bulletin-timing-report-2026-11-09.md)
prepares analysis. Both existing identities are claimed; one retains an unfinished
metadata part, but its audio is already published under the other artist. Avoid
a duplicate registration merely for logs. No new allowance is added by this
record. #415/#416 diagnostics remain present.

The manifest and Project 5 give #407 the only Now phase. Five older partially
delivered scopes (#317/#269/#229/#274/#158) remain open in Next for supporting
acceptance. In Progress records unfinished work; it does not establish execution
priority. #288 conservation, access and off-volume recovery remain pilot gates.
The [alignment audit](implementation/evidence/backlog-alignment-2026-11-09.md)
records the drift and the limits of automated checks.

Earlier dated entries and the October execution order below are historical.
They do not reactivate migration of abandoned drafts, Nearby expansion or old
payment prompts. Existing budgets and retention obligations remain authoritative.

## Room preparation delivered in 0.1.80, 2026-11-07

[Web and Product 0.1.80](implementation/evidence/product-0.1.80-rollout-2026-11-07.md) deliver #404 from frozen `30702580`, based on
merged/tested dev `e7614b4d`. Both CIs and independent Web/CAR/finalized-retention/
DotNS checks pass; the signer is removed. Client relay reads respect the existing
two-download API capacity and failures expose an explicit local support report.
The owner confirms one phone Room start without retry in about 55 seconds and audible Web/Desktop guests. Startup remains too slow; #395 stays open for latency and broader lifecycle.
The owner confirms 0.1.79 connection/short playback on iPhone 0.10.0 (20), Runtime
0.26.0; scoped wire comparison supports the unchanged SDK's used domains, not a
blanket protocol/payment upgrade. Approved writes: 13 stores / 4,425,117 bytes,
7 one-off renewals / 5,061,961 bytes, two DotNS signatures. Preserve 431 future
renewals / 150,484,205 bytes. API/custody/signaling and musical assets are unchanged;
no restart or recurring conservation is activated.

## Listening continuity delivered in 0.1.79, 2026-11-07

[Web, Product and signaling 0.1.79](implementation/evidence/product-0.1.79-rollout-2026-11-07.md) deliver merged #401/#402 from frozen
`c656992c`. Both CIs and independent Web/CAR/retention/DotNS/signaling checks pass;
the signer is removed. Closed playback starts fresh, Room exits confirm with a
host solo-continuation choice, discovery panels retain listening controls, and
matched signaling preserves chat paragraphs. Solo/Room system covers use the
larger bottom-right Dotify badge without outer petals. Matching physical checks
remain open in #395/#388. The approved operation uses 13 stores / 4,423,600 bytes,
7 one-off renewals / 5,061,961 bytes and two DotNS signatures. Preserve 411 future
renewals / 140,997,127 bytes. Signaling restarted only after a zero-Room check;
API/custody and music are unchanged. No recurring conservation is activated.

## Room lifecycle delivered in 0.1.78, 2026-11-06

[Web and Product 0.1.78](implementation/evidence/product-0.1.78-rollout-2026-11-06.md) publish merged #400 from frozen source
`6898863d`. Both CIs and independent Web/CAR/finalized-retention/DotNS readback pass;
the signer is removed. Failed preparation cannot create a silent Room; observed
output interruption pauses at position with visible explicit recovery. Solo and
Room share rounded Dotify petal artwork without tiny room text. The owner confirms
startup without retry and host/guest sound during the requested short phone lock.
Broader lifecycle/recovery and artwork checks remain open in #395/#388.
This bounded application-only operation uses 14 stores / 5,259,623 bytes and
6 immediate renewals / 4,214,282 bytes, one operation per dependency.
Preserve 391 future renewals / 131,511,566 bytes. No automatic renewal, musical
write, API/custody change or service restart. Older checkpoints remain dated facts.

## Full-length Room correction delivered in 0.1.77, 2026-11-06

[Web and Product 0.1.77](implementation/evidence/product-0.1.77-rollout-2026-11-06.md) publish merged #399 from frozen source
`0587442d`. CI and independent Web/block/CAR/DotNS checks pass; the local signer
is removed. Complete mobile Room preparation uses at most four authenticated
reads and a complete local AAC index, preserving payloads, access checks,
existing deadlines and the 40 MiB cap; solo remains progressive.
The owner confirms eventual full-length phone-host sound at Web/Desktop guests,
but startup still has delays/errors/retries and locking the phone silences both
host and guests until unlock. Reliable startup, background and lifecycle checks
remain open in #395; the eight-second 0.1.76 result stays separate.
Reserve 371 future renewals / 122,037,661 bytes; no renewal/scheduler is activated.
API/custody, musical assets and policies are unchanged; no service restart occurs.
Older dated checkpoints retain their state at that time.

## Mobile room capture delivered in 0.1.76, 2026-11-05

[Web and Product 0.1.76](implementation/evidence/product-0.1.76-rollout-2026-11-05.md) publish merged #397/#398 from frozen source
`e195e3ab`. CI and independent Web/CAR/Bulletin/DotNS checks pass;
the local signer is removed. Managed-only room hosts use authenticated complete
96 kb/s AAC with the existing buffer cap, while solo stays progressive. Room
queue/suggestions/details share listening-sheet motion and access-gate ownership.
The owner confirms foreground mobile-host sound at Web/Desktop guests on the
eight-second release; full-length Room preparation still fails (#395).
Physical lifecycle/background checks (#395) and matching panel acceptance (#396)
remain open. Reserve 351 renewals /
112,567,204 bytes; no renewal or conservation activation occurs.
API/custody source/media/policies are unchanged. An already-stopped custody
instance was restored during preparation after database-lock loss; the code-0
exit/supervisor defect remains a separate reliability follow-up.

## Continuous listening published in 0.1.75, 2026-11-05

[Web and Product 0.1.75](implementation/evidence/product-0.1.75-rollout-2026-11-05.md) deliver merged #391/#393 from frozen source
`e095f427`. Exact-source CI and independent Web/block/CAR/DotNS readback
pass; the local signer is removed. Player/Queue motion, title-adjacent room
discovery and room-branded system context are delivered. API/custody, media and
policies are unchanged; no restart or renewal occurs. Reserve
331 renewals / 103,099,297 bytes. Matching
physical #392/#388 acceptance remains open. W33 retains protected denial and
conservation/recovery gates; the merged read-only conservation CLI is not
activated/deployed by this client rollout.

## Listening controls published in 0.1.74, 2026-11-05

[Web and Product 0.1.74](implementation/evidence/product-0.1.74-rollout-2026-11-05.md) deliver merged #389 from frozen source `e8d3be90`.
Independent Web/block/CAR/DotNS readback and exact-source CI pass; the signer is
removed. Mobile-player account access, live room release/artist discovery and
corrected system artwork/actions are delivered. API/custody, music, access policy
and the independent lab are unchanged; no renewal or restart occurs. Reserve
311 renewals / 93,634,213 bytes. Physical native #388 acceptance remains open;
W33 retains signed denial, account switching, room-guest silence, conservation
and coherent off-volume recovery. The read-only conservation implementation in
this PR is a separate candidate, not part of the deployed client/API source.

## Cross-client acceptance and next listening iteration, 2026-11-05

The owner confirms audible stop on disconnect and explicit recovery in 0.1.73 on
Web, Polkadot app Desktop and mobile. [#388](listening-controls-and-discovery.md) tracks the next requested
iteration: account/disconnect access inside the mobile player, current release/
artist discovery inside the room, and lock-screen cover plus previous/next
controls. The [client candidate](implementation/evidence/listening-controls-and-discovery-2026-11-05.md) is implemented and locally tested against
current tested dev, preserving account/access/room boundaries. It awaits review,
matching delivery and physical native acceptance; deployed clients remain
0.1.73. Signed denial, account switching, room-guest silence, conservation and
coherent off-volume recovery remain separate W33 gates.

## Registered Bulletin playback published, 2026-11-04

[Web and Product 0.1.72](implementation/evidence/product-0.1.72-rollout-2026-11-04.md) publish merged #385 from exact tested source
`018011d4`. Independent block/CAR/DotNS/Web readback passes; 12 app stores /
3,557,283 bytes, eight reused blocks and two signing requests stay within the
owner-approved cap. The local signer is removed. The fresh eight-second release
is already registered as **Thot Nzeng**, at block 15,321,680 / 1.42 PAS; this
client-only rollout preserves its audio, metadata and access checks. API/custody
remain source `e2dd6148`, with no restart or policy change. The owner confirms hearing all eight seconds on Web, Desktop and mobile.
Next: protected denial/interruption, dependency conservation and coherent
off-volume recovery. W33/#288 remains open.
Older dated checkpoints below describe their state at that time.

## Fresh publication trial active, 2026-11-04

[The clean publication trial](implementation/evidence/bulletin-fresh-pilot-activation-2026-11-04.md) replaces recovery of the abandoned draft
as the next artist action. Custody selects new empty queue/publisher/asset paths
under the approved 36-store / 1,638,400-byte cap for the original synthetic
8-second file. All old attempts/receipts/permits remain inactive and intact;
account floor 1120 and all four encryption reservations are carried forward.
Independent readiness/state readback passes; maintenance sends zero content or
registry/DotNS writes. Product/Web remain 0.1.71. Next: ordinary New release and
artist-wallet registration, then protected acceptance and conservation. General
editable-draft/multi-release admission is still a production gap.

## Prepared-release recovery rollout, 2026-11-04

[The current rollout](implementation/evidence/product-0.1.71-rollout-2026-11-04.md) deploys merged #384 to API/custody, Web and Product 0.1.71
from `e2dd6148`, with green exact-source CI and independent artifact/record readback.
Product used 12 new stores / 3,556,058 bytes, reused eight blocks, made two DotNS
signing requests and removed the local signer.
Recovery explicitly previews/restores the saved details, price and artwork,
then leaves storage and wallet approval to ordinary Publish. Pilot inventories,
three preparation attempts and the exact name-only permit remain unchanged.
Real registration, protected physical/Web acceptance and conservation remain W33
gates. The reused app dependencies expire earlier than pilot media; track both.

## Product 0.1.70 and exact repair admission, 2026-11-03

The [verified rollout](implementation/evidence/product-0.1.70-rollout-2026-11-03.md) deploys the required artist-name checks and admits
one exact **Thot Nzeng** metadata repair for the preserved synthetic pilot.
Audio, cover, old metadata, receipts and original allowances remain intact;
no re-encoding or attempt reset occurs. The permit itself sends no metadata and
registers no release. Next: resume the saved draft through normal artist upload
and wallet approval, then verify protected Web/physical Host allowed and denied
listening. Conservation/renewals and off-volume restore remain W33 gates.
Older dated checkpoints below retain their historical meaning.

## Exact metadata-name repair candidate, 2026-11-03

The [bounded repair](implementation/evidence/bulletin-metadata-name-repair-2026-11-03.md) follows merged #381: inspect and admit one exact name-only metadata graph, preserve old receipts/caps and ready audio/cover, then publish through normal authenticated custody. Canonical finalized/latest checks refuse an already registered release. This is implementation only; maintenance, admission, additional stores and client rollout still need review and authorization. W33 remains open for real registration/listening and conservation.

## Artist-name publication correction, 2026-11-02

The [reported late registration rejection](implementation/evidence/publication-artist-name-2026-11-02.md) is corrected before metadata storage: required artist name/title/note, an editable name in Details, and matching trimmed metadata/registration. The existing synthetic pilot already has finalized audio, cover and metadata; its saved manifest says `Unknown artist`. The owner selected `Thot Nzeng`. That immutable manifest needs a separately reviewed and authorized revision while preserving its receipts and all prepared assets. This frontend PR does not replace it, reset a budget or deploy. W33 remains open for repair, real registration/listening and conservation.

## Product 0.1.69 deployment, 2026-11-02

The [verified rollout](implementation/evidence/product-0.1.69-rollout-2026-11-02.md) updates Web, Product and the existing API/custody
services, and activates one bounded Bulletin cover/metadata policy without Pinata
fallback. The artist no longer chooses an optional archive. At this rollout, the
synthetic audio job still needed controlled recovery with its three attempts
preserved. [The subsequent recovery record](https://github.com/knzeng-e/dotify/pull/380)
confirms ready audio; merged #382 prepares the remaining name-only metadata repair,
without activating it. Registration and protected physical-device acceptance remain
open. No allowance/counter reset, new service or key installation occurred.
Conservation monitoring/renewal and off-volume restore remain open; Capacity stays
deferred research. Older checkpoints below retain their dated meaning.

## Bulletin publication UX, 2026-11-02

The [publication cleanup](implementation/evidence/bulletin-publication-ux-2026-11-02.md) removes the obsolete optional client archive
and development-signer choice. The upload service remains authoritative for
storage routing; artist approval, access checks and bounded publication allowances
are unchanged. The server-side public-asset path is merged in #376; this cleanup
does not activate it. The owner selected Bulletin stabilization first; Capacity
remains deferred research. Next: reviewed public-asset activation and pilot
recovery, then conservation inventory, bounded renewal and off-volume restore.

## Current Bulletin deployment, 2026-11-01

[Product 0.1.68 and the bounded private writer](implementation/evidence/product-0.1.68-rollout-2026-11-01.md)
are deployed from merged #373. Web and Host readers share the same source; the
pilot admits one generated protected release and one durable job. Ordinary
artist-wallet registration, entitled Web/physical Host listening, recovery,
measured costs and recurring retention still need evidence. No audio is sent by
the rollout itself, and W33/#288 stays open. Earlier checkpoints below describe
their dated state; they do not undo this scoped activation.

Current reset follow-up: [streaming-only internal reset](streaming-only-reset.md) (#320). The owner retires the test catalog; older DAV1/DAV2 compatibility and migration plans are historical.

This folder contains the execution backlog for moving Dotify from prototype to public testnet production readiness.

The owner-requested [Bulletin segmented-media prototype](implementation/evidence/bulletin-prototype-2026-10-29.md)
tests directory identities, selective encrypted reads and receipt/renewal recovery
in isolation. A bounded manual DevNet adapter now adds finalized metadata checks,
raw CID reads and immediate one-off renewal, now verified for 19 synthetic blocks.
Physical Host/audible delivery, publication throughput and
production ownership remain gates. It does not activate a Pinata
replacement or close W32/W33 acceptance.

The backlog is organized as engineering sprints. Each ticket has a dedicated Markdown instruction file intended for Claude Code, Codex, or a senior engineer working inside the repository.

W36/#291 merged through #339 after W35/#338. The shared API and private
publication-custody topology require an explicit migration before any scaling.
See [W36 evidence](implementation/evidence/W36.md). W37/#292 follows with
[bounded catalog indexing](implementation/evidence/W37.md), resumable checkpoints
and reusable lookup indexes. W35 and the newer API changes
are now published in the [combined 0.1.63 rollout](implementation/evidence/product-0.1.63-rollout-2026-10-28.md).
Physical-device and pilot acceptance remain separate; #341 records the
activation corrections before another deployment is prepared.

## Owner priority: stabilize Bulletin, 2026-11-01

Bulletin remains the active storage direction. [Capacity stays deferred research](../research/capacity-storage-evaluation-2026-11-01.md), with no integration, provider switch or live canary in the current delivery scope.

The next bounded work is to finish the public-asset path in #376, then retire the old optional client-side Bulletin archival checkbox so artists do not select infrastructure or trigger a duplicate signer-dependent write. Conservation follows: account authorization and per-block retention are separate clocks; implement verified renewal scheduling/alerts for every dependency, plus coherent off-volume encrypted-data/key recovery and an honest artist-facing availability commitment. Reserved quota alone does not renew data. Preserve existing jobs, attempts, account cursors and immutable budgets; real writes and rollout retain their explicit reviewed bounds. Physical protected Web/Host publication/listening remains acceptance, not inferred from code or a healthy endpoint.

## Bulletin continuity follow-up, 2026-10-31

After the [eight-second mobile observations](implementation/evidence/bulletin-mobile-publication-2026-10-30.md),
the [64-second diagnostic is now published](implementation/evidence/bulletin-continuity-publication-2026-10-31.md)
as `dotify-bulletin-lab.dot` 0.2.0. All audio and Product data, exact CAR and
DotNS records were verified; the local signer is removed. The 74 new stores
stay within the owner-approved budget, with 82 renewal transactions reserved.
The native mobile report and paired bundled control both reach 64 seconds
with sound heard, but both have an owner-reported cut near 46 seconds. First
`playing` is 1,388 ms native and 94 ms embedded; this is not audible first sound
or a cold-cache comparison. Continuity is not accepted. The next experiment
isolates final append/end-of-stream timing in the shared managed reader.
Cold audible startup and production retention remain open. This changes no
deployed Dotify storage provider or production record.

The [finalization comparison](implementation/evidence/bulletin-finalization-control-2026-10-31.md)
is now [published as lab 0.3.0](implementation/evidence/bulletin-finalization-publication-2026-10-31.md):
immediate versus near-end finalization, bounded source/buffer snapshots and a
human cut marker. Four new Product blocks / 392,466 bytes were stored; all audio
and five Product blocks were reused after retention checks. DotNS and exact
artifact readback pass, the signer is removed, and 91 renewal transactions stay
reserved without renewals being submitted. Ordinary Dotify playback is unchanged.
The [paired physical iPhone controls](implementation/evidence/bulletin-finalization-mobile-2026-10-31.md)
both have two human cut markers, despite moving the actual finish call from
46.4 to 63.2 seconds. The reproduced redundant-append bookkeeping defect is
corrected in #363, now [published independently as lab 0.3.1](implementation/evidence/bulletin-append-publication-2026-10-31.md)
from clean tested dev `1e286e5c`. Four new Product stores / 392,466 bytes reuse
all existing audio and five Product blocks, with exact artifact/record readback
and signer removal. The [corrected physical iPhone listens](implementation/evidence/bulletin-append-mobile-2026-10-31.md)
confirm uninterrupted embedded and native Wi-Fi playback, plus a native listen
during an owner-reported Wi-Fi-to-5G switch and an entirely 5G listen, on
Polkadot app v0.10.0 (18). All four append 16 segments exactly once. Cache state is unknown: cold startup,
uncached network recovery, protected access and retention remain separate gates.
No production storage provider changes.

## Protected Bulletin integration, 2026-10-31

The next owner-selected slice adds an [offline protected-release rehearsal](implementation/evidence/bulletin-protected-rehearsal-2026-10-31.md): existing durable publication, real Web/Product signatures, canonical access checks and selective authenticated AAC decoding over simulated Bulletin. Interrupted publication resumes without re-encoding or duplicate stores; denied requests derive no key. A bounded production storage adapter and real protected canary remain next; this changes no deployed provider or access policy.

## Bulletin adapter preparation, 2026-10-31

The [server-side media adapter](implementation/evidence/bulletin-media-adapter-2026-10-31.md)
now owns bounded full-release publication receipts independently of job cleanup,
with durable budgets/uncertain-submission recovery and an existing-API Web
ciphertext path. The protected rehearsal uses it; defaults remain unchanged.
Live transport/signer composition, canary activation, physical protected playback,
representative resource costs and recurring retention remain open. See
[ADR 0038](../adr/0038-bulletin-media-adapter.md).

## Current reconciliation, 2026-10-23

[The 31-open-issue audit](implementation/evidence/backlog-reconciliation-2026-10-23.md)
separates delivered work from native, operational and measured acceptance.
#240, #250, #257, #273, #285 and #320 are delivered records. #274 stays open
for exact-Host Nearby location/lifecycle evidence; it is not a request to rebuild
the galaxy. #286 retains a dedicated Worldwide-report browser test.
The 0.1.58 reset already deployed non-root API storage and current streaming;
#287/#317 retain real/native acceptance. #288 has merged code but a gateway-401
activation blocker. Neither the old DAV2 catalog nor its migration is active work.

Since that audit, [#329's Galaxy 3D correction](room-galaxy-restoration.md) merged
through #330 and was published in Product 0.1.61 (#331). The owner confirmed the
installed experience works. This does not certify the full physical-device matrix.
The dedicated [W31 Worldwide Report verification](implementation/evidence/W31-worldwide-report-2026-10-25.md)
merged through #332. [W34 fast access](implementation/W34-fast-access-path.md) (#289) merged through
#333 and was deployed on API/Web and Product 0.1.62 through #334. W31 (#286),
W34 (#289) and the scoped 3D correction (#329) are delivered records; their
remaining physical-device checks belong to the existing release gates.

[The October 26 reconciliation](implementation/evidence/backlog-reconciliation-2026-10-26.md)
records these closures. Payment approval recovery (#335) and publication return
(#336) are merged into `dev` but not published in 0.1.62. Navigation and
mini-player exits (#337) remain under review. W35 (#290) is the next eligible
streaming implementation after that correction is reviewed.

October 27: #337 is merged. [W35/#290](implementation/W35-continuous-player.md)
is now being implemented from that dev source, without a separate deployment;
the owner will test the client corrections together. Its browser evidence does
not close the physical-device or pilot gates.

October 29: a [publication reliability correction](implementation/evidence/publication-preparation-recovery-2026-10-29.md)
addresses the studio's stuck progress modal and explicit retry behavior.
The observed Pinata HTTP 403 was a separate provider admission failure; after
the owner cleaned obsolete pins, the prepared bundle was accepted. Full
publication/native acceptance remains #287/#317.

## Room scaling research, 2026-10-29

[W39 / #294](implementation/W39-horizontal-rooms.md) implements an isolated
measurement harness for shared room ownership, recovery and a 25-guest SFU.
[ADR 0037](../adr/0037-room-scaling-and-sfu.md) keeps the deployed single
signaling instance and guest cap until the explicit production follow-ups and
physical evidence are accepted. Research is not a hosting activation.

## Bulletin media research, 2026-10-29

The owner-requested [Bulletin media feasibility study](../research/bulletin-media-storage-2026-10-29.md)
records the existing storage Seam, exact DevNet limits and the remaining
directory-delivery/renewal proof. The [real-AAC reader canary](implementation/evidence/bulletin-aac-host-canary-2026-10-30.md)
adds a real codec/browser control and finalized AAC storage/readback, while
installed Desktop retrieval exposes a Host compatibility blocker. A
[controlled addressing comparison](implementation/evidence/bulletin-addressing-canary-2026-10-30.md)
now verifies native BLAKE2b raw/directory/path reads while identical SHA-256
bytes time out. The [BLAKE2b AAC follow-up](implementation/evidence/bulletin-blake-aac-canary-2026-10-30.md)
then completes eight-second native Desktop playback. Mobile delivery, cold
audible startup and scalable
publication remain gates; this does not activate a storage replacement or close
W32/W33 acceptance.

## Bulletin publication follow-up, 2026-10-30

The [bounded direct writer](implementation/evidence/bulletin-bounded-publication-2026-10-30.md)
adds an opt-in nonce journal, dependency-aware overlap and fail-closed recovery.
It builds on the native AAC reader merged in [#355](https://github.com/knzeng-e/dotify/pull/355);
mobile delivery remains a separate gate. The scheduling model is not a
network latency claim. Mobile distribution, actual throughput, longer listening
and renewal remain separate evidence gates; no app storage switch is activated.

## Bulletin mobile diagnostic preparation, 2026-10-30

After #355/#356 merged, the [standalone generated-only diagnostic](implementation/evidence/bulletin-mobile-diagnostic-2026-10-30.md)
prepares a separate static Product for physical mobile verification. It reuses
the native reader, adds a bundled decoder control and preserves five local
reports across reloads without relying on Host downloads. It is now [published as `dotify-bulletin-lab.dot`](implementation/evidence/bulletin-mobile-publication-2026-10-30.md)
with verified artifact/record readback and two owner-reported complete native
mobile listens plus two completed bundled decoder controls (Polkadot app
0.10.0(18), Wi-Fi and 5G, as reported by the owner). Embedded controls do not
measure Bulletin network delivery. A known-cache performance comparison
is still missing. It is not a production storage switch.
Physical mobile first sound, real upload throughput,
long listening and renewal remain separate gates in #288/#287.

## Status contract

GitHub Project 5 owns live workflow status. This document records scope,
delivery boundaries, and the small set of remaining outcomes; it must not keep
a second Todo/In Review board in prose.

An implementation issue is complete when its acceptance scope is reviewed and
merged into `dev`, even when broader live-device or pilot evidence is still
required. Those release gates belong to W13 or to an explicitly named
operational issue such as #87, #88, or #89. Because pull requests target `dev`
while `main` is the GitHub default branch, closing keywords do not close these
issues automatically; the merge handoff must close the issue and set its
Project item to Done explicitly.

The PR writing workflow is tracked in [`pr-review-quality.md`](pr-review-quality.md)
(#240); it changes review documentation only, not product behavior.

The local Claude hook and verification workflow correction is tracked in
[`claude-verification-tooling.md`](claude-verification-tooling.md) (#265),
implemented by PR #264.

The owner-requested clean testnet preparation is tracked by
[#317](https://github.com/knzeng-e/dotify/issues/317),
[scope and coordinated cutover](fresh-testnet-streaming-cutover.md). Fresh core
contracts and CDM version 2 are recorded; the application cutover and live/native
streaming acceptance remain separate from contract deployment.

## Product north star

The mobile keyboard correction and shared interaction polish in
[#306](https://github.com/knzeng-e/dotify/issues/306) are implemented by #307
and published in Product 0.1.56. The owner confirmed expected mobile keyboard
behavior on 2026-10-20. [Mobile form continuity](mobile-form-continuity.md)
retains the separate full physical-device acceptance boundary.

Post-0.1.47 owner feedback is tracked by [#269](https://github.com/knzeng-e/dotify/issues/269),
[publication, artwork and room follow-up](release-room-followup.md). It covers
confirmation convergence, Product navigation, public-image caching, automatic
host-tip association, verified native announcements and editorial corrections.

Owner-requested room-life continuation: [#257](https://github.com/knzeng-e/dotify/issues/257),
[scope and acceptance](room-life-and-artist-visits.md). It follows #256 and adds
ephemeral conversation cues and verified artist visits; public-pilot reliability
and physical Product-host validation remain release gates.

Dotify is not a Spotify clone. Dotify is a decentralized cultural social hub where music becomes a live social connector, artists retain sovereignty over catalog/access/royalties, and listeners can discover music through shared real-time presence.

## Bulletin publication pipeline, 2026-10-31

The [prepared server adapter](../adr/0038-bulletin-media-adapter.md) now has
[bounded nonce-aware publication](../adr/0039-bulletin-media-pipeline.md): default
two concurrent stores, durable account-wide sequence numbers, exact submission
reconciliation and dependency-ordered readiness. The
[verification record](implementation/evidence/bulletin-media-pipeline-2026-10-31.md)
separates local failure/recovery tests from live throughput and protected-device
acceptance. Provider composition, the live signer/receipt transport and recurring
retention are still open. No production storage path changes.

## Bulletin transport preparation, 2026-10-31

The [explicit transport](../adr/0040-bulletin-direct-store-receipts.md) now
connects the prepared adapter to real RPC reads and an isolated PAPI writer.
A read-only check verifies a previous public synthetic store; offline tests
challenge its sender/nonce, payload and event checks. See the
[verification record](implementation/evidence/bulletin-media-transport-2026-10-31.md).
No new publication or signer use occurred. Private-state/client composition,
an approved protected-canary budget, measured throughput and recurring retention
still precede any provider activation.

## Bulletin application readers and completed canary, 2026-11-01

The [completed private canary](implementation/evidence/bulletin-application-readers-2026-11-01.md)
confirms **16 stores / 713,229 bytes**, all exact sender/nonces and authenticated
three-rendition AAC readback. The actual player now has native Host delivery and
an existing-API Web relay for the same Bulletin objects; keys still require
canonical access. The reader integration prepared for review does not activate the
production publisher. Next: prepare a fresh runtime-bound protected fixture,
review custody/provider activation and test real Web/Desktop/mobile playback.
Cold audible startup, representative costs and recurring retention remain open.
The owner chose a fresh internal Bulletin catalogue rollout; the deployed
Pinata app keeps working while that coordinated switch is prepared.

## Production readiness rule

Do not add ornamental product features until the following spine is stable:

1. An artist can publish a rights-managed encrypted track.
2. An unauthorized listener gets an honest unlock gate (and Free tracks play for everyone).
3. A listener can pay/unlock a Classic track.
4. Full audio keys are never bundled into the frontend.
5. A host can create a public listening room.
6. A listener can join that room via a simple link without wallet friction.
7. Protected room playback is host-access based: the host may receive the temporary content key; room listeners only receive the ephemeral WebRTC stream.
8. Critical flows are covered by automated tests.

## Sprint 0 — Production spine

| Backlog doc                                | GitHub issue | Status                                       | Goal                                                                |
| ------------------------------------------ | ------------ | -------------------------------------------- | ------------------------------------------------------------------- |
| `01-backend-key-service-skeleton.md`       | #2           | Delivered                                    | Backend key service skeleton                                        |
| `02-server-side-pinata-uploads.md`         | #3           | Delivered                                    | Server-side Pinata uploads                                          |
| `03-wallet-signed-content-key-requests.md` | #4           | Delivered (see delivery notes in the ticket) | Wallet-signed content-key requests for individual and host playback |
| `04-hosted-signaling-room-join-links.md`   | #5           | Delivered (see delivery notes in the ticket) | Hosted signaling, room join links, and host-based room access       |
| Documentation task                         | #15          | Closed                                       | UX signature and host-based room playback rules                     |

## Sprint 1 — Stabilization and maintainability

| Backlog doc                              | GitHub issue | Status                                                                                  | Goal                                                      |
| ---------------------------------------- | ------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `05-classic-unlock-e2e-coverage.md`      | #6           | Delivered on `main`                                                                     | Classic unlock end-to-end coverage                        |
| `06-artist-publish-e2e-coverage.md`      | #7           | Delivered on `main`                                                                     | Artist publish end-to-end coverage                        |
| `07-room-join-e2e-coverage.md`           | #8           | Delivered (see delivery notes in the ticket)                                            | Room join and host-access playback end-to-end coverage    |
| `18-production-preview-assets.md`        | #27          | Retired by ticket 24 P1 (delivered, then consciously removed with the preview doctrine) | Separate preview assets for server-keyed protected tracks |
| `08-frontend-feature-module-refactor.md` | #9           | Delivered on `main`                                                                     | Frontend feature-module refactor                          |
| `09-generated-abi-bindings.md`           | #10          | Delivered (see delivery notes in the ticket)                                            | Generated ABI bindings                                    |

## Sprint 2 — Product hardening and philosophical differentiation

| Backlog doc                                      | GitHub issue | Status                                                                                                            | Goal                                     |
| ------------------------------------------------ | ------------ | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `10-observability-health-checks.md`              | #11          | Delivered on `main`; public signaling/env evidence closed through #36/#37, DAV2/gateway evidence continues in #88 | Observability and health checks          |
| `11-proof-of-personhood-integration-research.md` | #12          | Open - rewrite against current Product SDK / Individuality host APIs before build                                 | Proof of Personhood integration research |
| `12-ambassador-social-propagation-model.md`      | #13          | Open - keep last until provenance, consent, and anti-abuse foundations exist                                      | Ambassador and social propagation model  |

## Design track - experience evolution

Presentational UX work derived from `design/Dotify-design/` (the "Living Light" prototype and redesign brief). This track is parallelizable with the spine and must not block or destabilize it: behavior is preserved and the aura is pure presentation. Honesty rule applies throughout - no UI element may imply a capability (persisted mood, broadcast chat, fabricated stats) the backend does not have.

Shared Score now supplies the current information architecture and honesty
rules. The rendered #92 presentation restores the useful Living Light layer as a
track-driven dark listening room. Constellation, Living Interface, and layered
Thresholds remain design history unless a current ticket explicitly revives a
specific pattern with real data.

| Backlog doc                               | Status                                                                            | Goal                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `13-living-light-design-foundation.md`    | Delivered on `main`                                                               | Aura engine, presence, dock, immersive-room presence, hero/typography/cover-fallback polish                                                                                                                                                                                                |
| `14-one-link-room-creation-sheet.md`      | Delivered on `main`                                                               | "As easy as sharing a link" room-create sheet over the existing createSession                                                                                                                                                                                                              |
| `15-immersive-room-parity.md`             | Delivered (chat via #20)                                                          | Room code pill + copy, access chips, sync note; the deferred chatter aside landed with `20-room-social-layer.md`                                                                                                                                                                           |
| `16-wallet-connected-identity-card.md`    | Delivered on `main`                                                               | Calm connected-wallet identity card with real, non-fabricated stats                                                                                                                                                                                                                        |
| `17-artist-studio-living-light-parity.md` | Delivered on `main`                                                               | Studio identity header, metric cards, sovereignty card, releases + support showcase                                                                                                                                                                                                        |
| `19-constellation-design-track.md`        | Phases A-C and the optional W14 3D room galaxy delivered; 2D/list remains default | Constellation direction: The Stage (aura lamp rail), Sky of rooms, optional 3D room galaxy, micro-moments (`docs/design/dotify-constellation-ux.md`)                                                                                                                                       |
| `20-room-social-layer.md`                 | Delivered on `main` (PR #67)                                                      | Broadcast reactions (attributed petals) + in-room chat over the signaling relay; 50-message in-room history, rate-limited, fail closed                                                                                                                                                     |
| `22-living-interface.md`                  | Delivered on `design/living-interface`                                            | Living Interface: borders replaced by aura-tinted tonal layering, relaxed geometry, deep-glass floating layers, conversational chat bubbles, one breathing motion curve (`docs/design/dotify-living-interface.md`)                                                                         |
| `23-room-identity.md`                     | Layer 1 delivered on `feat/room-identity`                                         | A pseudonym set once per wallet: off-chain per-address display name, auto-filled into room create/join; Layer 2 (link/QR join step) and on-chain handle registry are future (`docs/design/room-identity.md`)                                                                               |
| `25-thresholds-functional-v1.md`          | Delivered on `main` by merged PR #92; follow-up validation passed 2026-07-14      | `Shared Score` IA with Living Light presentation over the real room-link threshold, retired-preview copy cleanup, multi-recipient royalty splits, and production-spine security hardening (`docs/design/dotify-shared-score.md`; original rationale in `docs/design/dotify-thresholds.md`) |

Delivered before the #92 consolidation: album-aura engine, aura-colored cover
fallbacks, presence avatars, player dock, create-room sheet, immersive-room
cover-glow/EQ/reactions/header/sync-note, wallet connected card, studio
showcase, and the Living Light stylesheet block. PR #92 replaces the monolithic
`web/src/styles.css` with modular style files under `web/src/styles/`, renames
the listener landing destination to `Music`, and keeps the old node/warp
`AmbientCanvas` / `StarfieldCanvas` removed.

Deferred (needs a backend channel, deliberately not faked): persisted room mood. The custom Dotify logo is now delivered as a Polkadot-inspired dotted orbit with a musical clef at its center, shared by the DApp and public project page. Room chat / "say something" is no longer deferred: `20-room-social-layer.md` wired reactions and chat over the signaling relay.

## Dotify v2 - strategic pivot

| Backlog doc                 | Status                                                                                                                                                                        | Goal                                                                                                                                                                                                                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `24-access-streaming-v2.md` | P1/P2 delivered; P3 DAV2 vertical slice and bounded read-ahead delivered; real-browser/gateway validation remains (design in `docs/design/dotify-v2-access-and-streaming.md`) | Remove the 42% preview; three-mode artist policy (free / paid / human-free via Proof of Personhood); sign-once session auth for key delivery; encrypted chunked streaming (`dotify.audio.v2`) for fast starts; Product SDK / Playground / Humanity feasibility as a later host-integration track |

Ticket 24 supersedes the preview-based rows above: the 42% doctrine and the
ticket 18 preview assets are consciously retired by access model v2.

## UX audit follow-ups (September 2026)

Source: `docs/design/ux-design-audit-2026-09-17.md`. Existing tickets were reused where they already own the scope: #87 keeps responsive cover variants (evidence added), #151/W10 and #156/W12 keep their delivered decisions, #160/W14 keeps the galaxy.

| Backlog doc                                       | GitHub issue | Delivery record                                      | Goal                                                                                      |
| ------------------------------------------------- | ------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `implementation/W21-first-listening-screen.md`    | #176         | Delivered by #184; card presentation refined by #195 | No dead controls, music-first cards with on-demand access details, text-free placeholders |
| `implementation/W22-room-hosting-clarity.md`      | #177         | Delivered by #185                                    | No role-as-name, invite-first hosting, meaningful guest controls                          |
| `implementation/W23-player-support-clarity.md`    | #178         | Delivered by #186                                    | Immersive solo player and plain support/wallet prompts                                    |
| `implementation/W25-artist-workspace-language.md` | #180         | Delivered by #188                                    | Plain and truthful artist workspace                                                       |
| `implementation/W24-visual-system-contract.md`    | #179         | Delivered by #189                                    | One documented type, color and component system                                           |
| `implementation/W26-french-localization.md`       | #181         | Later                                                | French interface after the pilot                                                          |

## UX clarity pass (October 2026)

Source: the 2026-10-08 audit of the running app, requested by the owner.

| Backlog doc                             | GitHub issue | Delivery record | Goal                                                                                                                                                                    |
| --------------------------------------- | ------------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `implementation/W29-ux-clarity-pass.md` | #250         | PR #249         | One word per gesture, room-first home, named payment recipients, protected playback that names its failure, room exit in the header, sign-in after a purposeful connect |

W29 reverses one earlier record: catalog cards show a short access cue again
(W21 / #195 and W28 kept access details on demand).

## Remaining execution map

The [2026-10-26 reconciliation](implementation/evidence/backlog-reconciliation-2026-10-26.md)
supersedes older implementation/deployment remainders. W30 and W34 are deployed;
W31's remaining report test is merged. W32/current-format streaming is deployed;
W33 retains its recorded gateway-access and measured activation gate, not a new
implementation request. The October 28 update records W35-W37 as implemented,
with W36 activated in Product 0.1.63 and physical acceptance still open. W38 is
implemented for review against the owner-requested fresh runtime generation;
W39 remains Later. Project 5 owns workflow status; this table describes remaining scope
without reopening delivered work.

| Priority | GitHub issue | Phase                     | Remaining outcome                                                                                                                                               |
| -------- | ------------ | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | #158 / W13   | Now                       | Bind Product payment/access, room, first-sound, rollback, release-profile, and consented pilot evidence to one accepted candidate.                              |
| P1       | #317         | Now (cutover acceptance)  | Record current-catalog real publication/pinning, same-runtime native recovery and current-format access/audio/value acceptance; the cutover itself is deployed. |
| P1       | #269         | Now (release follow-up)   | Verify the new runtime's metadata-edit capability and correction/read-back; coordinate room-tip continuity with #229 without upgrading retired runtimes.        |
| P1       | #229         | Now (value flows)         | Complete coordinated room-policy/authority activation and actual native quote, receipt recovery and exactly-once chat acceptance with artist consent.           |
| P0       | #88          | Next                      | Measure current v3 AAC first sound with schema-6 evidence on exact physical Web/Product builds and adverse delivery conditions.                                 |
| P1       | #87          | Next                      | Validate responsive covers on new live uploads/mobile and adverse gateways; the retired catalog needs no backfill.                                              |
| P1       | #89          | Next                      | Exercise forced TURN, independent networks, mobile recovery, host capacity, and the mesh/SFU decision.                                                          |
| P1       | #85          | Product feasibility       | Maintain the Product capability/compatibility epic around evidence that the current Host actually exposes.                                                      |
| P1       | #90          | Next                      | Re-scope only the wallet-later gaps observed in pilot evidence; do not replay the delivered UX work.                                                            |
| P1       | #274 / W19   | Device acceptance         | Verify merged Nearby behavior and subsequent discovery follow-ups on physical Product/mobile devices; retain host opt-in, both radii and wallet-free joining.   |
| P1       | #287 / W32   | Next (streaming)          | Validate deployed current-format publication, pinning, native playback, walletless room audio and prolonged listening; preserve permanent nonce custody.        |
| P1       | #288 / W33   | Next (streaming)          | Resolve dedicated gateway 401, activate reviewed ciphertext-only delivery, and measure cold/warm audible startup in three regions.                              |
| P1       | #291 / W36   | Next (scaling)            | Implementation and two-instance rollout are recorded in W36 evidence; finish physical acceptance of the deployed shared state and private custody.              |
| P2       | #292 / W37   | Next (scaling)            | Implementation and synthetic load checks are recorded in W37 evidence; retain live indexing/load acceptance on the deployed candidate.                          |
| P2       | #293 / W38   | Review / fresh activation | Review implemented string/split bounds and paged readers, then deploy matching fresh contracts/API/Web/Product and verify native publication and payment.       |
| P2       | #294 / W39   | Later                     | Measure horizontal signaling and an SFU prototype while preserving anonymous entry and the no-guest-key boundary.                                               |
| P1       | #275         | Next                      | Design artist-controlled runtime modules, safe owner-approved updates, admin inventory, and a separate artist-admission boundary.                               |
| P1       | #276         | Next                      | Prove per-artist key export and restore through a second compatible operator without exposing a global master secret.                                           |
| P1       | #214 / W27   | Next Product sprint       | Prove Celerity room events behind a typed dual-transport boundary, preserve anonymous link entry, and decide each Socket.IO responsibility from live evidence.  |
| P2       | #12          | Product feasibility       | Prove a private personhood source and address binding before implementing Human free.                                                                           |
| P3       | #13          | Later                     | Design consented cultural propagation after the first pilot.                                                                                                    |
| P2       | #181 / W26   | Later                     | Add French after W13 and the visual contract are accepted.                                                                                                      |

## Strategic improvement plan

`improvement-plan.md` tracks the July 2026 review of the implementation
against the product/technical/philosophical memory and the current Parity
Product SDK direction. The plan is now dual-mode: standalone web remains the
first public listening path, while the Product DevNet build adds
`dotify-test01.dot`,
explicit Host detection, app-scoped Product identity, and canonical
Product-origin room links. Typed runtime ports separate standalone viem writes from Product-native
CDM/PAPI calls. Native writes and signed key/session verification are implemented;
physical-device and settlement acceptance remain explicit. Celerity observation
does not replace room authority, and no live Humanity decision is implied.
Product-signed key/session verification uses
`product-sr25519-v1`, and the Product frontend sends that request shape after
explicit Product account connection. Live host evidence remains required before
Product identity can be treated as broadly proven across devices.

The 2026-10-23 compatibility correction (#326) pins Product SDK 0.39.0 and
TrUAPI 0.25.0 to the inspected Desktop 0.1.4-rc.3 codec/schema; Product 0.1.60
publication is recorded in [#327](https://github.com/knzeng-e/dotify/pull/327).
The Product SDK owns its PAPI 3 dependency graph while the separate legacy
Bulletin/wallet packages retain the root PAPI 1.23 line. The deploy CLI remains
0.20.0 with live Host-profile verification. No mobile compatibility claim follows
from a Desktop wire inspection. Native signing/media/location and stablecoin
settlement remain evidence-based gates under #85/#158, not a reason to rebuild
the runtime ports or switch hidden signers.

The local backlog/project synchronization contract lives in `backlog.json` and
is checked by `scripts/backlog-sync.mjs`. GitHub Project 5 owns workflow status;
local Markdown owns scope, acceptance criteria, and delivery notes.

## Current room access doctrine

Dotify distinguishes direct file access from room presence.

- Individual playback: the listener must satisfy the track access policy before receiving a temporary content key.
- Room playback: only the host must satisfy the track access policy.
- Room listeners do not need to connect a wallet, sign, pay, or prove access merely to listen inside a room.
- Room listeners never receive the encrypted source file or content key; they receive only the ephemeral WebRTC stream.
- If an unauthorized host selects a protected track, nothing streams: the host sees the unlock/personhood CTA and moves the room to a track they can play. The 42% preview is retired (ticket 24 P1).

## Engineering bar

All implementation must be production-minded:

- no frontend-bundled production secrets;
- no silent wallet fallback for public user flows;
- no hidden dev account signing in production paths;
- typed APIs and explicit error states;
- deterministic tests for critical flows;
- small modules, not more monolithic `App.tsx` growth;
- security assumptions documented in code and docs;
- user-facing errors must be understandable without blockchain expertise;
- room guests must not be forced through wallet bureaucracy merely to listen to a host stream.

## Historical execution order — October 2026

This section retains the earlier rationale. The [November execution plan](implementation/listening-and-publication-readiness.md) supersedes its scheduling, including the old CASH deferral and Nearby-first priority.

For new implementation sessions, use the September 2026
[agent implementation playbook](implementation/README.md), tracked by #130.
It translates the existing backlog and the latest product direction into
bounded prompts, dependency gates, and a Product DevNet/web pilot. Product is
a first-class acceptance target; responsive design can progress alongside the
spine and a 3D prototype remains optional. The 2026-10-14 owner decision makes
Nearby the next product expansion after reviewing W18's radius amendment. The historical order below remains context; the playbook is the
current sequencing guide. Project 5 continues to own workflow status.

Sprint 0, Sprint 1, ticket 24 P1/P2/P3 first slice, ticket 25, W01-W12,
W14, W16, W18, and W21-W25 have delivered implementation records. W13 remains
the release gate. Current product scheduling is documented in
[Product alignment and Nearby priorities](polkadot-alignment-and-nearby-priority.md):

- **Delivered discovery, remaining acceptance:** W19 Nearby/Worldwide galaxy and
  independent approximate radii are implemented. #274 retains native location,
  permission/lifecycle and two-client audible-room evidence.
- **Supporting work:** #85 Product compatibility/network profiles and observed
  playback/joining/publication/tip failures, with release evidence retained.
- **Next:** artist-controlled [runtime features](artist-runtime-features.md) and
  [key portability](artist-key-portability.md), after the first Nearby slice.
- **Later:** stablecoin/Coinage feasibility. W16 remains a delivered record;
  #85 carries any explicitly reactivated follow-up. JAM stays a watch item.

Nearby does not depend on 3D, Celerity migration or new payments. The remaining
release-evidence order is:

1. Finish W13 against the published Product CDM validation CID: reuse an
   existing entitlement, capture Product payment/access read-back, host-to-
   walletless-listener room evidence, physical first-sound samples, forced
   TURN/independent-network behavior, and iPhone behavior.
2. Use the same campaign to finish the evidence boundaries in #87, #88, and
   #89. Change code only when measured failures justify it.
3. Choose the accepted Product write profile from the evidence, rehearse
   rollback/restore, publish the distinct pilot release identity, and open the
   `dev` to `main` promotion for review.
4. Run the consented aggregate pilot and record `go`, `hold`, or `no-go` before
   promoting W15/W19/W20/W27 to public readiness. Owner-activated flagged
   implementation can proceed under each sequence's explicit scope.
5. After the first Nearby slice, continue W27 as a measured dual-transport sprint:
   keep wallet-free joining intact, migrate only event classes whose delivery
   guarantees are proven, and retain Socket.IO wherever Celerity has not reached
   parity.
6. Build live Humanity / Individuality only after the research ticket proves a
   privacy-preserving source, proof shape, address-binding story, and fallback
   UX.
7. Cut ambassador mechanics last, after provenance, consent, and anti-abuse are
   designed.

The philosophical line is simple: make the social listening experience as frictionless as a shared link, while keeping the artist-owned runtime and access policy as the invisible foundation.

## Public Bulletin assets, 2026-11-01

The owner selected completing [covers and metadata on Bulletin](implementation/evidence/bulletin-public-assets-2026-11-01.md) after confirming the Pinata free-plan file limit. The implementation reuses custody and its account nonce journal, with separate bounded asset allowances and native Host/existing API reads. It is not deployed. The admission correction #375 is merged; preserve/recover the failed audio job, review a new exact asset-write budget, then verify protected Web/Host publication and listening. No prior audio allowance or state is reset.

## Prepared Bulletin job recovery, 2026-11-02

[Operator recovery](implementation/evidence/bulletin-prepared-job-recovery-2026-11-02.md)
continues an exhausted pilot from authenticated saved output under its existing
allowance. It does not reset attempts or execute a live recovery. W33/#288 stays
open for that operation, registration, protected Web/Host acceptance and conservation.

## Recovered Bulletin pilot, 2026-11-02 21:49 UTC

The [original prepared job is ready](implementation/evidence/bulletin-prepared-recovery-rollout-2026-11-02.md):
16 stores / 712,737 bytes, verified receipts/readback, attempts preserved and
custody readiness restored. Artist registration, protected Web/Host acceptance
and conservation/restore remain open under W33/#288.

## Prepared release recovery candidate, 2026-11-04

The [lost-draft diagnosis and recovery](implementation/evidence/prepared-release-recovery-2026-11-04.md) preserve the admitted name-only manifest while offering explicit restoration of its original details, price and cover. Same-audio conflicts return a typed authenticated 409 before stores; preview/cancel/confirm do not publish. Local controls cover identity changes and unchanged budgets. API and Web/Product rollout, artist registration, protected listening and conservation remain open; #288 is not closed.
