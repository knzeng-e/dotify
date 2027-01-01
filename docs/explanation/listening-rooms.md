# Listening Rooms

> **Reading level:** Plain-language explanation first, then technical mechanics.

---

## What a listening room is

A listening room is a shared audio session. An authorized host plays a track;
guests join by invitation without a wallet or source-file access. WebRTC carries
audio directly or through TURN when necessary. Socket.IO signaling carries
membership, negotiation and ephemeral social events, not the audio.

For step-by-step hosting, joining and visibility controls, use
[Listen together](../how-to/listen-together.md). Rooms start Link only; opening
one does not automatically publish it to the galaxy. Nearby and Worldwide are
explicit host visibility choices, and location permission is separate.

If autoplay is blocked, use the displayed play action. A connected room or
progress indicator alone is not proof of audible playback.

---

## Listening while browsing

Returning to Music, Rooms, or an artist page keeps the room audio running.
The compact player follows the host’s current track, including changes made
while you browse. Its “Room live” indicator and people count distinguish a room
stream from individual playback; hosts see “Hosting live”. Tap the indicator,
artwork, or title to return to the room.

The green pulse appears only during connected playback. Host pause, local pause,
missing audio, and reconnecting have separate labels; disconnected counts are
hidden until signaling reconnects. Counts include you and the host, and reflect
room connections, not verified identities or guaranteed audible playback.

Listeners can pause their own listening or mute without controlling the host.
Their progress bar follows the host and cannot seek; skip, shuffle, and repeat
are reserved for local playback and hosting.

---

## Whose credits are these?

Two artists can publish the same recording. Their credits, terms and
beneficiaries may differ. Even a fresh catalog may omit a publication.
A name, a picture and a recording hash cannot decide who receives a tip.

The Room carries the host's public description. For a registered work,
the host also sends the publishing runtime and content hash. Dotify uses
the pair to find one active publication in the available catalog. Until
then, guests can keep listening and read what the host shared. The app
withholds the artist link, bookmark and verified credits for that work.
A unique device-only track can still be bookmarked locally. It cannot
receive a tip.

When the pair arrives, the open track sheet, player, Music and system
media labels can update without replacing the audio stream. The artist
profile follows the selected publication even if a namesake has a newer
track. A metadata file must match the recording hash. For protected music
it must also name the expected audio root or compact reference. A mismatch
leaves the catalog description available and hides the extra details.

These checks tie the displayed credit to a publication. They cannot
establish who composed a song or compare the live audio with that song.
The host can choose what to transmit. Displaying an artist's work never
announces that person's presence. An artist visit needs its own explicit
choice and registration check.

A tip still requires separate verification of the active registered
work and its recipients, a new quote and the listener's approval.
If the host switches work during a check, review the new track. A
missing identity prevents a new tip while keeping past receipt checks
available. No guest receives the host's listening key.

## What listeners can and cannot do

| Capability                         | Host | Listener          |
| ---------------------------------- | ---- | ----------------- |
| Control playback (play/pause/seek) | Yes  | No                |
| See what is playing                | Yes  | Yes               |
| See the current position           | Yes  | Yes (approximate) |
| Choose the track                   | Yes  | No                |
| Leave the room                     | Yes  | Yes               |

Listeners hear the audio the host is playing. They cannot change the track or skip ahead.

---

## Technical mechanics

### Transport architecture

```
Host browser                    Signaling server (Socket.IO)                Listener browser
     │                                    │                                       │
     │── room:create ──────────────────►  │                                       │
     │◄─ { roomId, hostName } ──────────  │                                       │
     │                                    │  ◄──────── room:join { roomId } ──────│
     │  ◄─ listener:joined ──────────────  │                                       │
     │                                    │                                       │
     │─── webrtc:offer ──────────────────►│──────────────────────────────────────►│
     │◄── webrtc:answer ─────────────────  │◄───────────────────────────────────── │
     │─── webrtc:ice-candidate ──────────►│──────────────────────────────────────►│
     │◄── webrtc:ice-candidate ──────────  │◄───────────────────────────────────── │
     │                                    │                                       │
     │◄══════════════ WebRTC audio track (direct or TURN-relayed) ══════════════►│
```

The signaling server is never in the audio path. TURN can relay WebRTC media
when a direct route is unavailable.

### Signaling

The signaling server (`web/server/signaling.mjs`) owns ephemeral room membership,
chat, reactions, requests and presence. It routes SDP/ICE to admitted peers and
expires abandoned rooms. Host-selected Nearby/Worldwide listings use scoped,
bounded discovery; there is no global broadcast of private room identities.

`GET /health` provides aggregate health/counts. `GET /status` deliberately
returns an empty `rooms` array, even while rooms exist. Neither endpoint is a
room directory or an admission/capacity decision; use join/resume acknowledgements
and room events for those facts.

See [socket-events.md](../reference/socket-events.md) for the full event schema.

### Audio capture

The host's media element plays authorized audio. A shared Web Audio output
supports both the local speaker and a `MediaStreamDestination` for guests, with
native `captureStream()` / `mozCaptureStream()` as an alternate path when
available. Pause and source retirement gate playback so residual mobile frames
do not remain audible after it stops. Host mute affects the local monitor,
not the guests' stream.

Actual browser/Host capabilities are checked before negotiation. An unsupported
media surface must produce an explicit recovery or browser continuation; a
recorded Host permission is not proof that the JavaScript media API exists.

### Player state synchronisation

The host emits a `player:state` event approximately every second while playing, and immediately on play/pause/seek. This allows listeners to display a synchronized progress indicator even though they receive the audio directly via WebRTC.

```typescript
type PlayerState = {
  playing: boolean;
  currentTime: number;
  duration: number;
  updatedAt: number; // ms timestamp, used to compensate for network delay
};
```

The listener's progress bar is derived from `playerState`, not from the local `<audio>` element (which plays the remote WebRTC stream and may not expose timing accurately).

### NAT traversal

ICE candidates are gathered using a public STUN server
(`stun.l.google.com:19302`). This resolves many consumer NAT configurations,
but symmetric NAT, carrier NAT, VPNs, and some corporate firewalls can block
peer-to-peer media even when signaling works. Configure a TURN relay for
production room reliability. The preferred path is the backend
`GET /api/turn/grant` endpoint (`TURN_URLS` plus `TURN_REST_SECRET` on the
API). Before calling it, the browser asks signaling for a two-minute
room-membership capability. Signaling issues proof only to the current host or
a joined listener; the API verifies it with the shared capability secret before
returning relay credentials. This keeps link entry walletless without turning
the relay into a public credential service. Browser-visible `VITE_TURN_URL`
credentials are only a DevNet/static fallback.

### One peer connection per listener

The host creates a separate `RTCPeerConnection` for each listener. Connections are tracked in `hostPeersRef` (a `Map<listenerId, RTCPeerConnection>`). When a listener leaves, their peer connection is closed and removed. When a new listener joins an active room, the host immediately creates a new offer and sends the current audio stream.

Scoped discovery includes `maxListeners` and `isFull` so clients can show
room capacity before a guest tries to join. The server still enforces the cap
on `room:join`, and the frontend disables full room cards as a convenience, not
as the security boundary.

### Nearby and Worldwide discovery

Discovery is implemented in the current Web and Product application paths;
native execution still depends on the installed Host's location/media support.
Host visibility and listener location consent are separate. Approximate areas
and radii up to 42 km constrain Nearby matching on both sides. Exact coordinates
stay off discovery payloads, chain, Statement Store, logs and durable app stores.
Worldwide rooms can appear while a local fix is pending or unavailable.

Search begins automatically, results are progressively inspectable, and scoped
live updates supplement bounded refreshes. Distance bands are approximate; the
radar is not a map. Temporary renewal failures do not rewrite the host's saved
visibility choice or turn stale coordinates into a fresh fix. See the
[privacy contract](../design/dotify-nearby-discovery-privacy.md) and
[room-life model](room-life-and-artist-visits.md).

When a host's signaling transport drops, the host closes existing
`RTCPeerConnection` objects before resuming the room. Existing listeners keep
their room identity, rejoin with a fresh socket when their own transport
recovers, and wait for the host to send a fresh offer. If the host cannot
resume before the server timeout, the room closes instead of silently keeping a
stale listing.

A resumed host can keep the music together while taking the Room off the radar.
Choosing Link only during an outage queues a removal **decision** locally.
The client sends a fresh withdrawal after reconnecting and waits for confirmation.
The room code still works for invited guests.
See [reconnecting a host](../design/dotify-nearby-discovery-privacy.md#reconnecting-a-host).

### Quality telemetry

The frontend exposes a browser-local QA snapshot at
`window.__DOTIFY_ROOM_QUALITY__.snapshot()`. It records bounded room phases such
as `room-joined`, `offer-sent`, `answer-sent`, `remote-audio-cued`,
`peer-connected`, reconnect, retry, and timeout events.

The last 200 events can include round-trip time, jitter, packet and byte
counts and available outgoing bitrate. The public QA projection omits room
and peer IDs. It accepts known phases, states and candidate types. It excludes
SDP, raw candidates, IP addresses, keys and wallet identifiers. The internal
event and first-sound checks still use a room code in page memory. A script
in the page can read or imitate these signals. Use them as local diagnostics
only. Clear the session before a new measurement with a page reload or
`window.__DOTIFY_ROOM_QUALITY__.clear()`.

Use the [selected transport pair](https://www.w3.org/TR/webrtc-stats/#dom-rtctransportstats-selectedcandidatepairid)
or an unambiguous [legacy selection](https://developer.mozilla.org/en-US/docs/Web/API/RTCIceCandidatePairStats).
Nomination or a successful connectivity check alone is insufficient.

| `peer-connected` stats | Meaning at the time of this sample |
| --- | --- |
| `relay: true` | At least one selected endpoint uses a relay. |
| `relay: false` | Both selected endpoints have known direct candidate types. |
| Null or missing | Selection is ambiguous, incomplete or unavailable. Record unknown. |

Each browser read has a 500 ms limit. If a returned report still lacks an
answer, try one fresh report after 250 ms. Keep the original transition
time. Drop superseded results on a retry, room switch or clear. An
interruption invalidates the first-sound sample immediately. The
`relayConnectionCount` field counts connected events in this window. One
guest can reconnect and add another event. ICE can select a different path
later. A relay grant alone proves neither use nor audible playback.

Use the [isolated TURN exercise](../../research/room-scaling/turn-loopback/README.md)
to verify the classification with synthetic media. The pilot also needs an
independently observed allocation and an audible check across two networks.

Product Host behavior varies by installed version and OS. The application
checks actual media capabilities and can offer a canonical HTTPS browser
continuation when room media is unavailable inside the container. Do not infer
native support from a browser fixture, a permission label or a successful build;
record exact Host/device versions in release evidence.

### Limitations

- Audio only — no video.
- Listeners cannot control playback.
- Symmetric NAT can block connection without a TURN server.
- `captureStream()` is not available in all browsers or Product host containers.
- Room capacity is enforced by the signaling server and currently defaults to
  24 listeners per host. Larger sessions need SFU evaluation instead of simply
  raising the peer-to-peer fan-out.
- Product Host location and media availability require validation on each
  supported installed Host/OS. Browser continuation may be necessary.
- Socket reconnect can silently rejoin the room, but the host still needs to
  create a fresh WebRTC offer for the new socket. If the host leaves, expires,
  or times out, the room is closed and listeners must join another room.

## When a guest enters

A single valid invitation can start a visit. Incomplete links and conflicting
room codes leave the decision with the guest. The app keeps nickname edits
in the dialog until submission. Each deliberate join checks the Product
permissions again before sending the name. A refused request retires its link.
A guest can try another room or return to Music without reloading.

The player keeps solo controls and audio until signaling confirms admission.
On acceptance the player gives up the solo source, including pending access
checks and late media events. An admission still needs a working peer
connection before the guest can hear the music. If the reply is lost, the
client leaves any possible membership on that connection. A later reply
cannot take over the player.

Hosts and guests keep the outcome of an explicit attempt when background
discovery reconnects. A connection check can rule out dispatch. If the
request could have reached the server, the player says the outcome is
unknown. It never repeats that attempt on a new connection. A cancellation
can only release a possible room on the connection that sent the request.
The retry button opens the form for confirmation. Returning to Music
dismisses the message without turning the failed visit into a membership.

Each peer negotiation belongs to the current visit. A departure, new offer
or socket replacement invalidates pending work. An older response cannot
consume the new peer's ICE queue or restart its timer. Reconnection uses
the last admitted nickname. A guest with an uncertain rejoin needs a new
acknowledgement before accepting offers again.

## Leaving, browsing and the player

The playback provider owns the persistent media elements across listener and
artist shells. Navigation alone keeps an established session and its media
identity. Full player and mini-player share transport; dismissing the mini-player
stops playback intent, pauses the local/remote elements, and cancels unfinished
source preparation so a late fetch cannot restart audio. Ready sources remain
available for an explicit replay. Draft uploads are preview-only and do not
autoplay; preparing a release requires leaving a live room to avoid replacing
its shared source.

Explicit room exit clears the peers and current invitation URL, replaces the
player history entry with home, and stops local playback. Mini-player exit
always confirms for active rooms. Guests leave only their own session; hosts
close the room for everyone. A passive closure returns an orphaned player home
and announces the reason; a person already browsing keeps that view. Canceling
an incoming invitation clears the link. Leaving a pending join/create aborts
its acknowledgement path, so an obsolete response cannot reopen the session.
Browser navigation and reopening a release remain explicit user intents.
