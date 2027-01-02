# Check a track’s backups offline

Use this check before planning recovery of a registered Bulletin recording.
A listener can still hear a cached track after the storage index loses its
blocks. An audio archive can also be intact while the cover or metadata belongs
to another recording. Check each required archive against the same trusted
inventory. Repeat for each artist runtime and recording hash.

## Prepare independent inputs

1. Recover the reviewed [conservation plan](bulletin-conservation.md) for the
   original publication on the configured Bulletin media network. Verify its
   provenance against the registered runtime, recording hash and artwork
   choice. It must name one original source per required role, each with a
   distinct root. Other recordings may coexist in the same plan.
2. Recover each [published graph archive](bulletin-published-archive.md) on
   independent storage. Use the SHA-256 digests of the **original bytes** of
   the plan and each required `archive.json` file from a trusted record kept
   separately from these copies. Recomputing a digest from an untrusted
   recovery disk establishes no provenance.
3. Work from quiescent, read-only snapshots. Encrypt the storage and keep
   paths, digests and reports private. The archives include encrypted audio,
   clear metadata and any uploaded artwork. Use canonical absolute paths without
   aliases, private directories owned by the operator (0700) and single-link
   private files (0600). Keep the descriptor outside the archive directories.

## Choose the descriptor from the original publication

Source IDs in the pinned plan end in `:<runtime>:<hash>` using lowercase
hexadecimal values with `0x`. The runtime is a 20-byte address and the recording
hash is 32 bytes. Each SHA-256 pin is 64 lowercase hex characters without a prefix.

| Artwork at registration | Source ID prefixes in the plan | Required archive kinds |
| --- | --- | --- |
| Uploaded artwork (v1) | `audio`, `cover`, `metadata` | `audio`, `cover`, `metadata` |
| Studio-generated thumbnail (v2) | `audio`, `metadata-no-cover` | `audio`, `metadata` |

For **uploaded artwork**, write this private descriptor with the placeholders
replaced. Keep all three archives even when two tracks share artwork.

```json
{
  "schema": "dotify.bulletin.track-backup.v1",
  "planFile": "/PRIVATE/plan.json",
  "expectedPlanSha256": "<plan digest>",
  "runtimeAddress": "0x<runtime>",
  "hash": "0x<recording hash>",
  "archives": [
    {
      "kind": "audio",
      "directory": "/PRIVATE/audio",
      "manifestSha256": "<audio digest>"
    },
    {
      "kind": "cover",
      "directory": "/PRIVATE/cover",
      "manifestSha256": "<cover digest>"
    },
    {
      "kind": "metadata",
      "directory": "/PRIVATE/metadata",
      "manifestSha256": "<metadata digest>"
    }
  ]
}
```

For a **Studio-generated thumbnail**, first confirm the original registration
used `dotify:cover:<hash>` and the independently pinned plan already contains
`metadata-no-cover:<runtime>:<hash>` with kind `metadata` and no cover source.
In the descriptor above set `schema` to `dotify.bulletin.track-backup.v2`,
add the top-level field `"cover": "generated"` and list exactly the audio and
metadata archives. Both versions accept the required archives in any order.
If the original artwork choice is uncertain, stop. Never rename a source or
remove a missing cover from a plan to make it pass.

Serialize the descriptor as UTF-8 with
`JSON.stringify(value)` or `JSON.stringify(value, null, 2)`. The same
representations are accepted for the plan and archive manifests, with optional
surrounding whitespace. Duplicate keys, alternative spacing within the document
and malformed UTF-8 fail the check. Preserve pinned bytes exactly. The input
limits are 64 KiB for the descriptor, 2 MiB for the plan and 1 MiB per manifest.

## Check without a wallet, RPC or content key

From `services/api` with the reviewed Node 22 dependencies, build the CLI.
Use direct invocation or npm’s silent mode so npm does not print the private
path. Avoid shared shells and process logs.

```sh
npm run build
node dist/scripts/bulletinTrackBackup.js "$PRIVATE_DESCRIPTOR"
# Equivalent on an already built checkout
npm run --silent bulletin:check-track-backup -- "$PRIVATE_DESCRIPTOR"
```

The command validates every graph, walks each UnixFS directory and compares
the exact CID and byte count of each block with its role in the plan. It
measures raw leaves independently of parent sizes. The expected paths are
`archive/master.bin`, `release.json` and, for v1, `cover/640.webp`. It rechecks the
archives in reverse order, then rereads the plan and descriptor. These checks
can detect a file changing during the run. They cannot provide an atomic
snapshot across disks. Keep the inputs immutable.

- **Exit 0** returns only `audioBlocks`, `coverBlocks`, `metadataBlocks`,
  `uniqueBlocks` and `uniqueBytes` as JSON. Only v2 returns `coverBlocks: 0`.
  This means the plan specifies a thumbnail without a separate artwork file.
  Shared blocks count once in the last two fields within this track. They do
  not predict the number of chain operations across the artist’s whole catalog.
- **Exit 1** leaves stdout empty and reports `BULLETIN_TRACK_BACKUP_INCOMPLETE`.
  This includes unsafe inputs, mismatches, interruption or the cooperative
  six-minute deadline. Preserve the originals and isolate each archive with
  the individual verifier. Never replace a pin just to clear a mismatch.

## Decide what can happen next

The [cold listening rehearsal](dev-quality-gates.md#hear-a-recovered-bulletin-recording)
checks whether a listener and a guest can hear a synthetic recording after
loss of the source store.

Success establishes an inventory match for the selected recording. The checker
relies on the supplied pins and plan. It cannot establish their provenance,
inspect the original registration, reproduce the thumbnail or confirm live
retention. Authenticate the [encrypted audio
against an independently recovered key](bulletin-published-audio-check.md)
and confirm [operator recovery](artist-key-portability.md) separately. Verify
current chain state, permission, scope and allowance before any repair. If a
graph or key cannot be recovered, discuss a new artist-approved publication.
Require a fresh finalized inventory and independent cold playback before
claiming recovery. This command never fetches a block, signs, writes to the
network or changes renewal settings.

Run `npm run test:track-backup` on disposable fixtures to rehearse the offline
checks. Store no real descriptor, key, catalog or archive in the repository.
