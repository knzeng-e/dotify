# Listening and Studio consistency review

Scope of the 22 December 2026 review on [dev b9d39ac6](https://github.com/knzeng-e/dotify/commit/b9d39ac67e496831bbdc5faa96acad9dcbd1270a).
This is a Web and Product candidate under [Lagon #532](../lagon.md).
The [Le fil follow-up](../lagon.md#following-the-artist) builds on #558.
It changes the heart to a bookmark and covers the discovery and artist
paths below. See the [browser comparison](evidence/lagon-le-fil-2026-12-22.md)
for the 101-release check and the remaining device work.
The [production sequence](listening-and-publication-readiness.md) still owns pilot readiness.

## What failed on the delivered client

After [0.1.107](evidence/studio-0.1.107-public-asset-rollout-2026-12-22.md)
the artist confirmed publication of a full-length release. The public catalog
subsequently returned the active release with Classic access at 4.21 PAS.
The submitted screen recording shows the signature prompt at 00:37,
confirmation pending at 00:41 and the old Free form at 00:43. At 01:27
the listener saw an unlock dialog quoting 0 PAS. The recording establishes
an inconsistent offer. It does not show a transfer.

Studio previously reported success after refreshing the ordinary cached
catalog. Its result could precede indexing, or come from local fallback.
A failed Free check also reached the generic Classic offer. These two
failures explain how different screens could contradict each other.

## Candidate behavior and acceptance

| Journey | Change | What to verify on Web and Product |
| --- | --- | --- |
| Studio → Music → player | Read the exact release from its artist runtime after inclusion. Compare active state, mode, exact amount and applicable verification level. | Change Free to 4.21 and back without reloading. The editor, release list, listener options and player agree. A delayed response offers a check with no second signature. |
| Prior buyer or new listener | Keep existing receipts. Revalidate terms before reserving a new payment. A failed Free check never opens payment. | Reprice on another device with the receipt open. No outdated approval is requested. Earlier purchases can still be checked when the release is active. |
| Solo → browsing → Room | The player and dock use the same local heart. Only a uniquely identified active catalog release can be saved. | Keep one song selected locally while hearing another in a Room. Save the live song. Audio progresses, the Room stays joined, the guest requests no key and only the guest sees the saved state. |
| Invitation → Room → Studio | Interpret a pasted code or link as one destination. Report malformed input in place. Studio protects a running Room. | Paste a complete link on a phone, then a link with two destinations. Only the valid invitation advances. Return to the original Room without announcing a visit. |
| Browsing during playback | Library subscribers receive playing, pause progress and history changes separately from the transport clock. | Play, pause, seek and resume with the same audio element. Scroll a large library. Inspect the active cover and controls at 320, 390, 768 and 1440 CSS pixels. |

The policy read is public metadata. Existing authorization, key delivery,
payment verification and Room permissions still apply. The session keeps
directly observed policies so conflicting API responses can be checked.
Other devices can still see an older catalog until their next refresh or
access check. Reloading ends local transaction follow-up. Check the original
wallet activity before submitting again. Live signing, real sound on both
devices and Host performance need separate acceptance.

## Further work from the cross-screen review

These are proposed follow-ups, in priority order. Each has an observable
completion condition.

1. **Catalog and You.** With more than 100 releases including inactive ones,
   resolve saved identifiers beyond the first page. Distinguish loading,
   unavailable and empty. Let a buyer open an unlocked title from the
   collection using the same actions offered on Music. Test a new account,
   an earlier buyer and a shared browser profile separately.
2. **Discovery and artist profiles.** Use the same cover action and accessible
   name on Music, artist pages, search and queues. Show listening options for
   locked tracks and release details for guests. Keep title, artist and the
   heart readable with enlarged text and a keyboard open.
3. **Transport and performance.** Profile a full 100-card screen through
   30 seconds of playback. The subscription test isolates the React clock.
   The slower player-state updates in the session and catalog still need
   measurement. Record first sound, render count and long tasks on a phone
   before changing the audio pipeline or splitting the main bundle.
4. **Studio, receipts and recovery.** Revisit an unresolved edit after a
   reload or a conflicting change from another device. Offer a durable,
   account-scoped check and an explicit resolution path. Exercise offline
   recovery, access withdrawal, reconnect, reduced motion and keyboard focus.
5. **Account, support and settings.** Check the full path from an artist credit
   to a gift, cancellation, receipt and return to the same song. Verify that
   diagnostics name the current build and unsupported Host features, and that
   copying support details requires an explicit action. Use fixtures for
   payment and failure cases.
