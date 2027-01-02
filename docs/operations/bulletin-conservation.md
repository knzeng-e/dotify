# Check declared Bulletin retention

For six- and twelve-month estimates on a complete catalog plan, see
[per-artist sizing](artist-renewals.md#size-the-rolling-budget).
The read-only command stays separate from the optional signing process.

The separately approved [0.1.78 application rollout](../backlog/implementation/evidence/product-0.1.78-rollout-2026-11-06.md) performs bounded immediate one-off renewal of its retained dependencies, with durable intents and independent canonical expiry/byte readback. It does not add a writer to this read-only command, activate a scheduler or conserve every historical graph. Its cumulative future floor is 391 transactions / 131,511,566 bytes; older example floors below are not current defaults.

The final check examines **every declared dependency**, account authorization
and renewal quota at one finalized block. A fresh app/root does not renew its
children. The command has no signer, submission method, scheduler or automatic
repair. It changes no custody profile, release, admission or account cursor.

Use separate plans for the Product pool and the music writer. Check the
[age of each report](#check-the-age-of-a-conservation-report) separately. A green report means only that
the selected RPC reports retained metadata and enough quota for the declared
scope. It does **not** prove retrievable bytes, complete inventory, recurring
renewals, an independent backup, key recovery or an artist-facing availability
commitment. Monitoring activation and those remaining gates are separate work.

See the [0.1.112 inventories](../backlog/implementation/evidence/bulletin-catalog-conservation-2026-12-28.md)
and the [follow-up checks](../backlog/implementation/evidence/bulletin-conservation-2027-01-01.md)
for an example of missing storage positions, an inactive grant and a separate operation shortfall.

## Prepare the inventory

For the two disposable Studio directories, follow the separate
[artist receipt review](artist-trial-receipts.md). Its five generated blocks
do not belong in a release or Product plan.

Create an owned `0700` directory and a regular owned `0600` JSON plan, without
symlinks/hardlinks. Never include a seed, content key, signed request or credentials.
Use this shape; replace the account, root and dependency entries with verified
publication inventories, not examples or a current root alone:

```json
{
  "schema": "dotify.bulletin.conservation-plan.v1",
  "identity": {
    "genesis": "0xe101f0fa4627d29a257645e02be86d80378fea1a2bf8fa6a918d150ebc760a59",
    "account": "PUBLIC_STORAGE_ACCOUNT"
  },
  "retainedReserve": { "transactions": 311, "bytes": "93634213" },
  "warningBlocks": 20000,
  "criticalBlocks": 5000,
  "sources": [
    {
      "id": "app:version",
      "kind": "application",
      "root": "CANONICAL_CID",
      "blocks": [{ "cid": "CANONICAL_CID", "bytes": 271 }]
    }
  ]
}
```

The example reserve is the conservative 0.1.74 candidate floor, **not a default
or an authorization**. Read the latest verified rollout and reviewed obligations
before selecting it. Thresholds are explicit block counts, not inferred calendar
days. Allow time for operator response, account reauthorization and verification;
do not promise a deadline in hours from an assumed block rate.

List the root **and all transitive blocks** of each retained application,
diagnostic, audio graph, cover and metadata graph. Keep each source's association
even when CIDs are shared. Account for older trials and still-retained versions;
an inactive queue or superseded domain record is not permission to delete an
obligation. Review completeness against Product journals, lab journals, custody
media/public-asset inventories and the prior reserve ledger. This command does
not discover omitted sources or import a whole seed-bearing custody profile.

Canonical CIDv1 raw/DAG-PB with SHA-256 (Product) or BLAKE2b-256 (media) is supported.
Shared CIDs are deduplicated for reads and must agree on size. Plans contain at
most 256 sources / 8,192 dependency references; each declared block is at most 1 MiB (including Product CAR chunks).
The required renewal reserve is the greater of the known unique dependency total
and the **existing global floor** for each counter. The floor must already cover
these known obligations; it is not an additional disjoint allocation. Never lower
it just because this plan is incomplete, nor treat this report as permission to
prune a ledger or change a writer's remaining allowance.

## Expand a reviewed plan

From `services/api`, run `npm run build` with the pinned Node 22 dependencies.
Start with the plan above, preserving earlier sources, reserve and thresholds.
Only the two expansion commands accept `"sources": []` in a starting template.
They require canonical absolute paths, private files and private directories as
above. Use a new destination for each run. Keep both inputs and outputs out of
source control. Only use output after exit 0. Check the source and unique block
counts, then run the [finalized check](#run-the-check).

### Music catalog

Use the reviewed public export for the target build. For example, copy
[`product-devnet-catalog.json`](../../web/fixtures/product-devnet-catalog.json)
into the private directory with mode `0600`. Verify its indexed block and
registrations independently against the intended catalog. A boot snapshot can
omit later publications or previously withdrawn tracks.

```sh
npm run --silent bulletin:catalog-plan -- /PRIVATE/music-template.json /PRIVATE/catalog.json https://REVIEWED_BULLETIN_RPC /PRIVATE/music-plan.json
```

The [catalog reader](../../services/api/src/services/bulletinCatalogPlan.ts)
requires one complete page with a matching total and no next cursor. It
includes every supplied track, even an inactive one, under IDs derived from
the runtime address and content hash. It checks standard or compact audio,
`release.json` and the artwork directory when present.
An unsupported reference, incomplete page or unavailable index
stops the run. Never remove an affected track to make the check pass.

The [directory traversal](../../services/api/src/services/bulletinDirectoryInventory.ts)
uses the explicitly selected credential-free HTTPS origin and checks the
Bulletin genesis. That provider sees the requested index CIDs and the
operator’s network address. The reader requests only DAG-PB directories and file
indexes, verifies their CIDs and follows all links. For a raw leaf its parent
records the expected byte length. No raw files, manifests, keys or segments
are downloaded. The traversal checks link sizes and supported paths. It
cannot establish file contents or authenticate the artist’s registration.
Each read has a ten-second limit within a two-minute run.

### Generated artwork

Studio registers `dotify:cover:<lowercase content hash>` for generated
artwork. The variants list must be empty or contain just that reference.
The plan then has an audio source and a `metadata-no-cover` source. There is
no artwork index to request. An uploaded cover requires the usual audio,
cover and metadata sources. Never relabel one kind of inventory to replace
the other. Resolve conflicting prior commitments for the same recording
before allowing a new index read. Keep unrelated historical sources in the
reviewed template.

### Product package

At verified delivery readback, keep the exact binary outer storage index
(`storageCid` before CAR reconstruction), the raw icon and the reviewed
`readback.json` in a private directory. The [offline importer](../../services/api/src/services/bulletinProductPlan.ts)
uses the published version, storage and icon CIDs, CAR length and count of
verified outer blocks. Check the deployed DotNS records separately.

```sh
npm run --silent bulletin:product-plan -- /PRIVATE/product-template.json /PRIVATE/readback.json /PRIVATE/storage.pb /PRIVATE/icon.png /PRIVATE/product-plan.json
```

The command verifies the SHA-256 index, ordered raw chunk sizes and BLAKE2b-256
icon. It counts repeated chunks once and preserves the icon as a separate
source with its own deadline. Blocks inside the CAR are covered by its stored
chunks. Providing the inner site root instead of the storage index fails.
The command makes no network requests and does not recheck the CAR payload.

Both builders refuse conflicting IDs or sizes and preserve every prior
source. If a published root changes under the same ID, retain the previous
entry under a distinct historical ID before expanding again. The existing
inventory bounds apply to the combined plan. A failed run leaves earlier
plans untouched. Discard any incomplete new output and investigate the cause
before choosing a fresh destination.

## Run the check

From `services/api`, using the pinned Node 22 dependencies:

```sh
npm run build
npm run --silent bulletin:conservation -- /PRIVATE/plan.json wss://EXPLICIT_REVIEWED_RPC
```

Choose the endpoint explicitly; `wss:` without credentials/query/fragment is
required. There is no environment fallback or production activation. The command
never loads application configuration, a seed file, `MNEMONIC` or a writer.
Preserve stdout as a private report; stderr contains only a fixed safe failure
message. The existing custody UID can run this without stopping the service,
because the plan is independent and only read operations are performed. This PR
does not install a plan or recurring job on Fly or add an HTTP/health endpoint.

| Exit | Meaning                                                                          | Operator action                                                                    |
| ---- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 0    | Declared metadata and quota above both thresholds                                | Record block/hash; still verify inventory completeness and separate recovery gates |
| 2    | Block or account deadline within warning threshold                               | Prepare a bounded reviewed renewal / account authorization operation               |
| 3    | Critical/expired/missing/unknown dependency, account or insufficient quota       | Investigate immediately; do not advertise conservation as healthy                  |
| 1    | Invalid inputs, wrong network, unavailable head/runtime, timeout or cancellation | No valid current report; investigate and repeat the read-only check                |

Read `sources` first. Each row gives the worst dependency severity, counts by
state, and the CID and expiry of the earliest known dependency. An unknown
expiry can be earlier. Use `blocks` to identify every affected source, including
shared dependencies. A missing position means the finalized storage index
does not confirm retention. A gateway may still serve the bytes. Preserve the
original graph. For a registered track, [check all required archived graphs
against the reviewed plan](bulletin-track-backup.md), then verify
[audio authentication](bulletin-published-audio-check.md) before planning
any recovery. An account grant alone cannot restore a missing position.

Check `authorizationState` separately. An explicit empty runtime grant is
`inactive`. A returned grant at or past its deadline is `expired`. An unreadable
response or an older null snapshot is `unknown`. Only an `active` grant can
cover the renewal reserve. Compare `remainingTransactions` and
`remainingRenewBytes` with both floors. `remainingStoreBytes` describes new
storage and may be absent from older snapshots. A critical account alert can
coexist with healthy source rows.

Block and account clocks are independent. Unknown/missing data is never green.
Permission read/encoding errors yield unknown authorization and a critical report;
individual dependency errors yield `unknown`. A failure to establish network,
head, runtime or retention period aborts the whole report. The run uses one
finalized hash, checks hash algorithm/codec/digest/size and bounds concurrency to
four reads, each read to ten seconds and the live run to sixty seconds. It trusts
the selected RPC's finalized chain data; it does not validate a light-client proof.
No raw payload, balance, nonce, transaction or signature is requested.

For reproducible offline assessment of a separately captured snapshot:

```sh
npm run bulletin:conservation -- --snapshot /PRIVATE/plan.json /PRIVATE/snapshot.json
```

Snapshots use `dotify.bulletin.conservation-snapshot.v1` and the exact plan
identity; inspect the schema in `bulletinConservation.ts`. They contain finalized
head/hash, authorization counters and per-CID observations. An offline report is
only as current and trustworthy as that supplied snapshot. It does not contact
the network or refresh an old deadline.

## Check the age of a conservation report

An unchanged response can look healthy long after its provider stopped
receiving blocks. Keep a separate local status for each reviewed inventory,
including separate Product and music directories. The one-shot command and
`--snapshot` never update this status.

From `services/api` after the build, create an empty, owned directory on
reliable local storage. Use canonical absolute paths without symlinks. The
private plan file stays outside that directory. The following commands show
one Product inventory. Run initialization only once for a new plan.

```sh
mkdir -m 700 /PRIVATE/product-health
npm run --silent bulletin:conservation -- --init-health /PRIVATE/product.json /PRIVATE/product-health
npm run --silent bulletin:conservation -- --observe /PRIVATE/product.json /PRIVATE/product-health wss://EXPLICIT_REVIEWED_RPC
npm run --silent bulletin:conservation -- --health /PRIVATE/product.json /PRIVATE/product-health
```

- Initialization creates `health.json` with mode `0600`. Exit 0 here means
  the directory is ready. Its first report is `unknown` until an observation
  succeeds. A changed account, network, threshold, reserve or ordered
  dependency list needs a separate reviewed state directory.
- Only `--observe` in this sequence uses the network. The selected RPC sees
  the account and storage lookups. A bounded session reads the declared
  dependencies, grant and [block time](https://paritytech.github.io/polkadot-sdk/master/pallet_timestamp/pallet/type.Now.html)
  at one finalized hash. The read has a 60-second limit and ten seconds per
  request. No signer, storage transaction or subscription is involved.
- `--health` reads local state. Neither it nor a new process refreshes a
  previous pass. Check age, time since head progress and finalized block age
  must each stay below 30 minutes. A block over one minute ahead of the
  operator clock also fails. Check the clock before trusting these limits.

For observations and health reads use the exit codes above. The summary
identifies `dependencies`, `authorization` or renewal `reserve` concerns.
Run the detailed one-shot check privately to identify the affected sources.
Treat exit 1, missing output and any `unknown` result as an alert even when
the prior timestamps are present.

| Reason | Next check |
| --- | --- |
| `checking`, `check-failed`, `unobserved` | Check the observer, plan, endpoint and last exit before trying again. |
| `check-stale`, `head-stalled`, `block-stale`, `clock-invalid` | Verify operator time, the last run and a recent finalized block with an independent provider. |
| `head-regressed`, `head-conflict` | Investigate conflicting data. Repeating the old head cannot clear the alert. Verify a later finalized block. |

A check marks its start before connecting. A failed read retires the pass.
A successful atomic save commits the observation. Cancellation during final
persistence can leave a completed save, so check both exit status and local
health. A crash can leave `health.lock` or an unfinished temporary file.
Confirm no process still owns the directory, retain the evidence and start
a separate directory for the verified plan. Never automatically clear a lock
or initialize on a read failure. Preserve the last trusted head for comparison.

The local status contains digests, finalized head and timing data, and
aggregate results. The checksum catches accidental damage. This model trusts
the operator, clock, private storage and selected RPC. Restoring old state
also restores its history. Neither the digest nor a green exit proves an
independent backup, playback or actual renewal. No periodic process or external
alert destination is installed. To stop using the status, stop invoking these
modes. Ordinary read-only checks and previously stored recordings are unchanged.

## Test a separate renewal account

Use this optional, live, **read-only** check to answer whether one payer could
cover the declared set in one window. Build from `services/api` as above.
Use a public prefix-42 SS58 account. Keep the report private. The chosen RPC
can see the account and content identifiers in these queries.

```sh
npm run --silent bulletin:conservation -- --renewal-account PUBLIC_SS58_ACCOUNT /PRIVATE/plan.json wss://EXPLICIT_REVIEWED_RPC
```

The command checks the plan’s network and preserves its sources and entire
reserve floor. `inventoryAccount` identifies the original plan. All grant
checks in this report apply to `renewalAccount`. Run the usual inventory
check separately for the original writer. Never sum two grants or assume the
plan covers other commitments of a proposed payer. There is no snapshot mode
for this check. It allows up to 120 seconds for live reads.

Read `dotify.bulletin.renewal-check.v1` in this order.

1. Check the genesis and finalized hash. `inventory.sources` lists each root
   and the number of other blocks. Count shared CIDs once using
   `inventory.uniqueBlocks` and `inventory.bytes`. Confirm completeness from
   deployment and publication records before drawing conclusions.
2. Review `blocks` in expiry order. A block without a confirmed retained
   position gets `not-retained`. A pre-existing registration gets
   `registered`. Reconcile its owner and renewal history separately before
   proposing a write. `unknown` requires a fresh check. Do not retry a refused
   or ambiguous operation blindly.
3. For each remaining block the reader asks
   `BulletinTransactionStorageApi_can_renew` about **that digest alone** at
   the same block hash. Every `eligible` result starts with the same full
   remaining budget. No balance is held or spent. For the entire set check
   the active grant, the payer’s renewal bytes, global renewal headroom and
   Dotify’s conservative operation reserve in `checks`. The counters in
   `shortfall` express these distinct constraints. A null payer deficit means
   there is no confirmed active grant. A network limit cannot be remedied
   by adding a personal allowance.
4. `nextKnownDeadline` is the earlier of grant expiry and earliest known
   content expiry when both exist. Subtract the plan’s warning margin to get
   `warningAt`. These are **block heights**. Act immediately on missing data,
   a lapsed grant, insufficient headroom or a failed check even if the warning
   block is in the future. The exit codes above apply. A known registration
   prevents an all-new pass and is critical for this scenario.

For the [0.1.112 example](../backlog/implementation/evidence/bulletin-roles-2026-12-29.md#why-23-blocks),
all 23 queries succeeded and the aggregate report was critical. To prove a
renewal, independently reconcile the finalized registration, subsequent expiry
movement and cold retrieval. This command never performs those writes.

## Next conservation gates

Before any recurring activation, reconcile **all** historical obligations and
produce an exact reviewed plan, demonstrate a live metadata check and bounded
payload retrieval, then connect alerts to an explicitly selected operator. A
separate writer needs immutable transaction/byte caps, shared-account exclusion,
durable submission intents, finalized receipt readback and no ambiguous retry.
Verify off-volume restoration of encrypted blocks, inventories and compatible
key/nonce state before claiming recovery. A second copy on the same disk or a
reserved quota counter does not satisfy these gates. No renewal is sent by this
implementation, test suite or report.
