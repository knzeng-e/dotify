# Moving selected recordings to a second key service

This is an isolated rehearsal for [#276](../backlog/artist-key-portability.md).
It has no hosted route, Studio activation or deployment switch. Use only generated
recordings. A real migration needs a separate decision by the owner and the
affected artist, an independent destination and a tested recovery of the private
publication register, media and approval journals.

## Artist journey

1. While the publishing service still has the right versions, choose a recovery
   operator and one to eight recordings from a single runtime. Check titles
   against the private publication register. Verify both operator fingerprints
   through an independent channel. The wallet lists the identifiers for each
   recording and the two fingerprints. Decline any incomplete or truncated list.
2. Approve the exact export once. Sharing a key with another operator is a
   lasting decision. The destination can read this material once it has its
   private key and the package. An import approval controls this implementation's
   reader, it cannot prevent a dishonest recipient from retaining a copy.
3. Keep the encrypted handoff and a separate verified copy of the media off the
   original host. Before starting a reader, approve the destination's exact
   package digest and scope again. The rehearsal lasts up to 30 minutes per
   authorized start. Listeners prove their own access again at the new service.
4. Check a permitted and a denied listener before retiring anything. If the
   archive, register, authority, version or destination is wrong, stop. Keep the
   old service and existing backups intact. A replacement package needs fresh
   consent. If the source and retained secrets vanish **before** an export,
   the artist will need another trusted backup or a new publication.

## What must be preserved

Both operators pin the same chain, runtime, directory, artist, selected
recordings, exact v3 references, key versions and archive manifest hashes
independently. The private historical record at publication must designate the
signing artist for each work and still be active. A new runtime owner, admin,
room host or listener cannot inherit prior export authority. A transfer where
historical and current artist disagree requires a separately reviewed rights
resolution, including any contributors. Fail closed if either record is absent.
The register callback is a trusted input in this experiment. A real service
would need to retain and authenticate it off-volume from publication onward.

For existing release-bound keys the sender derives one 32-byte key at a time
from the actual retained version using the normal chain, runtime and content
hash scope. No version master travels. Support starts at key v2, for v3
Bulletin streaming audio including compact and directory layouts. A key scope
can decrypt other encodings sharing that exact derivation scope. Different
rights for those encodings require separate keys and re-encryption. Legacy
unscoped releases and non-streaming layouts need separate migration.

The artist or appointed custodian retains the encrypted package and an
independent copy of the [verified archive](bulletin-published-archive.md).
The destination protects its opening key separately, including its offline
backup. Each operator preserves its own append-only approval journal and
trusted publication records. Dotify's conservation operator monitors and
coordinates renewal against each authorized payer's budget. A handoff does
not change that payer, extend a lease, restore expired blocks or rebuild a
catalog. Keep the encrypted mirrors and exercise recovery even when the
gateway still works.

## Exchange and refusal rules

The [private entry points](../../services/api/src/services/portability/handoff.ts)
take independently supplied trust and storage adapters. Neither side reads a
path, signing identity, access policy or service endpoint from the package.

- `dotify.artist-handoff.v1` is an ordered, strictly parsed plan. Each
  distinct wallet action binds its canonical digest and a fresh random nonce.
  The source accepts an EIP-191 or Product sr25519 export approval within
  five minutes. The destination requires its own five-minute acceptance
  bound to the exact received bytes. It also checks the original approval
  at the export time attested by the sender. An encrypted backup may be
  retained longer than an approval. Protect clocks and the sender's history.
- Each side consumes its action once in a separate pre-existing, owned
  `0700` directory. Exclusive `0600` markers are synced before key use.
  Keep a consumed marker through errors, restarts and rollback. Never clone
  a journal to concurrent writers or restart from stale state. This is a
  single-writer rehearsal per operator.
- `dotify.artist-handoff.envelope.v1` uses SHA-256 fingerprints of DER SPKI
  public keys. A fresh AES-256-GCM key seals the canonical receipt followed
  by one release key per work in plan order. A 96-bit IV, operator pins,
  algorithms and wrapped key are in the authenticated header. The destination
  uses RSA-OAEP with SHA-256, the schema as label and a 3072- or 4096-bit
  key. Ed25519 authenticates the header, ciphertext and tag before opening.
  The canonical wire limit is 48 KiB. Operator fingerprints and approximate
  size remain visible. Keep even the ciphertext private.
- At both ends, access checks include current and finalized artist authority
  and live work identity before and after archive verification. Each copy
  must authenticate its manifest, all segments and original recording.
  The destination installs the whole selection in memory only after success.
  Archive availability is checked at import. Continue monitoring media
  availability independently during playback.
- The second process uses the existing key routes, local signature nonces,
  its own session verification and a fresh canonical access result per
  request. A short-lived internal grant selects a key once. Room guests
  receive no release key. Retiring a register entry blocks subsequent grants.
  Stop with the abort signal or reader close, which also runs on expiry.
  Clearing owned buffers is best effort. A valid recipient can retain keys
  and decoded audio. A compromise may require replacement ciphertext, fresh
  keys and references, followed by retirement of old grants.

## Repeat locally

With the locked API dependencies, Node 22 and the test FFmpeg executable,
run from `services/api` on a private machine with local temporary storage.

```sh
npm run typecheck
npm run build
DOTIFY_TEST_FFMPEG="$(command -v ffmpeg)" npm run test:artist-recovery
```

The test launcher starts in a fresh temporary directory. It passes only the
test environment, the executable search path and the FFmpeg path. The readers
refuse a local `.env` file and treat an attempted fetch as a failed exercise.

The first exercise uses two generated recordings and retained key versions.
It checks both audio layouts, signed requests and refusal after a rights
change.

The [recording rehearsal](../../services/api/scripts/research/recordingOperatorRecovery.test.mjs)
follows one paid test title from the artist's draft to a second reader.

1. A disposable artist covers the audio, cover and metadata with a simulated
   writer. The test reads the track reference from those published details,
   clears the simulated gateway and backs up the completed working copy.
2. The artist approves export and acceptance separately. The test removes
   the working directory and clears the fixture's version key. It withholds
   the metadata archive while leaving the encrypted audio intact. The reader
   must stop before consuming the import approval.
3. Restore that same archive. In a separate process, the reader checks the
   pinned recording and imports the selection once. An entitled wallet's
   signed request supplies the only release key used to reconstruct the
   recording and decode the stream. Check for signal at both ends of a
   nine-second rendition across several segments. A shortened copy
   missing its last segment must fail the duration check. An unrelated
   wallet, room guest or reused request cannot obtain a key. The reader also
   refuses when finalized and current permission disagree.

The processes use private temporary directories on one machine. Contract
reads, historical registration and listening rights are controlled fixtures.
This exercises a local handoff. Physical storage independence, production
key custody, live payments and listening on a second device remain separate
checks. Never attach an export, wallet approval, archive, journal,
environment dump or recovery key to CI, logs or support reports.
