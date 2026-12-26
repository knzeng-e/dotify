# Lagon interface captures

The root README and public project page use this gallery. Older screenshots
linked from dated design and evidence documents remain at their original paths.

## What these images show

These browser captures use synthetic tracks by **Mina**, generated cover
artwork and six local browser sessions across three concurrent rooms.
Two rooms opt into Worldwide discovery and one opts into Nearby.
Each host enables **Repeat this track** to keep the same song visible
while the other sessions connect, even on slower machines.
Their connected counts are 2, 3 and 1, including hosts. The local
signaling server handles conversation and presence. Before taking the room screenshots, the recipe waits for a live,
unmuted audio track on the guest and checks that both views still show
*Riverlight*. Two other contexts show a visitor browsing public invitations
and a new artist inspecting their connected test wallet. The profile shows
Mina’s name on the sleeve and leaves consent unchecked. The wallet fixture
identifies the account as **Demo wallet**. Neither visitor joins a room.
The gallery illustrates a Web build under review. It does
not establish live attendance, payments, audibility or native Product support.

No real wallet, participant, source key, external catalog, location service or
upload is used. The displayed location is a browser-emulated test fix. The
documentation server supplies synthetic registry reads for those three tracks
so discovery uses their covers through the normal metadata path. Capture waits for the public sleeves on all three radar entries and the live invitation. It rejects
unknown reads and has no signer. The browser fixture provides a Paseo chain
ID, a fixed finalized block and empty event logs locally. The Studio capture
waits for royalties and contributions to resolve before showing zero payments
on the free demo track. External requests are blocked. No artist has
announced a verified visit.

| File                     | Surface                                                                                                        |
| ----------------------   | ------------------------------------------------------------------------------------------------------------   |
| `music-desktop.jpg`      | Catalog with three local demonstration tracks.                                                                 |
| `rooms-desktop.jpg`      | Three parallel Nearby/Worldwide rooms with covers, orbiting presence and distinct real local session counts.   |
| `room-desktop.jpg`       | Guest's shared player and conversation.                                                                        |
| `room-desktop-fr.jpg`    | Alex returns to the same conversation after choosing French. Messages keep the language of their authors.      |
| `current-mobile-fr.jpg`  | The live carousel marks the room Alex is listening to without nesting other invitations inside it.             |
| `room-mobile.jpg`        | The same guest room at a 390 × 844 browser viewport.                                                           |
| `artist-desktop.jpg`     | The artist studio’s Tracks view with Publish a track.                                                          |
| `artist-desktop-fr.jpg`  | Mina’s Studio in French. The original track titles and descriptions remain in the artist’s language.          |
| `artist-mobile-fr.jpg`   | The same Tracks view at 390 × 844, including Titres and Publier un titre.                                   |
| `rights-desktop.jpg`     | The same Free track in Rights & support. No change or payment was submitted.                                   |
| `live-mobile.jpg`        | Two public invitations in Music. A Live marker identifies the current invitation before entry.                 |
| `edit-room-mobile.jpg`   | The host editing room text independently of discovery.                                                         |
| `studio-mobile.jpg`      | First artist profile with the listening terms for room participants before consent.                            |
| `wallet-mobile.jpg`      | The same artist's connected test account and collection entry.                                                 |

`capture.json.source` identifies the committed checkout containing both the
application and the capture recipe used to produce the gallery.
`applicationTree` identifies `web/src`; the record also includes the capture
profile, time and browser.
Artworks are served locally at their synthetic content-addressed paths; nothing
is pinned to a public gateway. JPEG
quality 85 keeps the gallery small; images have not been manually retouched.
The mobile images use a 390 × 844 browser viewport. Device acceptance is tracked separately.

## Reproduce

For the recorded gallery, use a checkout at `capture.json.source`. When updating
the recipe, commit the recipe, profile and fixture changes **before** running it;
keep those inputs and application source unchanged during capture. Commit the
generated images and metadata afterwards. The source revision can therefore
precede the artifact commit while still containing the exact recipe used.

With Node 22 and npm 10+, from the repository root:

```sh
npm ci --prefix web
cd web
npx playwright install chromium
npx playwright test --config playwright.docs.config.ts
```

The dedicated configuration uses full Chromium in headless mode for WebRTC.
It starts local Vite/signaling at ports 5340/8796 and
uses existing browser adapters plus a documentation-only registry fixture.
External HTTP requests are blocked by the capture contexts. The recipe is excluded from the ordinary browser suite and
does not introduce a production feature flag or change application code.
Do not use `VITE_E2E_*` settings in a published build.

Before replacing the gallery, inspect every output at desktop and mobile
sizes. Wait for messages and selected views to settle, preserve the demo
disclosure, and update the dimensions in `docs/index.html` if they change.
Keep release acceptance in the
[pilot evidence](../../backlog/implementation/evidence/), separately from these
illustrations.
