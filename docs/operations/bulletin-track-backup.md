# Check a track’s backups offline

Use this check before planning recovery of a registered Bulletin recording.
A listener can still hear a cached track after the storage index loses its
blocks. An audio archive can also be intact while the cover or metadata belongs
to another recording. Check each required archive against the same trusted
inventory. Repeat for each artist runtime and recording hash.

## Save one completed recording before discarding its files

Use [the custody backup helpers](../../services/api/src/services/artistPublication/localBackup.ts)
with the enrolled `root`, `artist`, `bounds` and a fresh `destination`. Choose
the source that matches the completed recording.

- With the authenticated original `draft`, call `archiveCompletedRecording`
  with that draft and an abort `signal`. Use this path if a separate writer
  published the same master under revised release details. Keep the approved
  edition and its original files.
- With a settled [Studio preparation](artist-funded-recordings.md#reopen-a-protected-draft-before-the-first-store),
  call `archiveStagedRecording` with its exact `ticket`, `custody`
  (`nonceDirectory` and `deriveKey`) and `port` (`session` and `registered`).
  The worker checks the artist’s registration, reopens the enrolled files and
  checks the same registration again before committing. A private
  `recording-draft.copying` marker excludes another copy of that preparation
  and prevents its removal while the account lock is released.

Each copy has a six-minute budget. These operations have no public route
and do not remove files. In `services/api` run `npm run test:local-recording-backup`
and `npm run test:artist-preparation` with `DOTIFY_TEST_FFMPEG` set to the
absolute path of FFmpeg.

1. Complete [recording publication](artist-funded-recordings.md#follow-one-recording)
   and reconcile any open operation first. Keep the original prepared files
   and the independent release key. After a restart, reopen the exact stored
   files with the same key. Encoding again can change the ciphertext and
   block addresses.
2. Choose a **new directory** on independently protected, encrypted storage
   outside the artist workspace, nonce directory and every archive. Use a
   canonical absolute path and an existing private parent (0700).
   Require single-operator access
   and a filesystem supporting exclusive create, hard links and directory
   sync. The copy contains clear artwork and metadata. The helper cannot
   enforce disk encryption, independence or isolation from another process
   running as its owner.
3. The worker selects only this title, including shared artwork. It writes the
   plan and role archives, verifies them offline and checks the journal again
   before publishing `recovery.json`. The full graph read runs outside the
   artist lock. File identities and change times guard the interval before
   commit. On cancellation, timeout or **any** error, keep the working copy,
   quarantine the destination and retry elsewhere. A pending file can pass
   a standalone check. A late sync or lock failure can leave a final file.
   Neither establishes success.
4. On success save `approved`, `keyVersion`, `descriptorSha256`, `planSha256`
   and `manifests` in a separate trusted private record. Only `counts` are for
   status reporting. Keep the receipt history and release key separate.
   Compare the returned identity with the original approval before using it.
5. Check the descriptor and archives below from a read-only snapshot, then
   prove the approved recording can be recovered with its independent key
   before considering any cleanup. The descriptor uses **absolute paths**.
   If a copy moves, rebuild the descriptor for the new locations with the
   original plan and manifest pins, record its new digest and verify with the
   original storage unavailable. Simply copying the descriptor can recheck
   the source instead.

This local copy makes no request to a signer or peer. It establishes no
current retention, registration, credit or permission to republish.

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

## Rebuild a completed artist recording

Run this private custody check before retiring a working copy or after
losing it. Use a separate process with no access to the working directory.
Start with one artist-funded recording and keep its only copy intact until
the rebuild succeeds. Recovery supports standard audio files and compact rendition
packs. The approved `release.json` determines how to read the audio. A bare
audio root means standard files. A complete reference must name the same
root, key version and layout as the archive. A disagreement stops recovery.
Never rewrite the reference to try a different layout.

1. Independently recover the original enrollment and limits, including the
   directory, runtime, native account and owner. Keep the approved journal
   binding and that completed track’s `id`, `content` and ordered `sources`
   together from the same trusted checkpoint. A recording ID alone does not
   identify the artist’s account. Never derive these pins from the recovery
   disk or from a new copy of the metadata.
2. Use the pinned plan saved with this recording, including when it lists
   just this title from a larger portfolio. Preserve source and block order.
   Uploaded artwork needs a v1 descriptor and three immutable archives.
   For generated artwork, use v2 and the audio and metadata
   archives. The approved inventory must carry `metadata-no-cover` and the
   original metadata must have an empty `coverCID`. A missing uploaded
   cover still requires restoration.
   Recover the original key version and one scoped release key independently
   in private custody. Never pass the key as a command argument or log it.
3. In the isolated custody process, call
   [`recoverArchivedRecording`](../../services/api/src/services/artistPublication/recordingArchive.ts)
   with `descriptorFile`, its independent `descriptorSha256`, `artist`,
   `bounds`, `approved` (binding and the three track fields), `keyVersion`,
   `releaseKey` and an abort `signal`.
   The caller owns the key buffer and clears it in a `finally` block.
   Use one recording at a time. Leave memory for both the reconstructed
   objects and their independently rebuilt graphs.
4. Keep the result inside custody. The check authenticates the original,
   every rendition and the exact manifest bytes. It rebuilds the public
   assets, compares the full inventory and recording ID, then rechecks
   the snapshots. A price or credit edit changes the ID even when all
   archive files still match a replacement plan. If any check fails, keep
   the recording on hold and inspect the original inputs privately.

This returns a prepared recording in memory. It grants no listening,
signing or publication rights. It leaves the journal, nonce history and
storage untouched. Confirm the current artist session, committed record,
catalog terms and permissions separately. A match cannot establish
independent key provenance, renewal, historical finality or audibility.

For a disposable rehearsal, run
`DOTIFY_TEST_FFMPEG="$(command -v ffmpeg)" npm run test:recording-archive`
in `services/api` with a reviewed FFmpeg binary. The fixture uses synthetic
audio and an in-process network simulator. It covers both layouts with
uploaded and generated artwork and rejects a modified final fragment
even when all replacement inventory counts match. It decodes the reconstructed
96, 160 and 320 kb/s renditions and checks for a signal in the first and
last seconds. This does not test a browser, a physical device or a live chain.

### Retire a covered preparation

1. Keep the artifact under its final name, `recovery.json`, with `plan.json`
   and the original role directories beside it. Use storage outside both
   the working root and nonce directory. Keep it immutable during the check.
   A `recovery.pending` sibling or an alternate descriptor name prevents
   retirement. Inspection of a partial copy can still help a recovery.
2. First run the isolated rebuild above with the working files unavailable.
   Keep the source of the key independent. The operator verifies this
   separation. Two paths on the same disk do not establish it.
3. After the isolated check succeeds, repeat the rebuild inside custody
   with the independently saved `descriptorSha256`. Call
   `discard(ticket, restored)` explicitly on the artist’s preparation service
   with that exact result. The service checks the enrollment, files and
   artist again under the account lock. A serialized result, a copy of the
   object or an approval from another account cannot authorize removal.
   Repeat the check after a restart. Never pass the recovered files to the
   browser or copy a key between processes in a message.
4. Keep the verified backup, independent key and history. If a copy or
   retirement stops partway through, stop the worker and preserve all
   directories, including any marker or pending descriptor. Inspect the
   journal, source and archive together. Do not clear the marker, promote
   the copy or start an older worker to finish the deletion.
