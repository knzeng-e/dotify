# Compare a Studio publication and first sound

Use this procedure for [#407](../backlog/bulletin-publication-admission.md). It needs two approved, comparable, previously unpublished works. Run separate pairs on Web and Product with the same reviewed application and backend generation. A timing report is an operator observation. It cannot authorize storage, prove payment, verify rights or approve a rollout.

## Prepare a pair

1. Validate rights, two available places, credentials, the actual payer and sufficient storage and renewal capacity for **both** works with the [publication procedure](bulletin-artist-publication.md). Record the planned deployment identities, server revision, fresh-job checks, cost per dependency, test network, reader and actual devices in the private acceptance record. Check recovery and rollback first. Never switch an active writer profile in place.
2. Keep the approved reader and Studio builds identical across both runs. The controlled variable is standard versus compact audio storage on the service. Arrange independent reviewed writer profiles for that variable. Use one encoding, access policy and source format. Keep each of the duration, source size and cover size within 10% of the smaller value as a local comparison convention. Match network and device profiles across runs. Keep other work off the test devices.
3. For device capture use a clean, committed QA build with the existing `VITE_DOTIFY_DEBUG_PANEL=true`. No test flags, mock accounts or demo media. Record the deployment CID and version for Product. A panel from a different build cannot attest the public release.

## Check the draft before starting the timer

Confirm the title, artist name and note against the prepared recording.
For paid listening, enter a positive price the selected network can settle.
French accepts the decimal comma. Changing language keeps the amount.
Add each recipient with a valid payment address and a positive share.
Check the artist's effective share, including any remainder. Finish or
remove incomplete rows before approval. The review links take you back to
the field to correct without clearing the other credits.

Before offering to restore a prepared draft, Studio checks the captured
terms and any network precision it knows locally. The live runtime still
has to accept the price and split. A local demo can already have an upload
by the time the artist enters these details.

## Check an interrupted approval

Before submitting, change the listening price or a recipient share. On a
narrow screen, use **Continue** once while leaving the field. Check that the
review opens with the intended price and credits. Repeat with the keyboard.
Holding Enter on **Continue** should focus the review and leave the draft
untouched. Confirm that no additional upload or transaction starts until the
artist explicitly activates **Publish this track**. The local demo already
prepares audio and artwork when the files are selected.

Keep the same tab open. You can dismiss the progress window, listen and return
to Studio. Pending checks stay in memory for the original account in this app
session. A reload or another device loses that context. In that case, review
the account history and the artist’s catalog before deciding on another attempt.
If a wallet prompt appears after an account switch, decline it. A Product Host
can still open a prompt it was preparing. Dotify checks the session again
before returning a signature to the Product SDK.

| Studio shows | What to do |
| --- | --- |
| **Upload unconfirmed** | Dotify has no usable acknowledgement for a file or its details. Keep this tab open. **Resume preparation** (*Reprendre la préparation*) may send the file again. If the service already supplied a usable job ID, Studio checks that job first. |
| **Recording received** | Keep the original draft and account open. **Check preparation** reads only the accepted recording. If this browser could not save the reference, closing the tab can lose that link. |
| **Review deletion** | A [stopped preparation](streaming-publication.md#review-a-stopped-preparation) can qualify for removal after three attempts. Checking opens no deletion request. Review the recording and keep the files or confirm removal separately. |
| **Sign in and check** | The previous session has expired. Use this action to sign in and read the status. It cannot approve a publication. |
| **Music ready** | Review the draft, then choose **Publish this track** when ready. Checking stops before the cover, track details and publication approval. |
| **Couldn’t check preparation** | Check again in this tab. Starting another publication may send the file again. If Studio reports a specific storage limit instead, follow its instructions before retrying. |
| **Publication declined** | The wallet reported a refusal before Dotify observed a submission. Close the message and review the draft. |
| **Waiting for confirmation** with **Check again** | The request may have been sent. Use **Check again** (*Vérifier à nouveau*) to read the result without sending or signing. A Web transaction reference is available in technical details when the wallet returned one. |
| **Publication approved** | Keep listening. Studio checks the catalog automatically while visible, up to 28 scheduled reads. **Check visibility** resumes a paused check. The timer indicates the next check. Indexing time can vary. |
| **Track visible** | The listing matches, but the original approval could not be verified. Keep the observation separate from completed timing runs. |
| **Publication needs attention** after a confirmed revert | Review the failed transaction and the draft before trying again. |

On Web a receipt must match the submitted transaction, including after a
wallet replacement or cancellation. On Product the normal path waits for the
finalized result. With no usable receipt the manual check can still verify
visibility. A missing entry, a partial index or different terms do not prove
a failed transaction. Keep the original account and check again. Avoid another
publication while the first is unresolved.

If a payment owns the dialog, finish or dismiss that task first. The publication
status returns as a button. Open it to see the result or request a paused
check. Opening the status neither signs nor submits anything. A completed
result belongs to this account and network in the current tab. Closing that
result or beginning another publication retires it. Changing the account or
recording also ends any action tied to the previous upload.

An upload sign-in belongs to the current draft. Before showing the approval
or sending its reply, Studio checks that the visit is still active, including
after a session expires. Replacing a file or joining a Room cannot dismiss a
wallet prompt that is already open. Another active request from the same
account and signing identity may still need the same sign-in. Accepted
preparations survive a change of view.

## Capture each run

Use one timer per page. A Room timer reserves the page until **Done** or
**Cancel sample**, including while you copy the result. Resetting the test
or changing its candidate or profile cancels that timer. If another tab
changes the bound setup before confirmation, discard the attempt and start
again with the intended profile.

* **Publish.** Start with a new draft and cover. After approval and a fresh match for the artist, runtime, recording, files, credits, access terms and payout split, open **Track published → Technical details → Publication timings → Copy**. This produces the `publication` object. In French use **Titre publié → Détails techniques → Durées de publication → Copier**. The app sends no timing report. Inspect clipboard contents locally. Keep a separate private record of errors, interruptions and attempts that never complete.
* **Listen alone.** On the selected device, open the QA first-sound panel, bind the candidate and test profile, and start with no previous samples. Choose ordinary playback, the relevant free or authorized flow and cold cache. Start a sample, play this release, confirm the first sound you hear and export the single-sample JSON as `solo`. A successful capture also requires observed streaming. Preserve the full suite separately for [startup budgets](../../web/scripts/first-sound-readiness.mjs).
* **Listen together.** On a separate fresh guest device, bind its candidate and profile in the same panel and choose **Time next room join**. Have the host play this release. Join the room within the current page and tap **I hear the room** when audible. Use **Copy room timing** for `room`. Include only this guest measurement. The 120-second window starts when armed. A stale stream, route change or retry needs a new attempt. A full reload cancels the observation. This records neither a room code nor a track name.
* **Check the match.** The observer checks that the same recording played in both paths and that the guest started cold. Fill `input` with integer `durationSeconds`, `audioKiB`, `coverKiB`, lowercase `format` (wav, mp3, m4a, aac, flac or ogg), and three booleans `newPublication`, `coldGuest` and `sameTrackChecked`. Set these only after checking. The private match remains human because an app identifier would allow the exports to reconstruct a listening history.

## Compare locally

Create a private JSON file under a private directory with exactly two objects named `standard` and `compact`. Each has the four fields `input`, `publication`, `solo` and `room` above. Embed the JSON objects directly. Do not include file paths, names or observations about people.

```sh
cd web
npm run compare:publication -- /private/path/pair.json
```

The operator must own the file and only that user may access it (mode 0600, at most 256 KiB). The command reads locally and prints numeric elapsed times and differences. A negative difference means compact was faster for that stage in this pair. One pair cannot establish a typical latency. A rejected comparison requires a new or corrected observation. Retain the failure record.

**Interpretation.** Timings start after local form validation when the artist submits. Initial checks include reading the file and resolving the upload identity. Transfer runs from the audio request to its accepted response. It is included in audio time. Audio and cover are both included in assets. On Web, approval ends when the wallet returns a transaction hash. On Product, approval ends at the first SDK broadcast notification. This marks the start of sending. The network can still reject the submission. Confirmation includes the subsequent wait for the receipt or Product finality. If Product omits that notification or sends it only after inclusion, a completed publication can still appear in the catalog, but there is no timing sample to compare. Catalog time starts after confirmation and includes polling intervals, any time away and manual checks. Counts include each observer-initiated read, including manual checks, without changing its retry budget. The announcement reports when the app observed the row. Background throttling or a suspended device can affect the clock.

A prepared upload, a client retry, or an interrupted observation cannot serve as a fresh paired result. Reconcile the server's own job history because the browser cannot determine whether a new POST reused work on the server. Guest joining, media playback and audible confirmation share the same starting instant. Do not sum those values. A human response includes reaction time. Keep real release evidence private and publish aggregate observations only.

## Count a complete recording offline

Run this dry comparison on a workstation with the API dependencies and FFmpeg
(including the MP3 and AAC encoders). It generates 283 seconds of pink noise
and a synthetic image in a private temporary directory. It accepts no song,
account or RPC as input.

```sh
cd services/api
npm run test:storage-model
node --import tsx scripts/compare-bulletin-publication.mjs
```

Read `recordings.scenarios` in pairs with the same artwork. The standard
and compact layouts use the same encrypted master and renditions within
one run. Each pair is repeated with the same uploaded artwork, then with
a generated cover that needs no uploaded files. Each alternative rebuilds
its own release metadata. The older `layouts` field counts audio alone.

* **Storage.** Read `stores` and `storeBytes` for the whole title. Count a
  repeated block once within that alternative. Start each alternative with
  no receipts. The source breakdown shows both total and incremental cost.
* **Ordering.** `waves` counts successive groups of writes after dependencies
  are ready, in audio, cover and metadata order. The comparison assumes
  equal durations and windows of four writes (1 MiB) or sixteen (4 MiB).
  The registered artist route still excludes compact layout and the wider
  window. Neither count measures elapsed time.
* **Conservation.** In a separate model, the artist starts with an empty
  inventory. Each distinct block needs a store and a prepaid registration.
  `terms` applies the artist writer's forecast for six and twelve calendar
  months to later renewals. `operationsIncludingSetup` already includes the
  opening pair for each block. The nominal six-second block and compressed
  1,024-block retention are fixture assumptions. This deliberately excludes
  any existing obligations, quota reserve or usable grant. Never request
  allowance or approve spending from these numbers.

Repeat the comparison after a codec or graph change. Use the same FFmpeg
build for a like-for-like comparison. Encryption uses fresh keys and a
fresh ledger each run. Publish aggregate counts only. The paired device
procedure above still needs separate, authorized fresh publications.
