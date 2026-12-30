# Verify storage paid by the recording artist

Run this local rehearsal before evaluating an artist as both writer and payer
on Product. The regular Studio still uses the music service writer. The
[isolated Host experiment](artist-renewals.md#verify-the-artist-signer-on-disposable-blocks)
covers only disposable public blocks.

## Local check

Use Node 22, the locked API dependencies and an inspected FFmpeg binary.

```sh
cd services/api
npm ci
npm run typecheck
npm run build
DOTIFY_TEST_FFMPEG="$(command -v ffmpeg)" npm run test:artist-recordings
```

This runs entirely offline after dependency installation. Two disposable
wallets sign against local state. The encoder converts generated noise into
three encrypted renditions and an archive. The test removes its private
temporary state on completion. No deployment variable enables this writer.

## Follow one recording

1. A trusted adapter must independently verify a signed-in session and a
   finalized directory entry. Check the original owner, runtime, native
   account, chain and directory on every read. Supply the complete list of
   service accounts to exclude. A wallet mapping alone cannot establish
   that the artist still controls the space.
2. Enrol a verified account once with `initializeRecordings`. Keep one
   owned private root on a single durable volume. Preserve the whole
   directory, including receipts and locks, across restarts. A missing
   directory, changed binding or stale lock requires investigation.
3. In the custody process, call `prepareRecording` on the same encrypted
   files used for publication. It authenticates every object, verifies the
   original audio digest and matches the release references to the audio
   and cover roots. The writer receives a prepared graph. Access keys,
   plaintext and private wallet material stay out of the outbox.
4. Call `review` to show the artist a six or twelve month review horizon,
   unique stores, first payments and the shared cover count. Operations and
   renewal bytes include one policy window in reserve. The grant belongs to
   the account. A local reservation cannot prevent another application
   from spending it. Repeat with the returned fingerprint only after an
   affirmative choice. This fingerprint binds the review, it cannot sign.
5. For each requested `next` step, the Host supplies a signed V4 envelope.
   One approval covers one exact call. The service validates signer, nonce,
   mortality, zero tip and bytes against pinned DevNet metadata. It checks
   the account and remaining capacity again, saves the transaction digest
   and allows one broadcast. The first recurring cycle is prepaid by the
   artist. Further cycles depend on the artist's grant and chain capacity.
6. Reconcile from a trusted finalized archive. Match the exact transaction,
   successful dispatch, operation event and observed position. Retrieve
   every encrypted and public block independently before marking storage
   covered. The review period starts at that check. Publishing terms on the
   artist runtime, catalog inclusion, access checks and actual listening
   still need their own evidence.
7. `portfolio` returns the complete private conservation plan, review dates,
   receipt fingerprints and coverage counts for enrolled recordings. Pass
   the plan to the [conservation check](bulletin-conservation.md). Keep
   monitoring while the artist is away. An elapsed review date cannot
   turn off an existing on-chain registration.

## Interruptions and retirement

- An unavailable Host and an explicit refusal both preserve the draft.
  If operations, store bytes or renewal bytes run short, restore the actual
  artist's grant. A scarce chain-wide capacity requires waiting or a new
  storage decision. Read the counters again before continuing.
- Keep the same prepared ciphertext, roots and receipt history. Reconfirm
  the remaining plan with `resume` after 24 hours. An unresolved send
  can only be observed. Supply the exact finalized location and repeat
  `next`. A timeout, later nonce or successful gateway response cannot
  release the lock on that transaction. An unprovable outcome requires
  manual reconciliation.
- Before a first submission `release` frees the reservation. After a
  partial publication, review `withdraw`. Wait for confirmed first cycles
  before approving removal of just those registrations. A stored block
  may still be retrievable until it expires. A completed recording uses
  a separate `stop` review. Keep a shared block until the last dependent
  recording retires.
- Keep service sponsorship, app deployment and ordinary listening separate.
  No fallback writer is available through this interface.

## Host and rollout boundary

The [Host signing rules](https://developers.polkadot.com/reference/apps/protocol/truapi/signing/)
distinguish per-request confirmation from the broader `AutoSigning` grant.
A [Bulletin allowance](https://developers.polkadot.com/apps/concepts/allowances/)
alone cannot enable that grant. Count the prompts on each supported Host.
Many direct calls for a single recording are a usability blocker. Never
silently request general signing authority to reduce the count. Qualify any
future delegation separately, including the actual payer, visible limits,
expiry, revocation and receipts for every stored block.

The adapter trusts the selected archive for finality. It is not a light
client. The test supplies the registered owners, wallet handoff, network
execution, archive and byte server locally. Real Host approval UX, grant
refill, a live offline renewal, independent recovery and two registered
artists remain mandatory before changing the Studio writer. No HTTP route
or command broadcasts from this rehearsal.
