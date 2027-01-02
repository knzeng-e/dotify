# Verify a deployment configuration

Use this guide when preparing or reviewing a Dotify Web, Product, API, custody,
encoder or signaling delivery. It identifies what to compare and what evidence
to retain. Component runbooks contain the actual publication and maintenance
procedures; this guide does not authorize or execute a delivery.

## Public delivery record

After checking the published files against the intended build, record each
verified Web or Product delivery in a dated evidence note, for example
[0.1.108](../backlog/implementation/evidence/product-0.1.108-rollout-2026-12-23.md).
Update [public-status.json](../public-status.json) in the follow-up to
`dev`. This is the source for the release journal on the
[bilingual Dashboard](https://knzeng-e.github.io/dotify-dashboard/).
A version bump, a merged PR or a successful build
alone says nothing about what listeners can open.

1. Keep schema version 1 and increase the integer revision. For each verified
   channel, supply the release version, UTC date, full build commit and release
   PR number. Preserve the other channel on a partial delivery. Record a
   verified rollback with its new date and the restored version.
2. Describe the user-visible change, the checks performed and the next
   milestone in English and French. Use short plain text. Keep private
   reports, raw logs, wallet data and service credentials out of this file.
   Keep device acceptance separate from package readback.
3. Follow the [Dashboard sync instructions](https://github.com/knzeng-e/dotify-dashboard#maintenance)
   to check the record, refresh its offline copy and review any changed
   screenshots. On the published page, compare both languages, both channels
   and links with the delivery evidence. The older, dated copy remains visible
   if a visitor cannot reach GitHub.

## Lagon interface (#532)

Web and Product load Lagon from the main entry. Remove any obsolete
`VITE_DOTIFY_LAGON_PREVIEW` setting. Packaged links ignore the development
comparison query. Check the six-dot icon, local fonts, discovery invitation
and a direct Room link on the built client. For a rollback, restore a verified
earlier package with its matching executable record and recheck both records.
For the Le fil candidate, verify that Music opens without a location prompt
on a fresh browser profile. Check Rooms with location declined, then follow
a direct link and test Worldwide. Use the [two-listener checks](../backlog/lagon.md#review-the-listening-journey)
on matching Web and Product clients. No new environment setting is required.

### Room credits and tips (#229, #532)

Plan a matched delivery of signaling, Web and Product for the
[Room attribution change](../explanation/listening-rooms.md#whose-credits-are-these).
Earlier servers or host builds can choose a runtime from a hash alone.
That inferred pair looks like an explicit selection on the wire. Replace
both sides and start a fresh test Room. The event names, protocol version
and environment settings stay the same.

Check two publications of one recording. Without a publishing runtime,
keep playing and confirm no artist announcement, new tip, artist link
or remote bookmark. Send the second publication from the host, check
the open sheet and both player views against that artist, then switch
during a pending lookup. A late reply must not restore the former
artist. Inspect the recipient before any approval. This check needs
no payment. Roll back the matched set together if needed.

## Native price and NFT removal (#493)

The [#493 candidate model](../reference/native-price-without-nft.md) changes
creation bytecode, registry storage/getter/event ABI, bootstrap stages and catalog
fields. Deliver it only as the selected matched fresh generation, after the
remaining audit corrections and authorized cutover. Do not update the API or
clients against earlier contracts and do not install this registry over old state.

Before a signing/deployment command, set `DOTIFY_NATIVE_TOKEN_DECIMALS` to the
verified native Balance precision (0..18). For the 10-decimal native preset,
use `10`, not the EVM currency metadata's `18`. Keep the value in the reviewed
plan and deployment manifest; finalized factory readback must match. Verify a
new artist runtime reports the same `musicRegNativeDecimals()` and the Product
adapter agrees. Missing or mismatched precision must stop publication/signing.

Read back the new NFT-free selector inventory and record ABI, absent ERC-721
interface, seven installation calls and bound artist/administrator roles. Check
minimum valid Classic price, a refused nonrepresentable price/edit, exact price
display and real native settlement/access through both writers. Local EVM tests
are not Revive weight, recipient-settlement or physical Host acceptance.

Regenerate API/Web ABIs, Product CDM bindings and candidate metadata from the
same compiler artifacts. Replace finalized CDM versions/addresses only during
the separately authorized fresh publication/readback. The retained earlier CDM
snapshot is historical evidence, not a compatible NFT-free deployment. Existing
secret custody, receipt history and nonce preservation duties remain; no CORS,
mount, scaling or frontend-secret settings change in this source scope.

## Personhood reader (A06)

The [supported-evidence policy](../reference/personhood-status-policy.md) changes
Access/Royalties bytecode while preserving ABI, storage, context and address.
Include the corrected facets in the matched fresh generation; no environment,
secret, CORS, mount or scaling setting changes in this source scope.

Before presenting HumanFree as available, verify the target runtime exposes the
expected precompile and exact declared response ABI, then retain commit-bound
readback for known None, unavailable and unsupported/malformed evidence where
the target test environment permits it. Confirm Lite and Full status and
address/context binding through the intended chain/Host. Local mock success
must not substitute for real-proof or physical-device acceptance. Record
unavailable capabilities as remaining gates; never enable a manual fallback.

For the [W17 control](../backlog/implementation/evidence/W17.md), run
`npm run smoke:personhood-reader` in `web` with the pinned Node version.
This only queries the zero address on the configured Products Devnet profile
and compares both reader layers at a canonical finalized hash. Keep the
[Studio verification offer](../research/proof-of-personhood-integration.md)
unavailable outside local development until the positive journey passes.
No new environment variables, secrets, permissions or contract changes.

## Bulletin renewal account review

The [optional operator check](bulletin-conservation.md#test-a-separate-renewal-account)
accepts a public payer address on the command line. It runs outside the
application, installs no job, changes no deployment settings and writes
nothing to Bulletin. Keep the app and music budgets separate. Do not change
the configured publisher or reduce the admission reserve based on this check.

## Paid release access (A05)

The [A05 candidate](../reference/paid-release-access.md) changes Access facet
bytecode and the paid-access promise, with unchanged ABI and storage. Include
it with the owner-selected matched fresh contracts/API/clients. Do not deploy
the new payment copy against an old facet that rejects earlier buyers under
HumanFree. Verify exact candidate code/facet routes rather than ABI shape alone.

In a separately authorized acceptance exercise, bind one actual purchase receipt
to its chain/runtime/release/wallet, then verify active HumanFree access without
personhood, independent unpaid denial, deactivation denial and reactivation
without another payment. Verify signed individual/Room-host key delivery only
with finalized/current positive authority, and denied anonymous public keys.
Local mocks are not Revive settlement, real proof or physical Host acceptance.
No new environment variable, secret, CORS, mount or scaling change is required.
There is no old-generation import, refund mechanism or deployment in this scope.

## Directory pagination (A08)

The [directory page candidate](../reference/contracts-api.md#directory-page-bounds-a08)
changes `ArtistDirectory` bytecode, with the same ABI and storage layout. The
directory is not a runtime facet and cannot be upgraded through `diamondCut`.
Include the corrected directory and its bound factory in the selected matched
fresh generation. No old-state import or deployment occurs in this source scope.

During separately authorized readback, verify the directory/factory binding,
registration-order pairs, zero/end offsets and a large-limit call. Retain a
complete multi-page read at one confirmed block; API/Web request 50 and Product
configuration must stay in 1..100. Existing per-runtime and indexing budgets
remain independent. No new environment variable, credential, CORS origin,
storage mount or scaling change is required. Local Hardhat tests are not native
provider cost or physical Host acceptance.

## Establish the state first

Record the candidate commit and affected components before changing settings.
Keep three statements separate:

| State                  | Evidence needed                                           |
| ---------------------- | --------------------------------------------------------- |
| Implemented and tested | Exact commit, relevant checks and their results           |
| Deployed               | Served build/image identity and a dated rollout record    |
| Accepted               | The user journey passed on the named devices and versions |

At the **2026-11-11 documentation checkpoint**, the latest recorded delivery is
Web/Product/public API **0.1.82**, with custody on the **#426** optimization.
See the [custody delivery](../backlog/implementation/evidence/bulletin-round-trips-rollout-2026-11-10.md)
and [subsequent publication acceptance](../backlog/implementation/evidence/bulletin-eskapade-activation-2026-11-11.md).
The #430 compact-layout code and #434 security candidate are not deployment
records. This checkpoint is not a fresh inspection of hosted state. Before a
new intervention, compare the actual served identities with the reviewed plan.

At the [2026-11-13 delivery checkpoint](../backlog/implementation/evidence/product-0.1.83-rollout-2026-11-13.md),
Web/Product serve 0.1.83. Independent Web/object/finalized-DotNS reads pass;
custody restarts once with its unchanged #426 image/configuration, protected
state and two health/readiness passes. This client operation replaces no server
image or key and activates no compact publication. Phone acceptance remains open.

At the [2026-11-14 delivery checkpoint](../backlog/implementation/evidence/product-0.1.84-rollout-2026-11-14.md),
Web/Product serve 0.1.84. Complete byte/record readback and unchanged custody
health/history pass after one same-image restart. The public API still identifies
the 0.1.82 source. The owner accepts the requested short phone Pause/artwork/guest
checks on Polkadot app 0.10.0 (20); extended listening, server-side security fixes
and compact activation remain separate gates. No image, key or musical policy
changes in this application-only delivery.

At the later [server checkpoint on 14 November](../backlog/implementation/evidence/service-security-rollout-2026-11-14.md),
the API pair, custody, encoder and signaling run the reviewed source `91f25c77`
on Node 22.23.5. Registry/image, health and retained-state checks pass. Existing
settings and keys are preserved; Web/Product remain 0.1.84. Listening/Room
acceptance after this server change remains open. No compact/CASH activation,
musical upload or chain operation was performed.

At the later [0.1.85 client checkpoint](../backlog/implementation/evidence/product-0.1.85-rollout-2026-11-14.md),
Web/Product deliver the bounded Free-track buffering/Room-timeout correction from
`02ae5b31`. Complete artifact/Web/finalized-DotNS readback and same-image custody
restart/history checks pass; the `91f25c77` server images and settings are retained.
The owner reports continuous solo and successful-retry Pause/guest/short-lock
sound on Polkadot app 0.10.0 (20), but the first Room opening still times out at
about one minute / displayed 99%. Initial no-retry startup and measured latency
remain open. No musical policy, key, compact or CASH activation occurs.

At the [0.1.86 client checkpoint](../backlog/implementation/evidence/product-0.1.86-rollout-2026-11-14.md),
Web/Product deliver queued Room ciphertext reuse from `61f4a452`. Complete
artifact/Web/finalized-DotNS readback and same-image custody restart/history checks
pass; server images/settings stay `91f25c77`. One matching phone first-opening/
Pause/guest/short-lock check passes; slow/repeated startup remains open.
No musical allowance, key, compact or CASH activation changes.

At the [0.1.87 client checkpoint](../backlog/implementation/evidence/product-0.1.87-rollout-2026-11-15.md),
Web/Product deliver complete-read Room scheduling from `1d3ce028`. Independent
artifact/Web/finalized-DotNS readback and unchanged custody restart/history pass;
server images/settings remain `91f25c77`. One matching phone opening/Pause/guest/
short-lock sound check passes, but preparation takes 36.955 s and the lock-screen
cover is absent. Latency and artwork acceptance remain open. No musical
allowance, key, compact or CASH activation changes.

At the [0.1.88 client checkpoint](../backlog/implementation/evidence/product-0.1.88-rollout-2026-11-15.md),
Web/Product deliver optional local transport-phase counters from `4cbdb4f4`.
Independent artifact/Web/retention/finalized-DotNS and unchanged custody restart/
history checks pass; server images/settings remain `91f25c77`. One matching Wi-Fi
phone opening/Pause/guest-lock/artwork check passes; preparation remains 34.857 s.
The phase report guides further diagnosis, without a latency-gain or artwork-fix claim.
Older 0.1.87 reports cannot provide these new fields retrospectively. Follow the
[measurement guide](../how-to/measure-room-startup.md#distinguish-transport-phases).
No setting, musical allowance, key, compact/CASH or automatic renewal changes.

At the [2026-11-16 API cache checkpoint](../backlog/implementation/evidence/api-cache-rollout-2026-11-16.md),
both public API replicas serve `72e28eba` with the 128-entry / 16-MiB IPFS cache.
Exact image/source, preserved stable/launch configuration and health/readiness
checks pass after sequential replacements. Only the image and public source
marker change. Custody, encoder and signaling are not targeted; Web/Product
stay 0.1.88. Later phone feedback has an initial timeout followed by successful
retry/later opening; Pause and guest sound are reported OK. Reliable initial
startup and hosted cache/memory acceptance remain open; no controlled speedup
is claimed.

Do not infer an active key, remaining publication allowance, available quota or
permission to reuse an admission from this page. Use the applicable private
review package and component checks; preserve existing receipts and history.

The [development-toolchain candidate](../reference/development-toolchain.md)
requires Node 22.12+ within major 22 for future Web/Product builds. Verify the
hosted build runtime against `web/package.json`; the source change does not
update a Netlify dashboard, server image or deployment.

## Hosted surfaces

### Artist authority candidate (#490)

[The A03 role model](../reference/runtime-artist-authority.md) requires a matched
fresh SmartRuntime/factory/initializer generation and all six ownership selectors.
The runtime constructor now takes an independent artist argument. After staged
artist-signed completion, read back `runtimeArtist == directory artist`, readiness
via successful artist publication, `owner == artist` and zero pending owner.
Subsequent administration delegation requires explicit pending acceptance.

Regenerate Web/API ABIs from the compiled artifacts. The API now checks the
runtime artist in finalized/current state for uploads and keys; missing getters
fail closed. Do not ship this API ahead of compatible contracts or use a
one-selector legacy facet hotfix as migration. Deploy/activate only through the
owner-selected fresh-generation procedure after remaining audit corrections.
No new environment variable, mount, secret, origin or scaling is introduced.

Before activation validate actual Revive creation/resource bounds, recipient
acceptance/cancel, normal artist publication and profile gifts after delegation,
historical paid access and matched API/client behavior. Upgrade administration
still permits arbitrary code and is a trust boundary. Source tests do not
perform a deployment, artist-identity migration or active-state reset.

### Finalized key authority candidate (#488)

[The A09 policy](../reference/finalized-key-authority.md) requires true finalized
block observations and EIP-1898 canonical historical reads on every configured
primary/fallback EVM endpoint. There is no latest/confirmation-count fallback.
Accept the exact Revive provider behavior before delivery; an unsupported or
unavailable finalized view denies new keys. No RPC switch, new variable, mount,
CORS origin, secret or scaling change is made by this source correction.

Deliver matching API/client artifacts so `ACCESS_PENDING_FINALITY` offers retry
without another unlock/payment. Validate an unfinalized-only entitlement denies,
a finalized entitlement grants only while current policy permits it, and a newer
deactivation blocks it. Exercise signed/session/Free/queue/Room-host requests,
RPC outage, cache changes and retry without paying again. Observe the extra
cold proof work and hosted quotas before claiming first-sound acceptance.
Already delivered keys are not recalled. Contract, key/nonce and receipt formats
do not change, so no state migration/reset is required by A09. Rolling the API
back restores the prior latest-only disclosure risk and is not a secure fallback.
The fresh-generation procedure below remains separate after other audit fixes.

### Catalogue runtime isolation candidate (#486)

[The A01 source candidate](../reference/catalog-runtime-isolation.md) adds optional
schema-1 runtime exclusion diagnostics and bounded artist reads. No environment
variable, mount, origin, secret or scaling change is introduced. It is not
recorded as deployed or native-accepted.

For its later delivery, quiesce catalogue writers, retain a paired base/checkpoint
backup (or the shared namespace backup), and install matching API writer/reader
artifacts on every replica before resuming indexing. An older binary ignores
runtime diagnostics and must not remain an elected writer. Force a confirmed
reindex with the matched version, then verify healthy releases, exclusion count,
full diagnostic persistence, global-RPC failure metadata and denied keys for an
excluded runtime. Confirm fresh healthy key checks still read directory/track/
access independently. Repeat after reader restart and writer handover.

On rollback, quiesce writers and force a coherent reindex before allowing keys;
do not let an older writer use a filtered snapshot as a complete inventory.
Never delete protected key/receipt state to repair a catalogue diagnostic. Exact
Revive resource-budget acceptance remains a deployment gate. The owner-selected
fresh-generation reset below remains a separate reviewed operation after all
required audit fixes; this source change does not perform it.

### Native payment correction candidate (#484)

The [verified native account 0.1.90 delivery](host-account-0.1.90-delivery-2026-11-22.md) serves source
`ecba4ea0` through the development Product entry. One fresh 14-day snapshot,
five Bulletin operations and two zero-value native DotNS batches completed
within the new approved scope. Actual custody/independent-byte/record/fee checks
pass, histories are preserved and original runtime configuration/stopped state
are restored (with operational reconciliation metadata). Preserve the new
conservation floor **2,383 operations / 605,097,938 bytes**. The operation's
authority is consumed; no recurring renewal, old publisher startup, new key/profile,
artist runtime, Web/API or CASH activation is included. The [named iPhone report](../backlog/implementation/evidence/host-account-ios-0.1.90-2026-11-22.md)
now accepts account sharing/choice, with a separate matching finalized native
mapping read. Signer control and fresh-factory prerequisites remain before
onboarding; no new mapping registration or funded action is requested here.

For [first-sound qualification](../how-to/measure-first-sound.md), the existing
`VITE_DOTIFY_DEBUG_PANEL=true` setting belongs on a controlled QA build.
The tester arms each sample explicitly. Keep the panel off for normal users.
The marker adds no hosted setting, remote endpoint or automatic report upload.

The same opt-in gates the [Product checks](product-devnet-deployment.md).
Before accepting the candidate, verify that the controlled executable can
collect the required observations, including Host system information. A
different debug CID cannot qualify the published client. If a necessary
panel or Host capability is absent, keep the matching check open. Treat
tab storage, guest links and exported records as private. The comparison
runs locally with [one pair per surface and version](pilot-release-plan.md#gono-go-record).

The [account profile](host-account-qualification-client.md) uses a clean
`build:account-qualification` output with fixed Product/index/prefix in its digest.
Its public addresses are locally derived, not chain or signer proof. The earlier
[0.1.89 info report](../backlog/implementation/evidence/host-info-ios-0.1.89-2026-11-22.md)
accepts only the first Host-info/Runtime gate. Functional contract/media/payment
acceptance still needs the matching fresh generation below.

The [20 November core checkpoint](fresh-testnet-2026-11-20.md) records the new
eleven-transaction testnet deployment, finalized bytecode/binding checks and ten
explorer source verifications from `dev` `146fb446`. The
[21 November checkpoint](fresh-cdm-2026-11-21.md) adds finalized Bulletin metadata,
exact CDM version 4 and matching source manifests. Hosted services and clients
have not switched; the old custody publisher is stopped. This is not activation
or native value-flow acceptance.

For the owner-selected 20 November preparation after merged SDK #483, follow
[Prepare a coherent fresh testnet generation](../how-to/prepare-fresh-testnet-generation.md).
New factories now require `metadataPallet` and use seven install/finalize calls
after creation. Read-only plan/readback commands require the explicit public
`DOTIFY_DEPLOYER_ADDRESS`, alongside verified `DOTIFY_NATIVE_TOKEN_DECIMALS`;
they do not need a signer. The v2 readback verifies exact code/bindings and the
recorded CDM versions, including versions above seven. These are candidate tools,
not evidence of API/client delivery. The tracked CDM/deployment records now bind
the finalized fresh core; a client using them still requires a coherent hosted
generation or an explicitly identified qualification context.

The owner selected a **complete fresh testnet generation on 18 November 2026**.
The old contracts, releases, references, purchases, NFTs and pending test balances
are abandoned as active application state. This replaces the earlier facet-only
migration plan for [the payment correction](../backlog/native-payment-settlement-parity.md).
The core checkpoint above begins this procedure; active-state cutover and
new-generation acceptance remain ahead.

1. Finish the system-audit corrections and freeze a tested source commit before
   preparing deployment transactions. Review a versioned manifest for the fresh
   directory, factory, initializer, facets and artist runtimes, with chain ID,
   compiler settings, addresses and bytecode hashes. Include the default metadata
   implementation; royalties already includes the contribution selectors.
2. Prepare a coherent new active scope across contract configuration, API
   catalogue/checkpoints, native receipt history, client bootstrap/catalogue and
   runtime-bound release/key references. Provision clean generation-specific
   journals/queues and retire old active jobs, admissions and saved receipt
   lookups. Preserve dated audit evidence separately. Old on-chain/storage
   objects are not claimed to be deleted. Do not replay old pending writes or
   reset a reused account's chain nonce.
3. Deploy and read back the new manifest before switching its references. Keep
   one custody writer, `PASEO_ASSET_HUB_NATIVE_RPC`, `DOTIFY_CHAIN_ID=420420417`
   and durable `NATIVE_CONTRIBUTION_SNAPSHOT_PATH`; bind its active history to
   the new generation. The version-1 schema can retain both contribution and
   royalty events. Its path belongs on the custody volume, not an edge filesystem.
4. Deliver matching custody/edge receipt endpoints before enabling clients.
   Edges proxy `/api/payments` and `/api/royalties` with contribution routes.
   Verify royalty-history reads and reject caller-supplied logs/targets at
   `/api/payments/native-receipt`. Keep API/RPC configuration coherent and
   publish fresh Bulletin releases with new runtime-bound identities and keys.
   No new environment variable, CORS origin, mount type or scaling is introduced
   by the payment code itself; exact fresh state paths/configuration still need
   a reviewed deployment manifest.
5. Verify native payout, failed-recipient claims, refund isolation and maximum
   fan-out on the exact target Revive artifact. On physical Product Host, verify
   finality, beneficiary balance, receipt links, API outage/reload/sync repair,
   and pre-submit storage rejection. A post-finality storage failure must retain
   the hash/block and continue balance/access verification, with a separate
   history warning. Never repay merely to repair history. Accept publication,
   solo/Room listening, track changes and lock-screen artwork against the new
   release generation. SDK #483 and CASH keep their separate compatibility gates.
6. Back up the new generation's expanded receipt journal before delivery and
   retain it across rollback within that generation. Roll clients and APIs back
   coherently; do not restore an empty journal or silently reconnect the new
   client to the abandoned generation. Old-testnet debt migration is not required.

### Testnet cutover with an interruption

The owner-selected development cutover accepts a maintenance interruption.
Archive the empty-directory finalized core/CDM readback before artist onboarding.
Creating the runtime calls the new factory through the artist's wallet and does
not require a publication API. Bind the publisher to the actual completed runtime
before starting custody. The [procedure](../how-to/prepare-fresh-testnet-generation.md#review-one-contractapiclient-configuration)
owns this sequence; the existing publisher startup preflight remains mandatory.

Stop old writers and apply the
[development reset policy](../how-to/prepare-fresh-testnet-generation.md#development-reset-policy).
Initialize a new empty PostgreSQL namespace with fresh authentication state,
catalogue/checkpoints, receipt journals, admission records and queues. Verify
that retired sessions and grants cannot authorize requests in the new namespace.
Use the [managed-namespace cutover command](shared-api-state.md#reset-a-managed-development-namespace)
to move the deployed runtime row policies to the new namespace in the same
transaction as initialization. Keep one custody writer.
Account nonces and incurred storage obligations must follow current chain state.

After artist-wallet creation and finalized runtime readback, prepare its unused
content-key domain and bounded Bulletin policy. Start one matched custody with its normal preflight,
then matching edges and signaling against fresh receipt/catalog paths and the
new shared identity. Freeze the actual new-generation API catalog for the
identified Web/Product delivery. No releases are expected yet; any indexed
artist must belong to the new directory. The earlier empty-artist observation
remains a pre-onboarding checkpoint. If startup fails, keep the affected service
stopped and reconcile its configuration and journals. No recurring renewal or
musical allowance is granted by this procedure.

These links describe tracked candidate settings, not a readback of dashboards.
Read exact origins, addresses and scaling values from the reviewed commit rather
than copying an old release table.

| Component                        | Tracked source                                                                                               | Procedure or reference                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Web / Netlify `muzinga`          | [netlify.toml](../../netlify.toml)                                                                           | [Web commands](../../web/README.md), [environment variables](../reference/environment-variables.md) |
| Product `dotify-test01.dot`      | [build profile](../../web/.env.product-devnet), [deployment config](../../web/polkadot-app-deploy.config.ts) | [Product publication](product-devnet-deployment.md)                                                 |
| Public API `dotify-api`          | [fly.toml](../../services/api/fly.toml)                                                                      | [Local setup](../how-to/develop-locally.md), [shared-state operations](shared-api-state.md)         |
| Private writer `dotify-custody`  | [fly.custody.toml](../../services/api/fly.custody.toml)                                                      | [Bulletin publication](bulletin-artist-publication.md)                                              |
| Private encoder `dotify-encoder` | [fly.encoder.toml](../../services/api/fly.encoder.toml)                                                      | [Streaming publication](streaming-publication.md)                                                   |
| Room signaling `dotify-signal`   | [fly.signal.toml](../../web/fly.signal.toml)                                                                 | [Socket events and limits](../reference/socket-events.md), [Web commands](../../web/README.md)      |
| TURN relay                       | API/signaling environment contract                                                                           | [Environment variables](../reference/environment-variables.md)                                      |

## Security boundary

Every `VITE_*` value is public. Keep wallet secrets, upload credentials,
content-key secrets and private worker tokens out of frontend builds and logs.
For pilot room checks, distinguish a credential grant from the
[path actually selected](../explanation/listening-rooms.md#quality-telemetry).
The local relay rehearsal needs no deployment variables. Keep its process,
test switch and one-run credentials off shared and deployed hosts.

Use the [key-delivery threat model](../security/content-key-delivery-threat-model.md)
for authority and revocation, and the [environment reference](../reference/environment-variables.md)
for variable names and ownership. Preserve retained content-key versions needed
by existing releases; a missing version must fail closed.

Allow exact reviewed Web/Product origins. The public share-link origin and the
Host execution origin can differ. Preserve observed native Host handling, but
never add wildcard CORS or literal `Origin: null` to make a test pass. Compare
`API_ORIGINS` and `SIGNAL_ORIGINS` in their tracked files and actual deployment;
a secret override can shadow a non-secret setting.

The [HTTP request limits](../reference/request-limits.md) and
[Room negotiation limits](../reference/socket-events.md#negotiation-limits)
are implemented by the server build recorded above. Source alone is not proof
of any later hosted state. The [#432 validator reference](../reference/api-schema-compatibility.md)
requires coherent retained state and shared-state/publication checks for future
deliveries; no journal reset or admission change is implied.
Development-tool advisories
are tracked in [#433](../backlog/tooling-security-migration.md).

The [compact delivery candidate](../reference/bulletin-compact-delivery.md) adds
an explicit reference, catalogue-gated ciphertext path and exact-source ledger
version. It adds no environment variable or active allowance. A later delivery
must match Web/Product/API/custody and preserve all retained keys and state;
older binaries cannot interpret the new ledger/reference. The
[loopback AAC gate](dev-quality-gates.md#compact-aac-acceptance) uses test-only
ports 5293–5295 and injected synthetic data, not hosted settings. Physical-device,
coherent off-volume restore/rollback and memory gates remain before activation.
Before changing the hosted cover encoder, [inspect every existing cover
reservation](bulletin-public-assets.md#check-cover-reservations-before-changing-the-encoder).
Hold writes during the change. Reconcile unfinished work before resuming.
Re-encoding can change the root for the same file. A conflict must stop the
retry before any second spend. Keep a recoverable copy of the complete queue.
Verify the [image bounds](../reference/request-limits.md#public-covers) under
the target memory limit, including concurrent listening and an interrupted
request. Check the new public files for source metadata with a disposable,
approved test image. On rollback, disable cover writes until the older encoder
can meet the same privacy boundary. Old public files remain addressable.

The [prepared-job recovery extension](bulletin-prepared-job-recovery.md) adds no
CLI flag or setting, but requires a reviewed compatible custody binary and a
fresh inspect/execute plan during separately arranged maintenance. Existing
claims, key versions, admission archives and nonce/account journals must remain
available; no running service is changed by this source candidate.
The [generated restore workflow](bulletin-generated-restore-rehearsal.md) uses
public fixtures and disposable CI runners, with seven-day artifact retention.
A third runner builds the candidate and two fixed historical revisions with their
own lockfiles for [compiled-module compatibility](bulletin-generated-restore-rehearsal.md#compare-compiled-historical-versions); it does not start a deployed service/image.
It changes no Fly mount, secret, backup job or production recovery configuration.
The [artist trial receipt check](artist-trial-receipts.md) runs separately
with private policy and inspection files. Historical reads require an explicit
trusted archive. No application deployment or signing configuration changes.
The [resource-envelope exercise](bulletin-resource-envelope.md) uses the unchanged
API/encoder images on an internal Docker network, with 1-GiB/512-MiB cgroups,
no swap and generated 97/900-second profiles. Its temporary settings are never
Fly/Netlify environment variables; no service capacity or hosted load is accepted.
The [Bulletin conservation commands](bulletin-conservation.md) run separately
from deployment. Preserve the verified outer Product index and icon alongside
the delivery receipt. Keep catalog and Product writer plans separate. Only the
operator selects the public read endpoints. Optional [freshness checks](bulletin-conservation.md#check-the-age-of-a-conservation-report)
use one dedicated private directory per exact plan, an accurate operator
clock and a provider with finalized block timestamps. Keep this state
separate from custody and the artist monitor. Its exit status needs an
independent consumer to notify an operator. No environment variable, hosted
service, renewal or scheduler is added.

For the [private recording estimate](artist-renewals.md#size-the-recordings-still-on-bulletin)
keep the full plan. A conditional first prepayment that would eat into the
protected reserve raises a critical alert even if the basic inventory fits.
Reconcile the payer, registrations and excluded tracks before acting.

The separate [artist-funded recording rehearsal](artist-funded-recordings.md)
uses generated audio, isolated wallets and a private temporary directory.
The [comparison of review periods](artist-funded-recordings.md#compare-terms-before-a-store)
has no public route or production setting. On an earlier rehearsal volume,
[reopen the originals](artist-funded-recordings.md#reopen-an-earlier-inventory)
before quoting, watching or resuming. Keep the existing music writer until
the real Host, approval count, recovery and independent payer checks pass.
Roll out the [generated artwork marker](bulletin-conservation.md#generated-artwork)
with its monitor and Studio reader. Older readers can reject a two-file
report. Preserve the journal and receipts on rollback.

Before rolling back a custody rehearsal that has archived a staged recording,
stop the worker and keep the original private directory, key service, nonce
ledger and [independent backup](bulletin-track-backup.md#retire-a-covered-preparation).
Older workers lack the copy marker check and retirement safeguard. Resolve
unfinished copies with the matching version first.

### Artist renewal worker

For a shared database, provision the [private W36 catalog export](artist-renewals.md#export-the-committed-w36-catalog).
Use a separate reader for the fixed namespace view, check denial for an unrelated
role and mount a dedicated persistent directory for the committed catalog.
Only the exporter gets `CATALOG_DATABASE_URL`. Match `STATE_NAMESPACE`,
`CATALOG_CONFIRMATIONS` and `CATALOG_POLL_INTERVAL_MS` to the indexer.
Require a successful export before a monitor pass. Test rejection of a
missing checkpoint, conflicting content at the same block, a stalled
height past the freshness limit and a lost track. Test rollback and loss
of the reader's grant before enabling the service. Provisioning and
invocation remain separate operator actions.

The private [recording check](artist-recording-catalog.md#wire-a-private-reader)
can reuse this observation through an adapter. Keep the same exporter grant
and test the read-only Asset Hub client against canonical block hashes before
using this check with an artist. No new environment variable is required.

The [artist-funded rehearsal](artist-renewals.md) runs only on explicit
invocation. Configure the private monitor policy, its lock and durable
state directory, publisher profile and read-only inventory, catalog export,
approved Bulletin endpoint and separate projection directory. The monitor
checks each native Product account and signs nothing. Confirm current
retention, control of the registered owner, correct genesis, grant life,
a completed account-specific renewal and cancellation before rollout.
Include `artist-watch.json` in backups. Configure an independent [local health check](artist-renewals.md#check-the-last-observation) with an interval shorter than ten minutes and verify the external alert destination. No destination is configured by the repository.

The optional service worker requires `funding: "explicit-service-sponsorship"`
in its policy. It is disabled by default. It also requires a
private policy, dedicated authorized signer, persistent journal and lock on a
single writer volume, read-only publisher data and a fresh committed JSON
catalog. A shared database requires a trusted export path. Keep signer and
content keys isolated. No public signing route, hosted job, automatic quota
request or Fly configuration is enabled by these changes.

For optional Studio status, configure the chosen process’s `statusDirectory` and
mount only that private projection read-only at the non-custody API's
`ARTIST_RENEWAL_STATUS_DIRECTORY` (absolute path, same owning UID). Serve
`GET /api/artist/availability` through the existing authenticated API origin.
Preserve bearer authorization, disable caching and redact tokens and responses.
Set `VITE_DOTIFY_ARTIST_RENEWALS=true` and the existing `VITE_DOTIFY_API_URL`
when building each enabled client. Verify account switches, expired sessions,
freshness, cross-artist isolation and Web and Product access before rollout.
For [published recording details](artist-renewals.md#check-a-published-recording),
roll out the API reader before the artist monitor. The optional `coverage`
field in the private projection is unknown to older strict readers. On rollback
stop the new monitor first and rebuild a fresh compatible projection with
the previous monitor. Never overwrite the terms or planning journals during
rollback. No additional client flag is required.

After updating the monitor, run a fresh observation before trusting
`--health`. Older summaries do not count shortfalls across the full
active term. Verify that the [operator check](artist-renewals.md#check-the-last-observation)
returns exit 2 for a short grant even when every part is already scheduled.
Keep the per-artist reason in private storage and route only the aggregate
status. No new environment setting or journal migration is needed.

Run the [shared capacity check](artist-renewals.md#size-the-rolling-budget)
in each mode during qualification. A monitor without a planning directory
must still report a shared reserve shortfall. No private planning offers
should appear in its status file.

For the artist-funded path only, `VITE_DOTIFY_ARTIST_ALLOWANCE=true` adds the draft estimate in Review and
enables a separate user-initiated `BulletinAllowance` request for a confirmed
missing grant on a supported Product Host. Verify the actual Product slot separately from the artist’s account. Verify refusal, account changes and
fresh server evidence after allocation. Never infer registration from the
Host response. No artist upload or renewal signature is requested here.
Unset both client flags and the API setting to remove status. Keep managing existing
on-chain registrations until explicitly retired.

The [local storage-choice rehearsal](../how-to/rehearse-artist-funding.md)
uses `VITE_DOTIFY_ARTIST_FUNDING_REHEARSAL=true` only with the Vite
development server on loopback. Its Playwright configuration supplies
the flag. Leave it unset in normal sessions. Neither a Web nor a Product
release build includes the exercise. Removing the flag and restarting
Vite restores the ordinary editor without changing any registration.

On an isolated Product DevNet qualification build only, `VITE_DOTIFY_ARTIST_STORAGE_TRIAL=true` additionally enables the [disposable storage test](artist-renewals.md#verify-the-artist-signer-on-disposable-blocks). It requires both client flags above, a signed-in Product owner on chain 420420417, an explicitly enrolled monitor policy and fresh owner-scoped status. Host network, metadata, signer and quota checks also apply. Leave the flag unset on shared builds. Never publish the private trial record in diagnostics. Preserve the account, policy and device until the operator verifies cancellation. Disabling the UI alone leaves recurring registrations active.

During qualification verify [receipt recovery](artist-renewals.md#recover-a-missing-test-receipt)
on the actual Host. Keep the matching client with any pending device record
during rollback. It can contain the transaction digest and finalized head
needed for a read-only check. No extra endpoint, permission or flag is needed.
History support must be verified on each target Host.

For private planning, add an absolute `planningDirectory` to the artist monitor policy before the first `--init`. Mount only that separate directory read/write on one API and the monitor under the same UID. Set `ARTIST_PLANNING_DIRECTORY` on that API alongside the read-only status path. Both processes must see the same locks and atomic file renames. Never point replicas at independent journals. Preserve existing terms when adding the path to an initialized installation. Create only the new journal with the dedicated initialization command in the [runbook](artist-renewals.md#plan-a-track-in-studio).

Pause planning requests and the monitor before upgrading the
[live capacity check](artist-renewals.md#plan-a-track-in-studio). Preserve
the terms and planning journals, including active holds and their recorded
times. Upgrade every status reader first. An older strict reader rejects
the entire private projection when the monitor adds `holdReleases` for a
lapsed or expiring grant. Install the matching monitor and run
`--observe` even if an earlier projection digest exists. If it fails, keep
planning paused and follow the [recovery steps](artist-renewals.md#plan-a-track-in-studio).

Update Web and Product together and reload open Studio tabs. The API alone
returns the draft status `released`. Studio must send the displayed
`holdUntil` on release only. Mixing old and new clients and servers can
return HTTP 400. A changed hold returns 409. Never retry by silently using
a new deadline. Verify an existing choice, a new estimate, and a release
on a disposable draft with two distinct owners. Confirm that a request
without the deadline leaves the hold intact and only a fresh check lets
the artist act on its replacement.

For rollback, keep decisions offline. Keep the matching monitor and readers
for existing terms. Drain in-flight requests and let remaining holds expire
before enabling a version that lacks the deadline check. Preserve both
journals through rollback. An older reader cannot validate the new digest.

The optional [period comparison](artist-renewals.md#compare-the-two-periods)
adds private per-period flags to `availability.json`. Upgrade the planning
API before enabling the updated monitor. Earlier strict readers reject
the new projection. The owner response adds only an optional
`reviewGrant` boolean to each available period. An older projection
leaves the estimate unavailable. Verify both periods, including a change
after a new observation, with two distinct owners. For rollback, pause
requests, preserve both journals and complete a matching observation
with the prior monitor before reopening the prior API. Budget one extra
read per missing or expired block outside all active terms. Confirm an
unavailable registration lookup withholds the estimate without hiding
the file counts.

Route `POST /api/artist/availability/plan` with the same bearer and cache rules. Disable body logging. Verify the 1 KiB request bound, grant freshness, owner isolation, retries and existing reservations before rollout. To disable new choices unset the API planning path. Continue monitoring saved plans and current network registrations. No hosted setting changes as part of this candidate.

### Artist runtime inventory

Follow the [read-only inventory](artist-runtime-inventory.md) for a matched
deployment. The operator uses the public `DOTIFY_DEPLOYER_ADDRESS` and an
optional absolute `ARTIST_INVENTORY_DIRECTORY`. Use a separate owned directory
(0700, files 0600) on persistent local storage, with one serialized writer.
Keep this path separate from keys, listening data, monitoring and artist plans.
The exported reports are disposable and can be rebuilt.

Mount that directory read-only under the same UID on the combined or edge
API. Enable `ARTIST_INVENTORY_DIRECTORY` there only with the matching
`DOTIFY_FACTORY_ADDRESS` and a fresh catalog. Route authenticated
`GET /api/artist/modules` with no caching and no header or response logging.
Set `VITE_DOTIFY_ARTIST_INVENTORY=true` and the approved
`VITE_DOTIFY_API_URL` in the matching Web or Product build. Check a current
owner response and rejected missing, wrongly paired and expired views.
Disable the interface flag and remove the API setting to withdraw the feature.
No on-chain rollback or secret in a frontend variable is involved.

### Custody recovery and local checks

The [data-only checkpoint CLI](bulletin-custody-checkpoint.md) needs separately
arranged stopped-writer maintenance, private canonical paths and a reviewed
compiled revision. It adds no environment variable, transfer, key export or
restore. Actual storage independence and key recovery remain unaccepted; no Fly
mount, secret, backup schedule or service configuration changes here.
The [isolated reconstruction CLI](bulletin-isolated-restore.md) adds private
review directories and permanent binding barriers, not a service restore, key
installation or new setting. Its saved profile paths are metadata only; a future
operational restoration still needs compatible images/UID/mounts, separately
recovered keys and current canonical history.
The [offline recovered-key checker](bulletin-recovered-key-check.md) reads only
an explicit private recovery file and guarded workspace. It introduces no hosted
secret/setting or automatic key export, rotation, transfer or service activation.
The planned second-Mac rehearsal still needs reviewed data/key destinations,
transfer method and stopped-writer scope.
The [published-graph archive CLI](bulletin-published-archive.md) captures one explicit root with an explicit read-only HTTPS source, then verifies offline. It adds private local artifacts, not hosted settings, credentials, a public archive route or a scheduled backup. Custody checkpoints, recovered keys and canonical-history validation remain distinct.
Source availability is not a deployment or permission to apply an extension.

The [offline track check](bulletin-track-backup.md) compares a separately
reviewed plan with the private snapshots of the audio, metadata and any uploaded
cover. Run it on the recovery machine. It requires no API endpoint, deployment setting, signer or grant.
[Rebuilding the approved artist recording](bulletin-track-backup.md#rebuild-a-completed-artist-recording)
is a separate offline custody step with an independently recovered release
key and original enrollment. Keep those inputs outside the deployment.

The [artist handoff rehearsal](artist-key-portability.md) runs only with
isolated test inputs and disposable operator keys. There is no hosted route,
new production secret, startup option or migration. Keep real keys, operator
packages and private mirrors out of the test environment.

The browser harness alone sets `DOTIFY_E2E_LOCAL_FONTS=true` on its local Vite
dev server to remove external font links. This is not a `VITE_*` runtime flag;
it has no build effect and belongs in neither Netlify nor Fly settings. See
[browser font isolation](dev-quality-gates.md#browser-font-isolation).

## Prepare the affected components

### Netlify frontend

Use the reviewed branch/commit and the existing project's settings. Build-time
`VITE_*` changes require a new build; editing the dashboard does not change an
already served bundle. Confirm the build and publish paths against
[netlify.toml](../../netlify.toml). Keep frontend secrets out of all contexts,
including deploy previews.

For a client change involving covers, verify the
[public-artwork cache boundary](../reference/public-artwork-cache.md): denied or
stalled Cache Storage must retain public-image delivery and must not restore
metadata after disconnect. Reopening a prepared cover must supply its PNG on the
first metadata registration without recomposition; another track using the same
cover must retain its own title/artist. Check the configured gateway origins
and exact API origin before rollout. Only those trusted origins can share
versioned artwork keys. Run `npm run test:artwork` from `web` with API and Web
dependencies installed and Chromium and WebKit available. Repeat with a new,
authorized public cover on the target device. Verify actual variant widths,
bytes, attribution after changing tracks, storage denial and repeated lock/unlock.
Keep the [controlled samples](../backlog/implementation/evidence/artwork-delivery-2026-12-30.md)
separate from that device record. No new hosted setting is required.

### Product DevNet frontend

The [SDK 0.45 migration candidate](../design/product-sdk-045-migration.md) is not
promoted. Its install-time public-info workaround requires normal npm lifecycle
scripts (or its explicit manual patch command). Run `npm run test:product-sdk-compat`
after a clean install. Transaction validation requires a named Runtime 0.31.x
Host; a passing build on an older phone/Desktop is insufficient. Record native
PAS approval/receipt recovery and protected listening before promotion. This
candidate changes no hosted variable, network, storage or service setting.

The [20 November phone evidence](../backlog/implementation/evidence/product-host-ios-031-2026-11-20.md)
provides a build-23 / Runtime-0.31 configuration target. Use the
[qualification procedure](../how-to/qualify-product-host-031.md) for the initial
non-spending info record. Functional contract/media/payment acceptance must use
the audit's matching fresh contracts/API/client generation; the old ABI is not
an interchangeable validation target. Record the exact candidate artifact and
reviewed delivery context before requesting a device test.

The signer-free candidate workflow also runs the journey harness against the
reviewed SDK dependency family. Include its regressions in
`npm run test:product-deploy-environment`; keep missing device evidence blocked.
These automated checks establish source readiness only. Human review,
qualification delivery and stable promotion retain their separate gates.

Follow [Product publication](product-devnet-deployment.md) for package identity,
retention checks, budget, signer handling, readback and rollback. Record the
commit, app version and executable CID. A completed upload alone is not proof
that DotNS points to it or that the Host can run it.

The [Product 0.1.104 merchant candidate](product-devnet-deployment.md#product-01104-merchant-qualification-candidate)
uses the standard frozen profile with the reviewed public catalogue fixture.
Its device acceptance records the reported runtime and the explicit read-only
CoinPayment lookup result.

### Fly backend API

For Node image updates, follow the [runtime selection and validation boundary](../reference/server-runtime.md).
A source pin is a build candidate; record the delivered image/version separately,
and preserve the existing UID, mounts, keys and historical state.

Determine whether the change affects public API replicas, custody, the encoder,
or several components. Do not replace one role's configuration with another's.
Check shared state, mounts, retained keys and readiness using the appropriate
component runbook. Custody remains a single writer; public API scaling does not
authorize scaling the writer. A machine restart is not a recovery strategy for
an uncertain publication result.

### Fly signaling

The signaling image installs only production dependencies with
`npm ci --omit=dev --ignore-scripts`. Its server/shared JavaScript runtime has
no frontend Host-codec consumer or installation-hook requirement; it does not
copy or run the frontend patch. Ordinary frontend installs still apply the
patch. The signaling CI gate now builds this image and verifies isolated
non-root startup/health before a delivery is eligible. No hosted setting changes.

Check the API/runtime bindings and frontend protocol compatibility before
updating signaling. Rooms and chat use process memory. Follow the reviewed
maintenance conditions and check active Rooms before a restart. An empty Room
count does not by itself authorize deployment. Preserve the configured single
signaling machine until shared-state scaling has been implemented and accepted.

### Host visibility after reconnection

The #274 candidate changes the v5 [host resume exchange](../reference/socket-events.md#roomresume).
It adds no secrets, origins or settings. Deliver signaling first under the
maintenance conditions above. Pair it with Web and Product, including the
[final discovery check](https://github.com/knzeng-e/dotify/pull/596) after
all artwork lookups. A previous client can still restore host control.
Omitting the scope drops the old invitation. An older server can extend an
old hold even after an offline withdrawal, so keep the new server when
rolling back a client. If the server needs rollback, pause public discovery
until the matched versions have passed this check.

1. Run `npm run test:signal` and `npm run test:nearby` in `web`.
2. On two devices, publish a test Room, background the host, disconnect,
   select Link only and reconnect. Check both Nearby and Worldwide. A
   detected loss can show Reconnecting briefly. Check that the invitation
   leaves the other radar and remains absent after a fresh search.
3. Join with the original link. Confirm guest audio, no key request and no
   fresh location prompt on the host. Repeat after changing a location
   grant to Ask or Denied. Record the platform and observed capture state.
4. Refuse a withdrawal, change the radius, then choose Link only before
   the next reply. Verify the warning, retry action and final removal.
   Check the [permission limits](../design/dotify-nearby-discovery-privacy.md#reconnecting-a-host)
   separately on a browser and a Product Host.

### Room preview candidate

For the December 25 development candidate, test the
[signaling service](../reference/socket-events.md#live-preview-signaling),
Web and Product together. The signal image includes `server/` and `shared/`.
The existing flags, origins, permissions, endpoints and secrets stay unchanged.

Run `npm run test:signal` in `web`. Check that the server accepts v5 invitations
without a media offer, rejects the experimental v6 search and ignores all
excerpt events. List an opted-in room and a link-only room. Only the listed
one should appear. Browse the carousel and
radar. Verify no live-audio permission request, visitor count change,
outgoing peer connection or pause in solo playback. Explicitly join on a
second device and check audio. Record build and device only. Omit IP
addresses, wallet details and participant data.

Compare a discreet artist visit to an announced one. Check the
[artist presence event](../reference/socket-events.md#ephemeral-conversation-and-artist-visits),
typing and the player. Change the track and disconnect. The artist signal must
clear. A rollback should preserve the absence of pre-join audio. Reverting
both the app and server to the experiment would restore direct requests.

After explicitly joining, stall the first audio connection. Confirm the
[guest status](../explanation/room-playback-synchronization.md#when-a-guest-sees-in-sync)
stays on **Connecting audio** until a connection and stream are available.
Restore the network and check actual sound, one guest entry and no extra
approval. If both attempts time out, check **Retry audio**.

### Signaling log check

The [diagnostic change](../reference/socket-events.md#bounded-room-diagnostics)
requires no new variables. Update the signaling service first. Verify both
browser and Product clients before relying on the smaller payload. Older
clients can transmit exception text, and a previous server can still write
invitation codes and socket identifiers. A rollback restores that exposure.
Review log collectors, access restrictions and existing retention separately.
This change cannot erase earlier records or control reverse-proxy logs.

Before a release, run `npm run test:signal` from `web`. Use the isolated
`e2e/room-diagnostics.spec.ts` with tracing off for polling and WebSocket.
Confirm an injected ICE error keeps its phase and code, drops the synthetic
address and private text, and leaves incoming audio audible. Review
`peer:route` dashboards for the separate `peerEvent` field. Correlate a
single synthetic test by its short time window. Never collect a private
invitation to identify a failure.

## Validation checklist

For a pilot decision, use [the two W13 checks](pilot-release-plan.md#gono-go-record)
on one exact client revision. Keep service commits, rollback, physical measurements
and consented aggregates separate. The read-only review needs no hosted setting.

1. Verify the candidate's required checks. Use the
   [quality-gate guide](dev-quality-gates.md) and the workflow at the reviewed
   commit; distinguish failed, skipped, pending and passing checks.
2. Compare the reviewed configuration with the applied settings without
   exporting secret values. Confirm the affected service/image identities and
   served Web/Product build, not just a successful deployment command.
3. Verify health and readiness through the component procedure. Check the
   catalog and expected release visibility where relevant. A healthy API alone
   does not prove publication, key delivery or audible playback.
4. Run the affected user journeys: publication and wallet approval, free/paid
   access, disconnect, existing-release playback, or Room joining. Use existing
   content unless the reviewed operation includes a new publication.
5. Record devices, Host/browser versions, outcome and unresolved limitations in
   a dated evidence file. Record timeouts and unknown outcomes explicitly;
   never turn a missing observation into a pass or retry an uncertain write.

### Playback synchronization verification

For Room changes, use [the synchronization procedure](../explanation/room-playback-synchronization.md).
Test late join, pause/resume, seek, track change and reconnect with actual host
and guest clients. Check silence on pause or stale state and sound after explicit
resume. Include foreground, locked/background and relay-only paths when they
are in scope. Browser automation does not establish physical-device audibility
or acoustic synchronization. For slow starts, collect successful and failed
[correlated support reports](../how-to/measure-room-startup.md) from the same
reviewed client build before changing timeouts or transport behavior.
For mobile lifecycle changes, check [system actions](../how-to/measure-room-startup.md#check-lock-screen-and-headset-actions)
on the target Host. Capture one report per journey before reloading and
record listener observations separately. Keep the build on hold if a retired
command changes playback, Pause is lost or a silent graph consumes the track.

## Rollback and uncertain state

Prepare rollback in the component review before delivery. Restoring an old image
must not discard admissions, nonce reservations, receipts or retained encryption
keys. A binary that cannot read the preserved state is not a valid rollback.
For the security candidate, reverting the API can also restore the revoked-key
race. Keep the correction when reverting an unrelated change. If a writer's
outcome is uncertain, follow its reconciliation procedure instead of repeating
the write or resetting state.

## Maintenance rule

Update this guide when configuration ownership, hosted surfaces or validation
steps change. Update the relevant reference when a variable or protocol limit
changes. Put release-specific facts in a dated rollout record, not at the top
of this procedure. Follow [Document a change](../how-to/document-a-change.md).

## Update checklist for future PRs

| Change                                             | Update or verify                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| Variable, secret ownership or origin policy        | Environment reference, relevant example/config file and component procedure |
| Mounts, state, scaling or rollback                 | Component runbook, source configuration and recovery checks                 |
| Protocol, errors or resource limits                | Socket/HTTP reference and relevant threat model                             |
| Product promise, roadmap or architecture narrative | Selected backlog sequence, README/public page as applicable                 |
| Delivery or device acceptance                      | Dated evidence with exact artifact identity and limitations                 |

## References

- [Documentation index](../README.md): choose a task.
- [Selected implementation sequence](../backlog/implementation/listening-and-publication-readiness.md): planned work.
- [Deployment history](deployment-configuration-history.md): preserved checkpoints and old section links.
- [Implementation and rollout evidence](../backlog/implementation/evidence/): detailed proofs.

<details>
<summary>Links from earlier release records</summary>

These anchors keep older links usable. Each entry leads to a historical
checkpoint, not an instruction for a new deployment.

<a id="w32-format-foundation-2026-10-20"></a>

[Historical checkpoint: w32 format foundation 2026 10 20](deployment-configuration-history.md#w32-format-foundation-2026-10-20).

<a id="shared-native-contribution-ledger-product-0140"></a>

[Historical checkpoint: shared native contribution ledger product 0140](deployment-configuration-history.md#shared-native-contribution-ledger-product-0140).

<a id="prepared-v2-publication-pipeline"></a>

[Historical checkpoint: prepared v2 publication pipeline](deployment-configuration-history.md#prepared-v2-publication-pipeline).

<a id="explicit-rpc-transport-prepared-not-deployed"></a>

[Historical checkpoint: explicit rpc transport prepared not deployed](deployment-configuration-history.md#explicit-rpc-transport-prepared-not-deployed).

<a id="generated-only-bulletin-mobile-diagnostic-not-deployed"></a>

[Historical checkpoint: generated only bulletin mobile diagnostic not deployed](deployment-configuration-history.md#generated-only-bulletin-mobile-diagnostic-not-deployed).

<a id="native-contributions-activation-2026-10-01"></a>

[Historical checkpoint: native contributions activation 2026 10 01](deployment-configuration-history.md#native-contributions-activation-2026-10-01).

<a id="room-contribution-activation-2026-10-08"></a>

[Historical checkpoint: room contribution activation 2026 10 08](deployment-configuration-history.md#room-contribution-activation-2026-10-08).

<a id="live-room-invitations-and-contribution-continuity-2026-10-18"></a>

[Historical checkpoint: live room invitations and contribution continuity 2026 10 18](deployment-configuration-history.md#live-room-invitations-and-contribution-continuity-2026-10-18).

<a id="publication-admission-preflight-candidate--2026-11-08"></a>

[Historical checkpoint: publication admission preflight candidate 2026 11 08](deployment-configuration-history.md#publication-admission-preflight-candidate--2026-11-08).

<a id="publication-and-room-follow-up-269"></a>

[Historical checkpoint: publication and room follow up 269](deployment-configuration-history.md#publication-and-room-follow-up-269).

</details>

The [published-audio authentication command](bulletin-published-audio-check.md)
is an explicit offline operator tool with separate private plan/key paths and
trusted digests. It adds no hosted route, environment setting, volume, secret
installation or startup action. Ordinary media still refuses original archives.

## Artist upload and refill feedback

Before rollout, [check an interrupted approval](publication-comparison.md#check-an-interrupted-approval)
on Web and Product. Test two artists using the same recording with different
terms. Interrupt the reply after sending and verify that checking again makes
no second request to sign. Keep a second song playing while one catalog row is
unavailable. The artist’s check must leave the player on that song.

Use the [paired publication check](publication-comparison.md) to compare
approved profiles on the same clean Web or Product build. The guest timing
control is confined to the existing QA panel. Keep that panel off for normal
users. This comparison adds no server, configuration or storage migration.

For a fresh Studio profile, the
[registered-artist admission mode](bulletin-fresh-development.md#select-artist-admission)
uses canonical ownership to admit new artists automatically. Keep the global
release budget and Bulletin allowance sized for the same cohort. The
per-artist release limit and existing-profile behavior are defined in that
profile reference. The candidate uses the current v6 binding and requires
reviewed code rollout rather than a new key domain or a profile rewrite.

The [0.1.105 coordinated candidate](studio-autonomous-delivery.md#product-01105-coordinated-capacity-candidate)
uses the existing v6 binding and requires a matched API/custody/Web/Product
rollout with separately reviewed storage capacity and preservation of history.
The [22 December coordinated rollout evidence](../backlog/implementation/evidence/studio-0.1.105-server-rollout-2026-12-22.md)
confirms the custody/API update, preserved v6 state and exact Web/Product
publication. Actual artist/device acceptance remains open.

The [0.1.106 prepared-audio capacity candidate](../backlog/implementation/evidence/studio-prepared-audio-capacity-2026-12-22.md)
requires compatible custody/edge images and matched Web/Product clients. Keep
the registered-artist profile, claim, queue, nonce and older renewal reserve.
The admission ledger may upgrade to v4 after a finalized quota check. Once it
does, retain compatible writer/recovery code or suspend publication during
rollback. No new environment variable, secret, mount, origin or scale setting
is required. The [22 December recovery rollout evidence](../backlog/implementation/evidence/studio-0.1.106-recovery-rollout-2026-12-22.md)
records the actual coordinated server/Web/Product activation, quota addition
and preserved draft. Live artist retry remains pending at this checkpoint.

The active Studio publisher paths are tracked in `services/api/fly.custody.toml`.
The [8 December publisher activation](studio-autonomous-delivery.md#registered-artist-admission-activated-on-8-december-2026)
binds those paths to v6 on custody and both public API edges. Future server
updates use the v6 profile and its queue with the matching active key secret.

The [0.1.107 public-asset reservation candidate](../backlog/implementation/evidence/studio-public-asset-capacity-2026-12-22.md)
continues the same release after the 0.1.106 audio recovery. It may upgrade the
admission ledger to v5 after verifying the measured cover or metadata graph.
Retain v5-compatible custody and recovery tools once that reservation is
persisted. Recheck finalized quota and ready audio dependencies before the
matched rollout. Existing environment variables, secrets, mounts, origins and
scale settings support this change. The [22 December 0.1.107 rollout](../backlog/implementation/evidence/studio-0.1.107-public-asset-rollout-2026-12-22.md)
verifies matched deployment and retained audio. Actual full-release retry and
device playback remain open.

The [0.1.92 coordinated delivery candidate](studio-autonomous-delivery.md)
binds the fresh namespace, runtime and publisher paths for this rollout.

Roll out the Web and Product clients together with the edge API and custody
version that serves the [artist capacity response](../reference/request-limits.md#artist-upload-limits).
Use a reviewed multi-release profile for the current artist runtime. Start
custody and verify that an expired or insufficient grant leaves the API
available to report the refill and blocks signing until the finalized grant
is sufficient. Validate the
[ordinary artist flow and retry](bulletin-artist-publication.md#resume-after-a-capacity-stop)
before recording hosted acceptance. For the shared writer candidate, include
a [mid-publication quota stop](bulletin-artist-publication.md#when-the-shared-writer-runs-out-mid-publication)
and a restart with two consenting artists. Verify the second can finish once
the cursor is settled, the first resumes the same draft, and their retained
files fit the [private queue](streaming-publication.md#queue-retention).
Preserve the existing volume and all unresolved records across the upgrade.

For [reviewed preparation removal](streaming-publication.md#review-a-stopped-preparation),
deploy custody before the matching Studio. Forward the authenticated JSON
request body and the exact HTTP status. Disable body logging and caching
on job routes. An older client cannot confirm removal with the new API.
The new Studio hides removal against an older API. It reads legacy job IDs
and adds a local revision to new handles. Drain outstanding browser work
before reverting clients that only recognize bare IDs. Pause manual cleanup
before rolling custody back because older workers lack the review check.
Test a stale review, a provider veto and a confirmed removal on disposable
drafts. Verify that a veto preserves the original and the prepared files.

For the early capacity check, update custody and the public edge before the
clients. The edge must forward cancellation after the authorization body
arrives. Test a disconnect during the check and an immediate retry with one
free upload slot. A token already issued can still use its ordinary quota
window. Earlier clients omit the fingerprint and earlier servers can ignore
it. Rolling the clients back disables the early check without changing saved
jobs, admission records or writer credentials.

## Dedicated Product artist setup build

The [artist setup procedure](../how-to/create-artist-runtime-on-product.md)
owns the separate `dotify-test01.dot` 0.1.91 candidate and its delivery evidence.
It uses the signed Product Host path on Paseo Asset Hub, the tracked CDM version-4
bindings and a separate artifact/config pair. It needs neither a Dotify API route
nor hosted service settings. Any later publication uses the reviewed Product
artifact and storage budget.

## Selected-artist onboarding prerequisite reader

The [read-only candidate procedure](../how-to/check-artist-onboarding-prerequisites.md)
uses explicit public native/EVM RPC endpoints and the tracked deployment/CDM
files. It introduces no environment variable, hosted setting, secret or storage
mount. Direct finalized factory reads cover only the selected artist; a successful
report does not update publication quarantine or establish global pending-runtime
coverage. For development resets, global discovery is outside the onboarding
prerequisites under the reset policy. Deployment attestation and identified
signing remain required.

The operator reader's PAPI 3.3.0 alias is separate from the frontend dependency.
Its v2 report resolves native-to-Ethereum block identity before pinned reads;
see the [reader procedure](../how-to/check-artist-onboarding-prerequisites.md).
This changes the local operator dependency/setup, not any deployed component,
service namespace, key profile or publication setting.

## Studio support agreements and Room privacy

Roll out the signaling service with Room announcement protocol 1 before the matching Web and Product clients. The default Room tip review sends only the runtime and recording when the track has no host share. The signaling service must accept this track-only request, and the client does not retry it with wallet details on an older server. Updated clients require protocol 1 for an opted-in announcement. Updated servers require the per-tip disclosure key before posting to chat. During a mixed-version rollout a payment can succeed while the announcement is unavailable. When reverting clients, keep the permission check on the signaling service.

Deploy the matching signaling service before clients that recheck the payout
account at wallet handoff. No new key, grant, origin or schema is required.
Rehearse a host account change, a disconnect during review and a late
confirmation after a track change with disposable identities. Verify the
old account unlinks, the guest sees the revised split before approval and
the saved receipt reopens only on the original work. Keep live transfers
and artist policy activation subject to their own approval. A server restart
drops Room state and pending chat permissions. It cannot revoke a signed
proof or a submitted payment.

Exercise Studio agreement import and export with synthetic beneficiaries. Check that the artist can read a compatible finalized rule before enabling activation. A policy activation is a separate artist-authorized transaction and survives a Web rollback. The worksheet, agreement files and host-selected setlist are private local exports. Exclude these files and announcement keys from operator logs and support bundles. The [contribution design](../design/native-contributions.md#two-party-support-agreements) describes the external visibility of signatures, reads and native payments.

## Direct CASH rehearsal build

`VITE_DOTIFY_CASH_TRIAL_DIGEST` is an optional build input for an approved Product
DevNet rehearsal. Leave it unset for regular deployments. The digest is public
in a rehearsal bundle. The [rehearsal procedure](product-devnet-deployment.md#direct-cash-rehearsal)
owns the private plan, its build binding and the device validation steps.
