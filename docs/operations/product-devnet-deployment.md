# Deploy Dotify To Product DevNet

## Product 0.1.112 · Mini-player touch

The [December 28 delivery](../backlog/implementation/evidence/product-0.1.112-rollout-2026-12-28.md)
records both verified clients. For the [Lagon device checks](../backlog/lagon.md#review-the-listening-journey),
match the source in About and tap the mini-player during a transition.
Check that it opens once. Keep the 0.1.111 packages and signaling v5 for recovery.

## Product 0.1.111 · Player and room controls

The [December 27 delivery](../backlog/implementation/evidence/product-0.1.111-rollout-2026-12-27.md)
records the verified Web and Product packages. Use the [Lagon device checks](../backlog/lagon.md#review-the-listening-journey)
for repeated skips, a curved swipe and the compact room menu. Match the source
in About on each device. Keep the 0.1.110 packages and signaling v5 for recovery.

## Product 0.1.110 · French and English

The [December 26 delivery](../backlog/implementation/evidence/product-0.1.110-rollout-2026-12-26.md)
records the Web and Product packages and the move to discovery v5.
The latest catalog snapshot includes three titles. For a device review,
match the source and version in About and follow the
[room procedure](deployment-configuration.md#room-preview-candidate).
Keep the 0.1.109 client artifacts and use signaling v5 during recovery.

## Product 0.1.108 · Le fil candidate

The manifest reserves **0.1.108** for the Web and Product client changes in
[#558](../backlog/implementation/listening-coherence.md) and
[#559](../backlog/implementation/evidence/lagon-le-fil-2026-12-22.md).
The frozen catalogue now includes *street scriptures* and *Adang Fobe*.
It supplies an initial view while the API refreshes. The artist runtime
determines solo access and price. Saving a release grants no access.

Keep the standard Product CDM profile, existing Fly services and musical
storage account. Check [the Lagon journey](deployment-configuration.md#lagon-interface-532)
on both clients. Record both finalized DotNS names, the executable version
and the served bytes before testing the installed Host. Retain the
[verified 0.1.107 artifacts](../backlog/implementation/evidence/studio-0.1.107-public-asset-rollout-2026-12-22.md)
for client rollback.

## Product 0.1.107 public-asset reservation

**0.1.107 was published on 22 December 2026** from merged dev `d4865515`.
The [verified rollout](../backlog/implementation/evidence/studio-0.1.107-public-asset-rollout-2026-12-22.md)
records Web and Product readback, matched custody and API activation, preserved
ready audio and the finalized quota for the measured cover. The verified
0.1.106 artifact remains the client rollback reference. Actual release
registration and device playback remain open.

## Product 0.1.106 prepared audio recovery

**0.1.106 was published on 22 December 2026** from merged dev `9b171132`.
The [verified recovery rollout](../backlog/implementation/evidence/studio-0.1.106-recovery-rollout-2026-12-22.md)
records Web and Product publication and matched server activation, with the
original failed draft intact before retry. The verified Product 0.1.105 artifact
is retained for rollback. Actual artist retry, wallet approval and device
playback remain open.

## Product 0.1.105 Studio capacity delivery

**0.1.105 was published on 22 December 2026** from merged dev `be2bcc43`
after the [coordinated Studio capacity rollout](studio-autonomous-delivery.md#product-01105-coordinated-capacity-candidate).
The [verified delivery](../backlog/implementation/evidence/studio-0.1.105-server-rollout-2026-12-22.md)
records all three server images, preserved v6 admission state, finalized grant,
Web readback and both DotNS records with the verified CAR. The standard frozen
profile is active. The [verified 0.1.104 delivery](../backlog/implementation/evidence/product-0.1.104-rollout-2026-12-21.md)
is the client rollback reference. Physical device and two-artist acceptance
remain open.

## Product 0.1.104 merchant qualification candidate

**0.1.104 was published on 21 December 2026** from merged dev `b5f6d36f`
for the merchant compatibility check merged in #548 after the artist-month and
CASH reconciliation rehearsals (#546 and #547). The [verified rollout](../backlog/implementation/evidence/product-0.1.104-rollout-2026-12-21.md)
records the exact source, finalized Bulletin and DotNS identities, public CAR
checks, renewed storage quota and retained 0.1.103 rollback artifact. Physical
Host observation records an unavailable merchant lookup on iOS 0.10.0 (25) /
Runtime 0.31.0, bound to the exact published source by the copied app details. Use the standard
frozen Product DevNet profile.

The public API snapshot captured on 20 December contains one release and two
artists. The API reports a fresh catalogue with a two-block index lag. Its
reviewed JSON fixture regenerates the same committed bootstrap offline, which
is used only when the live catalogue cannot respond.

On the named physical Host, verify the loaded version and source in About
Dotify, then explicitly select **Check merchant payment support**. Record the
reported Host name, version and runtime plus the fixed compatibility outcome.
Also check that the ordinary payment-status button remains available. Any
query result is limited to the read it exercises. Cheque creation, deposits,
refunds and paid access remain separate qualification gates under #406/#408.
Use the standard release profile without a direct CASH trial digest.

## Merchant CASH compatibility check

On a reviewed Product build reporting Runtime 0.31.x, open **About Dotify →
Technical details → CASH compatibility**. Select **Check merchant payment
support**. It calls the pinned TrUAPI `coinPayment.queryPurse` V1 method with
one random high-numbered `u32` identifier. This read creates no purse, cheque,
receivable or transaction. If an existing purse matches the test identifier,
Dotify discards the returned metadata and balance and reports an unexpected
purse. No additional lookup follows automatically.

Record the Product build, Host application and runtime versions, and the
displayed outcome. A typed `PurseNotFound` qualifies only merchant purse lookup.
`UserAgentCapabilityUnavailable`, denied, unsupported and inconclusive results
remain distinct. Timeout or closing About withdraws this request and ignores
late responses. The probe never requests balance permission or publishes
results. The ordinary payment-status check remains available separately.

The lower CoinPayment interface declares receivables, encrypted cheques and
clearing references. A successful lookup cannot qualify their execution,
units, consent, beneficiary receipts, refunds or a runtime entitlement. Refer
to [#406](../backlog/product-cash-tip-feasibility.md) and
[the CASH access reconciliation design](../design/product-cash-access-reconciliation-2026-12-19.md).

## Direct CASH rehearsal

Prepare a separate reviewed Product DevNet build after the operator has agreed
on the consenting test recipient, expected CASH amount and exact wire units.
Supply the SHA-256 of the approved JSON bytes as
`VITE_DOTIFY_CASH_TRIAL_DIGEST` for that build only. A standard Product build
has no trial digest. Retain the file privately with the payer and record the
source SHA, configuration digest, domain and Host version before approving.
The expected amount in the file is a value to compare against the native prompt.

The file uses schema `dotify.direct-cash-trial.v1` with these fields.

| Field | Required value |
| --- | --- |
| `schema` | `dotify.direct-cash-trial.v1` |
| `product` | The build's configured Product ID |
| `asset` | `CASH-Devnet` |
| `id` | Fresh random 32-byte value, lowercase hex with the `0x` prefix |
| `destination` | The receiving AccountId32 controlled by the test recipient, lowercase hex with the `0x` prefix |
| `units` | The exact positive wire amount as a base-10 integer string |
| `expectedCash` | The approved amount to compare with the Host, up to 1 CASH |
| `expiresAt` | Deadline as an integer Unix timestamp in milliseconds |

1. On the named iPhone, open **About Dotify → Technical details → Direct CASH
   trial**. Import the private file and compare the amount and account with
   the approved test.
2. Select **Review in Polkadot**. Approve only when the Host confirms the
   expected amount and the intended receiving account. The DevNet Host may
   display pUSD for CASH. Decline a mismatch or missing confirmation field.
   The compatibility check can run independently before loading this trial.
   [DevNet asset registry](https://developers.polkadot.com/apps/reference/addresses/#native-token-and-stablecoins)
3. Reopen Dotify on the same device and select **Check saved payment**. The
   Product stores the reference in Host local storage before the request.
   This is a read of the same reference even after the plan expires. The request
   outcome and the status lookup are reported separately when available. An
   older saved trial may only have the status lookup. A declined request does
   not identify who or what caused the decline. The Host can use the same
   response for insufficient balance when balance access is withheld. A missing
   reference or a timed-out lookup leaves delivery unverified. Reconcile with
   the recipient before planning another test.
4. Record the amount the recipient confirms independently, the recovery
   outcome and the fields visible at each step. The Host's completion status
   and the recipient's observation are separate evidence. Report partial
   delivery in wire units until the conversion is verified.

The adapter uses the Product SDK payment manager. The approved file stays on
device and the build contains only its digest. The local reservation stores
the opaque status reference, exact units and, when available, a normalized
request outcome. Raw Host errors stay out of the trial display and record.
The Host receives the payment destination when the user requests approval.
The rehearsal grants no listening access and emits no Room announcement.

## Lagon 0.1.103 candidate

The manifest reserves **0.1.103** for the [live discovery and listening canvas
checks](../backlog/lagon.md#live-discovery-on-music) after #544. Use the standard
Product DevNet profile. Verify the source SHA, Bulletin CID and DotNS executable
version on the installed Product before starting device acceptance.

Use the [two-device listening procedure](../backlog/lagon.md#radar-motion) to
verify browsing while listening, cancelling a switch and confirming a switch
as host and as guest. On the mobile client, also open *Le fil* from its eye
button with no live invitation, then check the track options while listening.

## Lagon 0.1.102 candidate

The manifest reserves **0.1.102** for the [artwork and listening presence
checks](../backlog/lagon.md#artwork-and-listening-presence) after #542. The new
executable version lets the Product Host refresh the Room and Music UI. Use
the standard Product DevNet profile for this delivery.

After publication, record the source and verify the Bulletin package and DotNS
executable. On two devices, check that the desktop preview follows arrival and
departure, that **People** and **Chat** switch without interrupting playback,
and that the short mobile layout keeps the conversation reachable.

## Lagon 0.1.101 candidate

The manifest reserves **0.1.101** for the [Lagon device checks](../backlog/lagon.md#live-discovery-on-music)
after #538 and #539. On Music, verify that a Room appears when it becomes
discoverable and disappears when switched to Link only. On Rooms, verify the
static radar and optional sweep. Dismiss release details, open the Room from
the mini-player and confirm shared playback continues. After leaving, check
that solo listening can resume.

Use a standard Product DevNet build for these checks. Record the source,
Bulletin CID and DotNS executable after publication. The 0.1.100 CASH prompt
and decline evidence applies to its separately approved build.

## Lagon 0.1.100 candidate

The manifest reserves **0.1.100** for the [Lagon default](deployment-configuration.md#lagon-interface-532)
and CASH request diagnostics. Versions 0.1.97 through 0.1.99 were separate
rehearsal builds after Studio 0.1.96. Record the merged source, new CID and
executable readback before collecting device results. The rehearsal above
requires its own approved file. Deployment alone never initiates a payment.

## Studio version reconciliation

The 5 December Devnet deployment of Product **0.1.94** was built from frozen
source [`8785da34`](https://github.com/knzeng-e/dotify/commit/8785da34c7592cde341c459e8eb91dd933460236)
and read back at Bulletin CID
`bafybeidngyytjctc7phwxvrjvce57qvvxxj5nzjpaafbmf63upoxr73oom`.
The [owner's publication and listening result](../backlog/implementation/evidence/bulletin-publication-progress-2026-12-06.md)
applies to that build. Its packaging commit was cut from the #519 merge while
`dev` subsequently merged the parallel 0.1.93 packaging change in #518.

The 0.1.95 manifest reserved a new version for the candidate, which included
changes made since the accepted 0.1.94 build. Freeze and test the exact delivery
commit, record the candidate artifact CID, then read back the final Bulletin
CID and DotNS executable version after any authorized publication. Record
device acceptance against the version and source actually loaded by the Host.
The deployment and the owner's test recorded above still identify 0.1.94.

The [verified 0.1.90 account-client delivery](host-account-0.1.90-delivery-2026-11-22.md) replaces only the
native info-reader entry with the explicit public-account check, from source
`ecba4ea0`. Custody is restored/stopped and the finite publication authority is
consumed. Ordinary Web/APIs keep their existing generation; the actual phone
account report is the next gate. The earlier
[0.1.89 delivery](host-info-0.1.89-delivery-2026-11-21.md) and its accepted info
report remain historical evidence, separate from account/signing acceptance.

The [0.1.88 delivery record](../backlog/implementation/evidence/product-0.1.88-rollout-2026-11-15.md)
identifies the 2026-11-15 served clients and remaining phone acceptance. Earlier
dated entries below retain their original scope.

## Room preparation delivered in 0.1.80, 2026-11-07

[Web and Product 0.1.80](../backlog/implementation/evidence/product-0.1.80-rollout-2026-11-07.md) deliver #404 from frozen `30702580`, based on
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

[Web, Product and signaling 0.1.79](../backlog/implementation/evidence/product-0.1.79-rollout-2026-11-07.md) deliver merged #401/#402 from frozen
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

[Web and Product 0.1.78](../backlog/implementation/evidence/product-0.1.78-rollout-2026-11-06.md) publish merged #400 from frozen source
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

[Web and Product 0.1.77](../backlog/implementation/evidence/product-0.1.77-rollout-2026-11-06.md) publish merged #399 from frozen source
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

[Web and Product 0.1.76](../backlog/implementation/evidence/product-0.1.76-rollout-2026-11-05.md) publish merged #397/#398 from frozen source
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

[Web and Product 0.1.75](../backlog/implementation/evidence/product-0.1.75-rollout-2026-11-05.md) deliver merged #391/#393 from frozen source
`e095f427`. Exact-source CI and independent Web/block/CAR/DotNS readback
pass; the local signer is removed. Player/Queue motion, title-adjacent room
discovery and room-branded system context are delivered. API/custody, media and
policies are unchanged; no restart or renewal occurs. Reserve
331 renewals / 103,099,297 bytes. Matching
physical #392/#388 acceptance remains open. W33 retains protected denial and
conservation/recovery gates; the merged read-only conservation CLI is not
activated/deployed by this client rollout.

## Product 0.1.73 published with protected account lifetime, 2026-11-05

Exact tested source `560e7332f2fabe7b849ba829fb0543688a7447b1` publishes executable
`[0,1,73]` at root/app CID
`bafybeihwap3ymedmpxkcyqhadyicu3ixkdmzzkv47mrq63yhqz32xpe2cm`.
Finalized records, all 20 outer dependencies, reconstructed 99-block CAR and Web
entry bytes verify. The local signer is removed. No service/media/key change or
renewal is included. Reopen Product and confirm **You → About Dotify → 0.1.73**
before the [denial/interruption comparison](bulletin-protected-playback-acceptance.md)
on the existing eight-second release. See the
[rollout evidence](../backlog/implementation/evidence/product-0.1.73-rollout-2026-11-05.md) for write caps,
retention obligations and acceptance limits. Preserve all newer receipts and
nonce state during any rollback; 0.1.72 predates this account-lifetime correction.

## Product 0.1.67 publication recovery, 2026-10-29

Published clean packaging `89c2595788c96350df40a128aa7bb2a63d20226c` at root/app
CID `bafybeihiyvg3rce23zdort7fwyvpqtdzo5vvaourwagcdtejwlb72ma4oy`, executable
`[0,1,67]`. Finalized DotNS/version, all 127 public CAR blocks and exact client
bytes verify; the local signer is removed. Web serves merged #351, API/custody
are on releases 36/5. Current contracts, catalog, security state and native
permissions remain unchanged. Reopen **You → About Dotify → 0.1.67** before
testing publication recovery. See [identities, checks and compatible rollback](../backlog/implementation/evidence/product-0.1.67-rollout-2026-10-29.md).

## Product 0.1.66 published with fresh W38 contracts, 2026-10-29

Clean packaging `777be5940fc94c741bb0ca5737277be41f7d23f3` publishes executable
`[0,1,66]` at root/app CID
`bafybeigrozkluvbcngpgqnsetv4ksgma6qjcx6q3o5rgyrmceer6742puq`.
Web and Product now use the new factory/directory and finalized CDM versions 3;
the internal catalog is intentionally empty. API release 35, custody release 4
and signaling release 38 are deployed. The guarded PostgreSQL directory update
preserves session/security state and custody data. No new paid service is added.

Finalized DotNS/version and all 127 public CAR block hashes verify; the signer
is removed. Reopen Product and check **You → About Dotify → 0.1.66**, then create
a new artist space and publish again. Old contracts and pins remain untouched.
Rollback requires the matching service, database identity and client generation,
not a client-only downgrade. See the [rollout record](../backlog/implementation/evidence/product-0.1.66-rollout-2026-10-29.md).

## Product 0.1.65 published with managed mobile AAC, 2026-10-28

Clean packaging `a553cc6a65a2f506ebcfaac2d66ce97451291d10`, based on merged `dev` `bd813f7e`
(#344/#345), publishes executable `[0,1,65]` at root/app CID
`bafybeicv4u5od4iqqhwoq5abhm3w3taof3di5euj3qvjo7ftkrldxnqu6y`. Independent finalized DotNS/version and all
136 public CAR hashes pass; index, entry and graphics bytes match the clean
build. The local signer is removed. Supporting mobile engines can stream early
AAC segments; About exposes the installed build/reader. Physical mobile listening
and cold-start measurements remain open. No service restart, migration or new
infrastructure was needed; Product 0.1.64 is the compatible client rollback.
See the [0.1.65 rollout](../backlog/implementation/evidence/product-0.1.65-rollout-2026-10-28.md).

## Product 0.1.64 published with mobile audio startup correction, 2026-10-28

Clean packaging `982d3da4b6fb92af706641dc2ff10589b6f5a73f`, based on merged
`dev` `dd8e9cb56651d3cbb3c09d778491e442256fc395` (#342), publishes executable
`[0,1,64]` at root/app CID
`bafybeiaxw3ntf7ifsleeipvysih7qotm5lv6nl7ppiijca2bhzhqtzgpau`.
Finalized DotNS/version, all 136 public CAR block hashes and exact index,
entry and graphics bytes pass. The local signer is removed. The current
Product/CDM profile, permissions and running services are retained; no server
restart or migration was performed. Product 0.1.63 is the compatible client
rollback. See the [0.1.64 rollout](../backlog/implementation/evidence/product-0.1.64-rollout-2026-10-28.md)
for exact identities and the physical mobile playback checks still required.

## Product 0.1.63 published with shared API state, 2026-10-28

Clean packaging `5de94989f2e36e6ee8e9e871471233e07d9381f1` publishes W35 and
#335-#337, alongside W36/W37 API activation. Root/app CID is
`bafybeigxlqyghdtxrxvyce6e5axi3milqscwx2vvvgmfnh5ktuyp5juyy4`, executable
`[0,1,63]`. Finalized DotNS/version and all 136 public CAR blocks match; the
local signer is removed. Product 0.1.62 is the client rollback; the API must
retain shared state. See the [0.1.63 rollout](../backlog/implementation/evidence/product-0.1.63-rollout-2026-10-28.md) for exact
identities, the publication hold and physical acceptance still to capture.

The first upload attempt found pool account 0 unauthorized. Before loading a
DotNS signer, read the public Bulletin pool status and verify the selected
account has unexpired authorization and sufficient bytes/transactions. Account
1 was verified and selected with `BULLETIN_POOL_ACCOUNT_INDEX=1` for this
publication. This is a per-release selection, not a guarantee that account 1
remains authorized. Never try guessed authorizers or reuse the DotNS owner as
an implicit storage fallback.

## Product 0.1.62 published with API/Web W34, 2026-10-25

Clean packaging `781f1c598885714288bdec02df488fd03d7f2602`, based on tested
merged dev `c71947a` (#333), advances the executable to `[0,1,62]` while retaining
the current native profile and permissions. Local guards/build and exact-SHA
signer-free candidate CI pass. API release 32 and Web already serve W34.
Root/app CID is `bafybeiaxgf3x4s6c6cwmxd3wm4gsllwl6gxuedqrejb3gmepo62ux2dto4`.
Independent finalized version readback, all 135 public CAR hashes and exact
entry/graphics bytes pass. The local signer is removed; installed Host refresh
and physical-device listening/signing remain acceptance checks. Product 0.1.61
is the compatible client rollback. See the [rollout record](../backlog/implementation/evidence/product-0.1.62-rollout-2026-10-25.md).

## Product 0.1.61 scoped 3D published, 2026-10-24

Published from clean packaging `c294e21651ab007725d7fafa18be5c6de8e03419`, based on
merged `dev` `620f7c6` (#330), at root/app CID
`bafybeiavq23ghgrkkrq5frcwzy3zcnnq7tvp5umgixdz3exmllfxrd3wbi`.
Executable `[0,1,61]` retains the existing native profile and permissions. The
room view picker offers Radar / 3D / List; Radar stays initial and graphics
failure falls back to it. Do not restart services or change artist runtimes.
Web deployment belongs to the owner. Finalized DotNS/version, all 135 public CAR
blocks and exact entry/graphics bytes pass; the local signer is removed. See the
[0.1.61 rollout](../backlog/implementation/evidence/product-0.1.61-rollout-2026-10-24.md)
for identities and the compatible 0.1.60 rollback. Physical Host graphics and
native location remain separate acceptance checks.

## Host compatibility baseline, 2026-10-23

Desktop Dev 0.1.4-rc.3 embeds TrUAPI 0.25.0 / codec 3, schema
`3c45e49b26c1ab97`. The historical 0.1.59 codec-1 bundle is incompatible.
Product 0.1.60 and 0.1.61 pin SDK 0.39.0 / host 0.28.0 / TrUAPI 0.25.0;
SDK 0.40.0 targets a different 0.26 schema and is not a compatible shortcut.
Preserve the existing Dotify product
identifier, account index zero, CDM snapshots and factory/deposit safeguards.
After publication, verify the same account, native
signing and room permissions on Desktop and the owner's mobile 0.10.0 (18).
Mobile's embedded protocol and real-device behavior are still unverified.
See [evidence and rollout boundary](../backlog/implementation/evidence/product-host-0.1.4-2026-10-23.md).

## Nearby in the default Product build

Nearby is included by default, matching Web. Build-only validation uses
`npm --prefix web run build:product-devnet:frozen`;
it does not publish, refresh the catalog or modify manifest permissions.
Signaling also includes Nearby by default and must run on one worker. Existing
explicit `VITE_DOTIFY_NEARBY=off` / `SIGNAL_NEARBY=off` settings still disable it;
audit them before release. The removed Product-specific flag has no effect.

Discovery scans automatically when the app/room browser opens, subject to location
consent and bounded retries. Worldwide rooms are available without a location fix;
private rooms remain link-only until the host explicitly enables discovery.
Location is a bounded snapshot, never continuous movement tracking. The city picker
has been removed. Product uses its asynchronous SDK/native permission gate rather
than Electron's intermediate synchronous state. A secure WebView with working
Geolocation is still required. Capture the
[physical-device checklist](../backlog/implementation/evidence/W19-product-location.md)
before claiming installed Host support. A late Host grant cannot restart a stopped
or timed-out request; Dotify cannot undo the Host's permission decision.

Operational rollback uses `VITE_DOTIFY_NEARBY=off` and/or `SIGNAL_NEARBY=off`;
there is no Product-specific feature gate. Old snapshots expire within 90 seconds.

## Product 0.1.59 published bootstrap correction

Published from clean packaging `627b4fa2399ab84ac5081aa8c6a7210761381a57`, including merged
dev `9ba2008` (#323), at root/app CID
`bafybeia7d6qbsqq7tj32tgvzc3z3vr3x6cxhtlyve6fc3k52zqeqmjhhum`. Finalized manifest `[0,1,59]`,
all 124 public CAR hashes and exact index/entry bytes pass. Source and packaging
CI pass; the local signer is removed. This Product-only update retains the
0.1.58 directory, frozen empty catalog, permissions and running services.

Reload Dotify in Product, then let the artist retry the existing pending setup
through normal Host approvals. Do not create another runtime or approve it as
operator. The [0.1.59 record](../backlog/implementation/evidence/product-0.1.59-rollout-2026-10-22.md)
distinguishes verified publication from the remaining native registration gate.

## Product 0.1.58 published streaming reset

Published from clean packaging `113aa9c568966f3ec271f0ee0af3526f1bcaea68`,
based on tested dev `142fc63`. Executable `[0,1,58]` retains product-cdm/devnet
and existing permissions at root/app CID
`bafybeiguwd2uaz7qv3l66rxpviw5aajmu6xka74vzqgd2regl2vnbh7x7y`.
API 29/signaling 37/encoder 1 and Web use the fresh directory with an empty
catalog. The local signer is removed. Finalized DotNS, all 124 public CAR
block hashes, exact index/entry and private three-rendition encoding pass.

See the [rollout record](../backlog/implementation/evidence/product-0.1.58-rollout-2026-10-22.md)
for migration, identities and remaining real-publication/physical-device gates.
Pre-reset Product 0.1.57 is historical, not a compatible standalone rollback;
recovery must preserve the latest nonce/key/revocation custody.

The following release sections are historical evidence.

## Product 0.1.57 published release follow-up

Published from clean green packaging commit
`a789d8ecb63287013a46a4e268827184c2e67ca4`, based on tested dev `615ad44`
whose full tree equals final GitHub 1.4.0 source `9788ec0`. Executable
`[0,1,57]` retains `product-cdm` / `devnet`, frozen catalog and permissions at CID
`bafybeifba24wrvu2ywkurapvsjmeub3llviu2tybc3hkzljobww3ordqqm`.
It includes the durable-logout correction missing from 0.1.56. API 28 and
signaling 36 remain healthy and were not restarted; Web independently serves
the tested source. Finalized DotNS and all 125 public CAR block hashes pass,
with exact signed index/entry bytes. The local signer was removed.

Current client rollback: **0.1.56**, prior fallback **0.1.55**. See the
[dated rollout record](../backlog/implementation/evidence/product-0.1.57-rollout-2026-10-20.md)
for identities, resumable but initially slow public retrieval, Web/mobile-form
checks and bounded installed Desktop rendering. Native location still falls
back to Web; physical-device audio/payment/location and pilot acceptance remain
open. GitHub 1.4.0 is a testnet prerelease, not a passed public pilot.

The following sections preserve historical rollout and rollback evidence.

## Product 0.1.56 published mobile-form release

Published from clean green packaging commit
`c9becc990b26949445e9af69da357c08789d4f28`, after #307 merged into tested
`dev` at `b08966698709b06378349a6ffd0567cda5dc8f53`. Executable `[0, 1, 56]`
retains `product-cdm` on `devnet` at root/app CID
`bafybeieactmt5ci6iqp62foewyh7frb6gqamvo6d7hdivgy2tiyinfgn2u`.
API 28 and signaling 36 remain compatible and were not restarted. The Web
independently serves the merged-dev interface.

Finalized root/app version and public CAR checks passed, including all 125
block hashes and byte-for-byte index/entry equality with the signed build.
The local signer is removed. See the [rollout record](../backlog/implementation/evidence/product-0.1.56-rollout-2026-10-19.md)
for Web form checks and the bounded installed Desktop 0.1.3 smoke. The owner
confirmed expected mobile keyboard behavior on 2026-10-20; full device-matrix,
rotation and prolonged audio acceptance remains open.
Client rollback at that rollout: **0.1.55**, with the same API/signaling versions.

The following release sections preserve historical rollout and rollback evidence.

## Product 0.1.55 published live-presence release

Published from clean, green packaging commit
`74effe95da53394dec9394666f30d4e14bac024c`, after #303/#304 merged into tested
`dev` at `893418de06b9eda8379a350b3bca8912a8ebb4b8`. Executable `[0, 1, 55]`
retains `product-cdm` on `devnet` at root/app CID
`bafybeig5b2hue5db3oftgvjzlvb2wezslwdn7j5efj547225s4y4b5zwmy`.
Signaling release 36 provides live scoped discovery and background holds;
the compatible API remains on release 28. Web independently serves merged dev.

Finalized DotNS/version and public CAR checks passed, including 125 block hashes,
the local logical-directory root and exact index/entry bytes. The local signer
was removed. See the [rollout record](../backlog/implementation/evidence/product-0.1.55-rollout-2026-10-19.md)
for deployed identities, temporary Netlify branch selection, validation and
remaining physical Host gates. Client rollback at that rollout: **0.1.54**. Withdrawing
background holds requires the compatible client/signaling pair and a fresh
active-session check before any restart.

The following release sections preserve historical rollout and rollback evidence.

## Product 0.1.54 published stability release

The owner authorized a coordinated rollout after #302 merged into `dev`
at `02bb83595754672870d136d743509e718117faa1`. Clean, green packaging commit
`0d002e373f42c5a4a03100306a58efcc9156da2d` was published with executable
`[0, 1, 54]` at root/executable CID
`bafybeiepuhymockmxkkqkjtjqrgak4fhlxyxjep2k7aev7mt4h45nb5csa`.
It retains the existing `product-cdm` / `devnet` profile and frozen 13-track
catalog. API release 28 and signaling release 35 preceded signed publication;
ordinary Web independently serves the merged application commit.

Independent finalized DotNS read-back confirmed the exact CID and executable
version. Public CAR verification checked 125 block hashes and byte-for-byte
equality of the index/entry bundle against the signed build. The local signer
was removed. See the [rollout record](../backlog/implementation/evidence/product-0.1.54-rollout-2026-10-18.md)
for service identities, validation and remaining physical acceptance.
At that rollout, Product 0.1.53 was the client rollback artifact; keep privacy-safe v4 signaling.

The following release sections preserve historical rollout and rollback evidence.

## Product 0.1.53 published room-presence release

Based on merged #300 (`726310b2fe0aee901da64fefb7df9ad56e3efaf8`),
published from exact green candidate `83512f708c34304338e6a70c599d38027a9bf68c`.
Executable `[0, 1, 53]` retains `product-cdm` on `devnet` at root/executable CID
`bafybeihj6vrdu3dqnaqfofw4l3qiysc4by4rau3mldmlom637waemgmqr4`.
Signaling release 34 precedes Product and provides privacy-safe v4 discovery,
exact connected presence and bounded canonical artwork while preserving v2/v3.
No API, contract, secret, storage or permission migration was required.

Independent finalized resolver and public-CAR read-back passed. The local signer
was removed after publication. See the
[0.1.53 rollout record](../backlog/implementation/evidence/product-0.1.53-rollout-2026-10-17.md)
for transactions, deployed identities, validation and remaining physical Host
checks. Client rollback at that rollout: 0.1.52; retain privacy-safe v4 signaling.

The following sections preserve historical rollout and rollback evidence.

## Product 0.1.52 published galaxy and session release

Based on merged #296/#297/#298 (`3b0bb68`), published from `92a9c1179dfd1ac67a88c6b3838853c528ddc14c`.
Executable `[0, 1, 52]` retains `product-cdm` on `devnet` and uses CID
`bafybeicn6kz5i5yyuoalubbe3hsl7sr7qbunccysju5rki3wrtgi2dbz7m`. Finalized DotNS root/executable read-back confirms this identity.
API release 27 and signaling release 33 precede this publication; the server
supports v3 distance bands while retaining v2 compatibility. Keep one signaling
worker and a stable server-only API session epoch. The local signer was removed.
See the [rollout record](../backlog/implementation/evidence/product-0.1.52-rollout-2026-10-16.md)
for CI, source/image identities, Web status and physical acceptance still required.
Client rollback at that rollout: 0.1.51; retain privacy-safe v3 signaling.

The Web verification in that dated record applies to the rollout's `3b0bb68`
artifact. Netlify production follows `dev`, so merging this release PR starts a
new Web build, including the frozen bootstrap metadata and embedded merge SHA.
After the merge, inspect the served entry bundle and record its SHA, config
digest, entry URL/hash and observation time in the PR's rollout follow-up comment.
Do not reuse the earlier Web acceptance for this new artifact. Product remains
the separately signed 0.1.52 CID above; merging does not republish it.

The following sections preserve historical rollout and rollback evidence.

## Product 0.1.51 published recovery release

Based on merged #283, `974568c`. Executable `[0, 1, 51]` retains `product-cdm`
on `devnet`; private-by-default rooms, explicit worldwide discovery, 5–42 km
radii, native permission recovery and media loading fixes are included. Deploy
signaling first, then the API upload-path correction, then publish frozen Product.
At this rollout, Netlify was validated at the tested merged application commit. Later merge-triggered Web builds need their own SHA/config-digest validation. The previous
0.1.50 executable is retained as rollback; do not restore globally enumerating
signaling. Published source `cdb9ac2`, root CID
`bafybeihpprpso6vopekio67surwcygt2ygs6dnppdfsszmiul2qchib2me`. Independent
DotNS/version and public CAR read-back passed. See the
[rollout record](../backlog/implementation/evidence/product-0.1.51-rollout-2026-10-16.md)
for service images, tests, restart incident and remaining physical checks.

The following release sections retain their original deployment and rollback history.
The historical release/rollback pair in this section was 0.1.52 / 0.1.51. The
current pair is 0.1.57 / 0.1.56 above.

## Product 0.1.50 published radar and audio release

The published release starts from tested `dev` `99658622d120c043854a75c071de6e790623ad47`
(merged #280 and #281). Executable `[0, 1, 50]` distinguishes the consented radar
and complete-body audio recovery from the published 0.1.49 build. The native
`product-cdm` / `devnet` profile and existing origins remain unchanged. The
public catalog snapshot and its offline fixture are refreshed together; frozen
builds never query a mutable catalog during publication.

Signaling release 31 was deployed before Product from release source
`e4ce5a14587956dd16b66326e7c78459193c5ae4`. For subsequent rollouts, deploy one
signaling worker with the privacy change before publishing Product. Verify that `/status.rooms`
and global Socket.IO lists remain empty while code-based entry works; only an
explicit Nearby lease may enter bounded search. Keep `VITE_DOTIFY_ROOM_REALTIME`
**off**. Restart clears ephemeral rooms, so check aggregate room counts first.
The API and contracts need no deployment for this follow-up.

Netlify's tracked fallback list drops the retired `paseo-ipfs.polkadot.io` host;
the application also filters retired readers. A missing original cover still
needs storage repair; the bundled placeholder does not restore it. Recheck the
loaded Web SHA and Product SHA/version/CID after publication. Validate privacy,
location consent, artist invitation and multi-track audio on physical Desktop
and mobile Hosts before recording acceptance.

The published root/executable CID is
`bafybeie3r7hmzucvqhmkv5prgt3tguyq2m3fictwgdm7uelm3ssmo6b72m`. Independent
finalized DotNS and public gateway read-back passed; the local signer was removed.
0.1.49 is the prior client rollback artifact. See the
[rollout evidence](../backlog/implementation/evidence/product-0.1.50-rollout-2026-10-15.md)
for exact identities, transactions and remaining physical-device checks.

## Product 0.1.49 published Nearby test release

The release is based on merged #279 (`6de81d1`) and bumps the executable to
`[0, 1, 49]` so installed Hosts can identify the Nearby integration. The default
Product profile remains `product-cdm` on `devnet`, with explicit location consent.
Use a clean committed release checkout and verify the embedded SHA/version after
publication. The prior 0.1.48 executable remains the rollback reference.
The executable/root CID is
`bafybeigm4ndvikxjf5w44clzy4mkizmsbploxrrqswftumqxieyxhqmicq`;
see [rollout evidence](../backlog/implementation/evidence/product-0.1.49-rollout-2026-10-15.md)
for the exact source, finality/read-back, deployed checks and device checklist.

The signaling image must include both `server` and `shared`: Nearby imports
`shared/nearby-v2.mjs`. The packaged-runtime smoke boots the directories declared
by `Dockerfile.signal`; deploying source tests alone cannot prove image startup.
Deploy one signaling worker before testing discovery. Recheck active rooms before
restart and verify `/health` reports `nearbyEnabled: true`. No API or contract
change is needed for this slice. The location checklist above remains required
on the installed Desktop/mobile versions; publication is not device evidence.

## Product 0.1.48 published follow-up

The published executable is `[0, 1, 48]` for the publication, artwork,
room-tip and release-editor follow-up in #269/#270. Build from the tested
release commit and preserve `product-cdm` on `devnet`. Deploy matching API and
signaling services, with the shared server-only native-receipt token configured,
before publishing the ordinary Web and Product bundles. See the
[configuration runbook](deployment-configuration-history.md#publication-and-room-follow-up-269).

Published source: `fc7faf5a49e6d5b3392285bab2ee957d325b4cb6`; executable CID:
`bafybeicqj4ekyiz7pmbt7ry2ixpwvpa24v5liialmhe3zwonjslt47wvna`. Independent DotNS and public
CAR read-back passed. 0.1.47 remains the rollback artifact; see the
[rollout evidence](../backlog/implementation/evidence/product-0.1.48-rollout-2026-10-12.md). The metadata editor
requires an owner-approved additive runtime upgrade; frontend publication does
not install it. Installed Desktop/mobile verification, one native tip with one
chat announcement, publication reconciliation, and correction/read-back remain
physical acceptance gates. Never submit another payment to repair an announcement.

This runbook publishes the Product build to Bulletin/DotNS and connects it to
the existing Fly API and signaling services. The frontend publish command does
not deploy contracts or configure backend secrets. For the 0.1.48 coordinated
rollout, operators must first stage the same randomly generated 32–256-character
value as API `NATIVE_RECEIPT_SERVICE_TOKEN` and signaling
`SIGNAL_NATIVE_RECEIPT_SERVICE_TOKEN` in their respective Fly secret stores,
then deploy the API and signaling services to activate it. Verify matching
platform digests and deployed status on both apps before frontend publication;
staging alone does not activate the token. Keep its value out of frontend
variables, artifacts and logs. Follow the linked configuration runbook for this
required production-secret addition, even in environments where it has not yet
been staged.

## September 2026 Product DevNet Platform Refresh

The Product DevNet update published on 2026-09-08/2026-09-09 moved DotNS and
CDM `ContractRegistry` to
`0x05662b3dbd5dd9f2ff92d67630477e84b0b37c1f`, and required fresh chain
descriptors after runtime upgrades. A later tooling transition made
`polkadot-app-deploy@0.16.2` unsafe for Dotify publication: its `devnet` preset
writes to a registry/resolver generation that Product Desktop does not observe.
Dotify now pins `@parity/polkadot-app-deploy@0.20.0`, whose DevNet profile uses
registry `0xb052E5EfC5ADEff1f21d48DEfb5169Cb394A1a73` and content resolver
`0x7e75491ecfb04900EB05ee63CABA2B33900aABB5`. The deploy command verifies
that profile before building. A successful upload against any other generation
is not evidence that a Product host can resolve the candidate.

## Frontend Publish Does Not Deploy Contracts

Product DevNet is a preset over the Paseo system parachains - Asset Hub (1000),
People (1004), Bulletin (1010) - at EVM chain `420420417`. Dotify's contracts
live on that chain. Publishing the Product frontend is therefore separate from
deploying or upgrading contracts, and the addresses in `deployments.json` must
already point at the intended DevNet contracts.

When a change modifies contract code or ABI, deploy or upgrade the affected
contracts first, then regenerate the Product CDM manifest and metadata before
publishing the frontend. W05 changes `MusicRoyaltiesPallet` by adding
claimable-recipient settlement, so existing artist runtimes need a royalties
facet cut or a clean factory/runtime redeploy before native Classic payments are
treated as W05-ready. `npm run smoke:devnet` checks configured chain/bytecode
availability; it does not prove every runtime has the new selectors installed.

Prefer the in-place facet cut when the current artist runtime is owned by the
artist wallet. It keeps the runtime address, protected-audio key binding,
catalogue storage, paid-access state, and claimable balances intact:

```bash
cd contracts/evm
npm run runtime:export:testnet -- --runtime <RUNTIME> --recipient <ARTIST_OR_SPLIT_RECIPIENT> --out /tmp/dotify-runtime-snapshot.json
npm run runtime:deploy-royalties-facet:testnet
npm run runtime:deploy-royalties-facet:testnet -- --execute --confirm-chain-id 420420417 --confirm-code-hash <LOCAL_CODE_HASH> --out /tmp/dotify-royalties-facet.json
npm run runtime:royalties-upgrade:testnet -- --runtime <RUNTIME> --facet <NEW_ROYALTIES_FACET> --out /tmp/dotify-royalties-upgrade-plan.json
npm run runtime:royalties-upgrade:testnet -- --runtime <RUNTIME> --facet <NEW_ROYALTIES_FACET> --execute --confirm-plan <PLAN_DIGEST> --out /tmp/dotify-royalties-upgrade-final.json
```

The facet deploy and runtime upgrade commands are dry-run by default. A
code-hash mismatch means the target facet is still an older on-chain deployment
or an unrelated contract; deploy the current `MusicRoyaltiesPallet` facet first,
then pass the manifest's `facet` address to the upgrade command with `--facet`.
The deploy command never edits `deployments.json`, and the upgrade command
refuses execution without a fresh plan digest plus an evidence file. Clean
redeploy is a fallback:

If a command writes an evidence file and then fails before the manifest reaches
`signed-before-broadcast`, no transaction was signed or broadcast by that task.
Inspect the file, then retry with a new `--out` path or remove the stale
prepared manifest.

```bash
npm run runtime:migration-plan -- --snapshot <SNAPSHOT> --target-runtime <NEW_RUNTIME> --out <PLAN>
```

Use that command to render replay calldata, but do not treat it as a state
migration. It does not move paid-access grants or claimable balances, and
encrypted `dotify:enc:v2:` audio must be re-encrypted for the new runtime.

Confirm before every publish:

```bash
cd web
npm run smoke:devnet
```

It reads `web/.env.product-devnet` and `deployments.json` and checks, read-only,
that the configured Asset Hub reports chain `420420417`, is producing blocks
past the 2026-07 halt, still serves bytecode for the ArtistDirectory and
ArtistRuntimeFactory, and that the Bulletin RPC and IPFS gateway respond. It
sends no transaction and prints no credential.

Do not point the build at **Asset Hub Next (1500)** or **People Next (1502)**.
The Product documentation is explicit that those belong to a different network;
Dotify has no contracts there, and the catalog would load empty.

## Publishing CDM Metadata And Registering `@dotify/*`

Separate from the frontend publish below, and only needed when the contracts or
their ABIs change.

Dotify's default CDM registry is the current Product DevNet `ContractRegistry`
at `0x05662b3dbd5dd9f2ff92d67630477e84b0b37c1f`. Do not publish new
`@dotify/*` versions to the retired registry
`0x59b0245778917af55224e5f8fb55f7f8d452619f`; it remains readable but new
post-snapshot versions registered there do not appear in the refreshed Product
DevNet registry.

The registry stores `(name -> address)` and `(name -> metadata_uri)`. Without
the second, another product can resolve where Dotify's contracts are but not
what they expose, so `cdm install` fails and the registration is nominal.

**1. Generate the metadata blobs and their CIDs.**

```bash
cd web
npm run generate:cdm-metadata
```

Writes `web/src/generated/contracts/cdm-metadata/` - one JSON blob per package
plus `cids.json`. Output is deterministic: the same contracts produce the same
bytes and therefore the same CIDs, so the published blob can always be checked
against the repository. `published_at` is omitted for that reason; pass
`--published-at <iso-date>` if a publication date is wanted, accepting that it
changes the CID.

**2. Upload the blobs to Bulletin.**

This needs a live Bulletin storage authorization for the uploading account -
the same finite, expiring quota the frontend publish uses. Upload each JSON file
from that directory and confirm the returned CID matches `cids.json`. A mismatch
means the bytes changed in transit and must not be registered.

**3. Register the names.**

```bash
cd contracts/evm
npm run cdm:publish:testnet                       # dry run, prints the plan
npx hardhat cdm:publish --network polkadotTestnet --confirm
```

No key needs to be supplied. The task signs with the account hardhat already
holds for this network, sourced from the encrypted `PRIVATE_KEY` var
(`npx hardhat vars set PRIVATE_KEY`). Pass `--private-key` only to publish from
a different account than the deployer.

That account matters beyond paying fees: `publish_latest` records the caller as
the **permanent owner** of every name it creates, so whoever signs owns
`@dotify/*` from then on. The dry run prints the resolved publisher for exactly
that reason - check it before confirming.

The task reads `cids.json`, so the CID published on-chain is derived from the
generated bytes rather than pasted by hand. It is read-only without `--confirm`.

Registration is first-writer-owns and the registry exposes no release or
transfer entry point, so **a claimed name is permanent**. Confirm the namespace
before the first publish. The task refuses to register an address with no
bytecode, or a name owned by another account.

Verify afterwards from a consuming project:

```bash
cdm i -n devnet @dotify/artist-directory @dotify/artist-runtime-factory
```

Use `-n devnet`, never `-n paseo`: the `paseo` preset targets paseo-next
(para 1500), which holds none of Dotify's contracts.

## Prerequisites

- Node.js 22 and npm 10+
- a clean build from the intended commit
- access to the `dotify-test01.dot` deployment account
- Fly access for `dotify-api` and `dotify-signal`
- the current `@parity/polkadot-app-deploy` DevNet prerequisites (`0.20.0` is the pinned Dotify deploy CLI)

The CLI is reference/experimental tooling. Do not store a mnemonic in the
repository, shell history, `.env` files, Netlify, or Fly.

Before the first publish, the signing account also needs:

- DevNet native tokens on Asset Hub;
- an EVM account mapping (`dotns account map --env devnet`);
- a live Bulletin storage authorization for the same SS58 account;
- ownership of `dotify-test01.dot`, or eligibility to register it during deploy.

`dotify.dot` currently requires full personhood on Product DevNet. Until the
project has that proof level, use `dotify-test01.dot` and
`https://dotify-test01.dev-dot.li` for operator deployments.

Bulletin authorization is a finite quota and may expire. A deploy that starts
failing at the upload stage after previously working should recheck that quota.
See the official
[build and publish guide](https://docs.polkadotcommunity.foundation/guides/build-and-publish/)
for the current faucet, storage console, mapping, and DotNS registration steps.

## 1. Verify The Fly Origin Boundary

The tracked Fly configuration must contain:

```txt
API_ORIGINS=https://muzinga.netlify.app,https://dotify-test01.dev-dot.li,https://dotify-test01.app.dev-dot.li,https://dotify-test01.app.dot.li,https://dotify-test01.dot,polkadot://dotify-test01.dot,polkadot://app.dotify-test01.dot
SIGNAL_ORIGINS=https://muzinga.netlify.app,https://dotify-test01.dev-dot.li,https://dotify-test01.app.dev-dot.li,https://dotify-test01.app.dot.li,https://dotify-test01.dot,polkadot://dotify-test01.dot,polkadot://app.dotify-test01.dot
SIGNAL_ALLOW_MISSING_ORIGIN=true
```

These exact origins reach the Fly services: Netlify, the public DotNS gateway,
Product Host HTTPS execution origins, Product mobile host webviews using the
`.dot` pseudo-domain, and native hosts using the custom scheme. The public
browser URL is `https://dotify-test01.dev-dot.li`, desktop host iframe requests
can carry `Origin: https://dotify-test01.app.dev-dot.li`, Product host requests
have also been observed with `Origin: https://dotify-test01.app.dot.li`, and
Product mobile can carry `Origin: https://dotify-test01.dot` or
`Origin: polkadot://dotify-test01.dot`. Both lists must
carry every observed exact origin: without the host-specific origin, catalog
requests are blocked and Socket.IO polling returns `403`, even though the static
shell itself renders.

`polkadot:` is a non-special scheme, so its origin is opaque and a browser may
send `Origin: null` rather than the literal value. If a host request is still
refused after this change, read the actual `Origin` header from the Fly log
before widening either list. Never add a bare `null`: that admits every
sandboxed iframe and `file://` page on the web to the authenticated upload and
content-key routes. A regression test in `services/api/src/cors.test.ts` pins
that refusal.

Polkadot Desktop/native hosts may omit the `Origin` header entirely on the
Socket.IO handshake. `SIGNAL_ALLOW_MISSING_ORIGIN=true` allows that missing
header only for the signaling service. It still rejects the literal
`Origin: null` value, and it must not be mirrored to backend API CORS.

Deploy both services before publishing the frontend. `cd` into each service
first - this is not cosmetic:

```bash
cd services/api
flyctl deploy

cd ../../web
flyctl deploy -c fly.signal.toml
```

`-c` selects the config file only; it does not set the Docker build context,
which is always the shell's working directory. Running
`flyctl deploy -c services/api/fly.toml` from the repository root fails at
`COPY src ./src`, because the Dockerfile is written against `services/api` as
its context and there is no `src/` at the root. It also uploads a ~1.3 GB
context, since Docker reads `.dockerignore` from the context root and only the
service directories have one. Passing the directory positionally
(`flyctl deploy services/api`) works too, because that sets the context.

An earlier cached layer can hide the mistake: `COPY package*.json ./` and
`npm ci` may report `CACHED` from a previous correct build, so the failure
surfaces at the first genuinely uncached step rather than the first wrong one.

Keep backend secrets unchanged. `API_ORIGINS` supersedes singular
`API_ORIGIN`; the latter remains only as a compatibility fallback.

## 2. Verify Track Asset Gateways

The Product IPFS gateway stores the published app bundle, but current Dotify
track assets are public IPFS CIDs pinned through the API/Pinata path. Keep the
Pinata public gateway first in `web/.env.product-devnet` so freshly published
audio and cover CIDs resolve before generic public IPFS gateways catch up:

```txt
VITE_PINATA_GATEWAY=https://gateway.pinata.cloud
VITE_IPFS_READ_GATEWAYS=https://ipfs.io,https://dweb.link,https://devnet-ipfs.api.polkadotcommunity.foundation
```

Do not make `https://devnet-ipfs.api.polkadotcommunity.foundation`, `ipfs.io`,
or `dweb.link` the first track-asset read gateway unless it has been proven to
resolve the current catalog's cover/audio CIDs quickly. A hanging first gateway
can leave `<img>` requests pending without firing `error`, which makes covers
appear blank or disappear while the app waits.

Before publishing, spot-check one cover ref from the catalog. For a new
responsive ref, include its complete path and repeat the check with
`cover/160.webp`; legacy refs remain a bare CID:

```bash
curl -s -L -o /dev/null --max-time 12 \
  -w '%{http_code} %{content_type} %{size_download} %{time_total}\n' \
  https://gateway.pinata.cloud/ipfs/<cover-cid-or-cid/path>
```

## 3. Verify The Browser-Safe Build Profile

Review `web/.env.product-devnet`. It must contain only public endpoints and
identifiers. In particular:

```txt
VITE_DOTIFY_HOST_MODE=required
VITE_DOTIFY_PRODUCT_ID=dotify-test01.dot
VITE_PUBLIC_APP_URL=https://dotify-test01.dev-dot.li
VITE_DOTIFY_API_URL=https://dotify-api.fly.dev
VITE_SIGNAL_URL=https://dotify-signal.fly.dev
VITE_PINATA_JWT=
VITE_CONTENT_SECRET=
```

`VITE_PUBLIC_APP_URL` is the URL copied for room invitations. Do not replace it
with an internal host URL or a raw CID gateway.

The Product build embeds a non-secret bootstrap catalog snapshot for
`dotify-test01.dot`. It is only an initial-read fallback for hosts where the
catalog API request hangs or the browser storage cache is empty. The Fly catalog
API remains the source of truth and refreshes the UI as soon as it responds.

`npm run build:product-devnet` refreshes that bootstrap snapshot before Vite
builds. The generator reads `VITE_DOTIFY_API_URL` from `.env.product-devnet`
unless the shell-only `CATALOG_API_URL` override is set, calls
`/api/catalog?limit=100&includeInactive=true`, validates the response, and
rewrites `web/src/services/productDevnetCatalogBootstrap.ts`. If the API is
temporarily unavailable, the default command keeps the existing snapshot so
offline builds can still complete. Use the strict command for release evidence:

```bash
cd web
npm run generate:product-catalog-bootstrap:strict
git -C .. diff -- web/src/services/productDevnetCatalogBootstrap.ts
```

After reviewing and committing that generated file, use
`npm run build:product-devnet:frozen` for the exact release candidate. This
command performs no catalog request and builds only from the committed snapshot.
Both signer-free CI and the local publish command use this frozen path, so the
validated catalogue cannot change between review and publication.

When the deployed contract addresses or indexed releases change, update the API
configuration first, wait until `https://dotify-api.fly.dev/api/catalog` returns
the new catalog, run the strict generator, commit the generated snapshot change,
then publish the Product build.

## 4. Build Locally

```bash
cd web
npm ci
npm run test:unit
npm run smoke:devnet
npm run smoke:product-journey -- --md-out /tmp/dotify-product-journey.md --json-out /tmp/dotify-product-journey.json
npm run smoke:pilot-release -- --md-out /tmp/dotify-pilot-release-readiness.md --json-out /tmp/dotify-pilot-release-readiness.json
npm run smoke:product-cash-settlement -- --md-out /tmp/dotify-product-cash-settlement.md --json-out /tmp/dotify-product-cash-settlement.json
npm run build:product-devnet:frozen
```

Expected output is `web/dist-product`. The production guard must fail if a
browser upload token or content secret is present.

`smoke:product-journey` is read-only. Without exported live host evidence it
must report all static Product DevNet gates as passed, then mark the Product
CDM unlock as `blocked` and the room journey as `not-run`. Treat a static
`fail` as a release blocker before publishing.

`smoke:pilot-release` wraps the Product journey gates into the W13 release
package. It additionally verifies W01-W12 local evidence, issue/backlog mapping,
the reversible pilot plan, contract inventory, and optional aggregate pilot
metrics. Optional pilot evidence must use schema v2 and bind the decision to
the candidate git SHA, Product appVersion, `product-cdm`/`devnet` profile,
published executable CID, capture time, outcome metrics, privacy flags,
rollback, and join-count invariants. Pass the candidate's published CDM CID with
`--pilot-release-cid`; Product payment/key and room evidence must bind to that
same CID. The command does not sign,
deploy, contact participants, or treat missing live evidence as a pass.

`smoke:product-cash-settlement` is also read-only. The expected result for the
current Product SDK snapshot is `cash-settlement-unavailable`: local fail-closed
gates pass, and the live CASH path remains blocked on a Product-confirmed
CASH-to-runtime entitlement mechanism. A `fail` means the local boundary or an
operator-supplied evidence file is unsafe and must block the release.

Product releases 0.1.46 through 0.1.57 explicitly use `product-cdm` on `devnet` so
Product account holders retain native tips and access payments. The Product
build refuses an EVM-only profile; ordinary web still uses viem. Product SDK
descriptors increase the bundle and Bulletin storage demand. The 0.1.45 viem
publication regressed native tips by requesting an EVM wallet; it is historical
evidence of that limitation. The current rollback artifact is 0.1.56, retaining
the native Product profile. Validate native
approval, exact account mapping and finalized receipt recovery on the installed
Hosts after publication.

## 5. Authenticate The Deploy Tool

The repository pins the CLI version in the npm deploy command but does not add
the experimental deploy tool to the application dependency tree.

Before accepting a signer, run the signer-free module/artifact checks with the
**same Node executable and dependency graph** used for signing. Check available
space for durable intent journals. A loader failure must be resolved before key
handoff; a successful check under another local Node is insufficient. Preserve
failed-attempt evidence and reconcile any signed intent before retrying.

Before loading any signer, verify the package's embedded DevNet profile:

```bash
npm run verify:product-deploy-environment
```

The command is read-only. It must report CLI `0.20.0` and the registry and
content-resolver addresses named at the top of this runbook. It fails closed
when npm serves another version, the `devnet` preset is absent, or any
Product-facing DotNS address has drifted.

`npm run deploy:product-devnet` signs DotNS updates with the owner mnemonic from
`MNEMONIC`, while Bulletin bytes are stored through an authorized deploy pool
account. This separation is intentional for
`@parity/polkadot-app-deploy@0.20.0`: the raw `pad` CLI treats a supplied
mnemonic as the Bulletin storage signer too, so an otherwise valid DotNS owner
can fail with `authorization expired` if that owner account is not also
authorized for TransactionStorage. Dotify's wrapper keeps the owner mnemonic
local for DotNS and injects the testnet storage pool signer for Bulletin
uploads. Override the pool only with `BULLETIN_POOL_MNEMONIC` or
`BULLETIN_POOL_ACCOUNT_INDEX` after checking it with `pad-bootstrap --env
devnet`.

The printed `Bulletin storage signer` address is pool account `//deploy/0`
derived from the deploy tool's public DevNet phrase by default. It is
expected to differ from the DotNS owner address derived from `MNEMONIC`.
The DotNS preflight identifies the owner before any upload; compare that owner
with the intended account. The Bulletin chain's `Renew` tab extends stored
data retention, not account authorization.

Do not rely on `pad login` for this path: `pad login` and `pad whoami` describe
the mobile Product session only, not the local owner signer.

```bash
read -rs MNEMONIC
export MNEMONIC
```

Paste the DotNS owner mnemonic, then press Enter. Prefer a password manager or
another non-history shell injection in normal operation; do not commit it or
store it in `.env`, GitHub Actions, Netlify, or Fly. The deploy command lets
`polkadot-app-deploy` read `MNEMONIC` from the local child-process environment;
it does not expand the phrase into the command arguments, where local process
inspection could expose it. Run `unset MNEMONIC` immediately after the publish.
If the owner account uses a derivation path, add that path to the deploy script
or run the equivalent `pad` command with `--derivation-path`.

The preflight output must show the H160 owner of `dotify-test01.dot`. If it
shows a different H160, stop before publishing and check the mnemonic or
derivation path.

GitHub Actions never receives DotNS signing authority. The manual **Validate
Product candidate** workflow accepts only an exact full commit SHA and a
`validation` or `release` profile. It checks out and builds that immutable
candidate with no mnemonic, signer, upload, or network write. The validation
profile enables the Product CDM adapter, artist gifts, and the operator-only
readiness panel. The release profile uses the tracked `product-cdm`/`devnet`
settings; new releases must preserve that native payment path.

```bash
gh workflow run deploy-frontend.yml \
  --ref <candidate-branch> \
  -f profile=validation \
  -f expected-sha=<full-candidate-sha>
```

The workflow checks out the supplied SHA directly, requires a clean tree, runs
the Product static gates, builds the chosen profile from the committed catalogue
snapshot, refuses generated source drift, and records that it held no signing
authority. Its evidence summary reads the executable `appVersion` directly from
`polkadot-app-deploy.config.ts` and fails if that identity is absent or invalid,
so a version bump cannot leave the validation record on an older hard-coded
value. Publication is a distinct local operator step from the same checked-out
SHA and uses that same frozen build command. Review the local deploy output for
the finalized CID before using the build as W13 evidence.

## 6. Publish

```bash
npm run deploy:product-devnet
```

The command:

1. refuses to continue when `MNEMONIC` is empty;
2. verifies the pinned deploy CLI's Product-facing DotNS profile;
3. builds from the committed Product catalog snapshot without querying the
   mutable Fly catalog API;
4. rebuilds `dist-product`;
5. validates `polkadot-app-deploy.config.ts`;
6. creates content-addressed chunks with the JavaScript merkle implementation;
7. uploads changed content to Product DevNet Bulletin;
8. updates `dotify-test01.dot` directly with the `$MNEMONIC` owner signer;
9. writes the Product manifest and executable records.

After recording the finalized CID, remove the local process credential:

```bash
unset MNEMONIC
```

Bump the Product executable `appVersion` in
`web/polkadot-app-deploy.config.ts` whenever the Product bundle changes runtime
behavior, host SDK integration, permissions, metadata, or cache-sensitive
assets. A successful `pad` publish writes a new CID, but the mobile host can
also use executable metadata while refreshing an already-opened app.

The historical Product executable candidate `[0, 1, 34]` invalidated host
caches for the verified room-tip affordance while retaining `[0, 1, 33]`
artist earnings and native-contribution behavior. Verify the embedded SHA and
this appVersion after reopening Product; a new CID carrying the previous
appVersion is not sufficient evidence that a cache-sensitive UI change loaded.

Version `[0, 1, 32]` is the separately authorized W27 correction candidate
that keeps Celerity observers alive after an uncertain publish and queues later
mirrors within their private TTL. That validation build used
`VITE_DOTIFY_ROOM_REALTIME=dual` and `VITE_DOTIFY_DEBUG_PANEL=true` with the
default viem runtime, disabled beacons and existing payment policy. Its paired
capture procedure remains documented in
[the Celerity room realtime guide](../how-to/capture-celerity-room-realtime.md).
The tracked realtime flag remains off and no live acceptance is implied.
Version `[0, 1, 31]` is the earlier operator-panel candidate whose publish
timeout stopped the observer. Version `[0, 1, 30]` is the console-only W27
candidate and does not contain the operator panel.

Version `[0, 1, 29]` gates
local host output on pause, preserves paused Next/Previous, retires obsolete
audio sources, and restores desktop room colors on mobile. Publish the new
frontend and reopen the mobile app; this fix needs no CDM/contract redeploy.
The physical-device sequence is in
[deployment configuration](deployment-configuration.md#playback-synchronization-verification).
It retains `[0, 1, 28]`, which protects
TURN credentials with short-lived room-membership proof and restores an
independent IPFS source for bounded full-file audio recovery. Its version bump
also gives Product hosts an explicit cache-refresh signal for the changed room
and playback paths. It retains the `[0, 1, 27]` single-dialog Classic support
handoff and the `[0, 1, 26]` candidate-bound first-sound evidence with
independent budgets for every exact device/OS/browser/network/host profile,
clean-worktree and checked-out-commit candidate enforcement, fresh warm-resume
attempts, and terminal autoplay failures, the `[0, 1, 25]` candidate-bound
Product room smoke capture, and the
`[0, 1, 24]` move of DAV2 chunk decryption off the rendering thread through a
bounded Web Worker.
Product hosts that cannot start the worker within 1.5 seconds retain the same
fail-closed Web Crypto path. It also keeps the `[0, 1, 23]` shared-link arrival
behavior free of chain setup: Product CDM readers connect only when an
authoritative runtime read is requested, and the known DevNet PAS label no
longer opens a direct EVM RPC request during initial render. Direct Product CDM
reads and writes still fail closed when the Host protocol is unavailable; there
is no viem fallback for access decisions. It retains the `[0, 1, 22]` native
extrinsic proof links and the `[0, 1, 21]` correction that converts 18-decimal
Solidity payment values into the connected chain's native `Revive.call` Balance
precision. It also binds Product payment and room evidence to the exact
deployed CID so stale artifacts cannot satisfy pilot gates. It keeps blocked
guest audio recovery visible in Product-hosted rooms, exposes W05 runtime claim
writes through the shared runtime writer port, uses the refreshed September 2026
Product SDK/tooling and re-pinned Bulletin descriptor, and removes
passkey-only wallet routes from public account flows. It also hardens viem
release registration against Product DevNet wallet hashes that remain pending
or disappear before inclusion, understands W07 `dotify:enc:v2:key-vN`
protected-audio refs, surfaces a retryable dropped-tx diagnostic instead of
a generic receipt timeout, and adds the optional W14 room galaxy renderer behind
the existing 2D/list room discovery fallback. Product host containers use Engine.IO Fetch polling
without a WebSocket upgrade, so room signaling stays on the remote-network
primitive proven to remain available in Product Mobile. Standalone browsers
retain Fetch-first with an optional WebSocket upgrade. Do not remove the direct
`engine.io-client` pin or restore XHR polling without a successful room-open
stability test in both Product Mobile and the standalone
browser.

The W14 room galaxy lazy-loads `three` in the normal Vite build, so the
standalone web bundle keeps the graphics code in a separate on-demand chunk.
The Product build is multi-file and also preserves that chunking; the Bulletin
single-file build inlines it by design. W14 keeps the 2D room sky as the
default and exposes 3D as an opt-in desktop renderer until supported-device
performance evidence justifies promoting it. If Bulletin quota or first-load
size is the priority for a release, keep that default and do not promote 3D for
that profile.

Room continuity introduced in `[0, 1, 6]` also depends on the matching
signaling server.
Deploy `web/fly.signal.toml` before publishing the Product executable. A
transient host transport loss keeps the room private but resumable for the
configured `SIGNAL_HOST_TIMEOUT_MS`; the in-memory host token resumes the same
room without another wallet or name prompt. No new Fly secret or environment
variable is required.

Product Mobile permission preflight is strict when the host explicitly rejects
`Remote` or `WebRtc`. Executable `[0, 1, 6]` and later requests `WebRtc` first so the
current mobile bridge's domain-encoding failure on `Remote` cannot prevent the
media permission from being requested. It treats the known internal permission
bridge exception (`... is not a function ... undefined`) as unsupported for the
individual permission, checks the other permission, then proceeds to Fetch
polling only when there was no explicit denial. Executable `[0, 1, 9]` requests
remote access for both `dotify-signal.fly.dev` and `dotify-api.fly.dev`,
because the Product host fetches API TURN grants before WebRTC peer creation.
Fly CORS and Socket.IO remain the signaling network boundary.

Executable `[0, 1, 6]` and later retries host-side audio capture when a listener arrives
before Product Mobile has produced a local WebRTC audio track. The host should
therefore create a fresh offer after the capture becomes available instead of
leaving guests on `Connecting...`. The listener now retains ICE candidates that
arrive before the offer over Product Fetch polling, retries negotiation once,
and reports whether the host sent no offer, exposed no WebRTC route, or needs a
TURN relay.
Executable `[0, 1, 8]` also creates a near-silent placeholder WebRTC audio
track when a playable source exists but browser capture is not ready yet. That
lets listener retry requests force a visible WebRTC offer; the sender is
replaced with the real host media track as soon as capture succeeds.
Executable `[0, 1, 9]` also carries the resolved playable audio source from
catalog selection into room creation, avoiding the race where the room opens
before the session provider has received the new `audioSource` prop.
Executable `[0, 1, 10]` strips optional TURN credential metadata that older
WKWebViews can reject, catches every listener answer phase (including peer
construction), and introduced `webrtc:diagnostic` events through signaling.
Older clients can include arbitrary exception text. The proposed
[diagnostic changes](../reference/socket-events.md#bounded-room-diagnostics)
limit the fields on both sides. Check the actual server and device versions
before handling reports.
Executable `[0, 1, 11]` and later recognize the current iOS Product sandbox,
which explicitly removes `window.RTCPeerConnection` from Product scripts. Dotify
prevents opening an in-container host room that cannot stream and offers
listeners a **Continue in browser** action through the SDK `navigateTo` bridge.
The current room code is preserved in the external HTTPS URL. This is an
interim product fallback, not an in-app WebRTC implementation; native in-app
audio requires the Product Mobile host to expose a permission-gated peer
connection capability.

When Fly diagnostics report `listener:create-peer-failed` with
`peerConnectionAvailable=false` and `protocol=polkadot:`, coturn will correctly
show no allocation because ICE never started. Investigate TURN only for later
ICE/connection failures where peer construction succeeded.

The checked-in Product profile does not configure browser-visible TURN values.
Direct STUN is useful for development but cannot reliably cross every mobile,
carrier, VPN, or symmetric-NAT boundary. Before treating cross-network mobile
rooms as production-ready, configure the API-side TURN grant path:
`TURN_URLS` plus `TURN_REST_SECRET` on `dotify-api`, then redeploy the API and
confirm `https://dotify-api.fly.dev/api/turn/grant` returns `iceServers`.
Product will fetch those short-lived credentials through `VITE_DOTIFY_API_URL`.
Executable `[0, 1, 7]` is the first Product version that attempts this API
grant before opening WebRTC peers.
Only use `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` for
rotated DevNet/static fallback credentials; they are public inside the Product
bundle and require a Product republish when changed.

Publisher listing is deliberately not part of the default deploy. It requires
the current Product proof-of-personhood level and signer support. After the app
URL is verified, follow the current official **List it in Browse** guide and
record that result separately. A listing failure must not obscure a successful
static deployment.

Record the commit, CLI version, resulting CID, DotNS transaction references,
and final public URL in the release evidence.

## 7. Validate

Check service CORS from the standalone and observed Product origins:

```bash
curl -s -D - -o /dev/null \
  -H 'Origin: https://dotify-test01.dev-dot.li' \
  https://dotify-api.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: https://dotify-test01.app.dev-dot.li' \
  https://dotify-api.fly.dev/api/catalog?limit=1

curl -s -D - -o /dev/null \
  -H 'Origin: https://dotify-test01.app.dot.li' \
  https://dotify-api.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: https://dotify-test01.dot' \
  https://dotify-api.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: polkadot://dotify-test01.dot' \
  https://dotify-api.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: https://muzinga.netlify.app' \
  https://dotify-api.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: https://dotify-test01.app.dev-dot.li' \
  https://dotify-signal.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: https://dotify-test01.app.dot.li' \
  https://dotify-signal.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: https://dotify-test01.dot' \
  https://dotify-signal.fly.dev/health

curl -s -D - -o /dev/null \
  -H 'Origin: polkadot://dotify-test01.dot' \
  https://dotify-signal.fly.dev/health
```

Each Product Host probe must include
the matching `access-control-allow-origin` header. A `200` without that header
is still a browser failure. Also confirm an unrelated origin receives no
allow-origin header; never widen either service to `*`.

If `/health` still reports an old allowlist after redeploying, check Fly secret
overrides. `API_ORIGINS` and `SIGNAL_ORIGINS` are public config tracked in the
respective `fly.toml` files, not secrets:

```bash
cd services/api
flyctl secrets list
flyctl secrets unset API_ORIGINS

cd ../../web
flyctl secrets list -c fly.signal.toml
flyctl secrets unset SIGNAL_ORIGINS -c fly.signal.toml
```

Then verify in the Product host:

1. `https://dotify-test01.dev-dot.li` opens and shows catalog tracks.
2. Free playback starts without connecting an account.
3. **Use Polkadot app** connects an app-scoped Product account only after the
   button is selected.
4. Opening or joining a room in the Polkadot mobile host prompts for and/or
   receives the host `Remote` permission for `dotify-signal.fly.dev` and
   `dotify-api.fly.dev`, plus the `WebRtc` permission when the host SDK can
   run that preflight. If the mobile
   host shows `Room service unavailable` while Fly receives no `/health` or
   `/socket.io` request, treat a stale executable older than `[0, 1, 6]` or
   host-side remote networking as the first suspects. A current Product host
   build keeps Socket.IO on Fetch polling without a WebSocket upgrade and
   continues past the known mobile SDK preflight exception.
5. A protected track requests its key through the Product identity using
   `product-sr25519-v1`. Record which happened:
   - accepted, and playback starts: capture the request/response pair as the
     Product signing evidence this build needs;
   - denied with `PRODUCT_SIGNATURE_REJECTED`: the key and requester bound
     correctly but the host signing envelope is not one this API accepts.
     Capture the Fly log line and the raw host signature length before
     changing anything;
   - denied with any other code: treat as a normal fail-closed denial.

   In every rejected case, playback must stop and offer an EVM wallet fallback.
   No path may release a key without a verified signature.

6. The tracked Product profile uses the `product-cdm` writer on `devnet`.
   A debug build is useful for a future pilot candidate, but it creates a
   different executable CID. Evidence from it cannot validate the published
   0.1.52 CID; keep those live gates blocked until observations are captured
   from the exact release artifact. To prepare a new candidate with the debug
   panel, publish from a clean committed worktree and record its own CID:

```bash
VITE_DOTIFY_DEBUG_PANEL=true \
npm run deploy:product-devnet
```

   Run this from a clean committed worktree. A debug/evidence build stops before
   bundling when tracked or untracked changes are present, because a dirty
   bundle cannot truthfully use the commit SHA as its candidate identity.

   The variables propagate through the deploy script's Product rebuild. For a
   local build without publishing, run from that same clean commit:
   `VITE_DOTIFY_DEBUG_PANEL=true npm run build:product-devnet:support`.
   The `product-cdm` adapter still calls the EVM-compatible artist runtime, but
   it signs through the Product host's sr25519 account. It must not ask for a
   separate browser EVM wallet. Fund the Product/SS58 account shown as **Fund
   this account** with Product DevNet PAS; the derived H160 is the runtime
   identity used for access read-back, not a second account to refill.

   If the Product dry-run returns `Revive.TransferFailed`, first read the native
   balance of the displayed SS58 account on Polkadot Hub TestNet. A zero or
   insufficient balance means no transaction was submitted: fund that SS58
   account, wait until the chain read reflects the deposit, and only then retry
   **Support and open**. Do not send PAS separately to the derived H160. Dotify
   should render **Add PAS to continue** with the funding account and suppress
   the raw dry-run payload. An unknown post-submission failure is different and
   must retain its payment reference rather than offering another payment.

   Before collecting evidence, run
   `npm run verify:product-deploy-environment`, then verify that the Product
   host is actually rendering the expected candidate. If the candidate's
   `Production readiness` panel is absent or labels match an older build, stop.
   Compare the finalized CID and loaded bundle with the deployment output before
   blaming local cache. A host that resolves another CID or bundle is a DotNS
   environment mismatch and must not be repaired by repeated cache deletion.

   Only after the deploy profile, resolved CID, and candidate identity agree may
   stale local storage be considered. In Product Desktop, close Dotify, clear
   only the Dotify app cache from its app settings, reopen the DotNS app, accept
   the required domain/WebRTC permissions, and verify the expected UI and
   `appVersion` before continuing. Clearing the cache is a local destructive
   operation and requires the operator's explicit confirmation; it does not
   authorize a payment or a publish.

   Before the payment attempt, open `You` -> `Production readiness` ->
   `Product CDM host smoke`, paste the executable CID printed by that exact
   deployment and select **Start capture**. Check the Product surface and
   software version returned by the Host. Only a Desktop or Web gateway
   with a numeric version can qualify for this journey. Keep exploratory
   results separate if Host information is missing. **Check Host again**
   can refresh the binding. Never supply an assumed version to fill a gap.

   Keep this QA tab private. It retains up to 40 events linking accounts
   and tracks. Editing the CID, reloading or leaving the page pauses capture.
   A matching build, app version, CID, surface and Host version can restore
   the draft. Changing deployments or Host versions starts a new record.
   Do not rely on a withdrawn, delayed or superseded request to qualify it.

   First reuse an existing paid Classic entitlement: open that track with the
   connected Product account after binding the deployment. This captures a
   read-only `access-readback` event (`hasPaid`, `canAccess`, chain, listener,
   runtime and content hash), followed by the normal backend key request.
   The browser and CLI require that the key follows the read and matches its
   account, network, runtime and track. An RPC failure records unknown access;
   changing account, track or capture while reading discards the stale result.
   The collector makes no extra reads without a bound capture for this build.

   This proves current entitlement/key delivery only. It does not fabricate a
   transaction hash, paid amount or host approval. The host-approval,
   native-value and payment-readback gates remain blocked in the CLI when
   only this read-only evidence is available. Do not pay again merely to make
   those gates green. Reset the capture when finished; keep the diagnostic
   export private because it links an account to a release, and never merge
   it into aggregate participant evidence.

   A separately authorized new-payment test still needs a funded Product
   account without access to the target Classic track. Do not use this as the
   sole `dotify-test01.dot` release gate until it has passed end to end. Verify:
   - the connected Dotify Product account and the host-selected signer expose
     the same public key;
   - deriving `pallet-revive` H160 from that public key gives the same H160
     address shown by Dotify and used in key/session requests;
   - clicking **Support and open** triggers an explicit host transaction
     approval, not a silent write;
   - the submitted `musicRoyPayAccess(contentHash)` preserves the exact
     18-decimal `pricePlanck` contract value while `Revive.call.value` uses the
     equivalent chain-native Balance (`42_000_000_000` units for `4.2 PAS` on
     a 10-decimal Paseo chain);
   - after inclusion, `musicAccHasPaid(contentHash, listenerH160)` and
     `musicAccCanAccess(contentHash, listenerH160)` both read `true`. Dotify
     polls this read-back with a bound before showing **Work opened** in a
     `product-cdm` build and emits a `dotify:product-cdm-payment-smoke`
     browser event with `txHash`, `runtimeAddress`, `contentHash`,
     `listenerAddress`, `amountPlanck`, `hasPaid`, `canAccess`, `attempts`,
     and `ok`;
   - the backend then releases the full key through the same Product identity.

   After the unlock attempt, return to the candidate-bound `Product CDM host
   smoke` panel. Mark **I saw the Host request approval for the latest
   payment** only after observing that specific prompt. Withdrawing that
   observation or starting another payment invalidates the earlier mark.

   If confirmation arrives late, check the saved transaction again without
   sending money. The original observation stays in the record. A successful
   read for the same transaction, account, chain, runtime and work can complete
   it within this capture. Confirm the latest full key request succeeded
   after that read. A saved receipt from another capture can only demonstrate
   current access. An operator must still attest to any approval prompt.

   Copy or download the smoke JSON. Its
   `capturedAt` is the start of that bound evidence session, not the later
   export time. The JSON is stored only in browser session storage and
   deliberately excludes
   content keys, signatures, nonces, and session tokens. It includes
   browser-safe candidate identity (`gitSha`, Product app version, deployed CID,
   public app URL, and CDM registry) so the local harness can reject missing,
   stale, or cross-deployment exports from an old
   Product DevNet reset or a different build. Keep it with restricted review
   material. Use **Stop and clear this tab’s capture** when done. If storage
   is unavailable, close the QA tab and check site data before reusing the device.
   Keep exported files out of public issues and aggregate pilot records.

   Feed the exported smoke JSON back into the local journey harness:

```bash
npm run smoke:product-journey -- \
  --smoke-json /path/to/product-cdm-host-smoke.json \
  --md-out /tmp/dotify-product-journey.md \
  --json-out /tmp/dotify-product-journey.json
```

   If any mapping check fails, the expected behavior is a fail-closed
   **Payment signer unavailable** error before submission. If native value,
   host approval UX, or post-payment access evidence is missing, the
   `product-cdm` build must report **Payment included, access not verified**
   with the transaction hash instead of marking the track open.
   The published 0.1.52 profile remains `product-cdm`/`devnet`; keep its
   acceptance blocked until this native payment and read-back are observed.

   Product CASH is a separate future rail, not a replacement for this native
   runtime smoke. A Host `PaymentManager` status of `Completed` is not enough
   to unlock a Dotify track because it does not by itself update or prove
   `musicAccHasPaid` on the Asset Hub runtime. If Product ships an
   authoritative CASH settlement or attestation path, capture it with the W16
   evidence schema and run:

```bash
npm run smoke:product-cash-settlement -- \
  --evidence /path/to/product-cash-evidence.json \
  --md-out /tmp/dotify-product-cash-settlement.md \
  --json-out /tmp/dotify-product-cash-settlement.json
```

   Until that command passes with an explicitly supported authority, the UI and
   backend must continue to leave Product CASH unavailable.

7. Before creating a Room, open `You > Production readiness > Product room smoke`.
   Enter the same executable CID as the payment check and choose **Use this
   deployment**. Create a new Room, choose **Use current hosted room** and
   select the actual Host surface. Enter its matching version as two to four
   numeric components, for example `0.1.0`. Share the canonical
   `https://dotify-test01.dev-dot.li/#/rooms/<code>` link with one consenting guest.
   Confirm that you shared it. Use the exact six-character code issued by
   signaling. Keep the link private.
8. A wallet-free browser joins that link from outside the Product host.
   The public room lookup must start before any Product WebRTC/Remote
   permission prompt. Opening a share link must be enough to show the
   live host, track and presence. Dotify checks permissions when a person
   chooses to host or enter a room. In the
   [candidate without pre-join audio](deployment-configuration.md#room-preview-candidate),
   browsing Music and Rooms must leave host presence unchanged. Check that
   no speaker control, live audio permission request or connection to the host
   appears before joining. If the signaling service cannot be reached, the
   threshold sheet shows a retryable connection state.
   Do not record that transport failure as an expired room.
9. The outside listener reaches `In sync` and hears the host stream; staying on
   `Connecting...` means host capture or WebRTC negotiation is still failing,
   not room creation.
   Return to the Room panel. Enter the guest’s public HTTPS origin without
   a path, invitation or credentials. With their consent, check on their
   device that no account is connected, they hear the music and the player
   shows **In sync**. Record all three while this single guest is connected.
   The app derives Room creation, stream readiness, the live link and the
   connected peer. A media counter cannot tell you what the guest heard.

   Download the report while the panel stays visible. Recheck the guest
   after leaving the panel, hiding the page, changing the observation or
   reconnecting. Those confirmations live in memory only. Clear the private
   draft and run the journey harness with the two live exports.

```bash
npm run smoke:product-journey -- \
  --smoke-json /path/to/product-cdm-host-smoke.json \
  --room-json /path/to/product-room-evidence.json \
  --md-out /tmp/dotify-product-journey.md \
  --json-out /tmp/dotify-product-journey.json
```

   The room JSON schema is intentionally small:

```json
{
  "schemaVersion": 2,
  "capturedAt": "2026-09-18T12:00:00.000Z",
  "candidate": {
    "gitSha": "<40-character-git-sha>",
    "productAppVersion": "[0, 1, 28]",
    "deployedCid": "<same-product-executable-cid-as-payment-smoke>"
  },
  "hostSurface": "product-desktop",
  "hostOrigin": "polkadot://dotify-test01.dot",
  "hostVersion": "0.1.0",
  "guestOrigin": "https://muzinga.netlify.app",
  "canonicalRoomUrl": "https://dotify-test01.dev-dot.li/#/rooms/BAND42",
  "hostSharedCanonicalUrl": true,
  "guestAccountConnected": false,
  "guestJoined": true,
  "guestHeardAudio": true,
  "guestInSync": true,
  "hostRoomCreated": true,
  "hostStreamReady": true,
  "hostPeerConnected": true,
  "hostListenerCount": 1
}
```

   The harness rejects the room file when its timestamp, candidate identity,
   actual host transport facts, explicit guest observations, or secret hygiene
   fail validation, and when its CID differs from the Product payment smoke. Use
   `hostSurface: "product-web-gateway"` only for a separate smoke captured
   from the Product Web gateway. A Product Desktop room smoke must not be reused
   as Product Web evidence. Keep one complete pair per run. Mixing a
   Desktop payment with a gateway Room, or changing version between the
   two, leaves Product entry blocked even when each file passes separately.

   For the release being evaluated, use the published `product-cdm` executable CID
   for the release and capture host evidence from that same artifact. A debug
   build with a different CID cannot validate the published release. Run the
   aggregate readiness gate with one release identity:

```bash
npm run smoke:pilot-release -- \
  --product-smoke-json /path/to/product-cdm-host-smoke.json \
  --room-json /path/to/product-cdm-room-evidence.json \
  --pilot-release-cid <published-product-cdm-cid> \
  --pilot-json /path/to/aggregate-pilot-evidence.json
```

   The command rejects pilot evidence when `--pilot-release-cid` is absent,
   malformed, or different from `pilot-json.candidate.deployedCid`, and rejects
   Product payment/key or room evidence from another CID. Capture real Host and
   participant observations against the exact published bundle.

10. A Netlify-origin host and Product-origin guest also connect.
11. Briefly interrupting the mobile network preserves and resumes the same room
    within 120 seconds; it must disappear from public discovery while the host
    is offline and return with the same code after reconnecting.
12. Explicitly leaving ends the room immediately. Force-closing the host leaves
    the room private until the 120-second resume window expires.

Inspect the browser console and Fly logs for CORS, catalog, Socket.IO, and
WebRTC failures.

## Room Beacons (Dormant By Default)

The Statement Store beacon capability ships but is **not enabled** by the
standard publication. `web/.env.product-devnet` sets
`VITE_DOTIFY_ROOM_BEACONS=off`, and `npm run deploy:product-devnet` rebuilds in
that mode, so a normal publish announces no rooms.

That is deliberate. The Product discovery reader is implemented, but the
publish/subscribe round trip still has no live host evidence. Publishing room
records to a public chain before that check would create exposure without a
proven product benefit. Treat this section as the procedure for collecting the
evidence, not as part of a routine release.

### Prerequisites

- `VITE_DOTIFY_HOST_MODE` must be `auto` or `required`. The statement store
  client runs only inside the Product host container, and the production guard
  refuses `VITE_DOTIFY_ROOM_BEACONS=on` without it.
- No Individuality allowance is needed for the host account: host mode signs
  through the product's allowance account on the RFC-10 sponsored path.
- Expect about 24 KB of extra publication weight against the Bulletin quota.

### Publish an announcing build

```bash
cd web
npm run deploy:product-devnet:beacons
```

### Collect live evidence

Inside the Product host, with the announcing build open:

1. Create a room. Watch the browser console. A refused publish logs
   `[dotify] room beacon not published (<reason>): <detail>`; nothing is logged
   on success.
2. Record which happened:
   - **published** - capture the room code and the fact that no warning
     appeared. This is the first evidence the publish path works end to end;
   - **`rejected`** - the statement store refused the write. Most often the
     account-wide quota, which the client cannot observe. Capture the detail
     line before changing anything;
   - **`transport`** - the client could not reach the store at all;
   - **`quota-local`** - this instance's own beacons already fill the
     1024-byte account budget.
3. Confirm hosting is unaffected in every case: the room must still be
   joinable from its share link by a wallet-free browser. A beacon failure that
   degrades hosting is a defect, not a limitation.
4. With a second Product client, open Dotify's room discovery screen. Confirm
   the announced room appears there, that a duplicate Socket.IO record retains
   its richer capacity/playback state, and that a beacon-only room does not hide
   a warning when the live room connection is unavailable.
5. Stop the host and confirm the room disappears within roughly the statement
   TTL plus one sweep. Join the live room from its ordinary share link with a
   wallet-free browser to prove the discovery path did not replace room entry.

Record the outcome in the release evidence. Until step 2 shows a published
beacon, treat the capability as unproven regardless of unit coverage.

### Rollback

Republish without the flag:

```bash
cd web
npm run deploy:product-devnet
```

Beacons already published expire on their own within the statement TTL. There
is no revocation step and none is needed - a beacon carries no key, no
identity, and no durable claim.

## Rollback

The Product deployment is static. To roll back:

1. switch to the last known-good commit;
2. run `npm ci`;
3. run the full build and smoke checks;
4. republish with `npm run deploy:product-devnet`;
5. confirm DotNS resolves to the restored content;
6. record the replacement CID and incident reason.

Do not roll back Fly origin allowlists while either public frontend remains
active.

## Diagnose a Studio signing rejection

If the Host reports `SSO statement submit failed` with `noAllowance` during
`signRaw`, the Statement Store rejected the Host's sign-in request. On Desktop
or Web, check the connection to the [paired Polkadot app](https://developers.polkadot.com/apps/get-started/)
and retry the same draft. If the error persists, record the Host platform,
version and network for the Products Devnet operator to check the signing
transport. The screenshot alone does not identify the failing relay account.

Studio requests a signed session before it asks the API to authorize uploads.
The storage refill amounts come from the custody publisher only after that
step. On the Bulletin deployment, custody writes the encrypted audio, public
cover and release manifest to Bulletin. The artist runtime records their
references. A CID or an `ipfs://` reference does not identify the storage provider.

## Recover an artist storage deposit refusal

When Studio reports `Revive.StorageDepositNotEnoughFunds` from a dry-run, add
test PAS to the connected artist account on Paseo Asset Hub (1000). Studio can
copy the Product account's native funding address for the [faucet](https://faucet.polkadot.io/paseo?parachain=1000).
Verify the artist account in Studio before funding. This dry-run stopped the
current approval before submission. Return to artist setup after funding so
Studio can read the current stage and continue from there.

## Known Limits

- Product account signing is accepted by the API only through the explicit
  `product-sr25519-v1` session/key-request scheme. The Product UI now submits
  that proof shape after an explicit host-account connection, but each published
  Product build still needs real Host smoke evidence before gated playback is
  considered production-ready on Product DevNet. The debug panel can export
  safe browser-side evidence for this flow, but it does not replace Product
  host screenshots or backend logs.
- The Host `signRaw` wire format is not pinned by the SDK: the response
  signature is untagged, and a Substrate host may sign the payload verbatim or
  inside a `<Bytes>` envelope. The API accepts both envelopes and both a bare
  64-byte and a MultiSignature-tagged 65-byte sr25519 signature, so a correct
  host signature verifies regardless of which shape it uses. The validation
  step for `product-sr25519-v1` records which shape the live host actually
  produced - that observation is the evidence, and until it is captured the
  accepted set stays deliberately wide.
- Contract writes use the shared runtime writer port, with `product-cdm` selected
  for the tracked 0.1.52 Product deployment. The Product CDM/PAPI runtime adapter has its
  generated manifest, contract types, live resolver, signer-account mapping
  checks, Classic unlock write path, and W05 royalty claim write path. It still
  needs real host-signed transaction evidence before the current release can
  pass acceptance. Dotify validates that the selected Product host signer public key
  maps to the same `pallet-revive` H160 account used by the connected Product
  identity before a CDM write can be submitted, and Product CDM Classic unlocks
  poll `musicAccHasPaid` and `musicAccCanAccess` for that H160 account before
  surfacing success. If the payment was included but verification fails, the UI
  preserves the transaction hash in the error state.
- Earlier Product Web gateway/protocol combinations rejected native Product
  CDM chain setup with `Malformed protocol error payload: expected 3 bytes,
  received 6`. The guest safeguard still avoids starting that chain merely
  because someone opened the catalog or a room link; protected access fails
  closed when host and SDK are incompatible. On the 0.1.29 validation CID,
  Product Web did complete a native payment, access read-back, and full key
  release. This does not certify every Product Web host version. A separate
  Product Desktop payment request was canceled because the approval prompt
  did not arrive in Polkadot Mobile; Desktop-signed payment remains unproven
  for that candidate. See the
  [W13 live evidence](../backlog/implementation/evidence/W13-candidate-0-1-29-live-2026-09-28.md).
- Rooms still depend on one in-memory Fly signaling machine.
- Product-host cloud storage does not hold Dotify audio or content keys.
- Product personhood is not yet an access decision source.
- A durable `CATALOG_SNAPSHOT_PATH` remains recommended for production-grade
  catalog recovery but is not required for API startup.
- Product contract mode (`VITE_DOTIFY_RUNTIME_ADAPTER=product-cdm`) covers
  catalog reads and runtime write submissions inside the Product host. The
  tracked 0.1.52 deployment uses this profile; installed-host payment, approval
  UX, and post-payment read-back still need candidate-bound observations.
  Product payment history is still not exposed
  by the current Product contract handle API, so the full royalty settlement
  ledger needs an event/indexer source. Use `VITE_DOTIFY_DEBUG_PANEL=true` on
  that smoke build to export the Product CDM host evidence JSON.

### Recoverable native support profile

Use `npm run build:product-devnet:support` for the explicit CDM native-support
validation build. This is shorthand for the existing adapter opt-in above,
not a default-adapter or deployment change. See the
[support recovery design](../design/product-host-support-recovery-2026-09-15.md)
for pending references, read-only retries and the required physical-host smoke.

Gifts and tips are native UI; `VITE_DOTIFY_ARTIST_DONATIONS` is retired.
Gifts use the artist's profile allocation; work tips preserve collaborator
splits after an optional host percentage is deducted from the whole room tip. Both require an
upgraded contribution runtime and keep listening access unchanged. Product
signing still requires the CDM writer profile. Live host validation and
owner-approved upgrades are separate release gates. See
[native contributions](../design/native-contributions.md).
