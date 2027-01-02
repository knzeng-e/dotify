# Manage Bulletin renewal for an artist

**Candidate for a supervised DevNet pilot.** Default off. [Measurements and open gates](../backlog/implementation/evidence/artist-renewals-2026-12-30.md) describe what has been tested. There is no hosted worker or automatic purchase of quota.

## Who pays and who acts

The product target is **one storage budget per artist**. Dotify deploys its app under its own deployment allowance. It prepares the publication, checks each artist’s available operations and storage, follows the catalog and warns about shortfalls. The artist must approve the use of their own account. The current service writer still spends its own grant on uploads. It cannot consume a Product artist’s grant by relabelling a job. The read-only monitor below is the default rehearsal. A separately approved sponsor is an optional experiment.

An [allocation request](https://developers.polkadot.com/apps/concepts/allowances/) asks the Host for a resource. It does not hand Dotify a signing mandate or prove usable renewal capacity. In the [reviewed Bulletin implementation](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L318-L384), the signing account registers a content hash and prepays the first cycle. [The network attempts later cycles](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L491-L558) against the registered account. No supported call has been demonstrated here for a Dotify signer to debit an unrelated artist’s grant. Never ask an artist for a seed. Recheck the target runtime, Host and actual payer before any write.

## What the artist agrees to

Use six calendar months per accepted track as a **planning scenario**. A year is a separate choice. Show the artist the exact dates, included files, eligible account, operations and bytes needed now, future estimate, next grant review, stop conditions and recovery contact. Changes apply to new terms only. Keep an independent authenticated backup of the master, protected graph and recoverable keys.

1. Before the first upload and every later track, identify the registered owner, validate the [publisher’s admission limits](bulletin-artist-publication.md) and size both storage and upkeep for this draft. The existing writer defaults to **one** release per artist when `maxReleasesPerArtist` is absent. Prepare a reviewed limit up front. Never edit a bound writer profile in place.
2. Target flow for production. Reserve both capacities for the same draft, show an itemized confirmation, let the artist sign the upload and eligible recurring registrations, then verify every finalized receipt and subsequent read. Use one operation record per chain, artist, publication and content hash. After an interruption recheck outstanding work before retrying. Never publish twice or present an unconfirmed registration as covered. The local reservation below protects a draft within a monitor. Reserving capacity on the network and signing for the artist account remain separate qualification steps.
3. The current monitor joins confirmed catalog entries to durable service-writer claims and finalized inventories for audio, metadata and any uploaded artwork. A browser CID, draft or orphan cannot start a term. An unplanned title starts at the first persisted inventory observation. A matching reservation keeps the date the artist reviewed. Clamp UTC dates to the last day of shorter months. Backfill needs a fresh review of remaining retention. For an album, admit each recording once and include the album manifest and any new artwork as additional dependencies when supported. A purchase, transfer or download extension creates no new storage grant.
4. Open **Review → Check allowance** before publishing, including for the first title. After publication use **Tracks → Check renewal**. A wallet signature can authenticate this private read. A confirmed missing grant can offer **Request app storage** on a qualifying Product account. The installed TrUAPI defines a Product storage slot and accepts no destination address. Verify the actual payer separately. The artist account and this slot may differ. The action requires a separate click. The panel waits for an observation newer than the response. Missing blocks require recovery. A scheduled track needs a recent matching observation, coverage of all dependencies and working headroom.
5. The proposed six months describe a service period. They do not set a chain expiry, promise delivery after withdrawal or automatically stop recurring charges. Warn before both grant expiry and track review. Keep a shared block until the last dependent term ends. The artist must confirm any cancellation on an artist-funded registration. Preserve old terms and reconcile ownership changes before proceeding.

## Plan a track in Studio

The optional planning service is for one monitored development installation. [Configure a shared private journal](deployment-configuration.md#artist-renewal-worker). Keep the service publisher's own quota checks in place. The journal only reserves capacity inside Dotify. It cannot change a grant, spend an allowance or move an existing upload to another payer.

For a new installation set `planningDirectory` and `statusDirectory` before using `--init` below. For an existing read-only monitor, first back up the monitor, stop it and add the two paths. Run `npm run bulletin:artist-monitor -- "$MONITOR" --init-plans` once. The command checks the existing terms and refuses to replace an existing plan directory. Resume with `--observe`.

1. In **Review**, check the estimate. Select six months or a year. Read the UTC end date, estimated renewals and the allowance estimate for that period. Dates run from the displayed observation. The planner uses the audio, cover and metadata ceilings. Its estimate covers the projected renewal cycles plus one extra. The initial storage and rolling minimum are separate. A larger graph needs another review. The planner uses the lowest chain headroom in a pass and subtracts each active artist’s reserve and pending registrations before admitting new holds. Use a single planner for a shared budget.
2. Select **Reserve for 24 hours**. An authenticated owner can hold one draft per artist for 24 hours. An unchanged request reuses the same hold. Releasing it requires a fresh observation before booking again. Another artist can continue within their own allowance and the remaining shared chain budget.
3. Publish through the usual Studio approval. A reservation takes effect only after the monitor finds the registered recording and its complete finalized inventories. It checks the measured graph against the reserved ceiling. A hold expires if the monitor cannot match it in time. Ordinary monitoring still applies. A planned period alone does not mean recurring renewal is active.
4. On **You**, an artist with a valid existing session can see a reminder when opening the page. Studio shows the exact date. For a scheduled, active track within 30 days, **Extend my plan** adds time after the last agreed date. Review again within seven days. The local plan never stops a network charge. Check any remaining registrations at term end.

Studio checks outstanding holds again when the artist views or saves a plan.
A change in capacity can remove both duration choices between those checks.
Only the result is visible to the artist. Other artists’ reservations and the
shared balance stay private. A release frees the capacity for other artists
immediately. The artist who released it needs a later monitor observation
before reserving or extending again. An existing trial remains accessible
on its original device for cleanup.

**Release draft hold** frees only the reservation with the deadline
shown in Studio. Existing renewals keep their current terms. An accepted plan shows
its review date separately.
If the reservation expires and another tab books the same song again, check
the new deadline before deciding. A delayed request cannot cancel it.

A confirmed loss of the artist’s grant, or a grant with at most 20,000
blocks left, can still leave a reservation. The owner can release it after
a fresh check. This offers no new term, extension or trial. When the
monitor cannot confirm the grant state, owner or catalog, wait for a new
observation. The original 24-hour limit still applies. Releasing a draft
does not cancel a registered track or stop an approved network renewal.

If Studio cannot confirm a change, select **Check allowance** again before
retrying. A previous hold may already have been saved. A new check reads
the journal without submitting another request.

The monitor reads choices before its network pass. A concurrent change aborts the commit. Re-run the observation. After an interruption inspect the lock and both journals before resuming. Never delete an unknown live lock. Back up the projection source and the planning journal separately. A device, push or email reminder while the app is closed is outside this flow.

If Studio asks for a new check after a restart, preserve the current journal.
Each observation binds the updated choices to the exact private budget shared
by the artist pool. If publication stops between saving the journal and
replacing the status file, a prior budget could count a newly committed
reservation as free. A planning request against that older budget is refused.
Let the monitor finish a fresh `--observe` pass and reload before deciding.
An observation cannot change the artist's consent.

### Compare the two periods

Read the note immediately above the confirmation button each time you
change the period. If a period may exceed the current allowance, review
the account with Dotify or choose another duration. A warning leaves the
decision with the artist. A reservation sets aside the opening budget only.
The artist still approves any recurring registration separately.

The monitor compares the artist’s remaining operations, renewal bytes and
grant expiry with their active titles and the selected period. It counts
each distinct block once per renewal window. When comparing periods,
assume that every current or proposed registration can continue until
the **last** review date on the account. This allows for earlier titles
whose recurring charges have yet to stop. A new track adds its initial
stores and projected renewals, including the first prepayment and one
spare cycle. An extension reuses existing registrations and prepaid time.
Both estimates keep one rolling reserve. The calculation assumes six
seconds per block. Future network capacity and changes to other
commitments can affect delivery.

An outstanding hold, a newly accepted extension or an unresolved charge
on a past title can leave the estimate unavailable. A review date on
any of the artist’s titles retires the previous allowance assessment.
Check outstanding registrations and repeat the check after the monitor
observes the change. A track can still be scheduled while the budget
for a longer period is unknown.

For a missing or expired block used only by ended titles, the artist
monitor also looks up its renewal registration at the same finalized
block. A late sweep can still charge the artist. Only an explicit empty
result clears this check. A failed read or an existing registration
leaves the estimate unavailable. The extra lookup never reads audio or
changes the registration.

## Observe artist accounts without signing

For shared API state, first run the [catalog export](#export-the-committed-w36-catalog) and verify its exit status.

Build `services/api` with `npm run build`. Use a private policy (0600), absolute paths under owned private directories (0700), the publisher’s approved endpoint, and an up-to-date committed JSON catalog. The operator reads only publisher configuration and inventories. Isolate signing keys, content keys and the optional projection. Use unique registered Product accounts, runtimes and owners. Count at most 64 admitted titles across one monitor. Example limits are illustrative.

```json
{
  "schema": "dotify.artist-monitor.v1",
  "genesis": "0xe101f0fa4627d29a257645e02be86d80378fea1a2bf8fa6a918d150ebc760a59",
  "directory": "/private/artist-monitor/state",
  "statusDirectory": "/private/artist-monitor/projection",
  "publisherFile": "/private/music/profile.json",
  "catalogFile": "/private/catalog/snapshot.json",
  "chainId": 420420417,
  "directoryAddress": "<registered lowercase directory address>",
  "artists": [
    { "runtime": "<registered lowercase runtime>", "owner": "<registered lowercase owner>",
      "account": "<native Product SS58 prefix 42 matching this owner>",
      "months": 6, "maxTracks": 3, "maxBlocks": 500, "maxBytes": 60000000 }
  ]
}
```

Create the optional projection directory separately. Use the private state path only for this process. Keep a recoverable copy of the journal. Initialization requires a new state directory. Use a single locked writer per policy. The RPC can observe account and content identifiers, so obtain authorization and use a trusted endpoint. Redirect reports to private storage.

```sh
umask 077
npm run bulletin:artist-monitor -- "$MONITOR" --init
npm run bulletin:artist-monitor -- "$MONITOR" --check
npm run bulletin:artist-monitor -- "$MONITOR" --observe
```

`--check` previews a single observation. `--observe` also persists `artist-terms.json`, `monitor.json` and optionally the owner-filtered API source `availability.json`. Both modes read finalized chain metadata. Neither writes to Bulletin. Exit 1 indicates an incomplete pass. Exit 2 flags an upcoming review. Exit 3 requires attention. A waiting artist with no matched track can have no blockers, so exit 0 alone does not confirm renewal. Set an external cadence shorter than the status freshness window and verify it under load before enabling status. Each pass has a 240-second RPC budget. Monitor last success, each account’s independent grant lifetime, approaching block expiries, unscheduled or lost registrations, and terms awaiting review. When a grant expires, re-establish authorization explicitly and re-read the graph. Suppress further approvals on ambiguous evidence. No hosted process or notification service is installed.

## Verify the artist signer on disposable blocks

This opt-in experiment makes **public DevNet writes**. It is separate from preparing a song. Use an empty, dedicated Product artist account with operator and artist approval, a trusted Host and a reviewed spending limit. Never use a deployment account. A successful allocation in the Host may belong to another account. Check the actual artist account first. Agree on when to recheck the first cycle, who monitors the account and how to stop.

1. Follow the [deployment settings](deployment-configuration.md) on an isolated build of `dotify-test01.dot` only. In the private monitor policy add a `trial` object to each participating artist. Use a fresh, unique `id` of 32 random lower-case hex characters and an absolute UTC `admitUntil` in milliseconds. Use no artist information in the ID. Keep this policy through cleanup. Start with one artist, then repeat with the second. Run the monitor and check its health before each visit.
2. In Studio → Overview, check the allowance. Open the DevNet test, select **Inspect without signing**, then check the account and remaining operations, storage and renewal capacity. Inspection reads the finalized Host view. It never requests a transaction signature. The initial Studio sign-in may ask for session approval.
3. Use a single device and tab with persistent storage and Web Locks. Each next action displays its CID and size or cancellation. A fresh check expires the choice after a minute. Decline once first. Check that the allowance and graph are unchanged. Confirm each operation individually only when it matches the wallet. Stop immediately on an account change, a charge outside the agreed budget, a failed receipt check or missing data.
4. The first directory uses a cover placeholder and one data placeholder. A second directory shares that cover. Together these use five blocks totaling at most 512 bytes, up to five direct stores and five recurring registrations. The native signer prepays the first cycle per hash. The model holds additional headroom for recovery and retirement. Actual quota consumption and ongoing charges need observation. No artist file, content key or payment is an input.
5. After registration, read all five blocks from the Host. Save the private inspection record in the protected operations workspace. Include the build, Host version, account mapping, grant counters, finalized head and capture time. Close the app across the first cycle. Inspect with the same account afterwards. Compare the content locations, sender receipts, payer, registration flags, renewal events and allowance counters independently on the chain. Repeat across a subsequent charge. The browser record by itself cannot establish activity while offline.
6. Retire the first directory. Stop its two exclusive registrations when eligible. Keep the shared block until the second directory retires. End the test, inspect and approve each remaining cancellation, up to five stops in total. Check the absence of all registrations at a later finalized head. Stored data may remain. Disable the experiment only after verifying cleanup for both artists.

The admission deadline stops new uploads and registrations. **It does not stop existing renewals.** An expired or depleted grant can require replenishment before cancellation. The first prepaid cycle must run before cancellation.

### Recover a missing test receipt

1. Keep the same device, trial and dedicated artist account. Choose **Inspect
   without signing**. This can finish a confirmation that was already saved.
   A pending attempt blocks further signatures.
2. If offered, choose **Check receipt without signing**. The app saved the
   transaction digest and finalized head immediately before attempting to
   send. That checkpoint alone cannot establish that the Host received it.
   This action only reads the Host. It never resends the transaction.
3. After confirmation, check any remaining active renewals. Inspect again
   before deciding on another operation. The result covers one disposable
   operation. It grants no listening rights and cannot replace the
   [independent offline renewal check](artist-trial-receipts.md).
4. If the check is inconclusive, stop. Keep the private record. With the
   operator, reconcile the original account, nonce, transaction and finalized
   block. An older pending record may have no digest. Do not clear storage,
   switch payers or recreate the trial. Device locks cannot coordinate two
   devices. Lost or altered records require independent inspection.

The client limits both reads to the first 64 finalized blocks after the
checkpoint. This is a local search budget. Recovery requires exactly one
account nonce increment, the same checkpoint and pinned runtime, one matching
signed operation in the finalized body, success and the expected event at its
index, and consistent final inventory. If historical reads are unavailable
in the Host, the attempt stays pending. The app does not contact a fallback
RPC. Keep all identifiers in the protected operations workspace.

### When approval takes time

The Studio trial checks the five disposable blocks, the artist grant, the
network's remaining capacity and the native account again after the wallet
returns. This matters even if the account nonce stayed the same. A renewal can
consume allowance while the artist is reading the prompt. The selected step
must still be the same, within the original minute and at most ten finalized
blocks later. If the finalized head changes during the last checks or the
account changes, inspect again. No automatic signing retry follows.

When the client encodes the request again, compare the actual call,
network and runtime metadata with the original review before asking
the wallet. The best head can advance within the review window.
The transaction uses the checked finalized block, a 64-block lifetime,
the reviewed nonce and no tip.

Only an explicit rejection from the Host counts as a decline. A missing
permission or a connection failure leaves the choice unknown. When the
review expires or the artist disconnects, Studio stops waiting for a
signature. A wallet dialog may still be open. Its answer cannot be used
on a later visit. This deadline applies only before submission.

A declined or withheld submission clears the private figures from the panel.
An uncertain send keeps its pending record until reconciled. The last read
and submission are separate operations. Record approval latency and any
fresh reviews in the physical test, without retaining identity or wallet data.

## Check the last observation

On a new monitor, `--init` creates the private comparison state. When upgrading an existing monitor, stop it, back up the state and run `npm run bulletin:artist-monitor -- "$MONITOR" --init-watch` once. It refuses to overwrite an existing comparison. Record a successful observation before relying on its health.

```sh
npm run --silent bulletin:artist-monitor -- "$MONITOR" --health
```

This local check needs only the monitor configuration and its private state. It opens no connection and prints aggregate counts. Wire the exit status to an operator-controlled alert channel. Test the notification path before enrolling artists.

| Exit | Operator action |
| --- | --- |
| 0 | A fresh pass completed. Inspect `blocks` and `scheduled` separately. An empty graph has no coverage to prove. |
| 1 | Investigate missing evidence, a failed pass, a pass running for four minutes, a policy mismatch or ten minutes without a fresh observation or progressing finalized head. Check the process and lock before restart. |
| 2 | Review upcoming terms, the artist allowance for active terms, draft headroom or approaching unregistered expiries. |
| 3 | Resolve blockers including interrupted coverage, contested registrations and lost or unreadable blocks. Suspend further approvals until resolved. |

An artist can have every part scheduled today and still need to renew
their allowance before the next charge. In the private `monitor.json`,
`allowanceReminder` is `active-term` when the current grant ends on or
before the last planned block, or its operations or renewal bytes fall
short of the active terms and their shared reserve. Recheck all three
against a fresh observation with the artist. A reminder never requests
funds or changes a registration. Do not copy the report into an alert.

This adds one budget reminder per unblocked artist, including when a draft
also falls short. Upcoming review dates count separately. A proposed
extension alone cannot trigger this allowance reminder. A missing estimate
does not prove the allowance is sufficient. Resolve blockers first and
repeat an interrupted check before relying on its counts.

Keep `artist-watch.json` private alongside the terms. It remembers prior recurring registrations through the last active reference. A missing registration remains flagged until confirmed again or released by expiry. Two active artists claiming one digest both enter review. An outstanding term, owner or account cannot disappear silently. Keep the supervised scope within 8,192 active references across all artists. Back up the journals as a unit and review any policy migration explicitly.

The private `monitor.json` compares successive finalized observations. An expiry moving forward while recurring coverage remains present is useful evidence. An allowance decrease can include unrelated work. Archive signed receipts and matching network events independently before attributing a particular charge to a renewal. No audio or key is read by this check.

## Check a published recording

On the artist account path, open Studio → Tracks, choose a track and select
**Check renewal**. Open **Track files** for audio, cover and metadata. The
left count in each fraction is the number of confirmed parts. The right
count includes every required block, down to the last child of each directory.
A storage position, a recurring registration and the first prepaid cycle are
separate readings. An active schedule requires every part of every file.
Retrieval and playback need their own checks. A retired track can still
rely on a cover shared with an active one.

**Generated cover** means no artwork file needs renewal. Check for the
[exact placeholder](bulletin-conservation.md#generated-artwork) and no
artwork reservation or sealed job. Audio and metadata remain mandatory.
For uploaded artwork, the service monitor expects the 640 px WebP and
only guaranteed responsive variants from the same directory. A missing
uploaded file remains visible as a gap. Conflicting metadata or impossible
counts stop the report. The regular registered-artist service policy still
excludes compact layout extensions.

The budget spans all current terms on the same artist account. Every distinct
block is counted once up to the latest dependent date. The monitor computes
three numbers.

- **To set up** covers the missing eligible recurring registrations. The first
  cycle is charged when a registration is set up. A registration already paid
  at the last observation is never charged again in this line.
- **Later renewals** estimates the subsequent cycles. Start with the block's
  current retention boundary. Skip one window if the next renewal is already
  prepaid or counted in setup. Count subsequent boundaries strictly before
  the last term using the observed retention length and six seconds per
  block. This conservative forecast can move as new positions finalize.
- **Keep in reserve** is the operator's policy floor for a full window.
  Keep that headroom available. It is separate from the forecast.

The figures are for storage planning. They exclude upload costs and give no
signing authority. Review the allowance with the artist if it expires at or
before the last active term ends, or if the remaining operations or renewal
bytes fall short of the three rows added together. An exact fit is enough
for this estimate. Studio shows **Review allowance** on the closed **Track
files** row. Open it to see the file size and the reason to review the budget.
The private Studio response includes the warning and estimates. Account
balances stay in the monitor. Chain-wide capacity is checked separately.
The warning changes no registration, charge or review date.
Expand **Check details** for exact block numbers. Missing positions,
unrecognized payers or ambiguous coverage withhold estimates. On a changed
catalog binding run the monitor again and reconcile any changed release
before trusting an earlier plan. The API withholds stale observations.

## Size the rolling budget

The observation-only monitor and the optional planner use the same capacity
check. In each pass take the lowest chain-wide renewal headroom seen across
the enrolled accounts. Deduct each active artist’s rolling reserve and any
pending first registrations **once**, then test each draft against what
remains. An empty artist needs room for their first reserve too. Only the
planner can save an offer or hold capacity between requests.

If the last term ends during a 24-hour hold, the next observation counts
the rolling reserve with the pending draft. When an active term covers
that reserve again, the hold counts only its original draft bytes. The
artist’s choice, recording limits and hold deadline stay the same even if
there is no new offer for that account.

For example, two active reserves of 130 bytes each need 260 bytes in total.
With all other checks healthy, 200 bytes produces a blocking alert
(`shared-renewal-reserve`, exit 3). The track moves to review even if every
current registration is prepaid. Counts still describe the observed blocks.
At 260 to 289 bytes the existing terms fit but a 30-byte draft needs attention
(exit 2). At 290 bytes either draft fits on its own (exit 0). A single spare
30-byte window cannot fund both. Recheck after a reservation or grant change.
This comparison covers one monitor’s enrollment. Other writers can still
consume network capacity before the next observation.

The monitor checks the registered artist’s native account even when the catalog has no tracks. Confirm the directory entry, network and owner mapping before reading the grant. For an empty inventory, read the account allowance and the chain’s remaining renewal capacity at one finalized block. For an existing catalog, include every track’s current commitment. The draft estimate and the track status are independent.

Use separate ceilings for each artist. Existing terms take priority. Validate store bytes, renewal bytes, total transaction count and chain-wide renewal capacity. The [draft estimate](../../services/api/src/services/artistAllowance.ts) uses the base audio, cover and metadata ceilings. It assumes no reuse for the next track. Count stores, first registrations for the new graph, pending registrations for existing commitments and one full policy window. The displayed operation count covers that opening envelope. The renewal count estimates the entire term at six seconds per block. A fit applies to this estimate only. A larger prepared graph, simultaneous draft or expired grant requires a new check. The service writer’s admission is separate.

The private monitor reports review dates within 30 days and then within seven days. A reminder follows the agreed UTC term. Track chain expiry and account expiry separately. External notification delivery is still pending.

With a current artist session, **You** can show one allowance notice below
the Studio link. Open **Studio → Tracks** to check the affected recordings.
Recovery takes priority. A single approaching review date can appear
alongside the allowance notice. Multiple tracks sharing that allowance
do not increase the count of tracks to review. After the agreed date,
renewals can continue. Check the registration with Dotify before assuming
that charges have stopped.

The reminder disappears when its reading expires or the artist session
changes. Return to Studio for a fresh check. Silence does not establish
coverage.

The private view omits sender addresses, inventory, grants and receipts. Check that the registered owner and the complete release set match the current catalog. A first publication can use a healthy empty catalog with a registered owner.

From `services/api` build with `npm run build`. Use a [complete private music plan](bulletin-conservation.md) and an explicitly approved RPC. The RPC can observe the payer, content hashes and request origin. Prefer a trusted node. Keep results private.

```sh
umask 077
npm run --silent bulletin:conservation -- --artist-budget "$PAYER_SS58" "$PLAN" "$BULLETIN_WSS"
```

This command reads finalized metadata and never signs. Exit codes are 0 healthy, 1 incomplete, 2 warning and 3 critical. Inspect registration ownership and coverage separately from eligibility for a new registration.

For `--artist-budget`, `asOf` is the timestamp at the **same finalized block**
as the inventory and grant. One `Timestamp.Now` read supplies the calendar date.
A missing or invalid timestamp stops the estimate. The local time at the end of
the scan can differ. Check the provider’s freshness independently. Plain
`--renewal-account` reads do not request the clock.

* Count each unique content block once in the catalog. For example, two songs using the same cover block require one registration through the later term. Count an artist's dependencies conservatively in that artist's forecast. A hash can have only one registered payer at a time. If another artist covers a shared block, flag a conflict. Resolve responsibility explicitly before offering independent coverage. Never charge the same registration to both. Never publish another artist's inventory. Different encodings of one digest require review.
* For a fresh graph, divide the term by the observed retention period at the nominal six seconds per block, round up and subtract the initial store window. Count the prepaid renewal once. Add one contingency cycle. Multiply each count by the unique block count and byte sum. Compare artist and catalog totals separately. Recompute from actual expiry heights for existing titles. Include upload, restoration, cancellation operations, delays and any fees separately.
* For activation, allow room for all eligible additions **plus** a full policy window on the registered payer. Check both account and chain renewal bytes. The worker also enforces a conservative transaction margin. Actual grant expiry is independent. Recheck and replenish before each grant expires, even if the long-term forecast is funded. The worker cannot issue grants.
* [Bulletin renewal](https://developers.polkadot.com/reference/apps/infrastructure/bulletin-chain/renewal/) operates per content hash. The [runtime calls](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L318-L384) prepay the first cycle. [Subsequent processing](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L491-L558) can lose the registration on failure. A counter reservation alone confers no retention.

### Size the recordings still on Bulletin

Use the same `--artist-budget` command with the entire music inventory.
Keep the account, its authority and the artist’s decision separate.
A selected account can be tested for capacity even if no artist has
agreed to use it. The report neither assigns a payer nor creates a hold.

1. Read the top-level severity, grant and `minimumReserve` first. The
   reserve covers the greater of the whole graph and the prior floor
   for each counter, including obligations beyond this selection.
2. Look up `retainedRecordings.included` and `excluded` in `releases`.
   Every audio, artwork and metadata block must be retained for the
   recording to count. Read `earliestExpiry` on this group separately
   from the payer's grant expiry. Investigate excluded tracks even if
   their other blocks are present.
3. `perWindow` counts shared blocks once. `ownRecurring` and its
   `prepaid` subset describe existing registrations, without charging
   another setup cycle. Only `eligible` counts currently eligible new
   registrations. Inspect `refused`, `conflicts` and `unknown` before
   any action. Eligibility can still change before submission.
4. `ifAllEligible.required` adds a first prepayment for each eligible
   **and refused** unregistered block to the full reserve. This sizes
   the case where every refusal has been resolved. It cannot predict
   whether a refusal can be resolved with more allowance. The estimate
   is withheld for an empty selection, an unknown renewal lookup or a
   foreign or one-off registration in the selection. Without an active
   grant both payer deficits are null. Chain capacity is checked separately.

For example, two complete tracks of three blocks each share one cover.
A third is missing its audio. If all five distinct retained blocks of
the complete tracks are 10 bytes each and one already has an owned
recurring registration, four need an initial prepayment. A floor of 10
operations and 100 bytes gives a conditional total of 14 operations and
140 bytes. Even with that much headroom the full report stays critical
until the missing track is addressed. A shortfall against the conditional
total also raises a critical alert. Never sum per-artist estimates to
assign charges for a shared recording.

Use the [Product check](bulletin-conservation.md#test-a-separate-renewal-account)
separately. Keep any intervention subject to fresh reads, explicit
approval, the existing journal and all other active commitments.

#### Compare six months with a year for the retained group

Use `retainedRecordings.ifAllEligible.terms` for two conditional periods
starting at `asOf`. The separate `scenarios` fields estimate a **fresh** graph.
Neither changes the review dates in the artist’s journal.

- Inspect `throughBlock` at six seconds per block. Count only boundaries
  strictly before the period ends. A new registration prepays one cycle
  at setup. An owned recurring registration with `paid: true` has already
  covered its next boundary. With `paid: false`, count a charge at its
  next expiry. Count each shared block once at its own observed height.
- `later` totals those subsequent operations and renewal bytes. The period’s
  `required` includes the opening amount and this later work. Compare the
  network’s simultaneous capacity with the opening amount only.
- Read `payerShortfall` against the observed account counters and
  `grantLastsThroughTerm` separately. An expiry at the projected end block
  already needs review. Without an active grant both payer gaps are unknown.
  Missing grant evidence also leaves its duration unknown.
- The result covers the **included titles only** and keeps the full reserve.
  Other active registrations can keep charging, even for an excluded title.
  Check those separately before making a decision. A longer-term gap changes
  neither the one-window alert nor permission to spend.

## Optional experiment with explicit sponsorship

This path spends a dedicated service allowance. It cannot be used to charge an artist. Require separate written scope, signer, term and operator budget approval. A missing artist allowance never selects this path. Use separate journals and status directories for the two modes.

Before upgrading an enabled sponsor, stop it and run `--check` with the
new reader. A title with [generated artwork](bulletin-conservation.md#generated-artwork)
can now qualify with its audio and metadata alone. Review the additional
titles and proposed actions against the approved scope before resuming.
An uploaded cover still requires its own inventory.

Use one exclusive signer, journal and process per sponsor. No other user of its nonce. Use an owned private directory (0700), individual files (0600), absolute paths and durable local storage. Keep the signing seed outside both state and projection directories. The seed must be exactly 32 raw sr25519 seed bytes, never a phrase in JSON or an environment variable. The public prefix-42 account must match. Never use a Product deployment key, music writer, demo signer or artist wallet. The worker needs read-only access to the publisher profile and **data** inventories. Deny access to its signing key and content keys.

Example private policy shape. Replace every placeholder, validate network, addresses and limits, and use the actual registered artist and directory. The numbers are illustrative.

```json
{
  "schema": "dotify.artist-renewals.v1",
  "funding": "explicit-service-sponsorship",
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

Pre-create the optional projection directory separately. Use the same genesis and approved endpoint as the publisher. Supply a complete committed JSON catalog snapshot under five minutes old, refreshed atomically. Shared deployments need the [committed W36 export](#export-the-committed-w36-catalog) before activation. A stale, excluded or catching-up catalog blocks the pass. Use only a registered-artist publisher with a matching `publisher.json`, admission ledger and job receipts. Legacy titles without claims need audited reconstruction. Bound each pilot inventory to 64 titles and 8,192 dependency references including history. Count historical records in sizing. Benchmark scan time and partition by distinct sponsors before expanding. A shared hash must have one coordinator across partitions.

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

## Monitor and stop the optional sponsor

* Monitor process exit, last successful pass age, `last-pass.json` blockers, grant life, registration loss and all expiries independently. Warn at 20,000 blocks, escalate at 5,000 or immediately on missing data, stale evidence, conflict or refusal. Budget time for the whole queue. Passes stop starting writes after 240 seconds. Measure throughput before onboarding. Alert delivery requires an external monitor.
* Preserve `terms.json`, private inventories, receipts and the policy together off-volume. Never reinitialize a lost journal. After a crash confirm the process has stopped before reconciling its lock. An uncertain submission blocks further writes. A later confirmed matching recurring registration can settle a pending enable. Otherwise reconcile the signer nonce, finalized transaction, events and storage with an operator before any repair. Never resubmit blindly.
* Missing blocks need restoration from authenticated materials. Verify every CID, graph edge and key mapping, store under separately approved capacity and reread the entire graph. Treat a changed root as a new artist-approved publication with migration of prior access. A gateway response cannot prove retention.
* At term end the worker disables only registrations it manages with no remaining covered reference. An outstanding first prepayment must run first. Keep the signer authorized and the worker running until all due cancellations are confirmed. **Stopping the process does not cancel on-chain renewals.** An outage can extend spending beyond the target. Bound network grants, audit them independently and keep a manual recovery owner. Confirm the last relevant registration is gone before retiring state.

## Export the committed W36 catalog

Use this only for a monitor backed by [shared API state](shared-api-state.md).
The exporter reads one committed version of the registration, catalog and
matching checkpoint in a read-only transaction. It neither competes with the
indexer nor reads a gateway. Its output is private and includes inactive works.

1. Choose one dedicated database and namespace. Verify the trusted W36
   writer, chain, directory and reconciled catalog against an independent
   finalized observation. The first export has no previous height to compare.
2. Provision one restricted login, with database CONNECT and schema USAGE,
   no role memberships, elevated privileges, object creation or direct W36
   access. Check inherited grants, including PUBLIC. Keep it separate from
   the API, monitor signer and view owner. As the trusted owner with access
   to this namespace, run the [one-time SQL](../../services/api/scripts/provision-artist-catalog-view.sql)
   from `services/api` using an approved psql connection.

   ```sh
   psql -X -v ON_ERROR_STOP=1 -v namespace="$STATE_NAMESPACE" -v reader="$CATALOG_READER" \
     -f scripts/provision-artist-catalog-view.sql
   ```

   The fixed [view](https://www.postgresql.org/docs/16/sql-createview.html)
   excludes the session epoch, nonce, revocation and unrelated documents.
   A named [default grant](https://www.postgresql.org/docs/16/sql-alterdefaultprivileges.html)
   on the view blocks provisioning. Test SELECT as the reader and refusal
   as a bystander. Review the grants again after any role changes.
3. Build the API. Supply only the exporter with `CATALOG_DATABASE_URL` using
   that login, an explicit password, host and database in a secret store.
   Use `?sslmode=verify-full` with the trusted server name and CA for remote
   PostgreSQL. Only a loopback test may omit the TLS option. Do not copy the
   API environment or put a DSN in logs or arguments. Match `STATE_NAMESPACE`,
   `CATALOG_CONFIRMATIONS` (default 2) and `CATALOG_POLL_INTERVAL_MS` (default
   10000, range 1000–60000) to W36. This check assumes a five-minute
   reconciliation interval.
4. Point the monitor's `catalogFile` into an owned, empty 0700 directory on
   a durable local filesystem. Keep policy, journals, snapshots for the API
   and backups elsewhere. Use one cooperating writer, with the directory
   mounted read-only for a separate monitor. The resulting 0600 file must
   be readable by the monitor's OS identity. Even a check uses a temporary
   exclusive lock. No sidecar or unrelated file may coexist.
5. For each pass run `--export` before the monitor and stop on failure.
   `--check` validates the inputs without publishing a file. Both use the
   same absolute private policy path and return counts and age only.

   ```sh
   npm run --silent bulletin:catalog-export -- "$MONITOR" --check
   npm run --silent bulletin:catalog-export -- "$MONITOR" --export
   ```

A fresh catalog must cover every monitored artist, preserve prior registrations
and tracks, have no excluded records and reach the configured confirmation
depth. Data must be at most five minutes old and reconciled within five
minutes plus one poll on both clocks. The check trusts the W36 writer and
clocks. It proves neither storage retention nor playback.

At the same indexed height, both commands require the same block hash and
the same W36 content revision across all artists and tracks. A heartbeat
alone preserves the original file and age. A change to a track's activity,
source or listening terms at that height stops the pass in the `catalog`
phase, even if the new checkpoint is internally consistent. Investigate the
conflict before running the monitor. A later confirmed block can carry a
legitimate change while preserving the original registrations.

On exit 1, check the reported phase, stop downstream work and keep the last
file. Investigate stale data, chain changes or a lost lock before retrying.
After interruption check the destination against the committed pair and
confirm the writer has stopped before recovering any lock or stage file.
For a planned cutover, pause both processes, revoke the reader's access,
retire the old fixed-namespace view, preserve the old file separately and
verify the new baseline before resuming. Never delete the current file to
bypass a stale height or a missing track.
