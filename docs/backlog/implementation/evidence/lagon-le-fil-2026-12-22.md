# Le fil · two listeners, one Room

Local comparison on 22 December 2026 for [Lagon #532](../../lagon.md) and
[artwork and presence #541](https://github.com/knzeng-e/dotify/issues/541).
The reference was the tested `dev` revision after #558,
`7bf89363af174c3b2ae88e365461f055bfd25b40`.
The [final checks](#final-regression-run) cover the local branch `feat/lagon-le-fil`.
The recordings and comparisons used `7a17f53f030cc3724ba6932c34f3da7c2a72581e`.
The same React app and existing Socket.IO fixture ran locally with
Node 22.23.5. Wallet and chain interactions used controlled fixtures.
No release was deployed.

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

### Final regression run

The final checks used `ec2876ed6db3b2061e6471151e390ed417341503`.
Only two client details changed since the recorded journey at `7a17f53f`.

- Closing **Join by link** with Escape had dropped focus on the page body.
  The dialog now remembers the opener before focusing the code or nickname.
  Touch still waits for a tap on a field. Both compiled clients passed an
  isolated Chromium check at 390 and 1440 CSS pixels with remote requests
  blocked.
- At 200% text the native contribution selector made the Studio page
  408 px wide on the reference and 392 px after the first spacing pass.
  Wrapping the option kept the page within both 320 and 390 px in WebKit.
  A separate 768 px run hit the 45 s limit while several browsers were
  busy. Its single-worker repeat took 7.3 s under the original limit.

Checks ran from `web/`. The named Playwright configs used
`npm run test:e2e -- --config <file>`. The main Chromium, Nearby and Artist
Month suites used the local full-browser override described above.

| Checks | Observed result |
| --- | --- |
| `npm run build`, `npm run build:product-devnet:frozen` | Both passed with the tested revision embedded. Vite flagged chunks over 500 kB and Rollup ignored an annotation in `@scure/base` |
| `npm run lint` | No errors, two existing hook warnings in `App.tsx` |
| `npm run test:unit -- --maxWorkers=2` | 1,442 passed across 184 files |
| `npm run test:product-deploy-environment` | 131 passed |
| `npm run smoke:product-journey` | 31 passed, Classic signing blocked, Host to Web pairing untested |
| `playwright.config.ts`, Chromium, two workers | 374 passed |
| `playwright.webkit.config.ts`, one worker | 131 passed |
| `playwright.listening-webkit.config.ts` | 20 passed |
| `playwright.mobile-host.config.ts`, Chromium and WebKit iPhone preset | 22 passed |
| `playwright.product-identity.config.ts` and `playwright.session-logout.config.ts`, simulated Host | 18 and 10 passed |
| `playwright.nearby.config.ts`, `playwright.nearby-product.config.ts`, `playwright.nearby-off.config.ts` | 13, 3 and 1 passed |
| `playwright.artist-month.config.ts` | 7 passed in rehearsal |
| `npm run test:audio-continuity -- --workers=1` | 105 passed. The native managed AAC check ran on WebKit and was skipped on Chromium |
| `npm run test:signal` | 132 passed in isolation |

In Playwright WebKit with the iPhone preset, a forced foreground
`play()` immediately after native Pause left the element paused but moved
its position from 0.13 s to 0 in one early run. The reference reproduced
this drift once in five attempts (0.38 s to 0.12 s). The final candidate
passed five isolated repetitions and the mobile host suite. This is an
intermittent risk on return from an interruption. No playback workaround
was added. Recheck both silence and position on a real device.

The signaling test for a host that stops heartbeating timed out once under
concurrent load and passed on both isolated runs. The signaling code and
timeout stayed unchanged.

## Reading during a resize · 23 December 2026

The [Chromium trace at `3ffd7306`](https://github.com/knzeng-e/dotify/actions/runs/51199655494/job/158140100929)
showed the guest scroll to 45 px, then jump to 350 px before opening the
artist profile. On return the new message was already marked as read. The chat
treated any scroll during a size change as an automatic layout adjustment.

At `fb8c227424545b2ddacea7bc69b736d634a6b803`, `useChatReading` uses wheel,
touch or keyboard input during that frame to preserve the reader’s position.
A resize alone keeps a listener at the newest message if they were already
following. The gesture leaves no persistent state.

In `room-thread.spec.ts`, Playwright scrolls the guest’s chat with a wheel and
shortens the log by 12 px in the same scroll event at 320 × 568. The same
test against `3ffd7306` jumped to 362 px. The fix preserved 45 px before
and after the artist visit, with one new message waiting. In a separate
local check, Chromium and WebKit each stayed at the bottom across nine
viewport changes. Both retained the reading position with wheel input
and simulated keyboard and touch events.

Local checks used Node 22.13.1. Chromium passed all 41 cases in
`room-thread`, `room-workspace` and `room-life`. The WebKit
workspace selection passed all 11 cases. Both Web and Product DevNet
builds embedded the tested revision. All 1,442 unit tests passed. Lint
reported the same two warnings in `App.tsx`.

## Device acceptance still open

Use the [two-listener procedure](../../lagon.md#review-the-listening-journey)
on matching builds and record the real browser, OS, Host, runtime and
revision. In particular, check the following.

1. Pair iPhone Safari with the Polkadot Product Host. Swap hosting and
   listening where supported. Record external-browser handoff separately
   if WebRTC is unavailable. Listen on actual outputs through a profile
   visit, a track change, screen lock, headphone interruptions and reconnect.
   Pause from a native control and return to the foreground. Check that the
   output stays silent and the position holds until an explicit Play.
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
