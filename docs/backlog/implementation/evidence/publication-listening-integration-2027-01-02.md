# Publication and listening integration · 2 January 2027

**Candidate for review. The public pilot stays on hold.** Follow one question
through this review. Can an artist finish a second track, preserve the first,
and share the right recording with a listener who joins a Room?

This is a combined check for [#158](https://github.com/knzeng-e/dotify/issues/158)
under the [selected readiness plan](../listening-and-publication-readiness.md).
It does not authorize a deployment, storage operation or payment. The original
PRs below remain the place to inspect each decision and its discussion.

## Review order

Start with the four journeys. For each, the PR link leads to the discussion
and the head link pins the code included in the candidate. A later branch
can include changes from an earlier PR. Review the [combined changes](https://github.com/knzeng-e/dotify/compare/97a77beefe08f7d0f63c73ef22bc8910a9df3048...11e34209d5619dfda60cbf8f5919f08aa924a3a9)
once, paying particular attention to where those decisions meet.

### 1. Prepare and sign

Start in [Studio](../../../../web/src/views/artist/StoragePlanPanel.tsx).
Can two artists review their own budgets without reserving the same capacity
twice? Check the [plan](../../../../services/api/src/services/artistPlans.ts)
and the [request presented for approval](../../../../web/src/features/artist-studio/recordingSignature.ts).
A local hold expires. It cannot grant network capacity or sign a renewal.
The full artist-funded recording path uses an offline rehearsal. Ordinary
hosted publication still uses service capacity.

| PR | Head | What to challenge |
| --- | --- | --- |
| [#628](https://github.com/knzeng-e/dotify/pull/628) | [`612051b6`](https://github.com/knzeng-e/dotify/commit/612051b668382ad1d8b4ecf1aa5db2cab4581c4e) | Keep the action under the finger when an artist profile finishes loading. |
| [#613](https://github.com/knzeng-e/dotify/pull/613) | [`41472480`](https://github.com/knzeng-e/dotify/commit/41472480be658488798602d0490668513c0b6919) | Check capacity before transferring audio. |
| [#615](https://github.com/knzeng-e/dotify/pull/615) | [`4f94e30f`](https://github.com/knzeng-e/dotify/commit/4f94e30f046f483d880c0b5522398c03b18a9a46) | Price a draft against competing local holds. |
| [#625](https://github.com/knzeng-e/dotify/pull/625) | [`01f62b16`](https://github.com/knzeng-e/dotify/commit/01f62b1615d6f1a9cdfc6905d446b4118356204c) | Flag terms that the last allowance observation cannot cover. |
| [#617](https://github.com/knzeng-e/dotify/pull/617) | [`36b799a7`](https://github.com/knzeng-e/dotify/commit/36b799a781b9bef247204ea24ff039bb8f133ee6) | Match a Product approval to the artist, call and result. |
| [#623](https://github.com/knzeng-e/dotify/pull/623) | [`aa56fb80`](https://github.com/knzeng-e/dotify/commit/aa56fb80198b7e5d2e5c65f6e62274b73641eeaa) | Resume the approved operation without asking for the same signature twice. |
| [#627](https://github.com/knzeng-e/dotify/pull/627) | [`4fad19a4`](https://github.com/knzeng-e/dotify/commit/4fad19a4c27897a67cc55f73bba212964379eb69) | Distinguish time in the wallet from network confirmation. |

### 2. Recover a publication

Follow a missing acknowledgement from [Studio](../../../../web/src/services/pinata.ts)
to the [queue](../../../../services/api/src/services/streamingJobs.ts).
Distinguish a transfer with no usable reply from a job with a known receipt.
Can an artist check its status, leave their files untouched and let another
artist publish? Then verify the [catalog decision](../../../operations/artist-recording-catalog.md).
A receipt alone cannot establish that listeners can find the track.

| PR | Head | What to challenge |
| --- | --- | --- |
| [#611](https://github.com/knzeng-e/dotify/pull/611) | [`14b6e33f`](https://github.com/knzeng-e/dotify/commit/14b6e33f9ca35b4b44abc23565867ccec59d6347) | Read a lost publication result without resubmitting. |
| [#619](https://github.com/knzeng-e/dotify/pull/619) | [`ef3a5b3b`](https://github.com/knzeng-e/dotify/commit/ef3a5b3b2a8e05cd9c08ab73ba3ff6a6f4e0b380) | Resume interrupted uploads without occupying the shared writer indefinitely. |
| [#631](https://github.com/knzeng-e/dotify/pull/631) | [`49cda23f`](https://github.com/knzeng-e/dotify/commit/49cda23fa09677942c3fa401af7663e86cef0e0e) | Queue a retry behind artists already waiting. Preserve attempts if the writer pauses. |
| [#621](https://github.com/knzeng-e/dotify/pull/621) | [`79f65c15`](https://github.com/knzeng-e/dotify/commit/79f65c1532b19150bbed0ddc23083d2f0134a28a) | Offer removal only for an explicitly eligible stopped job. |
| [#632](https://github.com/knzeng-e/dotify/pull/632) | [`640442e6`](https://github.com/knzeng-e/dotify/commit/640442e6e5bd5e66468951f76d99b880aa01ebfb) | Keep preparation receipts separate from other tasks and make a status check read-only. |
| [#610](https://github.com/knzeng-e/dotify/pull/610) | [`2fadc440`](https://github.com/knzeng-e/dotify/commit/2fadc440ef9c3d53a76b215c453c097d22ee2c86) | Check catalog identity against the runtime and exercise both real custody shutdown paths. |

### 3. Recover a recording

Follow the [archive reader](../../../../services/api/src/services/artistPublication/recordingArchive.ts)
into the [recovery rehearsal](../../../../services/api/scripts/research/recordingOperatorRecovery.test.mjs).
Remove the working copy from the test. Can the reader verify the complete
recording, recover the key independently and still enforce access?
The paid recovery and Room audio demonstrations use different synthetic
recordings. A single physical journey remains open.

| PR | Head | What to challenge |
| --- | --- | --- |
| [#616](https://github.com/knzeng-e/dotify/pull/616) | [`0467939c`](https://github.com/knzeng-e/dotify/commit/0467939c74106f3663fa885e0df75098871058b7) | Back up one confirmed recording while its source is available. |
| [#614](https://github.com/knzeng-e/dotify/pull/614) | [`a634d741`](https://github.com/knzeng-e/dotify/commit/a634d7410b7b8c6dbfde0cd8a1ab4c60253f0c7e) | Reconstruct the committed recording from verified archives. |
| [#620](https://github.com/knzeng-e/dotify/pull/620) | [`538eb647`](https://github.com/knzeng-e/dotify/commit/538eb647aab8a052540244d673816f55c92292e5) | Require an independent recovery before retiring the working copy. |
| [#622](https://github.com/knzeng-e/dotify/pull/622) | [`c171589d`](https://github.com/knzeng-e/dotify/commit/c171589d01976f087921197ad41a6edd79231628) | Rehearse protected playback after a paid recording is recovered. |
| [#624](https://github.com/knzeng-e/dotify/pull/624) | [`672b0194`](https://github.com/knzeng-e/dotify/commit/672b01945e70874247753d999b587ef8836b11c6) | Test cold retrieval and recognizable guest audio after losing the source. |

### 4. Listen together

Inspect [Room admission](../../../../web/src/hooks/useSession.ts) alongside
[track selection](../../../../web/src/hooks/useCatalog.ts). Change tracks
while the Room opens. When a switch is denied, can the guest still hear
the old source or see its credits? Recover with an allowed track in the same
Room. The [capture path](../../../../web/src/features/player/roomCaptureDestination.ts)
must preserve local stereo. Linux WebKit mixes the outgoing signal to mono,
which can cancel opposite-phase material.

| PR | Head | What to challenge |
| --- | --- | --- |
| [#612](https://github.com/knzeng-e/dotify/pull/612) | [`04528ef7`](https://github.com/knzeng-e/dotify/commit/04528ef795699738c0466f1acc47c5657fc36134) | Observe playback and outgoing capture together on the first play. |
| [#626](https://github.com/knzeng-e/dotify/pull/626) | [`01093045`](https://github.com/knzeng-e/dotify/commit/01093045673fb258d9bb4b5cb6103228e2a23995) | Use one solo source and prepare the Room stream at handoff. |
| [#629](https://github.com/knzeng-e/dotify/pull/629) | [`8a588291`](https://github.com/knzeng-e/dotify/commit/8a58829108584f5b7d1f330990b02437ca64324f) | Measure the guest signal and isolate the Linux WebKit mono capture path. |
| [#630](https://github.com/knzeng-e/dotify/pull/630) | [`6702405b`](https://github.com/knzeng-e/dotify/commit/6702405beccc706dec3394005df1bdb4accd87b1) | Keep the selected track and sharing permission through Room admission. |
| [#618](https://github.com/knzeng-e/dotify/pull/618) | [`894781b2`](https://github.com/knzeng-e/dotify/commit/894781b29ef1d0d01031640a028114beec481edb) | Close the tip fixture cleanly on an early guest departure. |

## Integration checks

The base is [dev at 97a77bee](https://github.com/knzeng-e/dotify/commit/97a77beefe08f7d0f63c73ef22bc8910a9df3048).
The first-parent history of [8753b9a3](https://github.com/knzeng-e/dotify/commit/8753b9a39f05d2b657a417753c3e7a096f1087c9)
contains ten integration merges. All 23 heads above were confirmed ancestors
using `git merge-base --is-ancestor`. Their tree
`73cc4d735309164cab035a8b64803ff23da1d446` matched the local rehearsal
built in a different order. No source head was force-updated for this check.

The [browser workflow](https://github.com/knzeng-e/dotify/commit/58d90a7a9142aeba7ebd7d8ba4b720c6b40a9702)
keeps eight required W01 names. See the [CI procedure](../../../operations/dev-quality-gates.md#parallel-browser-checks).
Review the W35 streaming and W36 shared-state jobs as well, even when the
required checks have finished.

The [Studio integration fix](https://github.com/knzeng-e/dotify/commit/d43f7c8a10155241b999f0222f6c392f7c34c4cb)
ties sign-in to the current draft. Replace a file while a challenge is
pending. The abandoned request must not prompt the artist, including after
an expired session. Now interrupt status checks on an accepted job. When
the service reports that the preparation stopped and qualifies for removal,
**Check preparation** should offer a [separate decision](../../../operations/streaming-publication.md#review-a-stopped-preparation)
with **Keep files** focused. Only explicit confirmation may send a removal.

The [playback checks](https://github.com/knzeng-e/dotify/commit/11e34209d5619dfda60cbf8f5919f08aa924a3a9)
exercise two separate decisions. After three seconds, **Previous** restarts
the track. Near the start it selects the previous track. Watch the natural
advance first, then pause and seek to the beginning before testing reduced
motion. In a Room, the host clock must advance before opening a second
page. Only decoded audio at the guest proves that sound reached them.

## Decision boundary

Run the checks on the integration revision before merging. With a merge
commit, verify each source head against the updated `dev` and check its
post-merge CI before considering the individual PRs superseded. Do not
repeat the individual merges.

The remaining evidence includes genuine artist approvals, independent
archive and key recovery, and a matched Web and Product trial on consenting
devices. Verify who hears the track, who is credited, and how the artist
receives value. The [pilot decision](../W13-pilot-release.md) stays separate
from the repository merge.
