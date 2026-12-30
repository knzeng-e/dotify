# Artist renewal rehearsal and catalog sizing, 30 December 2026

Local candidate `0d940dd2537a5020627d47a28f4ed86d013cb7fd` integrates the publication and conservation checks with the [operator workflow](../../../operations/artist-renewals.md). No deployment, quota request, signature, restoration, registered renewal or device acceptance is claimed.

## Finalized metadata

Used the private [0.1.112 catalog inventory](bulletin-catalog-conservation-2026-12-28.md) without reading media. The read-only renewal check at Paseo Bulletin height 2,293,999 (`0xcc1acc86293d0b2c73a0dab5623ce4c55c071aa0dfe487e5b7bcf64862b62388`) found no registration, 348 refusals for the music writer and 257 dependencies outside retention. The budget check at 02:45:47 UTC, height 2,294,033 (`0xaa28c1700a008e99feb25b80f51e1c3bd4857e25ff073f90c356a1994307874b`), returned critical with no grant for `5DnPdz…XEdca`. These are pre-commit observations with the candidate CLI. No post-commit network verification. They provide no information about a future dedicated payer's authorization.

| Track | Retained / required | Bytes required | First observed expiry height |
| --- | ---: | ---: | ---: |
| street scriptures | 163 / 163 | 24,917,239 | 2,382,270 |
| Adang Fobe | 0 / 257 | 27,487,228 | Unknown |
| Wakanda Anthem | 185 / 185 | 18,740,772 | 2,422,425 |
| Unique inventory | 348 / 605 | 71,145,239 | 2,382,270 |

No shared dependency in this inventory. Prioritize *street scriptures*, then *Wakanda Anthem*. A sponsor sized **only** for these two titles would need capacity for 348 registrations and 43,658,011 bytes plus the same again for one protected window. For all three fresh graphs, the corresponding conservative opening envelope is 1,210 operations and 142,290,478 bytes. This assumes empty registrations and exact policy ceilings. Respect the separate writer reserve and Product budget. Reread current eligibility, network limits, grant expiry and signed scope before any action.

## Six or twelve months

Assume three freshly stored graphs of identical size starting 30 December. The observed 201,600-block period and [Paseo runtime timing](https://github.com/paseo-network/runtimes/blob/c5b5fea52b3dc6cd5c9f476c8e95f923547b4bd5/system-parachains/bulletin-paseo/src/lib.rs) give a nominal 14 days. The initial storage window is already covered. The forecast through 30 June 2027 uses 12 renewals and one spare. Through 30 December 2027 it uses 26 and one spare. Real expiries, grant changes and late cancellation can move these totals.

| Scope | Six months including reserve, operations / bytes | Twelve months including reserve, operations / bytes |
| --- | ---: | ---: |
| Lord Ékomy Ndong · two tracks | 5,460 / 681,258,071 | 11,340 / 1,414,920,609 |
| Black Panther · one track | 2,405 / 243,630,036 | 4,995 / 506,000,844 |
| Catalog | 7,865 / 924,888,107 | 16,335 / 1,920,921,453 |

These are cumulative units of renewal capacity. They exclude upload, restoration, service administration, additional signing operations and fees. They are unsuitable as an upfront quota request or a price. The six-month pilot should record actual quota per track, renewal failures, support time, backup cost and any recovery costs before quoting an extension.

## Recovery and validation gaps

* *Adang Fobe* needs 247 audio, eight cover and two metadata blocks. The inventory describes them but contains no backup bytes. Locate an authorized archive and matching recoverable key, verify the original encrypted graph, repair under a reviewed store budget and reread it independently. If only a master survives, require artist approval of republishing and migration of entitlements. Test an existing listener, the owner and an unauthorized account.
* The dedicated sponsor, pilot agreements, exact admission ledger, catalog export, supervised worker and alert receiver still need operational acceptance. First use disposable data to prove finalized enable, renewal after the uploader's grant expires, funded next cycle, disable, loss handling and fresh playback. Include a shared cover across staggered terms. No playback inference from chain metadata.
* Local deterministic API tests cover the end of the month, shared expiry, admission and receipt matching, conflicts and capacity, missing data, interrupted submissions, event validation and owner-only status. Browser checks cover the default disclosure. The optional authenticated panel still needs a live paired deployment and device checks.
* Web unit suite passed 1,557 tests. Lint, formatting, Web build with the feature enabled, frozen Product build and 36 Chromium Studio publication scenarios passed. Builds retain bundle size and dependency annotation warnings.
* API typecheck, build and all 741 tests passed. Replaying the compiled forecast locally with the earlier private observation and the later forecast timestamp and retention parameter reproduced every forecast field. The 605 records contained no shared blocks. A fresh external query was withheld by approval review because it would disclose private inventory references to a remote RPC.

## Artist-funded revision

Revision `bcb3089b41b86ff9294008ac865f97302f37e5c7` supersedes service sponsorship as the preferred pilot path. The earlier finalized observations concern the music writer only. No musician's current grant, live artist approval or finalized artist-funded renewal was observed. The catalog figures above are planning estimates, independent from any service sponsorship. A shared hash with another payer already registered requires an explicit resolution before attributing coverage.

* Local API typecheck, build and 744 tests passed, including validation of artist account binding, independent operations, store and renewal limits, missing or uncertain grants, registration ownership and the explicit sponsor policy. The monitor proposes no Bulletin writes.
* 1,560 Web tests, formatting, lint, ordinary Web build and frozen Product build passed. The mock Host tests cover a single explicit allowance request, refusal, account changes and uncertain results. A successful response leaves the Studio waiting for a fresh read.
* The coordinated Product Host and private API, per-artist upload and renewal signing, real quota debit, alert delivery, automatic reauthorization, grant refresh and safe end-of-term handling remain open. No live chain request, device acceptance or deployment accompanied this revision.

## Studio before the first track

The [operator guide](../../../operations/artist-renewals.md#size-the-rolling-budget) covers the estimate at `56352992e63a966caea408ceed3d26b435f567f3`, based on dev after #568. The focused API run passed 28 cases. The captured codec tests include an empty graph, a missing grant, malformed counters and a separate global ceiling. The route tests distinguish a healthy empty catalog with a verified owner from a changing catalog. The term tests cover the 30 and seven day boundaries.

Web passed 1,561 unit tests, lint, formatting and build. The 36 ordinary Studio cases passed. The separate opt-in Chromium case used a 375 × 812 viewport, a test session and a mocked API. It checked the missing, sufficient and insufficient estimates before upload. The browser stayed on the draft. It did not issue a real Host request.

The complete API run passed 747 tests with local HTTP sockets enabled. The API build and typecheck passed.

The local combined review at `15788a2c1dd72e9576bc0e183486064cdd124ffd` passed 1,572 Web tests, ten album and subscription browser journeys and the frozen Product build. This covers source compatibility with the local edition experiment on `feat/artist-editions-568`. The storage estimate is advisory. The approved signer, actual Product slot, real storage charge, recurring registration and subsequent renewal still need a paired Host and chain test.

## Reservation, reminder and health rehearsal

The [planning](../../../operations/artist-renewals.md#plan-a-track-in-studio) and [monitor](../../../operations/artist-renewals.md#check-the-last-observation) changes through `fbed358a774bfe7d5e07f179f347d1f2f5b2fd7e` passed API typecheck, build and all 756 tests. The 24 focused artist cases included competition for a shared budget, a second owner, an interruption, a lost registration, a shared digest, a stalled finalized head and a remaining term after extension. A separate local run of the compiled health command against synthetic state returned exit codes 1, 0, 2, 3 and 1 for initialization, a fresh pass, a reminder, a blocker and a failed pass. The output omitted test accounts and paths. No external alert was sent.

Web passed 1,564 unit tests, lint, formatting, build and the frozen Product build. The two opt-in Chromium cases at 375 and 320 px tested the first allowance check and an explicit hold and release with a mocked API. The signed-in artist stayed on the draft. No upload or wallet charge occurred. Bundle size warnings remain. Physical devices, backend mounts, actual Product signer selection, quota replenishment, monitoring cadence and an alert destination need separate checks.

## Product signer qualification

The [disposable-block procedure](../../../operations/artist-renewals.md#verify-the-artist-signer-on-disposable-blocks) through `bcfba1cfc708dc0f8f4811653a2006c8090935f6` passed 757 API and 1,576 Web tests, including 12 signer and trial cases, and two mocked Studio flows at 320 and 375 px. Typecheck, lint, formatting and both ordinary builds passed. A scan found the trial marker only in the separately enabled Product bundle. Existing bundle size warnings remain.

The public metadata read at finalized Bulletin head `0xb6a1f8888afb6b130ccb0ab4134a57e04cb1a13115859377973029acda98d28b` identified spec 2005005. The [v16 metadata fixture](../../../../research/bulletin-prototype/fixtures/bulletin-devnet-2005005-v16.scale) is the binary result of `Metadata_metadata_at_version(16)` after removing the optional bytes envelope. Both observed SHA-256 digests are pinned in [the client](../../../../web/src/features/artist-studio/storage-trial/verify.ts). Local tests used synthetic signed-format envelopes and a stub Host. No signing key, quota, account identifier or catalog media was sent in the metadata read.

The actual device, allowance recipient, successful signatures and subsequent replenishment, offline cycles, verified cancellation and cold playback remain unobserved. The exercise cannot qualify the live writer or the duration of a paid storage plan.
