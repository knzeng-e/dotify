# Lagon listening interface

[Issue #532](https://github.com/knzeng-e/dotify/issues/532) tracks the React presentation of the six-dot identity. Keep the current playback providers mounted during discovery, room chat and artist navigation. Explicit dismissal, closing a room and losing access retain their existing semantics.

Review controls, identity, player, discovery, rooms and artist/account surfaces in that order. The existing access policy, room permissions, presence, wallet and contribution state remain authoritative. Do not add a sample catalogue or synthesize people. Keep account, volume, queue, price, error recovery and accessibility controls available even when they take space beyond the design reference.

On 12 December 2026 the owner selected Lagon as the Web and Product default.
The source decision, deployment and device acceptance are separate. Keep #532
open for physical Web and Product review with two listeners, including narrow
screens, the keyboard and reconnects.

## Live discovery on Music

While outside a Room, Music uses the same scoped Nearby and Worldwide results
as the radar. The first joinable Room leads the page. Up to four listings
appear above the catalogue, with joinable Rooms first. **All rooms** opens
the complete radar with Hide and Report. Full and
reconnecting Rooms remain visible with their status and cannot be joined.
An empty result puts the catalogue first. Artist pages filter the same
listings by the artist on the current track.

Only the host name and the available presence count or range are public in
the people preview. Other avatars are anonymous marks. The Room name and
invitation are optional. Without them the title and host identify the session.
Link-only Rooms stay out of discovery. During a session Music offers My room
and Resume room view without starting another location search.

Check on two devices. Keep Music open on the guest device. Change the host
visibility from Link only to Everyone, confirm the invitation and live card
appear, then return to Link only and confirm both disappear. Repeat with
Nearby inside the selected range. Check Hide and Show again from All rooms.
Join from the card and return from Music without interrupting playback.

## Listening canvas

When there is no active session or joinable Room, Music shows *Le fil*.
Three people in different places hear the same chorus. **Open a room**
remains the primary action. The small **Toile · Le fil** signature and eye
open the full illustration, its story and its credit. The image is bundled
with the app. A square composition serves screens up to 768 CSS pixels and
a panoramic composition serves wider screens.

Start solo playback and open the signature. Verify that audio continues
and Escape returns focus to the signature. With the illustration open,
make a Worldwide Room visible from a second device. The illustration stays
open until dismissed. **Back** then reveals the live invitation. During an
active session, **Resume room view** still takes you back to the same Room.

## Artwork and listening presence

[Issue #541](https://github.com/knzeng-e/dotify/issues/541) follows the artwork
from discovery into a Room. Hover over a release or focus it with the keyboard.
A play icon indicates direct playback. An arrow opens the available listening
options. An available live Room shows headphones. The whole cover or invitation
remains the target on touch screens. With reduced motion enabled the artwork
stays still.

Inside a Room, the loaded cover supplies the background light. The desktop
layout (at least 769 by 640 CSS pixels) places the host and current listeners
around the track. The preview groups overflow into a count and disappears
during a signal outage. Select **People** or the header count to see the full
roster and room controls. **Chat** restores the conversation and draft.
**Queue** still opens a separate dialog. On shorter or narrower screens the
player stays compact to leave room for typing.

Check arrival, departure and reconnect on two devices. Change tracks, try a
protected release and switch panels while composing. Verify that only the host
can seek and the guest still hears the same track. Review keyboard navigation
and reduced motion with the same catalogue.

## Compare the two interfaces

Use the same local configuration, catalogue and device size for each run.

```sh
cd web
npm ci
npm run dev:listen
```

Open [Lagon](http://localhost:5273/) and [the classic layout](http://localhost:5273/?ui=classic) separately. The query applies at startup in development only. No preference is stored. Both share the new icons and local font package. Follow the [packaged client checks](../operations/deployment-configuration.md#lagon-interface-532) for deep links.

## Radar motion

Open Rooms in Lagon. The beam turns once every 24 seconds while the radar
is displayed, including when there are no listings. Only the beam rotates.
The status text tells you whether discovery is working. Return from Music
and check that the beam starts automatically. Reduced motion keeps it still.
Forced colours hide the beam and show the fallback mark. Check that the room
list, keyboard focus and joining still work at 320 and 390 CSS pixels.

Run the radar checks from `web` with `npx playwright test --config playwright.nearby.config.ts -g "radar sweep"`.

## Review the listening journey

1. Play a real title. Open and dismiss the queue, browse Music, the artist and You. Check the same track advances without a restart or overlapping audio.
2. Open a room from the title. Join from a second device. Confirm the guest hears each host track, including after next, previous, browsing Music and returning. Check permissions, reconnection, leaving and explicit room closure.
3. At 320 and 390 CSS pixels, in landscape and at 200% text size, open chat with the keyboard up. Keep playback, drafts, send and the route back to the room reachable.
4. Check the artist profile, contribution cancellation, wallet errors, Studio, release access and rights. Use fixtures for writes. Do not send funds or publish works for a visual check.

With the repository's Playwright browsers and test prerequisites installed, run the browser checks from `web` with local dev servers stopped.

```sh
npx playwright test e2e/lagon.spec.ts
npm run test:nearby
npx playwright test e2e/design-surfaces.spec.ts e2e/catalog-journey.spec.ts e2e/room-workspace.spec.ts e2e/artist-gift.spec.ts e2e/artist-publish.spec.ts
npx playwright test e2e/room-continuity.spec.ts
```

The room check needs a working WebRTC route. A moving host clock alone does not demonstrate guest audio. Retain the device, browser, revision and any interruptions observed for both Web and Product before changing the default.

## Browser review

At [38aabacb](https://github.com/knzeng-e/dotify/commit/38aabacb901bd728bf47e30333adacd1fbea452f),
two local Chromium sessions exercised a single Worldwide Room with a
synthetic track. Compare the [390 px invitation](implementation/evidence/assets/lagon-532/live-390.png)
and [1440 px invitation](implementation/evidence/assets/lagon-532/live-1440.png).
The host chose the Room name in the test. The Product device check remains open.


Chromium at 390 CSS pixels with synthetic titles and participants. See the [discovery view](implementation/evidence/assets/lagon-532/discover.png), [solo player](implementation/evidence/assets/lagon-532/solo.png) and [host conversation](implementation/evidence/assets/lagon-532/room.png). These captures document presentation only. The solo capture includes scrollable content.

[Desktop Room at 1440 × 1000](implementation/evidence/assets/lagon-541/room.jpg)
in Chromium at [5a8c0619](https://github.com/knzeng-e/dotify/commit/5a8c0619d96ee80d9e39a3d74435cfaee5d577b9).
This local visual check used a test host, three Socket.IO test participants
and the Luna artwork from the design reference in place of the synthetic
cover. It demonstrates layout and colour only. It does not establish guest
audio delivery or device acceptance.
