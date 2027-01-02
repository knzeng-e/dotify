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

### Check a recording request against the Product SDK

With the locked dependencies installed in both `web` and `services/api`, run
`npm run test:recording-host --prefix services/api` from the repository root.
The check uses a disposable signer, the installed Product SignerManager,
a memory TrUAPI transport and the independent writer verifier. It covers
storage and starting or stopping automatic renewal. Nothing is submitted.

To follow a generated recording through the same SDK and the durable writer,
set `DOTIFY_TEST_FFMPEG` to the reviewed FFmpeg executable and run
`npm run test:recording-host-journal --prefix services/api`. This check
prepares the first block review independently. A declined request, denied
permission and a reply after leaving the visit all leave the reservation
unspent. It drops a simulated store acknowledgement and reopens the journal
with signing disabled. The exact finalized receipt advances the recording.
Enabling renewal for that block still requires a separate approval.

Before calling `recordingApproval`, the caller must independently verify the
registered artist, the chosen term, the exact next block in that recording,
the account budget and the finalized anchor. Prepare the decision from
those checks. Never copy the writer's request into the review. Bind the
signer to that visit and abort the signal on any account or authority
change, even if the same artist returns.

Each decision admits one matching request for at most a minute. A late
answer or a mismatched reply cannot produce a sendable envelope. The writer
still verifies the signature and must recheck the account and finalized
terms before recording its intent and sending. The offline exercise has
no public entry point and grants no upload or renewal permission.

The test reports both payload and frame sizes for a generated 256 KiB
block. A physical Host must still accept these messages, present an
understandable decision and recover cleanly after interruption. Check
the number of confirmations and time to completion on each device.
Do not log addresses, signing data, file contents or approvals.

### Return to one decision

The return tests in `test:recording-host-journal` follow a held
[working copy](#reopen-a-protected-draft-before-the-first-store) through
the installed Product SDK with a simulated Host. They exercise both review
periods, the first store, its separate renewal decision and a withdrawal
after the prepaid cycle. This private path has no Studio route.

1. Before accepting a term, keep `offer.reference()` privately with the
   title, account and six- or twelve-month choice the artist is reviewing.
   Keep the reference apart from the writer journal, even if the reply to
   `decide('hold')` might be lost. It identifies that one decision about
   those exact files. It cannot authorize a signature. A replacement hold
   needs its own reference. If the original is missing, stop new approvals
   and reconcile existing receipts before seeking operator help.
2. Open the writer with `forReview` as its sole signing adapter. Bind
   `recordingApproval` to that session, the independently reviewed metadata
   and the callback's frozen facts. Invalidate the session on departure or
   authority change. Use `reopenPreparation` to obtain a fresh handle. If a
   receipt is pending, `next()` checks only that operation, even after expiry.
   Never resubmit or ask the artist to pay again while the result is unknown.
3. Call `reviewNext(reference)` on the handle. Only `offered` gives a
   decision. Show the artist the matching account, title, part, size, action,
   progress and review period. Storing a part and starting its renewal are
   separate decisions. The latter prepays one cycle and subsequent cycles
   need quota. Six or twelve months set a budget review date. They neither
   guarantee retention nor switch off renewal. Stopping a renewal during
   withdrawal needs its own approval too.
4. Only a deliberate confirmation calls the offer's `approve()` once.
   Leaving it alone causes no request. A fresh check binds the same
   revision, checks funding and positions, and supplies the operation to
   the Host adapter before the writer constructs a call. A changed nonce,
   ten more finalized blocks, a minute or the end of the hold requires a
   new review. The same limits apply while the wallet is open. A refusal
   keeps confirmed work. A lost reply leaves a receipt to check.
   After the last receipt, `next()` verifies the files.
   Listing a title in the catalog is still a separate artist decision.

The two-track exercise starts with an annual recording in the direct
writer fixture. A second recording uses the same cover, a separate key
and a six-month decision in the simulated Host. While the artist approves
the first step, the available budget drops one operation below the total
needed for both titles. The signed call stays local. The annual recording
keeps its receipts and deadline. Restoring capacity lets the artist review
the same step again. Only a fresh approval can send it. The shared cover
is stored and funded once.

A separate two-artist case starts with a confirmed store and one operation
missing from each artist's budget. A positive reply to the Studio
`BulletinAllowance` request means the account can be checked again. It
does not identify the beneficiary. Funding the second artist's annual
budget leaves the first recording on hold. The six-month recording needs
a fresh observation for its own account, enough for the remaining work,
then a new decision about renewal. The first receipt stays in place.

Run `npx vitest run src/views/artist/TrackConservation.product.test.tsx` from
`web` with its dependencies installed to check the Studio side. The
component test uses simulated Product and read-only API replies. It checks
that leaving the account discards late results and that a grant request
does not save a term, send a recording or request a second allocation.

The original test adapter with a direct `wallet` exercises the writer
separately. Never supply both adapters or switch between them to recover a
missing approval. Keep the reference, review, transaction and recording
details out of telemetry and support reports.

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

## Compare terms before a store

This is a custody-side check for the isolated artist writer. The regular
Studio upload pipeline reserves service capacity before encoding and starts
publishing as it finishes each job. Its draft estimate remains approximate.
Do not start that pipeline to get the figures below.

1. Keep the final protected audio files and either the complete six-file
   artwork directory or an empty cover list in the trusted process. Call
   [`prepareStudioRecording`](../../services/api/src/services/artistPublication/recording.ts)
   with the registered scope, those files, the release key, a cancellation
   signal and a function that builds the unsigned Studio manifest. Use the
   actual layout. Compact input requires an explicit `rendition-pack-v1`
   choice. This check grants no new permission to use a layout.
2. The function receives only the public asset fields. Use those unchanged.
   Standard audio uses its root CID. Compact audio keeps the full versioned
   reference. An uploaded cover points to `<root>/cover/640.webp` and a
   generated one has an empty `coverCID`. The latter has no artwork bytes to
   store. The registry uses `dotify:cover:<content hash>` for that title.
   Keep the exact `release.json` bytes, creation time and encrypted files
   together for recovery. Clear the caller's key buffer when done.
3. Call [`estimateRecording`](../../services/api/src/services/artistPublication/estimate.ts)
   with the enrolled root, artist, limits, prepared recording and a read-only
   adapter. Supply the session signal, current registered identity lookup,
   archive observation and finalized head check. Both periods use the same
   observation of the artist's draft, existing tracks and grant. The
   adapter must be trusted with account and file identifiers. The result
   contains counts and dates, with no draft identifier or approval token.
4. Compare `six` and `year`. For each, `opening` includes the initial stores,
   first renewals and the safety reserve. `forecast` includes that opening
   amount plus later renewals across the portfolio. Do not add these totals.
   `shortfall` gives missing operations, store bytes and renewal bytes. A
   grant must last beyond `throughBlock`. A chain capacity limit can still
   block the artist with all three shortfalls at zero. Check all `reasons`.
5. The estimate briefly locks the account. It leaves no hold and creates no
   signature or transaction. If an earlier draft is open, reconcile it
   first. After a disconnect, stale result or incomplete read, discard
   both estimates and check again. A choice still requires a fresh review.

### Check the handoff from the existing queue

The [offline queue test](../../services/api/scripts/research/recordingQueue.test.mjs)
runs under `test:artist-recordings`. It admits generated noise, encodes it
through the worker protocol, then intercepts the authenticated files in place
of storage. It checks a registered artist with a generated thumbnail and a
separately listed artist with an explicitly admitted compact layout and cover.
It refuses another owner, an interrupted session and a stale observation.
After a restart, the same saved files and nonce ledger produce the same
recording ID. Restoring simulated capacity changes the shortfall without
another encode.

Only the test stops at that point. It deliberately refuses the upload,
leaves the service reservation in place and consumes an attempt. Never use
that stop as a pause for real artists. Before enabling this handoff in
Studio, provide a durable state for the artist's choice, bind the term
and all files to the same draft, and show a verified receipt before
reporting a successful upload.

### Reopen an earlier inventory

Earlier local rehearsals recorded the key version only inside the recording
fingerprint. If a journal has such entries, preserve the original directory.
Use `prepareRecording` on each affected title's original three sets of files.
Pass exactly these prepared recordings to
[`recoverRecordingVersions`](../../services/api/src/services/artistPublication/ledger.ts)
with the existing root, artist and limits. It checks every source and child
against the original approval before saving the version labels under the
account lock. It does not sign, replace receipts, install keys or change
the term. A missing child, different version or changed recording needs the
original backup. A generated cover cannot replace a missing uploaded file.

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
3. In the custody process, [prepare and compare](#compare-terms-before-a-store)
   the new recording or call `prepareRecording` on its exact saved files.
   Both paths authenticate every audio object, verify the original audio
   digest and match the release to its audio and any uploaded artwork.
   The writer receives a prepared graph. Access keys,
   plaintext and private wallet material stay out of the outbox.
4. Call `review` to show the artist a six or twelve month review horizon,
   unique stores, first payments, retention interval in blocks and shared
   cover count. Show the opening requirement and the full
   [period forecast](#read-the-budget). The grant belongs to the account. A local reservation cannot prevent another application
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
   covered. The review period starts at that check. After the artist submits
   the terms, [check the runtime and catalog](artist-recording-catalog.md).
   Access checks and actual listening still need their own evidence.
7. `portfolio` returns the complete private conservation plan, review dates,
   receipt fingerprints and coverage counts for enrolled recordings. Pass
   the plan to the [conservation check](bulletin-conservation.md). Keep
   monitoring while the artist is away. An elapsed review date cannot
   turn off an existing on-chain registration.

Before removing working files, [save and check a private copy of the completed
recording](bulletin-track-backup.md#save-one-completed-recording-before-discarding-its-files).
A portfolio lists dependencies. Rebuilding the original title also needs the
matching bytes and an independently recoverable key.

## Read the budget

A studio should show how much publication spends today, what stays in
reserve, and what the artist expects to spend over the period.

- Opening `operations`, `storeBytes` and `renewBytes` include the policy
  margin. The signed calls are the unique stores plus first prepayments.
  Keeping an existing registration on a shared cover costs no new setup.
- `term.operations` and `term.renewBytes` include opening requirements
  plus `laterOperations` and `laterRenewBytes`. Count these totals once.
  A prepaid block skips its first future charge. Count a shared block
  once across all titles. Keep active registrations through the latest
  review in the portfolio. `afterEarlierReviews` counts the extra cycles
  after individual titles would have reached their own review date.
- Check transactions, renewal bytes and a grant lasting **past**
  `throughBlock`. A limit shortfall blocks approval even if setup fits.
  Check network headroom separately against concurrent space. A series
  of payments for the same space does not multiply the network footprint.

This is a forecast. Model six seconds per block, a new finalized block for
each remaining call and UTC calendar months clamped to the last valid
day. Include the longest term encountered during setup. An older title’s
fixed date stays fixed as new calls settle. Use the retention
period as a conservative interval, even though the pinned runtime sweeps
one block later. Recheck all positions, the quota and the review before
each new send and after signing. The earliest store ages during later
steps. Recheck the final hash and actual completion date before reporting coverage.
More time, operations or bytes than approved requires a fresh decision.
Neither the clock nor unused capacity is guaranteed.

## Check the portfolio between visits

A trusted operator can call `watchRecordings` with the enrolled account,
its exact limits and a read-only archive. It takes the account lock for
one observation. Keep the report private. No wallet session, signature,
permanent write, scheduled worker or grant replenishment is involved.

1. Check `coverage`. An empty portfolio has no completed recordings.
   A partial one excludes the open draft's extra liabilities even if
   some charges already landed. Resolve `pending` before relying on
   totals. Complete means every finished recording was considered.
2. Check missing, expired, uncovered and retiring blocks separately.
   Repeated blocks count once in the portfolio. `nextReviewAt` and
   `reviewsDue` track the artist's dates. `nextDueBlock` identifies the
   earliest sweep for a confirmed active registration.
3. `funding` covers the next debit of every observed active block and
   intervening cycles on earlier blocks. Prepaid blocks renew once
   before another charge. A null forecast means there is no confirmed
   schedule to price. Check funding reasons, grant lifetime, safety
   blocks and the separate chain margin. An uncertain registration
   prevents a positive funding verdict. Repeat after any intervention.

For a new planning decision, open a fresh authenticated writer with no
unfinished draft. Call `extend(content, months)` in the last 30 days or
after the date. Display the proposed dates and the whole portfolio's
remaining cost. Within ten minutes, repeat with the artist's accepted
`{ consent, observedAt }`. Recheck the archive and grant. A decision
crossing the previous end date requires a new quote. Early extension
runs from the previous date. A late review runs from the new observation
and makes no claim about the gap. This stores a separate local decision
linked to the recording's original receipts. A missing or altered
latest decision blocks further use of that ledger. Earlier reviews are
linked by digest and should be retained for a full audit. No file is republished,
registration changed or payment made by this decision. The fingerprint
does not authenticate a user. The calling service must do that.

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
  and the artist may return to the same draft. An unresolved send returns
  progress only from `resume`. Do not show a new quota demand until
  its receipt is known. Supply the exact finalized location and repeat
  `next`. When a first prepayment has already been consumed, match the
  original paid registration at its inclusion block with the current
  owner, nonce and whole elapsed cycles at the same retention interval.
  A timeout, later nonce or successful gateway response cannot release
  the lock on that transaction. An unprovable outcome requires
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

## Select an archive reader

The scalar adapter and `batchArchive(request, signal)` accept a trusted
private archive transport with historical state and pinned metadata.
The latter uses [state_queryStorageAt](https://github.com/paritytech/polkadot-sdk/blob/master/substrate/client/rpc/src/state/state_full.rs#L434-L442)
for groups of positions, registration records and shared transaction
rows at the same hash. Each requested key must occur exactly once.
Missing pages, extra keys, a response for a different block, oversized
results and a deadline miss fail the observation. No automatic fallback sends the
inventory to a second service. Bound responses at the transport before
decoding JSON. The adapter limits decoded values only. A provider can
associate an account with all the blocks queried together.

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

## Reopen a protected draft before the first store

Can an artist come back after a quota shortfall without sending the song
again? Run the separate offline check with the same prerequisites as the
[writer rehearsal](#local-check).

```sh
cd services/api
DOTIFY_TEST_FFMPEG="$(command -v ffmpeg)" npm run test:artist-preparation
```

This exercise runs in private custody with a temporary ledger, nonce
directory, generated audio, simulated wallets and an in-memory archive.
Studio has no route to this rehearsal. The seven-day window to choose a
term starts before encoding. The 24-hour window for new signatures starts
when the artist reserves the work. Neither clock promises retention.

1. **Prepare once.** `artistPreparation.stage` accepts the registered
   artist's unsigned details, master and explicit artwork choice. Use all
   six validated cover files for an upload. Pass an empty list only when
   the artist chose generated artwork. Reject a missing or partial upload.
   Generated artwork uses the exact lowercase master hash, the bare audio
   root and an empty cover reference in the manifest. Registration uses
   `dotify:cover:<hash>`. Budget only audio and metadata in that case.
   The standard file layout needs the provisioned streaming nonce ledger
   and a disposable copy of the exact key. One native account can hold
   one draft. An interrupted encode still consumes its generation. Retain
   the source and key independently.
2. **Resume privately.** After a lost reply, call `pending` for the same
   artist, runtime, network and budget. Only an absent ticket **and**
   absent files mean an empty slot. The ledger anchors the inventory,
   creation time and deadline in the private directory. Reopening checks
   every file and authenticates the recording again. Artwork and release
   details remain readable to custody. The checkpoint has no raw master
   or key. Never send its ticket, contents or paths to the browser or CI.
3. **Compare again.** `review(ticket)` reads one finalized inventory for
   both terms. The trusted reader sees the account and block inventory.
   Check the operation, storage and renewal gaps separately, including
   the grant end. A new review can reflect replenished capacity without
   re-encoding. An inconsistent finality point, account change, elapsed
   read window or expired draft blocks the quote. A quote alone has no
   effect on a wallet or the publication queue.
4. **Ask for a choice.** Call `select(ticket, 6)` or `select(ticket, 12)`.
   Show the selected term, shared block count, retention interval, opening
   requirement, reserve, forecast and shortfalls. A blocked term cannot
   be accepted. A shorter term needs its own decision. On an offer,
   `decide('decline')` keeps the draft. Only `decide('hold')` reserves
   this recording in the local queue. A newer comparison supersedes the
   offer. The first of 60 seconds, ten finalized blocks or draft expiry
   ends it. The artist, nonce, inventory and costs are checked again.
5. **Resume the same work.** On restart, ask the writer for
   `reopenPreparation({ deriveKey, nonceDirectory })` first. If it returns
   a handle, use its progress, pending flag and deadline. A stale handle
   must be reopened. If it returns `null`, check the portfolio and the
   pending draft before deciding what remains. An error is never evidence
   that a slot is empty.
6. **Advance once.** With the direct test wallet, each explicit `next()`
   can request one signature. With the [Host adapter](#return-to-one-decision),
   only the artist’s confirmation of a reviewed step can request one.
   The [writer checks](#follow-one-recording) still apply. When a reply
   is missing, the next call checks the saved transaction without another
   signature, even after both deadlines. Disconnecting stops the reads.
   A pending transaction stays in the ledger. For new work after the
   signing window, show the remaining cost with `resume()` and submit
   its one-use consent on the same handle only after a fresh decision.
   Recheck after 60 seconds, ten blocks or an account change.
7. **Finish or stop.** After the final receipt, call `next()` to verify
   cold retrieval and complete the portfolio entry. Before any send use
   `release()` to free the slot. For partial completion use `withdraw()`,
   wait for outstanding prepayments and confirm the exact cancellation
   plan as described under [retirement](#interruptions-and-retirement).
8. **Retire explicitly.** Expiry stops new offers and keeps the private
   files. Resolve any open publication first. Retirement requires intact
   files and the same verified artist, even after expiry.
   - If the portfolio has no entry for the master, use `discard(ticket)`.
     This includes an unpublished draft or a fully withdrawn recording.
   - If the master is enrolled, even under a different title, first
     [recover the enrolled edition independently](bulletin-track-backup.md#retire-a-covered-preparation).
     Then use `discard(ticket, restored)` with a fresh, pinned recovery in
     the same custody process. A catalog entry or storage receipt cannot
     restore the files. If verification fails, keep the working copy.

   Retirement preserves tracks, receipts and nonce history.

The ledger keeps the last finalized block number, hash and account nonce
observed for a reservation or update. Releasing a hold and discarding a
draft preserve that observation across both publication paths. A read at
the same height must agree. A newer read cannot move the nonce backward.
An older ledger starts with its recorded head and last spent nonce until
the next accepted update. Keep the matching reader with the ledger when
rolling back. Older strict readers cannot open the additional fields.

If a commit stops partway through, preserve the account directory,
any `recording-draft.pending`, `recording-draft.copying` or
`recording-draft.retired` entry, the nonce ledger
and the custody key. Stop the worker and inspect the journal and inventory
together. A directory sync can fail after a rename. Do not retry the store,
promote a temporary directory, clear the lock or create a new ledger to
make the warning disappear. Missing evidence needs operator recovery.
Restoring both the journal and its files to the same older snapshot
requires an independent recovery record to detect rollback.
