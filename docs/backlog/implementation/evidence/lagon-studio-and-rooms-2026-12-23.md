# Studio, wallet and live rooms

Local review on 23–24 December 2026 for [Lagon](../../lagon.md#studio-and-live-room-review).
The reference was `aa111377372a046db9185495d9b2842f6e0a77f9` on `dev`.
The initial interface and gallery use `f9aacdbccbaeca91753a32079453da64de66f6d2` on `feat/lagon-studio-and-live-discovery`.
See the [gallery](../../../images/release-preview/README.md) and its
[source record](../../../images/release-preview/capture.json).
Browser profiles used synthetic music, accounts, approvals and people.
These tests used no real wallet or payment. They published no music and
deployed no Dotify service or client.

## What to inspect

| Surface | Observation |
| --- | --- |
| [Artist entry](../../../images/release-preview/studio-mobile.jpg) | In a 390 × 844 browser viewport the demo profile page went from 2,049 to 900 CSS pixels of document height. The artist name, consent, primary action and collaborator link fit in the initial viewport. New artists and collaborators see the live preview duration before opting in. |
| [Wallet](../../../images/release-preview/wallet-mobile.jpg) | The address can be copied on the first view. Denied clipboard access reveals a selectable address. On phones the disconnect button is inside the wallet. The Product fixture can sign out and reconnect to a different identity without inheriting the first alias. |
| [Releases](../../../images/release-preview/artist-desktop.jpg) | The artist can keep a release selected, change listening rules and return to the catalogue. The payment history fixture covers unavailable, recovered and delayed readings. Missing inputs are never reported as zero. |
| [Listening rules](../../../images/release-preview/rights-desktop.jpg) | A confirmed Free to 4.21 change reaches Music without reloading. Typing 4.210 leaves the save button disabled. Zero is rejected even when the artist jumps straight to the review step. Unsaved edits survive switching between listening, agreements and gift settings within Rights. |
| [Host controls](../../../images/release-preview/edit-room-mobile.jpg) | The host can edit the room beside its name and in People. Naming the room, setting its audience and editing a personal nickname are distinct operations. |
| [Shared player](../../../images/release-preview/room-mobile.jpg) | The cover and mini-player use the same transport as the buttons. Tests exercise short, vertical and cancelled touches, both directions, the previous track after 17 seconds, trackpad inertia and keeping Music open. A host moved forward and back in a shared queue. The guest followed the music and kept an unsent chat message. A swipe by that guest left the track unchanged. |
| [Live discovery](../../../images/release-preview/live-mobile.jpg) | Two eligible invitations show a segmented timer. Tests cover a held press, keyboard navigation, reduced motion, withdrawal, preview cancellation and a subsequent explicit join. |

### When one song gives way to another

[Playback](../../../../web/src/hooks/usePlayback.ts) owns selection, queue
consumption and history. [The gesture](../../../../web/src/features/player/useTrackSwipe.ts)
can peek at the destination without selecting it. A swipe starts from the
last position of the finger. A button, system command or natural ending
starts at rest and waits for a different song ID. The two
[cover images](../../../../web/src/components/PlayerSleeves.tsx) are keyed
by song. No timer or animation callback opens a track. A guest sees a new
cover when the host's selection arrives and cannot request a skip.

In a 390 × 844 Chromium recording on `9dee84e7`, **Next**, **Previous**
and a natural ending produced exactly three outgoing animations, in that
order. The outgoing covers left the viewport to the left, right and left
respectively. The [transport tests](../../../../web/e2e/continuous-player.spec.ts)
also check that **Previous** after three seconds restarts the current
song without a throw. A swipe to the right still goes to the previous
song. Reduced motion changes the artwork immediately. The
[room tests](../../../../web/e2e/room-join.spec.ts) cover the guest's draft
and prevent guest gestures from changing playback.

### A single musical mark

The [eighth note and six dots](../../../../web/src/shared/branding/dotifyMarkGeometry.ts)
supply the vector mark and the system artwork. The application icons and
[public page](../../../index.html) use the same drawing. The standalone
[Dashboard](https://knzeng-e.github.io/dotify-dashboard/) has its own
publication process. A change to the [public release record](../../../public-status.json)
is a report of a verified delivery and cannot publish the application.

### Published Dashboard

The [bilingual tour](https://knzeng-e.github.io/dotify-dashboard/#flow) shows
the candidate. The [journal](https://knzeng-e.github.io/dotify-dashboard/#trust)
shows the separately verified [Web and Product 0.1.108 delivery](product-0.1.108-rollout-2026-12-23.md).
The public visit uses fictional accounts, rooms and tracks. Its music demo
is independent of room playback.

For [Dashboard commit 28ef494](https://github.com/knzeng-e/dotify-dashboard/commit/28ef4940f791d9babe835b248aae47f119fe7839),
[GitHub Pages checks](https://github.com/knzeng-e/dotify-dashboard/actions/runs/51465601410)
passed 31 unit tests and 24 browser scenarios across Chromium, Firefox and
WebKit on Linux. All 33 public files matched the tested build byte for byte.
On the published site, Chromium in French and WebKit in English fit 320,
390, 768, 1,024 and 1,440 CSS pixels without horizontal page overflow. The
initial 390 and 1,440 pixel views had no reported axe violations. Both engines
played the twelve-second demo and the silent track-change film on request.

On both engines the journal requested public history when scrolled into
view and again on **Refresh**. Neither request carried a cookie, access token
or referring URL. The history on `dev` did not yet contain the new public
file, so the site displayed its dated 0.1.108 copy. Tests used an updated
fixture to check the later transition to a verified record at a specific
commit.

An additional browser check used the published Dashboard. It changed just
the history request's local branch parameter from `dev` to the public
[`85faeb86` revision](https://github.com/knzeng-e/dotify/blob/85faeb8632af3632c43785d75d22446b57db9699/docs/public-status.json)
in the test browser. Chromium and WebKit fetched real public history and
the corresponding file twice, including a manual refresh. All eight
requests returned HTTP 200 without credentials or a referring URL. Both
languages linked to the expected source. The published code still follows
`dev`. Check that transition on the public journal after merge.

### First tap and paid tracks

The full Chromium run on `73ec6aa1` passed 380 of 381 checks. A control
moved while a listener was pressing **Tip this track** after opening the
player from a scrolled catalogue. In the trace, the viewport moved by 27 CSS
pixels between the input and the end of the click. The new
[regression check](../../../../web/e2e/artist-gift.spec.ts) measures scroll
at mount, press and release. On the prior version, the three readings spanned
113 pixels. The player now aligns its stage before painting the controls.
The same check allows one pixel of movement. The artist gift checks also
require a single click to open the dialog.

[Your collection](../../../../web/src/components/AccountCollection.tsx)
and the wallet use one list of recorded payments. A track opens its existing
options sheet. Artist navigation carries the release ID to disambiguate
namesakes. Back restores the focused artist. An account switch clears the
old records before the next collection appears. In the
[denied access scenario](../../../../web/e2e/classic-unlock.spec.ts),
**Check access again** led to one payment attempt in total, zero requests
for a full key and no playable audio. The phone's mini-player offered a
route to that check. The two fixture states fit at 320, 390, 768 and 1,440
pixels. At 320 pixels with 125% text and artist addresses expanded, axe
reported no violations in the collection. These are targeted checks and
do not establish accessibility conformance for the entire app.

### Returning to Music

In a 390 × 844 browser viewport, a song title just above the navigation bar
could fall 55 CSS pixels below the top of the newly opened mini-player on
return. [Catalog navigation](../../../../web/src/components/CatalogBrowser.tsx)
now respects the same bottom inset as keyboard focus. In a repeated check,
the label cleared the dock by 11 pixels in Chromium and 10 in WebKit.
The shelf kept its 926-pixel horizontal offset. A
[regression test](../../../../web/e2e/catalog-journey.spec.ts) puts the focused
title behind the bar, then opens the player and checks the return position.

## Direct audio and room boundaries

The [browser scenarios](../../../../web/e2e/nearby.spec.ts) use separate
contexts and the real local signaling service. A Web Audio analyser at the
receiving end checks for non-silent samples. The host starts from authorized
test playback. A preview request obtains no content key, microphone stream,
TURN grant or participant entry. The host can revoke it. Existing solo audio
pauses and resumes only when the same source is still eligible. The
[broker tests](../../../../web/server/room-previews.test.mjs) cover current
discovery eligibility, membership, expiry, capacity, withdrawal and priority
for actual participants.

Local Chromium peers produced non-silent samples. Chromium with WebKit also
delivered samples in both directions. The mixed-engine and WebKit probes used
`bfd928e9e28102778e1e2d3ae6255f0e6d9916ed`, before the catalogue focus fix.
The initial gallery revision used the same preview and signaling code as this probe.

Two WebKit peers could not connect with the default host-only test settings.
Repeating the two audio scenarios with a STUN binding responder restricted to
loopback supplied local candidates to both peers. Both scenarios passed,
including audio above the meter threshold, expiry, revocation, explicit join,
solo resumption and scrolling away. The refusal scenario passed independently
in WebKit. The test used no relay or public STUN server. The application
uses the existing STUN configuration. A network that blocks a direct path
can still prevent a preview.

## Initial checks

Node 22.23.5 and npm 10.9.2 were used locally. The browser runs used full
Chromium for local peer connections. Product identity, permission and host
checks used fixtures. The [capture profile](../../../../web/playwright.docs.config.ts)
used isolated local accounts and blocked external requests.

### Builds and initial load

Both `npm run build` and `npm run build:product-devnet:frozen` passed in
a clean worktree. The public music page loads the shared theme. Studio now
requests [its own styles](../../../../web/src/views/ArtistShell.tsx) with the
artist workspace. Chromium and WebKit opened both compiled profiles with
external traffic blocked. The Music entry requested neither ArtistShell asset.
The artist route requested its script and stylesheet and rendered the form.
The Web fixture with unavailable publishing checks kept registration disabled.
The explanation and expandable diagnostic fit at 320, 390 and 1,440 pixels.

For each profile, add the gzip sizes of the JavaScript and CSS files linked
from the built `index.html`. Both builds used the same dependencies and
Node gzip level 6. These bytes exclude media, fonts and on-demand modules.
The comparison covers bundle size. Phone loading times remain unmeasured.

| Entry | Reference | Candidate | Change |
| --- | ---: | ---: | ---: |
| Web | 440,784 B | 448,623 B | +1.78% |
| Product DevNet | 454,152 B | 462,053 B | +1.74% |

Vite still reports large chunks. The Studio-only stylesheet adds about
5.5 kB gzipped when opening Studio.

### Automated results

| Check | Local result |
| --- | --- |
| Formatting and ESLint | Formatting passed. No errors. Two existing effect dependency warnings in `src/App.tsx`. |
| Unit and signaling | 1,457 passed in 185 Vitest files. 144 signaling checks passed. |
| Offline checks | 47 artist prerequisites, 16 build and first-sound checks, 131 deployment checks, 14 CASH feasibility checks and 9 Celerity checks passed. Production configuration smoke passed. |
| [Product journey](../../../../web/scripts/product-devnet-journey-harness.mjs) | 31 local checks passed. Product-signed Classic access is blocked without Host evidence. A Product host with a real Web guest remains untested. |
| Documentation | Ten captures from eight browser sessions. The release view waits for both empty demo histories before displaying zero payments. |
| [Chromium core](../../../../web/playwright.config.ts) | 385 passed, including solo and shared playback, publication, wallet access, back navigation and swipes. |
| Discovery | 16 passed for rooms and reporting, 3 for Product permissions and 1 for disabling discovery. Tests use real local signaling and synthetic audio. |
| Host fixtures | 18 identity, 10 sign-out and 14 qualification checks passed across Chromium and WebKit. |
| WebKit | 20 listening, 49 checkout and support, and 131 Studio, room, keyboard and layout checks passed. The last profile repeats some gift tests. |
| [Audio continuity](../../../../web/e2e/audio-continuity.spec.ts) | 52 passed in Chromium. 53 passed in WebKit including the native managed AAC case skipped in Chromium. Both used a synthetic FFmpeg fixture. |
| [Mobile playback](../../../../web/e2e/mobile-host-playback.spec.ts) | 22 passed across Chromium and WebKit. Closing a room preserved both the playing and paused states. |
| [Artist month rehearsal](../../../../web/e2e/artist-month.pilot.ts) | 7 passed using simulated subscriptions, purchases and credit reservations. |
| [Authenticated streaming](../../../../web/e2e/streaming-format.spec.ts) | 21 passed on Chromium and WebKit. The managed WebKit scenario is skipped on Chromium. |
| [Compact AAC](../../../../web/e2e/compact-audio.spec.ts) | 21 passed in Web and simulated Host modes across Chromium and WebKit. The network adaptation check runs only on ordinary Chromium Web in this selection, leaving three skips. |

Across these browser profiles there were 823 passing executions and five
platform skips. Profiles overlap, so this is a count of runs. Local Firefox
could not start on this Mac. The [Linux workflow](../../../../.github/workflows/dev-quality-gates.yml)
runs the three-engine codec suites separately.

On the first pass, five AAC checks had no signal at the receiver. The
sender had decoded samples but the two peers on the same machine could
not select a route. The managed WebKit probe sent zero packets. With a
temporary STUN binding endpoint on `127.0.0.1`, it sent and received 112.
All four compact guests also received audio and played to the end of the
24.2-second fixture. The [test fixture](../../../../web/e2e/fixtures/loopback-ice.ts)
in [c948feec](https://github.com/knzeng-e/dotify/commit/c948feec1045c97ec06291f86fc08bce184ef82c)
provides this endpoint only to the two local guest tests on Chromium and
WebKit for macOS. Both suites were rerun. The counts above use their final
results. The tests still require received signal above 0.01. The fixture
leaves the application, Linux test route and signaling settings unchanged.

The Docker daemon was unavailable. Instead, a clean local installation with
only production dependencies, `server/` and `shared/` started the signaling
process as an unprivileged user with `NODE_ENV=production`. The health endpoint
reported HTTP 200 with Nearby enabled and zero rooms. The process stopped
cleanly. All 12 [preview broker tests](../../../../web/server/room-previews.test.mjs)
also passed under these conditions. This repeats part of the 144 signaling
checks. The [Linux job](https://github.com/knzeng-e/dotify/actions/runs/51470748080/job/159058995409)
subsequently verified the non-root signaling image and startup on `85faeb86`.
The [Linux streaming checks](https://github.com/knzeng-e/dotify/actions/runs/51470748080/job/159060181073)
also passed in three engines, including Firefox.

## Product preview permissions, 24 December

An automated review of [#561](https://github.com/knzeng-e/dotify/pull/561)
identified a gap for a fresh Product visitor. The first version went directly
from a tap to peer setup. The new [browser check](https://github.com/knzeng-e/dotify/blob/a0021e05a0c6f492769737915b7c24cb47d6dbae/web/e2e/nearby.spec.ts)
failed on `85faeb86` because the simulated Host received no permission request.

In `a0021e05a0c6f492769737915b7c24cb47d6dbae`, [Preview](https://github.com/knzeng-e/dotify/blob/a0021e05a0c6f492769737915b7c24cb47d6dbae/web/src/features/rooms/listenToPreview.ts)
activates audio on the tap and checks the Host's room permissions before
requesting a peer. Only the signaling domain needs remote access. The peer
setup deadline starts after permission. The fixture covers a denied audio
request, a denied connection, cancellation with a late approval and a fresh
successful request. It observed one preview start, no join, no account or
location request and restoration of the same solo source.

The initial permission message could extend 92 CSS pixels under the player
in Chromium and 108 in WebKit. In a 320 × 568 view at 125% text size, the
test placed the button eight pixels above the player. WebKit reported 132
pixels of scroll padding for 142 pixels of controls. The
[visible area calculation](../../../../web/src/shared/ui/listeningViewport.ts)
now uses the rendered controls as well as the page's scroll padding.
The message cleared the player by 23 pixels in Chromium and 12 in WebKit.
With a separate row for the controls, the track label had 159 pixels of
space, up from 29. Neither browser reported an axe violation in this
invitation.

The mixed-browser check used the interface from `2990d07b78ea2a29a54515a0e745f2965604cc32`.
Audio exceeded the 0.01 threshold in both directions between Chromium and
WebKit and between two WebKit peers. The WebKit pair used the loopback
responder described above. These checks exercised browser audio and simulated
Host decisions. A device still needs to confirm the actual prompts.

### Keeping the host’s controls clear

A screenshot at 320 pixels showed a persistent **Room updated** notice
over the next **Switch rooms** action. The new [keyboard test](../../../../web/e2e/form-keyboard.spec.ts)
failed on `2990d07b` with a notice still present. On
`4c00f31b28953a1feba7547d9d1d6092f7eb20fa`, the server’s confirmation updates
the room name and briefly changes the pencil to a check mark in the header
and in People. The button describes the result when it regains focus.
Returning to Music leaves the next invitation clear. The change affects
the room edit confirmation alone. Wallet and payment notices are unchanged.

### Follow-up checks

On `4c00f31b28953a1feba7547d9d1d6092f7eb20fa` both builds, formatting, the
production environment smoke and all 1,460 unit checks passed. ESLint
reported the same two dependency warnings and Vite still flagged large
chunks.

The first follow-up on `a0021e05` passed 17 discovery checks, three
Product location checks, one discovery rollback, 18 identity, ten sign-out,
20 WebKit listening and 61 Chromium room and player checks. In one WebKit
qualification run the simulated Host exceeded the 1.5-second information
deadline. The app kept account sharing disabled. The full qualification
suite passed in isolation (14/14) without changing the deadline.

On `4c00f31b`, Chromium passed all 17 discovery scenarios
and 29 catalogue, keyboard, Lagon and player scenarios. WebKit passed
the 12 catalogue and keyboard scenarios. The 14 qualification checks passed
again across both engines. With external requests blocked, both engines
opened each compiled profile and loaded Studio's script and stylesheet only
when visiting Studio. At 320 pixels with 125% text, the wallet opened from
the keyboard, kept its details within the panel and returned focus on
Escape. Axe reported no violations in the tested views.

The final one-line style adjustment in `27bec6ac0cb77998993a03507094128d17b22886`
centers the empty Chat icon over the invitation. In a local room at 390 and
1,440 pixels the horizontal centers differed by less than one CSS pixel.
The host edited the description twice. The visitor saw the new text and
remained outside the room after denying preview access. The Web and Product
builds and production environment smoke passed again. Using the entry
measurement above, Web loaded 449,389 B (+1.95% against the reference)
and Product loaded 462,764 B (+1.90%).

## Returning to Music, 24 December

On `f3e4cd1410e1fb8fbc23740a577335e8a9deeba4`, clicking *Le fil*
in WebKit and pressing Escape failed to restore focus to its button. Closing
the song menu after a visit to the gift sheet had the same effect.
The [WebKit listening profile](../../../../web/playwright.listening-webkit.config.ts)
now covers both paths and the continuous player. Both opening buttons
take focus before the dialog mounts.

A new invitation can replace the artwork button while the dialog is open.
The [invitation check](../../../../web/e2e/nearby.spec.ts) reproduced the
loss of focus in Chromium. Closing the artwork now focuses the invitation
title. The visitor still decides whether to join.

On `e90a23d9fd2335ecaebaabf11f7353340dbe34d7`, WebKit returned focus
at 320, 390, 768 and 1,440 CSS pixels while the original audio element
kept playing. The full listening profile passed 36 checks. One test uses
Chromium’s touch protocol and ran in the Chromium profile instead. All
22 Chromium player, artwork and catalogue checks passed, along with 15
discovery checks and three Product discovery simulations.

In additional local sessions on both engines, the visitor opened the
artwork while a host changed their audience twice. After a new invitation
replaced the artwork, the visitor closed the dialog and pressed Tab to
reach **Join the room**. Holding a drag across the end of a song advanced
once. After three quick pairs of **Next** and **Previous** commands, only
the original cover remained. Playback stayed paused. In Chromium, withdrawing
preview permission on the host also restored a visitor’s previous solo
source. These seven checks used temporary tests with the local fixtures.

Both builds, production configuration smoke, formatting and 1,460 unit
checks passed. ESLint reported the same two warnings in `App.tsx`. With
the measurement above, the Web entry was 449,450 B (+1.97%) and Product
was 462,806 B (+1.91%). In Chromium and WebKit, Studio assets loaded
only on opening Studio. Both builds passed the keyboard and targeted
axe checks on the wallet at 320 pixels with 125% text.

## Overlapping track changes, 24 December

In the [Linux run on `f3e4cd14`](https://github.com/knzeng-e/dotify/actions/runs/51478007222/job/159084293252)
the listener received the right audio after **Previous**. The trace
showed two covers in the DOM, but the browser reported no second
`sleeve-throw` start. Cleanup ran on a 430 ms timer from the render.
In the [room scenario](../../../../web/e2e/room-continuity.spec.ts), delaying
the guest’s first frame by 650 ms reproduced the missing animation on
`e90a23d9`. The [mini-player scenario](../../../../web/e2e/continuous-player.spec.ts)
also failed on that revision when a system **Previous** arrived during
the first frame of **Next**.

On `556166f0f66eac6f75fdbdcd19f2267472f38ee6` the
[gesture hook](../../../../web/src/features/player/useTrackSwipe.ts)
waits for the cover animations to settle before removing the extra layer.
The mini-player restarts an overlapping animation on the same controls,
keeping keyboard focus. Old completions cannot remove a newer cover.
A two-second fallback handles missing browser notifications. Neither
completion nor timeout can select a track or delay its audio.

The delayed guest check passed twice in Chromium. The overlapping
mini-player check passed three times in each of Chromium and WebKit.

## Guest audio after a stalled connection, 24 December

On `556166f0`, 38 of 39 Chromium checks passed in a combined local run.
The remaining continuity check saw the guest receive a track with no
network route. Both peers were still new, the guest measured no signal
and the UI already said **In sync**. The case passed three times in
isolation and all three continuity cases then passed together.

The [join test](../../../../web/e2e/room-join.spec.ts) reproduces the
first connection failing deterministically. Only the first guest peer
requires a relay with no servers available. On the previous build the
test failed at **Connecting audio** because the guest saw **In sync**.
With the [readiness check](../../../explanation/room-playback-synchronization.md#when-a-guest-sees-in-sync)
on `63e937d640f5207d73e91a18d2f0ce6d0230949c`, both repetitions
received inbound audio packets after one automatic retry. Each run
recorded one join, two offers and zero content key requests by the guest.

In a separate local Chromium probe, blocking both the first attempt and
the automatic retry produced **Audio interrupted**. Selecting **Retry audio** allowed a third offer. Audio packets arrived within the same
membership without a guest key request. These tests used the local
fixture and signaling server.

On the same revision, formatting, lint, 1,462 unit checks, Web,
Product DevNet frozen and the production configuration smoke check
passed. ESLint retained two existing hook warnings and Vite reported
large chunks. The Web entry measured 449,736 B (+2.03%) and Product
463,107 B (+1.97%) against the reference builds above.

Chromium and WebKit opened both compiled clients with external requests
blocked. Studio loaded only on entry. The Web fixture kept publishing
disabled when the network could not be verified. In all four runs the
wallet opened by keyboard at 320 pixels with 125% text. The targeted
axe scans and overflow checks passed before opening it, in the wallet
and after expanding connection details.

## Discovering two hosts playing the same track, 24 December

On `63e937d640f5207d73e91a18d2f0ce6d0230949c`, Chromium passed 86 checks
for the catalogue, transport and rooms. The three Product discovery
simulations passed. WebKit passed 36 listening checks and skipped the
Chromium-only gesture case, which ran on Chromium.

The first discovery run passed 16 of 17 checks. A guest joining one of
two Worldwide rooms stayed on **Connecting audio**. Three isolated
probes on macOS showed both offers and answers, one host candidate at
each end, a remote track and no incoming audio packets. A local STUN
responder restored packet delivery in all three comparison runs.
Removing just the geolocation-only permission list let Chromium use
its ordinary local routes. Both runs then received packets without the
responder.

These rooms use Worldwide visibility. Their [test](../../../../web/e2e/nearby.spec.ts)
needs no simulated location. It now checks that the current guest stream
has a live, enabled and unmuted audio track before inspecting the two
rooms. The location-specific discovery test retains its scoped grant
and decoded signal check. On `de6a645a008c55bf57ac4d310d6d758e3885c21a`,
the full discovery run passed all 17 checks. Production code and network
permissions were unchanged by the test adjustment.

## Keeping the music visible in a second room, 24 December

The [Linux run on `565fc8f5`](https://github.com/knzeng-e/dotify/actions/runs/51489029619/job/159120738731)
passed the 386 core checks. In the next discovery profile, the track label
measured zero pixels immediately after a resize from desktop to 320 pixels.
A Chromium shell probe reproduced it. A 144-pixel column still reserved
168 pixels for the slideshow controls during reflow. Even after layout
settled, the title had only 59 pixels available at a viewport of 961 pixels
with 125% text.

On `feb3975cdf582e47268336a3501ec01bbc48bf0a`, the
[invitation layout](../../../../web/src/styles/lagon-discovery.css) uses
the actual width of the controls. If the artwork and title need a line of
their own, the buttons wrap above them. At 961 pixels with 125% text, the
same title had 253 pixels. At 320 pixels it had 174 pixels with standard
text and 146 pixels with enlarged text.

The [switch scenario](../../../../web/e2e/nearby.spec.ts) waits for the
rendered label to clear the original 110-pixel threshold and checks that
the whole track row clears its controls. It covers both the slideshow
and the single invitation after a room goes private. It also keeps the
guest stream and an unsent message through a cancelled switch.

A separate WebKit check covered 320, 390, 768, 961, 1,024 and 1,440
pixels at both 100% and 125% text. With enlarged text at 320 pixels,
**Tab** initially focused **Switch rooms** 32 pixels under the dock.
The focused action and preview guidance now use the same
[visible bottom edge](../../../../web/src/shared/ui/listeningViewport.ts).
The focus adjustment rechecks the active element at the next frame.
The button cleared the dock by 12.7 pixels. Pressing **Enter** and then
**Stay in room** restored focus to the same button.

The final focused profiles passed 17 Web discovery checks, three Product
discovery simulations and 36 WebKit listening checks. The Chromium-only
gesture test was skipped on WebKit. Formatting, lint, 1,462 unit tests,
both builds and the production configuration smoke check passed. The two
existing lint warnings and large chunk notices remain. The Web entry was
449,793 B (+2.04%) and Product was 463,199 B (+1.99%). Both packaged builds
again passed the keyboard, targeted axe and Studio loading checks in
Chromium and WebKit.

## What remains

The owner's iPhone, browser and desktop trial preceded this candidate.
It cannot qualify the new controls or this media path. Follow the
[two-device checks](../../../operations/deployment-configuration.md#room-preview-candidate)
on physical Web and Product clients. In particular, test iOS backgrounding
and audio interruptions, two independent networks, a guest's active
conversation, preview withdrawal and return to solo playback. Verify a
denied direct connection leaves the normal join flow available.

[Consent and network exposure](../../../design/dotify-nearby-discovery-privacy.md#live-audio-previews)
and the [room listening policy](../../../product/room-access-policy.md#live-discovery-previews)
apply to every excerpt. The existing catalogue has no separate approval per
release for previews. Review the scope of earlier artists’ consent before a
rollout. Real payment, signing, wireless audio and a public pilot require
separate verification.
