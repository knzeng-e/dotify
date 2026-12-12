# Lagon listening interface

[Issue #532](https://github.com/knzeng-e/dotify/issues/532) tracks the React presentation of the six-dot identity. Keep the current playback providers mounted during discovery, room chat and artist navigation. Explicit dismissal, closing a room and losing access retain their existing semantics.

Review controls, identity, player, discovery, rooms and artist/account surfaces in that order. The existing access policy, room permissions, presence, wallet and contribution state remain authoritative. Do not add a sample catalogue or synthesize people. Keep account, volume, queue, price, error recovery and accessibility controls available even when they take space beyond the design reference.

On 12 December 2026 the owner selected Lagon as the Web and Product default.
The source decision, deployment and device acceptance are separate. Keep #532
open for physical Web and Product review with two listeners, including narrow
screens, the keyboard and reconnects.

## Compare the two interfaces

Use the same local configuration, catalogue and device size for each run.

```sh
cd web
npm ci
npm run dev:listen
```

Open [Lagon](http://localhost:5273/) and [the classic layout](http://localhost:5273/?ui=classic) separately. The query applies at startup in development only. No preference is stored. Both share the new icons and local font package. Follow the [packaged client checks](../operations/deployment-configuration.md#lagon-interface-532) for deep links.

## Radar motion

In Lagon, open Rooms with a live listing. Check that the turquoise centre,
status dot and listener orbits stay still while listings continue to update.
Use **Animate sweep** to start a 24-second turn. Uncheck it to pause in place.
The control affects only the beam and resets when the radar remounts.
The system's reduced motion setting and forced colours suppress the control
and animation. Check the fallback mark in forced colours and confirm that
the room list, keyboard focus and joining still work at 320 and 390 CSS pixels.

Run the radar checks from `web` with `npx playwright test --config playwright.nearby.config.ts -g "radar sweep"`.

## Review the listening journey

1. Play a real title. Open and dismiss the queue, browse Music, the artist and You. Check the same track advances without a restart or overlapping audio.
2. Open a room from the title. Join from a second device. Confirm the guest hears each host track, including after next, previous, browsing Music and returning. Check permissions, reconnection, leaving and explicit room closure.
3. At 320 and 390 CSS pixels, in landscape and at 200% text size, open chat with the keyboard up. Keep playback, drafts, send and the route back to the room reachable.
4. Check the artist profile, contribution cancellation, wallet errors, Studio, release access and rights. Use fixtures for writes. Do not send funds or publish works for a visual check.

With the repository's Playwright browsers and test prerequisites installed, run the browser checks from `web` with local dev servers stopped.

```sh
npx playwright test e2e/lagon.spec.ts
npx playwright test e2e/design-surfaces.spec.ts e2e/catalog-journey.spec.ts e2e/room-workspace.spec.ts e2e/artist-gift.spec.ts e2e/artist-publish.spec.ts
npx playwright test e2e/room-continuity.spec.ts
```

The room check needs a working WebRTC route. A moving host clock alone does not demonstrate guest audio. Retain the device, browser, revision and any interruptions observed for both Web and Product before changing the default.

## Mobile review

Chromium at 390 CSS pixels with synthetic titles and participants. See the [discovery view](implementation/evidence/assets/lagon-532/discover.png), [solo player](implementation/evidence/assets/lagon-532/solo.png) and [host conversation](implementation/evidence/assets/lagon-532/room.png). These captures document presentation only. The solo capture includes scrollable content.
