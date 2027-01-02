# Confirm one artist’s catalog entry

Use this private check after [storage is covered](artist-funded-recordings.md#follow-one-recording)
and the artist has submitted the recording to their runtime. A receipt for storing
audio cannot tell the artist that listeners can find it.

## Before reserving the artist’s allowance

The private writer checks the original Studio metadata before it reads the
allowance for a new reservation. Preparation can already have encoded files
locally. Check the title, artist credit and description for missing or
unreadable text. Confirm the listening policy, price and ordered recipients.
For this Paseo ledger a paid price must convert exactly to ten native decimal
places. The writer never rounds an amount or edits a prepared file.

If an older draft fails these checks, keep the originals. Reconcile any pending
receipt before withdrawing. Previously accepted work can still be checked or
stopped. A fresh publication signature requires valid terms. Passing the local
check cannot confirm a runtime registration.

## Interpret the result

| Result | What to tell the artist | Next action |
| --- | --- | --- |
| `listed` | Your track is in the catalog. | Check discovery and playback on another device with the intended access rules. |
| `waiting-for-catalog` | Your track is registered. We’re waiting for the catalog. | Check again after the indexer advances. Keep the original receipt. |
| `review` | The registered terms differ from this draft. | Compare the artist’s current terms with the approved version, including any later edits. |
| `unconfirmed` | We couldn’t verify the track yet. | Restore the correct session, check the authorities and repeat the read. |

None of these results calls for a second submission. A missing or inconsistent
answer cannot establish that the transaction failed. Only a positive observation
or a settled difference carries a check time, in Unix milliseconds. Keep the
result with the current artist session. Discard it on an account change.

## Rehearse the check

From `services/api` with dependencies installed and FFmpeg on the path, run

```sh
DOTIFY_TEST_FFMPEG="$(command -v ffmpeg)" npm run test:recording-catalog
```

The test creates encrypted recordings and uses a local transport for the
contract reads. It covers two artists publishing the same master, delayed
indexing, changed terms, conflicting block history, lost sessions and a
concurrent stop. It uses synthetic accounts and no hosted service.

## Wire a private reader

`confirmRecordingCatalog` in
[artistPublication/catalog.ts](../../services/api/src/services/artistPublication/catalog.ts)
is a library function. It runs in the trusted process that can reopen the
original prepared recording and its private ledger. There is no HTTP route,
scheduler or deployment change.

1. Supply the original root, verified artist binding, policy limits and prepared
   recording. Attach the session abort signal and a fresh account check.
   The reader compares the completed graph and reads only its local public
   `release.json` to reconstruct the terms. No audio, keys or recording files
   travel to the catalog reader. The ledger lock is released before remote
   reads and the account and committed recording are checked again afterwards.
2. Provide the committed [W36 observation](artist-renewals.md#export-the-committed-w36-catalog)
   for the configured network and directory. Keep database access in the
   restricted exporter. Supply both content and checkpoint progress with the
   database time. Match the indexer’s confirmations and poll interval.
3. Use a trusted read-only Asset Hub client with no account, CCIP reads disabled
   and no multicall batching. It must support canonical block-hash reads and
   finality. The provider sees the public contract and track lookups. Confirm
   the directory mapping, owner, registration and terms at both finalized and
   latest blocks. A change still settling returns `unconfirmed`.
4. Check the original and advanced checkpoint hashes against that provider.
   Only an active entry with the same artist runtime, content hash, registration
   height, credit, files, policy, amount and ordered payouts qualifies. The
   indexer’s normal freshness rules apply. The effective checkpoint and
   finalized head must also be within five minutes of the local check time.

The caller stops waiting after 15 seconds or session cancellation. A provider
that ignores cancellation may finish its request later. Its answer cannot
publish a result. The check trusts the configured authorities and does not
grant access, prove audibility, renew storage or persist a publication state.
Self-service still needs two real artists, approved signing and independent
listener checks under [#523](../backlog/studio-publication-capacity.md).
