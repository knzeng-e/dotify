# Manage Bulletin renewal for an artist

**Candidate for a supervised DevNet pilot.** Default off. [Measurements and open gates](../backlog/implementation/evidence/artist-renewals-2026-12-30.md) describe what has been tested. There is no hosted worker or automatic purchase of quota.

## What the artist agrees to

Offer six calendar months of sponsored renewal per accepted track in the pilot. Record the artist's agreement and the operator's budget approval before adding their runtime to the policy. State the term, the files covered, how to stop future sponsorship and who to contact. A year is an explicit alternative for future tracks after observing renewal costs. There is no automatic debit, revenue share or use of the artist's wallet allowance. Keep the master and an independent encrypted backup with separately recoverable keys.

1. Before the first upload, check the [publisher's admission policy](bulletin-artist-publication.md) and give the artist independent renewal limits. The registered-artist writer defaults to **one** release per artist when `maxReleasesPerArtist` is absent. Prepare a sufficient bound up front or use a reviewed admission extension. Never edit the bound writer profile in place.
2. On publication, the worker joins the confirmed catalog entry to the writer's durable claim and finalized encrypted audio, cover and metadata inventories. A draft, an orphan upload or a CID supplied by a browser cannot start a term. Each new active track within budget starts once, on its first accepted observation. UTC dates clamp to the final day of shorter months. A later publication leaves prior dates intact. Backfill starts at acceptance and needs a fresh review of the remaining network lifetime.
3. The Studio review reminds artists to keep their originals. With private status enabled, open **Tracks → Check renewal**. A wallet signature may authenticate the read. Only a recent matching observation with all dependencies under managed recurring registration qualifies as scheduled. Setup, review, recovery, unknown and ended are distinct. A date is a plan target, never a playback guarantee.
4. Withdrawing listening access takes effect independently. Keep existing storage terms through their end, including for withdrawn tracks. Stop sponsorship of new tracks by pausing admission and reviewing the policy. Retain all previously enrolled records. A change to the duration applies to new titles only. Extension, early cancellation by agreement and changes of owner require supervised reconciliation. There is no self-service extension.

## Size the rolling budget

Keep Product deployment, music upload and renewal sponsorship separate. The worker needs its own authorized account. Each artist has a track count, a block count and a byte limit per window. Existing terms take priority. The policy rejects duplicate owners or runtimes and totals above the sponsor ceilings. An over-limit release needs operator review even if the upload succeeded. Pilot enrollment is explicit. Public self-service still needs atomic admission of both upload and renewal capacity before publication.

From `services/api` build with `npm run build`. Use a [complete private music plan](bulletin-conservation.md) and an explicitly approved RPC. The RPC can observe the payer, content hashes and request origin. Prefer a trusted node. Keep results private.

```sh
umask 077
npm run --silent bulletin:conservation -- --artist-budget "$PAYER_SS58" "$PLAN" "$BULLETIN_WSS"
```

This command reads finalized metadata and never signs. Exit codes are 0 healthy, 1 incomplete, 2 warning and 3 critical. Inspect registration ownership and coverage separately from eligibility for a new registration.

* Count each unique content block once in the catalog. For example, two songs using the same cover block require one registration through the later term. Charge each artist's limit conservatively for dependencies they need, even when shared across artists. Never publish another artist's inventory. Different encodings of one digest require review.
* For a fresh graph, divide the term by the observed retention period at the nominal six seconds per block, round up and subtract the initial store window. Count the prepaid renewal once. Add one contingency cycle. Multiply each count by the unique block count and byte sum. Compare artist and catalog totals separately. Recompute from actual expiry heights for existing titles. Include upload, restoration, cancellation operations, delays and any fees separately.
* For activation, allow room for all eligible additions **plus** a full policy window on the sponsor. Check both account and chain renewal bytes. The worker also enforces a conservative transaction margin. Actual grant expiry is independent. Recheck and replenish before each grant expires, even if the long-term forecast is funded. The worker cannot issue grants.
* [Bulletin renewal](https://developers.polkadot.com/reference/apps/infrastructure/bulletin-chain/renewal/) operates per content hash. The [runtime calls](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L318-L384) prepay the first cycle. [Subsequent processing](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L491-L558) can lose the registration on failure. A counter reservation alone confers no retention.

## Prepare a single worker

Use one exclusive signer, journal and process per sponsor. No other user of its nonce. Use an owned private directory (0700), individual files (0600), absolute paths and durable local storage. Keep the signing seed outside both state and projection directories. The seed must be exactly 32 raw sr25519 seed bytes, never a phrase in JSON or an environment variable. The public prefix-42 account must match. Never use a Product deployment key, music writer, demo signer or artist wallet. The worker needs read-only access to the publisher profile and **data** inventories. Deny access to its signing key and content keys.

Example private policy shape. Replace every placeholder, validate network, addresses and limits, and use the actual registered artist and directory. The numbers are illustrative.

```json
{
  "schema": "dotify.artist-renewals.v1",
  "genesis": "0xe101f0fa4627d29a257645e02be86d80378fea1a2bf8fa6a918d150ebc760a59",
  "payer": "<dedicated SS58 account>",
  "directory": "/private/renewal/state",
  "statusDirectory": "/private/renewal/projection",
  "seedFile": "/private/signer/seed",
  "publisherFile": "/private/music/profile.json",
  "catalogFile": "/private/catalog/snapshot.json",
  "chainId": 420420417,
  "directoryAddress": "<lowercase 0x directory>",
  "maxBatch": 8,
  "maxBatchBytes": 4194304,
  "maxBlocks": 500,
  "maxBytes": 60000000,
  "artists": [
    { "runtime": "<lowercase 0x runtime>", "owner": "<lowercase 0x owner>", "months": 6,
      "maxTracks": 2, "maxBlocks": 500, "maxBytes": 60000000 }
  ]
}
```

Pre-create the optional projection directory separately. Use the same genesis and approved endpoint as the publisher. Supply a complete committed JSON catalog snapshot under five minutes old, refreshed atomically. Shared database deployments require a trusted snapshot exporter before activation. A stale, excluded or catching-up catalog blocks the pass. Use only a registered-artist publisher with a matching `publisher.json`, admission ledger and job receipts. Legacy titles without claims need audited reconstruction. Bound each pilot inventory to 64 titles and 8,192 dependency references including history. Count historical records in sizing. Benchmark scan time and partition by distinct sponsors before expanding. A shared hash must have one coordinator across partitions.

```sh
# Once only, with the state directory still absent. Creates the journal.
npm run bulletin:artist-renewals -- "$POLICY" --init
# Local lock, no seed read or network writes.
npm run bulletin:artist-renewals -- "$POLICY" --check
```

Review grant, terms, proposed writes, blockers and unmatched titles. Exit 3 requires attention, including outstanding proposed work. Exit 1 means incomplete. Exit 0 alone does not establish playback. After separate approval of the signer, terms and spend, use **one** of these modes.

```sh
# One bounded pass, then inspect and check again.
npm run bulletin:artist-renewals -- "$POLICY" --apply
# Alternatively, supervised foreground service, 60 seconds between passes.
npm run bulletin:artist-renewals -- "$POLICY" --serve
```

Each writing pass persists terms and the optional pre-write projection. Earliest expiries come first. A fresh registration check and explicit nonce precede each write. The worker saves the intent before signing, checks the finalized event and rereads the registration. The next pass reflects results in Studio. Stop and restart under lock to change policy. See [deployment settings](deployment-configuration.md#artist-renewal-worker).

## Monitor and stop

* Monitor process exit, last successful pass age, `last-pass.json` blockers, grant life, registration loss and all expiries independently. Warn at 20,000 blocks, escalate at 5,000 or immediately on missing data, stale evidence, conflict or refusal. Budget time for the whole queue. Passes stop starting writes after 240 seconds. Measure throughput before onboarding. Alert delivery requires an external monitor.
* Preserve `terms.json`, private inventories, receipts and the policy together off-volume. Never reinitialize a lost journal. After a crash confirm the process has stopped before reconciling its lock. An uncertain submission blocks further writes. A later confirmed matching recurring registration can settle a pending enable. Otherwise reconcile the signer nonce, finalized transaction, events and storage with an operator before any repair. Never resubmit blindly.
* Missing blocks need restoration from authenticated materials. Verify every CID, graph edge and key mapping, store under separately approved capacity and reread the entire graph. Treat a changed root as a new artist-approved publication with migration of prior access. A gateway response cannot prove retention.
* At term end the worker disables only registrations it manages with no remaining covered reference. An outstanding first prepayment must run first. Keep the signer authorized and the worker running until all due cancellations are confirmed. **Stopping the process does not cancel on-chain renewals.** An outage can extend spending beyond the target. Bound network grants, audit them independently and keep a manual recovery owner. Confirm the last relevant registration is gone before retiring state.
