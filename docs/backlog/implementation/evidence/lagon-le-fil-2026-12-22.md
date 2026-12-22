# Le fil · two listeners, one Room

Local comparison on 22 December 2026 for [Lagon #532](../../lagon.md) and
[artwork and presence #541](https://github.com/knzeng-e/dotify/issues/541).
The reference was tested `dev` after #558, `7bf89363af174c3b2ae88e365461f055bfd25b40`.
The client under review was `7a17f53f030cc3724ba6932c34f3da7c2a72581e` on
`feat/lagon-le-fil`. The same React app and existing Socket.IO fixture ran
locally with Node 22.23.5. No release was deployed. Wallet and chain
interactions used controlled fixtures.

## What changed in the rendered journey

| View | Reference | Candidate |
| --- | --- | --- |
| Guest at rest, 390 × 844 | [Before](assets/lagon-le-fil/room-before.webp) | [After](assets/lagon-le-fil/room-after.webp) |
| Reply, simulated 390 × 430 visible viewport | [Before](assets/lagon-le-fil/keyboard-before.webp) | [After](assets/lagon-le-fil/keyboard-after.webp) |
| Return to Chat, 390 × 844 | [Before](assets/lagon-le-fil/return-before.webp) | [After](assets/lagon-le-fil/return-after.webp) |
| Host, 1440 × 900 | [Before](assets/lagon-le-fil/host-before.webp) | [After](assets/lagon-le-fil/host-after.webp) |
| Single invitation, 390 × 844 | [Before](assets/lagon-le-fil/invitation-before.webp) | [After](assets/lagon-le-fil/invitation-after.webp) |
| Single invitation, 1440 × 900 | [Before](assets/lagon-le-fil/invitation-wide-before.webp) | [After](assets/lagon-le-fil/invitation-wide-after.webp) |
| Artist, 390 × 844 | [Before](assets/lagon-le-fil/artist-before.webp) | [After](assets/lagon-le-fil/artist-after.webp) |
| Selecting the latest release, 390 × 844 | [Before](assets/lagon-le-fil/options-before.webp) | [After](assets/lagon-le-fil/options-after.webp) |
| Artist, 1440 × 900 | [Before](assets/lagon-le-fil/artist-wide-before.webp) | [After](assets/lagon-le-fil/artist-wide-after.webp) |
| Selecting the latest release, 1440 × 900 | [Before](assets/lagon-le-fil/options-wide-before.webp) | [After](assets/lagon-le-fil/options-wide-after.webp) |

The paired views use the same local fixtures, names, messages and sunset art.
These are browser captures. The keyboard views show only the part
above a simulated inset on a 390 × 844 viewport. The WebP copies keep the
original dimensions. Contrast checks used the original browser pixels.

### 1. Returning to a sentence

Maya hosted the protected *Sous la lune*. Noé started replying to
Maya’s guitar question, opened Éloïse Ndong ☥’s page, saved the release
and returned. Maya sent
“Comme une berceuse.” during the visit. The base kept the stream running
but lost the text, the reply target and the unread boundary. Its
[first reply tap](assets/lagon-le-fil/before-reply.webp) did not compact
the player in this run. The paired base view required a second tap.

At rest, the displayed artwork grew from 46 to 103 CSS pixels. The artist
target grew from 24 to 44 pixels high. The log changed from 350 to 315 pixels
with the five messages still in view. In reply mode the log measured 151
pixels against 147 previously. The 44 × 44 Send button ended at y=420
in the 430-pixel visible area. No page or main scroll was needed. The
credit and local pause remained reachable. The [sent reply](assets/lagon-le-fil/sent.webp)
arrived once with its quote.

With a different previous solo track, the guest saved the live release.
When Maya changed tracks during the visit, saving from the dock followed the
new track. The original card still saved the original release. The live
player showed the new track on return and kept the valid reply. Only a
separate reaction reached Maya. No guest key request, wallet prompt or
payment attempt was observed. The guest audio check for a stable stream
is separate from the deliberate track change.

### 2. Finding a Room

With two and twelve tracks, zero, one and three joinable invitations
produced zero, zero and three strip cards. A single invitation stayed in
the banner. Its removal from the strip moved the first card from y=783
to 503 on mobile and from 880 to 589 on desktop. Compare the
[empty canvas](assets/lagon-le-fil/le-fil.webp) and
[several choices](assets/lagon-le-fil/several.webp). No track was added to
fill space. Browse and cancellation preserved playback and Link only.
Worldwide continued without requesting the listener's location on Music.

### 3. Inspecting a release

With the free *La traversée* playing, selecting the locked latest release
from the base profile emptied and replaced the media element. Playback
moved from 3.06 s to 0. On the candidate, inspection showed 2.35 PAS and
the playing source advanced from 3.98 s to 7.64 s through dismissal. Its
element and source stayed the same. A separate 3.72 PAS fixture exercised
both the profile action and the release card. After a failed currency read,
an explicit recheck restored the same unit in the explanation and the
receipt. No offer used the unresolved fallback as a verified unit.

## Signal and performance

The 35.32-second local screen capture showed the guest's gestures and
return to the unsent text. It was silent. During the same run the remote
element and its MediaStream stayed identical, its clock advanced 31.57 s,
and no pause, emptied, abort, ended, seeking or waiting event was recorded.
A separate MediaRecorder on that incoming synthetic stream produced
30.54 s of mono audio at 48 kHz after decoding. All 1,527 consecutive
20 ms windows had RMS above −50 dBFS. The quietest was −16.75 dBFS.
This checks the received test signal. It cannot establish sound at the
speaker, headset or on another device.

Two isolated dev clients counted render function calls for 101 cards
during 30 seconds of steady playback after initial loading. Both clocks
advanced by about 30 seconds. The counters were temporary local probes.

| Additional work in that interval | Reference | Candidate |
| --- | ---: | ---: |
| CatalogBrowser calls | 80 | 0 |
| TrackArtworkButton calls | 8,080 | 0 |
| Cover requests | 0 | 0 |

These counts describe a stable catalogue during playback. They do not
measure first paint, frame rate, battery cost or scrolling on a phone.

## Layout and accessibility

- [320 × 568](assets/lagon-le-fil/guest-320.webp), [768 × 1024](assets/lagon-le-fil/tablet.webp),
  [568 × 320](assets/lagon-le-fil/short.webp), 720 × 450 and 844 × 390.
  On short phones Browse returns to the navigation bar. The bottom edge
  stays available for chat.
- [Three-line reply](assets/lagon-le-fil/three-lines.webp) and a
  [four-person Room](assets/lagon-le-fil/busy.webp). A deliberate history
  position stayed at 157 px through a profile visit and reconnect. A failed
  send leaves the draft available. Only a new explicit send can retry it.
- Tested 200% browser pinch via CDP separately from 200% root font size.
  Large type on a short screen can require vertical scrolling. Full credits
  remain available on the artist page when compact text is truncated.
- With solid white and black covers, the lowest sampled normal-text
  contrast across the tested Room sizes was 5.67:1. Covered keyboard
  navigation, focus restoration, accessible names and reduced motion in
  browser checks. A screen reader on a device still needs human review.

## Regression checks and limits

The initial full Chromium pass at `7a17f53f` passed 372 of 373 tests.
The 320 × 568 check tried to use the hidden navigation bar directly.
The test-only follow-up `3bf2fb8e0316b4529b194c7066805a0412acc4a2`
asserts the Browse action, restored navigation, guest dock and return
control before the existing Music checks. That case then passed in 8.2 s
with its original 60 s limit. Full Chromium was used for local peer audio.
The default headless shell had failed to connect local ICE peers.
The local Playwright override changed the browser channel and rebased
test and server paths. It retained the test expectations and launch flags.

On the same application code, lint reported two existing hook warnings in
`App.tsx`. The Web build passed with a large-chunk warning. All 1,442
unit tests and 131 Product guard tests passed. The audio suite passed
105 checks. Its WebKit-only managed AAC check was skipped on Chromium
and passed in WebKit. The read-only Product journey harness reported
31 passing checks, one blocked Classic signing check and one unrun
Host-to-browser Room check. No live evidence was supplied.

## Device acceptance still open

Use the [two-listener procedure](../../lagon.md#review-the-listening-journey)
on matching builds and record the real browser, OS, Host, runtime and
revision. In particular, check the following.

1. Pair iPhone Safari with the Polkadot Product Host. Swap hosting and
   listening where supported. Record external-browser handoff separately
   if WebRTC is unavailable. Listen on actual outputs through a profile
   visit, a track change, screen lock, headphone interruptions and reconnect.
2. Use the native keyboard, text enlargement, landscape, safe areas and
   VoiceOver. Test long names, replies, cursor placement, unread navigation
   and the return to the correct Room. Confirm inactive controls remain clear.
3. In a fresh session open Music, then Rooms. Decline location and use a
   Worldwide invitation and a link. Test granted permission, revocation and
   an expiring Nearby listing separately.
4. Check Classic approval, cancellation, pending recovery and key delivery
   with separately authorized Host evidence. Public browsing, Free playback
   and guest listening must remain wallet-free. No simulated purchase or
   CASH rehearsal here establishes settlement.
