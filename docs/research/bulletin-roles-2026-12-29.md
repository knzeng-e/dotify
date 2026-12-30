# Who publishes the app, stores a track and keeps it available?

Decision for the [1.2.0 planning target](../backlog/implementation/listening-and-publication-readiness.md#storage-roles-and-verification),
29 December 2026. This extends the [6 December storage review](polkadot-storage-and-artist-publication-2026-12-06.md).
The [network observations](../backlog/implementation/evidence/bulletin-roles-2026-12-29.md)
cover public metadata only.

**Separate app delivery, artist upload and conservation.** A musician should be
able to go offline after publishing. A listener should still hear the track
and the artist should still decide who can request a key.

## What changes hands?

| Action | Authority in the current path | Candidate change and acceptance test |
| --- | --- | --- |
| Release the Product | Dotify signs the DotNS records. Its deployment tool uses a separate pool for the application blocks. | Keep one operator for app delivery. Check the package and icon independently of the music catalog. |
| Publish a track | The artist approves the terms and runtime registration. Studio admits a draft against the **music service writer**. Custody prepares and stores authenticated encrypted audio, public cover and metadata. | Test an opt-in artist storage allowance on Product. Preserve the service path on Web. Choose the writer explicitly before reserving a draft. |
| Keep data available | Both current inventories depend on expiring authorization and retention windows. The read-only operator check can evaluate another account. | [Use the artist’s grant](../operations/artist-renewals.md) after their approval. A dedicated service account can only cover its own explicitly sponsored registrations in the reviewed path. Demonstrate a complete renewal before relying on it. |
| Authorize listening | The connected listener or Room host proves wallet control. Custody checks the artist runtime before delivering protected material. | Keep the [access boundary](proof-of-personhood-integration.md#authority-and-privacy-boundaries) independent of storage. No storage payer gains a key, a royalty share or artist privileges. |

One organization may operate several accounts. Giving every artist access to a
deployment key would join unrelated budgets and expose the app. A replacement
renewal account also cannot restore a lost key or recreate missing bytes.

## App delivery

In this project the [pinned deployment wrapper](../../web/scripts/product-devnet-deploy.mjs)
uses `@parity/polkadot-app-deploy` 0.20.0. Follow the signed record owner and
the `//deploy/0` pool in that implementation when reconciling a deployment.
The [general publishing guide](https://developers.polkadot.com/apps/build/build-and-publish/)
describes a standard CLI flow. A single operator in that workflow need not mean
a single on-chain storage budget here.

An update can reuse existing chunks. Only changed chunks require a new store
in that case. The live app still needs **every** outer block reachable from
the storage root and the separately referenced icon. Reusing an old chunk
can make it the first dependency to expire. Keep an inventory for each
supported root and deduplicate only identical dependencies.

## What an artist allowance can do

The [Host allowance model](https://developers.polkadot.com/apps/concepts/allowances/)
and [allowance RFC](https://github.com/paritytech/trinity-user-agents/blob/797943cfab3f41a8d9a6c3e785bc625e5798ec9e/docs/rfcs/0010-allowance.md)
separate resources by user, Product and system. In the reviewed
[allocation interface](https://github.com/paritytech/trinity-user-agents/blob/797943cfab3f41a8d9a6c3e785bc625e5798ec9e/rust/crates/truapi/src/v01/resource_allocation.rs),
`requestResourceAllocation([{ tag: "BulletinAllowance", value: undefined }])`
can request allocation in advance. It takes no destination account. A successful
allocation cannot top up the existing service writer. It conveys no consent
to publish a particular track, no automatic signing permission and no
guarantee of a separate renewal budget.

Dotify pins Product SDK 0.45.0, Host 0.34.0 and TrUAPI 0.31.0 in the
[Web lockfile](../../web/package-lock.json). The [Host bridge](https://github.com/paritytech/product-sdk/blob/a9b8cec471abe5fdf5fa6ee13b4cb8d481db2b9e/product-sdk/packages/host/src/truapi.ts)
also exposes preimage submission. The reviewed
[Host writer](https://github.com/paritytech/trinity-user-agents/blob/797943cfab3f41a8d9a6c3e785bc625e5798ec9e/rust/crates/truapi/src/runtime/bulletin_rpc.rs)
uses a store call. A returned hash alone cannot satisfy Dotify’s
[configured CID writer](../../services/api/src/services/bulletinPapiTransport.ts)
and [receipt checks](../../services/api/src/services/bulletinReceipt.ts).
The pinned Cloud Storage client also needs a signer. A capability in public
source or a passing codec test does not identify a shipping device’s account.

### Smallest useful Host experiment

The [30 December candidate](../operations/artist-renewals.md#verify-the-artist-signer-on-disposable-blocks) takes the direct Host chain path with the account verified before and after the wallet prompt. The installed DevNet descriptor predates the separate `DataRenewal` pallet. The candidate binds the live runtime metadata to two reviewed encodings and checks the signed call independently. It uses disposable blocks only. The supported shipping Host and the actual quota debits still require the following checks.

1. On a named mobile and Desktop build, let an artist choose to try personal
   storage. Show what will be written and who keeps it available. Exercise
   `Rejected`, `NotAvailable`, unsupported transport, cancellation and timeout
   before any store. Keep the draft and require an explicit choice to use
   another writer. Never debit a second account on a retry.
2. On `Allocated`, identify the actual signer, network and finalized grant,
   including both byte counters and expiry. Compare to the artist-selected
   Product account and service writer independently. Treat any ambiguity as
   unresolved. Reserve a bounded synthetic graph with space for recovery.
3. Prove raw and DAG-PB blocks, BLAKE2b-256 digest, exact bytes and root links.
   Obtain finalized call, signer, nonce, event and position evidence for each
   block. Reconcile a lost acknowledgement and a second artist’s simultaneous
   draft. Stop if the Host cannot produce equivalent evidence.
4. Verify independent retrieval, key denial and authorized playback on a cold
   Web client and Product. Test interrupted foreground execution. Reconcile the
   conservation inventory before allowing an artist to leave. Keep the
   service path until these checks pass.

## Renewal can outlive the writer

The [renewal guide](https://developers.polkadot.com/reference/apps/infrastructure/bulletin-chain/renewal/)
covers a signed registration for retained content and the individual parts
of a multi-block upload. The reviewed [Paseo runtime](https://github.com/paseo-network/runtimes/blob/c5b5fea52b3dc6cd5c9f476c8e95f923547b4bd5/system-parachains/bulletin-paseo/src/lib.rs)
matches the observed spec version. Its [lockfile](https://github.com/paseo-network/runtimes/blob/c5b5fea52b3dc6cd5c9f476c8e95f923547b4bd5/Cargo.lock)
pins the following behavior. Matching versions alone do not attest the live binary.

- [Registration](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L270-L289)
  checks the signed payer and the stored item. An authorized payer may differ
  from the original uploader. Reconcile existing registrations first. A second
  registration for the same digest can fail even after a positive eligibility read.
- [Capacity checks](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L576-L610)
  apply payer and network limits to renewed bytes. New storage, permanent
  storage and operation headroom are distinct. The reviewed
  [transaction checks](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/transaction-storage/src/lib.rs#L1331)
  use operation headroom for priority. Dotify conservatively budgets one
  operation per distinct block before considering a whole pass viable.
- The [operator check](../operations/bulletin-conservation.md#test-a-separate-renewal-account)
  measures one window. Each eligibility query sees the same starting state.
  A registration still needs a finalized receipt, and continued retention
  needs a funded, authorized payer at later renewals. Keep watching both
  clocks. A delivered gateway response can outlive a position on Bulletin.

For the first experiment use a one-time registration (`renew`) well ahead
of expiry. It prepays the next window and takes effect at the boundary.
An immediate copy (`force_renew`) starts a new window straight away. It
has different timing and can duplicate an existing copy. Recurring
registration (`enable_auto_renew`) prepays the first cycle, then needs
authorization and capacity for subsequent cycles. A later failed charge
can end coverage. The reader models eligibility for the first operation
only. Reconcile results before retrying or enabling any recurring policy.

A periodic **reader** can reconcile new roots, alert on missing positions and
forecast the next grant or block deadline. It should detect a stalled reader
as well. A separate bounded signer would register eligible items and reconcile
receipts and automatic renewals. Require caps, duplicate suppression, a stop
control and explicit authorization before turning on writes. Keep independently
recoverable ciphertext and key material. A cache hit or a renewal script alone
cannot provide recovery.

## What stays in Dotify

Move public reads, planning and opt-in writes closer to the artist where the
Host supports them. Continue to verify signed requests, policy changes and
withdrawals in [custody](../../services/api/src/services/chainAccess.ts).
Moving a shared key into the downloaded Product would expose every protected
track. Any future replacement needs independently verified policy enforcement,
recovery, revocation and no reusable client secret. Room signaling and
multi-device audio remain separate responsibilities.

Keep music on the measured Bulletin path while it meets the upload, retrieval
and recovery tests. Measure the complete encrypted graph, including covers,
metadata, manifests and redundancy. An average song size cannot establish a
budget. For larger works or video, compare a synthetic encrypted workload on
[Capacity](../backlog/capacity-media-feasibility.md) against that baseline
before choosing a provider, cache policy or fallback. No video migration is
part of this decision.
