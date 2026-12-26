# Prepare fresh Bulletin development publication

Use [ADR 0047](../adr/0047-fresh-bulletin-development.md) with the bounded profile
in [ADR 0046](../adr/0046-bounded-multi-release-admission.md). The owner chose to
stop recovering old test drafts and start publication in a new key domain.
This command prepares private files; it does not stop custody, install a key,
select the new profile, create a runtime or submit transactions.

## Current bounded development activation

[Web/Product/API 0.1.81](../backlog/implementation/evidence/product-0.1.81-rollout-2026-11-08.md)
activates two complete new releases globally under the separately approved
allowance. Custody and the key-serving edge API replicas use identical active v3
mapping with v2 retained. Neither a repeat of this initializer nor deleting its
journals can replenish that allowance. Actual ordinary artist acceptance remains
open under #407; the generic preparation/approval boundaries below still apply.

## Review the new input

Build the API and run as the owner of the private persistent state (UID 1000 in
custody). Use a canonical mode 0700 parent and an **absent** destination. Supply
one private mode 0600 JSON request. This shape is illustrative, not an approved
live budget:

```json
{
  "schema": "dotify.bulletin.fresh-development.v1",
  "destination": "/app/.data/bulletin-development-new",
  "retiredKeyVersions": ["dotify-content-key-v2"],
  "accountNonceFloor": 1120,
  "profile": { "replace": "complete reviewed fresh multi-release publisher profile" }
}
```

## Select artist admission

`profile` is the complete publisher profile, with `releasePolicy` and without
`pilotScope` or `freshContentKey`. Its `directory` must be
`destination/publications`. Use one unused key version that follows every
version in the real vault and historical key inventory.

- For a curated profile, add the approved owner and runtime pairs to
  `releasePolicy.artists` with that key version.
- For self-service Studio, set `releasePolicy.artists` to an empty array and
  set `releasePolicy.registeredArtists` to
  `{ "chainId": 420420417, "keyVersion": "dotify-content-key-v5" }`, using
  the actual chain and new key version. The API validates the signed account
  and verifies that the artist runtime belongs to it before the publisher
  reserves capacity. Each release claim records that verified owner. A new
  profile can include `registeredArtists.maxReleasesPerArtist` (a positive
  integer up to `releasePolicy.maxReleases`). The limit defaults to one new
  complete release per verified owner, across all their runtimes. Choose the
  limit alongside the global budget and the expected artist cohort.

Both modes share the reviewed release count and configured base byte and
operation allowances. The registered-artist mode makes that capacity available to any artist
with a verified runtime on the configured deployment. Use a fresh publisher
profile with capacity for multiple releases to exercise the full flow. The
initializer leaves runtime creation to the ordinary wallet flow.

Each artist reservation covers audio, cover, metadata and their configured
retry/renewal envelope. Before the first durable claim the candidate reads
finalized writer authorization and both byte counters. It reserves the full
new release plus the remaining budgets of every unfinished admitted part,
actual renewal costs for ready parts and `priorRenewalReserve`. Concurrent
claims share an atomic admission tail. While storage is in progress, the last
stable inventory may conservatively overestimate the remaining work. The
writer reserves the other admitted parts during each storage session and
rechecks actual graph, quota, retention and nonce evidence before submitting.
A quota read failure or shortfall leaves no new claim. Reservations are local
to the sole configured publisher; an external writer must be excluded.

For registered artists, each configured part budget is an initial reservation.
If a validated prepared audio, cover or metadata graph exceeds its budget,
the sole custody writer can reserve the larger measured byte and operation
counts, within the existing file and graph bounds. Under the admission tail it
checks finalized authorization and the proposed full reservation, including
all other admitted parts and the prior renewal floor, before persisting the
exact graph root, byte count and operation count on the release claim. The
base budget remains a floor in each dimension. An enlarged graph reserves two
additional attempted stores, each bounded by the maximum block size, to allow
a limited retry of its same immutable blocks. The ledger upgrades to v4 for
an enlarged audio reservation, and to v5 for its first enlarged cover or
metadata reservation. A shortfall preserves existing claims and prepared audio
and leaves a new public part unclaimed. The stored root and counts must match
on every retry and in any resulting inventory. The artist and global base-slot
counts remain the same. Listed-artist and single-pilot profiles retain their
fixed per-part bounds.

Keep compatible custody and recovery code once a v4 or v5 ledger exists.
An older image refuses an unsupported schema. Preserve the ledger and suspend
publication if a rollback requires an incompatible writer. Keep the v6 profile
and the current admission ledger. The existing extension procedure continues
to add exact release slots while retaining every prepared part reservation.

The first durable claim charges the whole release, including unfinished or
abandoned drafts. The same owner can resume that claim after reaching the
artist limit. Studio distinguishes exhausted artist capacity from the shared
publisher limit and preserves the draft fingerprint for an operator request.
A Bulletin grant refill belongs to the configured writer. An operator can add
one reviewed release for its exact owner and scope through the
[stopped-writer extension procedure](bulletin-artist-publication.md#prepare-an-exact-release-allowance-extension).
The extension neither changes other artists' limits nor grants on-chain quota.

Existing profiles without the optional field retain their original digest and
all historical claims, including multiple claims by the same owner. The
candidate applies the default one-release limit to subsequent base claims.
The profile remains bound to the private queue and inventory. Editing it in
place fails the binding check.

Keep `seedFile` at its existing installed path outside the new destination. This
is the Bulletin/DotNS signer, different from the new content-encryption master.
It is not opened or transferred by preparation. Keep old queues, inventories,
keys and receipts intact at their existing paths; no migration manifest or old
queue import is needed to prepare the new domain.

The account nonce above is **an old illustrative number**, not a current value.
Before activation verify fresh finalized nonce/authorization/quota and that all
account-sharing writers are excluded and pending submissions reconciled. Put the
reviewed nonce floor into the request. Keep every existing account obligation in
`profile.priorRenewalReserve`; at the 0.1.80 record the conservative floor was
431 transactions / 150,484,205 bytes. Recheck subsequent history; do not lower it
because the local queue is empty. Use representative graphs and a bounded
allowance for audio, cover and metadata, with room for retries and reservations
for renewal. Review the number of ordinary release slots and per-part and
aggregate caps against the finalized account authorization. A slot may be used
for any compatible source from an eligible artist space. Registered audio can
expand its base reservation under the finalized quota check described above;
the listed and single-pilot modes retain their fixed per-part bounds. The
initial profile does not require a first track, cover or audio fingerprint.

## Initialize once

In the built API image, working directory `/app`:

```sh
node dist/scripts/initializeFreshBulletinDevelopment.js /private/reviewed-request.json
```

Output:

```text
content-key.json        NEW version → random master secret; private, never log
profile.json            bounded profile + new version/master-digest binding
queue/                  fresh jobs, permanent nonce ledger and profile binding
publications/           fresh inventories, admission ledger and account floor
ready.json              sanitized result; zero network writes, not activated
```

The routine command output contains counts, version and profile hash, not the
new key. Do not put `content-key.json` in Git, a frontend variable, chat or a
command-line argument. Preserve/protect it through the existing private backup
and installation workflow. A same-disk copy is not disaster recovery. Existing
or partial destinations are refused; preserve failures for inspection and use
a new reviewed absent destination after understanding the cause.

## Install and test after review

Prepare the exact maintenance, matched Web/Product/API rollout and bounded
storage envelope before requesting operational approval. Use existing services and the
existing signer. Install the new content master through private secret input,
merging the new version into `CONTENT_KEY_MASTER_SECRETS` while retaining old
version secrets/`CONTENT_KEY_MASTER_SECRET` for existing catalogue reads. Set
`CONTENT_KEY_ACTIVE_VERSION` to the new version on the relevant custody/key-serving
roles together. The generated file contains **only the new mapping**; replacing
an existing multi-version map blindly would lose old keys. Do not log secret
values or put them in the public API role where not required.

Select these together on custody:

```dotenv
STREAMING_AUDIO_STORAGE=bulletin
PUBLIC_ASSET_STORAGE=bulletin
BULLETIN_PUBLICATION_PROFILE=/app/.data/bulletin-development-new/profile.json
STREAMING_STATE_PATH=/app/.data/bulletin-development-new/queue
CONTENT_KEY_ACTIVE_VERSION=dotify-content-key-v3
```

Unset the old `BULLETIN_PUBLIC_ASSET_POLICY`; the inline release policy replaces
it. Preserve other worker/auth/security/database configuration. A wrong active
version/master is refused **before transport/session or signer loading**. Deploy
clients from #410 or later so cover requests carry their release content hash.
The runtime/catalogue/wallet protocol is unchanged. Do not run the old publisher
alongside the new owner of the same Bulletin account.

Then choose **Publish a track** with the source, cover and details selected by the artist.
Verify wallet approval, catalogue readback and audible playback on Web,
Desktop and phone. Exercise the [refill and retry flow](bulletin-artist-publication.md#resume-after-a-capacity-stop)
against an intentionally limited test allowance before live acceptance. Do not use an
old saved test draft as the new acceptance case. Record actual timings, stores,
bytes, retries and retention. No automatic renewal is scheduled.

After first use, this new ledger is permanent. Rollback may disable new writes
or restore compatible code; it must preserve this queue, content master, receipts
and account progress. Never recreate an empty queue with the same new key or
restart a damaged historical writer to bypass an error. Production conservation,
protected denial/interruption and coherent key/security recovery remain broader
public-pilot gates; migration of abandoned development drafts is not one.
