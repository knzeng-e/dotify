# Lagon listening interface

[Issue #532](https://github.com/knzeng-e/dotify/issues/532) tracks the React presentation of the six-dot identity. Keep the current playback providers mounted during discovery, room chat and artist navigation. Explicit dismissal, closing a room and losing access retain their existing semantics.

Review controls, identity, player, discovery, rooms and artist/account surfaces in that order. The existing access policy, room permissions, presence, wallet and contribution state remain authoritative. Do not add a sample catalogue or synthesize people. Keep account, volume, queue, price, error recovery and accessibility controls available even when they take space beyond the design reference.

On 12 December 2026 the owner selected Lagon as the Web and Product default.
The source decision, deployment and device acceptance are separate. Keep #532
open for physical Web and Product review with two listeners, including narrow
screens, the keyboard and reconnects.

## Creating an artist profile

Keep consent and the account that will approve the profile above Create.
Leave the existing-profile warning and any publication pause before the
decision. A background lookup on the same network can end while the artist
is pressing Create, Check or the collaborator control. Place the live status
after these actions and anchor the form at the top so none move during the
press.

[Check the gesture](../../web/e2e/artist-onboarding.spec.ts) in French and
English. On a small screen, press Create while the network is resolving.
The entered name and consent should stay put. Release on the button for a
single request or slide away to cancel. A different account or network
still requires a fresh decision. Repeat on the phone with the keyboard open.

## Listening and Studio consistency

The [cross-screen review](implementation/listening-coherence.md) covers the
candidate changes to access confirmation, favorites, pasted Room links and
library rendering. Check these flows together on Web and Product before
accepting the client on a device.

Check [invitation entry](../how-to/listen-together.md#find-or-join-a-room)
with and without a remembered name. Only a single complete `#/rooms/<code>`
or legacy `#/?room=<code>` invitation can use remembered-name entry on Web.
Path and query links require confirmation. When destinations conflict,
verify no join, name disclosure or new Nearby request. Dismiss the dialog
and check solo transport. Keep Studio visits explicit.

## Studio and live room review

The [December 23 review](implementation/evidence/lagon-studio-and-rooms-2026-12-23.md)
records the previous candidate. See the [bilingual review](implementation/evidence/W26.md)
for the current checks. Use the
[mobile gallery](../index.html#mobile-preview) to compare the four entry points.

- After a [confirmed payment](../how-to/recover-a-payment.md#classic-listening-access),
  interrupt audio preparation through its final retry. Keep the amount and
  proof visible, retry in the player and count one payment. Switching accounts
  or closing that receipt must prevent a late failure from bringing it back.
- Open Studio with a new account. Check the approving account, artist name and
  shared listening consent together. An existing artist can choose a track
  and **Manage rights**. **Listening**, **Agreements** and **Gifts & tips** keep
  unfinished edits while switching between these tasks. Saving access needs
  an actual change. An invalid price cannot reach publication. When publishing
  cannot be verified, Studio names the actions that remain available and keeps
  the operator's diagnostic under **Technical details**.
- Open the connected wallet. Copy the address or expand **Address and network**.
  **Your collection** opens listening purchases. Open a title to see its
  options, then visit an artist and return to the same row. Exercise the
  [recorded payment check](../how-to/recover-a-payment.md#classic-listening-access)
  from the mini-player. On a phone, disconnect inside the wallet.
- As a host use **Menu → Edit room** on a narrow screen, **Edit room** in a
  wide header or **Room name and description** in People. Confirm the share
  button stays visible and the wallet remains reachable with enlarged text.
  Close the menu and cancel an exit with Back or Escape. Check focus, the
  chat draft and uninterrupted playback. As a guest, verify the new invitation
  and the absence of host editing and transport controls.
- In solo playback or as host, swipe across the cover or the mini-player
  title. Try the buttons, a horizontal trackpad gesture and a vertical scroll.
  Let a song end. Expect one animation per new track, including for a guest.
  Reverse direction during a transition and while the next song loads.
  Check that the controls stay under the finger. Restarting the current song
  keeps its cover still and shows a rewind symbol. With reduced motion, the
  new cover appears immediately. A track change should leave
  an open library or Studio task in place.
- On the scrollable solo player, start a long swipe in the middle of the
  artwork. Keep moving past its edge, lift, then reverse on the new song.
  Check one change per lift, including **Previous** well into the song.
  Pulling back to the middle, scrolling down, pinching or leaving the app
  mid-gesture should keep the same song. Repeat after leaving a Room.
- With a direct audio URL, pause mid-track and open a Room on the same
  title. Check that the pause and position survive preparation. Play, close
  the Room and keep listening. Close the mini-player, then start that title
  again. Expect one audible start from the beginning with no second source
  replacement. Repeat the swipes above with the same tracks still cached.
- Check the narrowest layout at 320 CSS pixels and double the text size.
  Keep search terms, track titles, Studio tabs and wallet amounts readable.
  Open the full catalog. Check that the artist and track actions still fit
  when the grid switches to a single column. In chat, try swiping right on
  a message with an unfinished draft. Only **Send** should send it.
  A large unread count must leave each control reachable. Try a track with
  changing access terms and check that the retry button stays under the
  finger without requesting a payment.

## Language, Studio and received payments

The [French and English candidate](implementation/W26-french-localization.md)
follows the browser’s first supported language. Open **You → Settings → Language**
or **Moi → Réglages → Langue** to change it. An explicit choice takes precedence
across tabs in the same browser profile. With storage blocked the choice lasts
for this page. Changing language keeps the player, forms and Room connected.
Artist credits, titles, chat, account labels, network symbols and evidence keep
their original spelling.

Studio handles one recording at a time. Use **Tracks** and **Publish a track**
in English, **Titres** and **Publier un titre** in French. The recording can
belong to an album or EP. Keep **Original release date** and **Date de sortie
d’origine** for its first appearance. Changing the language never renames a
recording or changes its registry identifier.

Use **Gifts & tips** or **Dons et pourboires**. A **don** supports an artist
or their chosen beneficiaries. A **pourboire** follows a particular track’s
split. Both are voluntary and neither unlocks listening. Compare **Faire un don**
on the artist profile with **Laisser un pourboire** on a track. A French amount
such as **0,75 PAS** must retain every digit when viewed in English or sent to
the wallet. Only the label changes. Keep the exact decimal string in the draft
and the original integer amount in the payment request.

Check the suggested credit against the connected artist’s profile or
latest track for the same artist space. A wallet nickname is never a credit.
A typed or cleared credit wins over a late profile response. Only the audio
chosen in this draft can be published. A private audition pauses solo playback
and stays out of live rooms. Check the signed-in artist’s own paid track from
an open player, then switch accounts. The **Your track** or **Ton titre** cue follows the
catalog owner. The key service still checks access.

After approval, follow elapsed time and the next check in the publication
window. You can minimize it and keep browsing. The timer describes when
Dotify looks again. Catalog visibility has no guaranteed arrival time. After
28 automatic checks over about ten minutes plus network time, resume the
check without approving the same track again. Confirmation requires an
active catalog entry for the same artist, artist space and audio hash.

A single rose badge follows the wallet. In a compact room header it sits
on **Menu** until the sheet opens, then on **Wallet**. The count covers
unread incoming listening payments, gifts and tips. The amount is the recipient’s confirmed share.
Pending, legacy payments without confirmed settlement and self-payments stay
out of the count. On first use, known receipts start unread. Open a row or its
Studio receipt to mark it read. Opening the wallet or scrolling leaves the
count alone. **Mark all as read** covers the current account’s whole inbox,
including earlier pages. The inbox shows unread items and the ten most
recent read payments in batches of twenty. Studio keeps the full history.

Read markers are stored locally by account and network. Clearing site data
resets them. The markers survive logout on this device. With storage blocked
they last until reload. The app stores fingerprints, which are linkable to
known public transactions, and keeps receipt details out of this preference.
The badge never establishes access, requests a signature or changes funds.

## Live discovery on Music

On Music, a single joinable invitation appears once, beside **All rooms**.
Full and reconnecting listings stay visible as unavailable. With several
choices, the banner rotates every 8.5 seconds above a stable strip of up to
four cards. A segmented bar shows time left for the current invitation.
Hover, leaving the viewport or a hidden page suspends the timer. A press, keyboard focus
or manual navigation pauses rotation. Resume with the rotation control.
Reduced motion keeps navigation manual. A withdrawn target cannot redirect a
press to its replacement. Swipe across the banner to browse invitations.
The current room and its audio stay in place until you confirm a switch.
**All rooms** opens the radar. In its list, open **Options** and check
that **Hide** and **Report** fit on screen. Dismissing the choices should
leave the room visible.
With no rooms the catalogue follows the listening canvas directly. The empty
Rooms panel belongs only in Rooms. A rose **Live** cue identifies a live
invitation. A disconnected session loses its live cue.
Artist pages show relevant public invitations based on the work being played.
A verified artist visit requires its own signal.

[Browsing invitations](../how-to/listen-together.md#browse-live-rooms)
leaves your solo playback and the host alone. The candidate
[retires pre-join audio](../design/dotify-nearby-discovery-privacy.md#live-audio-previews)
for both the listener and host.

Only the host name and the available presence count or range are public in
the people preview. Other avatars are anonymous marks. The Room name and
invitation are optional. Without them the title and host identify the session.
Link-only Rooms stay out of public discovery. For a participant, the current
Room and the other invitations share one sequence. **You’re hosting** or
**Listening here** identifies the current one. **Back to room** keeps the
session. **Switch rooms** begins a separate confirmation. Worldwide stays live. Music can show unexpired Nearby results from Rooms without starting
or renewing a location search. See the [location boundary](../design/dotify-nearby-discovery-privacy.md#lagon-listener-search).
Radar, Cards and List share local filters for All,
Nearby and Worldwide. Filtering does not publish a location or extend a lease.

Choosing another Room asks before leaving. A host must explicitly close
the current Room for everyone. A guest leaves alone. A withdrawn or full
public invitation disables confirmation. Private links cannot guarantee
availability. The old session ends before the new join, so a failed join
cannot restore the previous audience. Browsing, cancelling and rotating
the banner must all leave the current conversation and sound intact.

Check on two devices. Keep Music open on the guest device. Change the host
visibility from Link only to Everyone, check the single invitation and then
return to Link only. Verify it disappears. Open Rooms to check Nearby inside
the selected range. Check Hide and Show again from All rooms. Join and return
from Music without interrupting playback.

## Finding and saving music

On Music and Rooms, use Search or press `/` outside an input or dialog.
Matches come from the current public discovery results and catalogue.
The shelf search filters tracks and artists only. **See all** opens the
grid with All tracks and My favorites. **You** also leads to favorites
and lets the listener edit their own nickname.

The three dots beside a track open listening, track details, **Save**,
artist support and Room actions. When the catalogue has a unique title
and artist pair, matching invitations appear below the actions. Beacons
carry display text, so this is a discovery hint only. The existing player,
access policy and contribution flow still decide what can play or be paid.

**Save** bookmarks the identified release on the current device. The player,
mini-player, artist and options share the same state. **Saved** means the
browser stored the public release identifier for this origin. Anyone using
that browser profile can see it. If storage fails, **In session** lasts only
until reload. Use the bookmark again to remove it. No wallet is involved.
**React in room** sends a reaction to the Room. A guest can save a uniquely
matched live release without changing the host stream. See how Dotify handles
[shared recordings and artist names](../explanation/listening-rooms.md#whose-credits-are-these). The artist’s access
settings still apply to solo playback.

## Following the artist

Open the artist from the playing credit. An available track can play
directly. A locked latest track offers **View listening options** with
the confirmed terms. An unresolved policy or unit offers a check. Inspecting
terms leaves a playing or paused source alone. A guest can stay or explicitly
leave to open the track. Gifts and listening access have separate actions.

Within one membership, **Back to listening** restores unsent text, a valid
reply, reading position and the first unread boundary. Navigation stops the
typing signal. The text lives in memory only. Leaving, changing Room,
changing identity or reloading starts fresh. A failed send keeps the draft
without automatic retry. See [the two-listener check](implementation/evidence/lagon-le-fil-2026-12-22.md).

## Listening canvas

When there is no active session or joinable Room, Music shows *Le fil*.
Three people in different places hear the same chorus. **Open a room**
remains the primary action beside **Join by link**. The small **Toile · Le fil** signature and eye
open the full illustration, its story and its credit. The image is bundled
with the app. A square composition serves screens up to 768 CSS pixels and
a panoramic composition serves wider screens.

Start solo playback and open the signature. Verify that audio continues
and Escape returns focus to the signature. With the illustration open,
make a Worldwide Room visible from a second device. The illustration stays
open until dismissed. **Back** then reveals the live invitation. During an
active session, **Back to room** takes you back to that Room.

### Future artist canvases

A host could choose a credited visual work for a persistent Room while
keeping each live session and its audience ephemeral. The eye would lead
to the artwork, its creator, the story and its display terms. Keep visual
credits separate from music credits. Explore artist-authorised editions
and time-limited display through a subscription with an explicit artist
share. A prototype should first test attribution, permission expiry,
withdrawal, and a return to the default canvas without exposing who
listened. Ownership, rentals and revenue distribution are future design
questions. This release adds no marketplace or payment mechanism.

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

Only the host can see the first confirmed arrival light. It needs an
initially empty Room, a single connected peer, an arrival event and loaded
artwork. Smaller screens briefly highlight the cover and the presence dot.
Reduced motion, uncertain counts, hydration and reconnects keep the static
presentation. The count and People view carry the information in every case.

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

From `web`, run `npx playwright test --config playwright.nearby.config.ts`
for discovery, the radar beam, visibility changes and Room switching.
Run `npx playwright test --config playwright.nearby-product.config.ts`
for simulated Product permission and location checks.

On two devices, listen together in A. While the second listener stays in A,
have the first browse B and C, cancel a switch and return to A. Confirm
that playback never stopped on the second device. Repeat as host and as
guest. Open a track from search and dismiss the options. Confirm that the
playing track and chat did not change. Check the same flow with motion
reduced, a private Room, a withdrawn invitation and a locked release.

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
npx playwright test e2e/room-continuity.spec.ts e2e/room-thread.spec.ts e2e/artist-listening.spec.ts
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
