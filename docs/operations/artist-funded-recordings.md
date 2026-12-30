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

### Reproduce the Studio example

Find the `# Studio sample` line in the test output. It gives the operation
counts, byte totals, reserve and example review dates derived from this
recording. Recheck them when the encoder, graph or term rules change.
`scripts/research/recordingApproval.test.mjs` makes a fictional Host accept
only the exact next call for one recording. The decision can be revoked,
expires after 24 hours and cannot be reused after interruption. A missing
reply requires checking the original transaction before a new decision.
This exercise measures signed calls. The number of real wallet prompts
still needs measuring on each supported Host.

## Follow one recording

1. A trusted adapter must independently verify a signed-in session and a
   finalized directory entry. Check the original owner, runtime, native
   account, chain and directory on every read. Supply the complete list of
   service accounts to exclude. A wallet mapping alone cannot establish
   that the artist still controls the space. Bind `Port.session` to this
   single wallet session. Abort it synchronously on disconnect or account
   change, including a change back to the original account. Reopening
   the draft requires a new writer bound to the new session.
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
   unique stores, first payments, retention interval in blocks and shared
   cover count. Operations and
   renewal bytes include one policy window in reserve. The grant belongs to
   the account. A local reservation cannot prevent another application
   from spending it. Repeat with the returned fingerprint only after an
   affirmative choice. This fingerprint binds the review, it cannot sign.
5. For each requested `next` step, the Host supplies a signed V4 envelope.
   One approval covers one exact call. The service validates signer, nonce,
   mortality, zero tip and bytes against pinned DevNet metadata. It checks
   the account and remaining capacity again, saves the transaction digest
   and repeats the registration check. `Port.finalizedHead` must then read
   the current finalized hash from the trusted archive without a cache.
   A new tip can mean a renewal spent quota without changing the nonce.
   A different hash, disconnection, timeout or expired review before send
   leaves the draft recoverable and clears the unsent intent. If the hash
   still matches, the writer can broadcast once. The chain can still change
   after that read. Reconcile the outcome before advancing. The artist
   prepays the first cycle. Further cycles depend on grant and capacity.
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
  the remaining plan with `resume` after 24 hours or a change to the chain's
  retention interval. A shorter interval can mean more renewals for the same
  listening period. An older draft without an approved interval also needs
  a review. Recheck the changed interval with the artist before continuing.
- If the final local account check fails before the broadcast function
  is invoked, no send was attempted. The writer clears the pending marker
  and the artist may return to the same draft. An unresolved send
  can only be observed. Supply the exact finalized location and repeat
  `next`. A timeout, later nonce or successful gateway response cannot
  release the lock on that transaction. An unprovable outcome requires
  manual reconciliation.
- Before a first submission `release` frees the reservation. After a
  partial publication, review `withdraw`. Wait for confirmed first cycles
  before approving removal of just those registrations. A stored block
  may still be retrievable until it expires. A completed recording uses
  a separate `stop` review. Keep a shared block until the last dependent
  recording retires. A different song with a lost registration stays visible
  in the portfolio for repair. Its condition cannot require a new grant
  just to end this track's renewals.
- A confirmed absence in the renewal registry needs no cancellation.
  For missing or expired media, inspect that registry independently at the
  same finalized block. A missing file by itself leaves the registration
  unresolved. Stop on uncertainty or a foreign registration. If a scheduled
  renewal dropped while a stop was in progress, review the remaining calls
  with `resume`. Recheck every affected registration at the end.
  The pinned [validation for cancellation](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/extension.rs#L187-L201)
  checks the owner's signature and unspent prepayment status. This isolated
  writer can request removal after the prepaid cycle without requiring
  another window of upload allowance. Confirm actual Host behavior separately.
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
