# Socket.IO Events Reference

The signaling server relays WebRTC handshake messages and room state between clients. It never handles audio.

Clients consume these events through the typed `RoomRealtimePort`. The opt-in
W27 Celerity observer does not replace any event below or grant room authority.

### Ephemeral conversation and artist visits

The additive `room:typing`, `room:activity`, `room:pin` and `room:artist-clear`
events, optional chat replies/mentions, and artist-aware join handshake are
specified in [Room life and artist visits](../explanation/room-life-and-artist-visits.md).
`room:artist-clear` takes no payload and removes only the calling participant's
artist badge and continuity metadata after an account change.

The server sends `room:artist-presence` to the admitted room, with
`{ roomId, artist: { name, title, runtime, hash } | null }`. It reflects an
announced, verified visitor for the host’s current track. Clients discard a
mismatched room or track and clear the indicator on disconnection. Public
discovery can carry the presence flag and the verified public release credit.
It never receives the visit credential, socket id or chat history. Older clients
ignore the event. The typed client boundary is
`web/src/features/rooms/roomRealtimePort.ts`.

### Optional Private Realtime Membership

`room:realtime-register` accepts `{ publicKey }` (base64url raw P-256 ECDH public
point) only from an admitted room member. Its acknowledgement is either
`{ ok: false, error }` or `{ ok: true, self, roster: { scope, revision, peers } }`.
Each peer is `{ id, publicKey, role }`; IDs/scopes are random and ephemeral,
roles come from server membership, and private keys never reach the server.
Registration is limited to once per second per socket and 128 peers per room.
An existing membership cannot replace its key or duplicate another member's key.

`room:realtime-roster` sends the latest full roster only to registered members.
Leave, disconnect, unregister and host reconnect revoke old IDs. Consumers must
reject older revisions and discard in-flight crypto across membership changes.
`room:realtime-unregister` takes `{ scope, self }` and can remove only that
socket's current registration; stale cleanup cannot remove a newer membership.
None of these events is required for ordinary joining, exposed on `/status`,
persisted, or connected to protected audio key delivery. Server TLS and honest
admission bind the peer keys; Product sponsored signatures do not.
See the [per-event transport guarantee matrix](../explanation/room-realtime-transports.md).

`room:realtime-clock` accepts an empty object from an admitted member only. It
acknowledges `{ ok: true, time, server }` with server Unix milliseconds and a
random process-scoped clock ID, or `{ ok: false }` for an outsider/rate limit.
Limit: ten reads per ten seconds per socket. This optional operator measurement
does not register a Product identity or change room state. The client uses three
round trips and reports clock uncertainty rather than treating timestamps as
one-way network latency. Server restarts invalidate cross-epoch comparisons.

**Server address:** configured via `VITE_SIGNAL_URL` (default: `http://localhost:8788`).

---

## Notation

- **Client → Server** — emitted by the browser, received by the server.
- **Server → Client** — emitted by the server, received by one or more browsers.
- **Ack** — a callback function passed as the last argument; the server calls it with the response.

---

## Negotiation limits

These bounds are part of the #434 candidate. A running signaling service needs
that build before these protections apply. See
[deployment verification](../operations/deployment-configuration.md).

SDP describes how two peers will exchange media; ICE candidates describe the
network paths they can try. The server relays them only between admitted host
and listener sockets in the same Room. A valid message or an unused budget
never grants membership or access to the track.

The [server limits](../../web/server/signaling-boundaries.mjs) use **10-second
windows per socket**, shared across its target peers:

| Client event                                | Maximum relays per window |
| ------------------------------------------- | ------------------------- |
| `listener:ready`                            | 4                         |
| `webrtc:offer` and `webrtc:answer` combined | 128                       |
| `webrtc:ice-candidate`                      | 1,024                     |
| `peer:connected`                            | 128                       |

These are separate from existing creation, joining, chat and discovery limits.
Leaving and rejoining a Room does not reset these socket budgets. Disconnect
clears them. Over-budget negotiation messages are dropped without an ack;
there is no new `RATE_LIMITED` response for these relay events. Other sockets
have independent budgets, including people sharing a network.

| Field                        | Accepted shape and limit                                        |
| ---------------------------- | --------------------------------------------------------------- |
| `targetId`                   | Nonempty string, at most 128 UTF-16 code units                  |
| Offer/answer                 | Object with only `type` and `sdp`; `type` must match the event  |
| `sdp`                        | Nonempty string, at most 65,536 UTF-8 bytes                     |
| Candidate object             | Only `candidate`, `sdpMid`, `sdpMLineIndex`, `usernameFragment` |
| `candidate`                  | String, at most 4,096 UTF-8 bytes; empty string is allowed      |
| `sdpMid`, `usernameFragment` | Optional/nullable strings, at most 256 UTF-16 code units each   |
| `sdpMLineIndex`              | Optional/nullable integer, 0–65,535                             |

Malformed envelopes on object-event handlers return
`{ ok: false, code: 'INVALID_PAYLOAD', error: 'Invalid room request.' }` when a
function acknowledgement is supplied. A caught handler failure returns
`REQUEST_FAILED`. A non-function acknowledgement is not called. Invalid nested
SDP/ICE fields are dropped by their handler without an acknowledgement. The
intentional nullable `room:track`/`player:state` and array lineup protocols keep
their own handlers; this is not a blanket ban on arrays or null.

The [browser's pending ICE queue](../../web/src/features/rooms/pendingIce.ts)
retains at most **64 peer identities, 128 candidates per peer and 512 total**
before a remote description is ready. It deduplicates candidates, retains only
known fields and removes departed listeners. Its string check uses code units;
the server's candidate wire check uses UTF-8 bytes. Excess items are not queued.
These bounds do not enlarge the configured Room capacity (default 24 listeners)
or prove higher-capacity/reconnect acceptance.

## Room lifecycle events

### `rooms:list`

**Direction:** Client → Server (with ack)

Returns an empty compatibility array. Opening a room does not consent to
global discovery. Use `nearby:search` for explicitly opted-in rooms inside both
chosen radii; use the known room code with `room:join` for invitation entry.

```typescript
// Emit
socket.emit('rooms:list', (rooms: OpenRoom[]) => { ... });

// Ack payload
OpenRoom[]
```

Historical `OpenRoom` shape (no longer globally enumerated):

```typescript
{
  roomId: string;
  title?: string;
  hostName: string;
  createdAt: number;
  expiresAt?: number;
  listenerCount: number;
  maxListeners?: number;
  isFull?: boolean;
  track: TrackInfo | null;        // no source-bearing refs
  playerState: PlayerState | null;
  playbackMode?: 'full' | 'preview';
  hostAccessRequired?: boolean;
  listenersNeedWalletAccess?: false;
}
```

---

### `rooms:updated`

**Direction:** Server → each newly connected client

Sends an empty compatibility array once, on connection. It is no longer
broadcast to every client when rooms change (W30): the list is always empty,
and the broadcast cost one message per connected socket on every playback
tick. It cannot reveal link-only rooms or bypass a Nearby lease's radius. `GET /status.rooms` follows
the same rule. Admitted room members still receive their room metadata through
join/resume acknowledgements and room-scoped events.

```typescript
// Received
socket.on('rooms:updated', (rooms: OpenRoom[]) => { ... });
```

---

### `room:create`

**Direction:** Client → Server (with ack)

Creates a new room. The caller becomes the host.

```typescript
// Emit
socket.emit('room:create', {
  displayName: string,
  track: TrackInfo | null,
  playbackMode?: 'full' | 'preview',
}, (response: CreateRoomResponse) => { ... });

// Ack — success
{ ok: true; roomId: string; hostName: string; expiresAt?: number }

// Ack — failure
{ ok: false; error: string; code?: 'RATE_LIMITED' | 'ROOMS_BUSY' | 'INVALID_PAYLOAD' | 'REQUEST_FAILED' }
```

The server assigns a random six-character alphanumeric `roomId` from a
cryptographic random source; for a link-only room the code is its only secret.
Creation is limited per network (default 10 per minute) and the server holds
at most `maxRooms` rooms (default 2,000). A refused creation leaves the
caller's current room untouched.

---

### `room:resume`

The host sends `{ roomId, hostResumeToken }` on the new connection. Only
this room’s host credential can restore control. The optional third field
`resumeDiscovery` accepts `nearby` or `worldwide`. It can continue only the
matching, unexpired invitation within eight seconds of a detected disconnect.
A valid host resume with no scope, extra fields, an invalid value or a
different scope removes any residual invitation before the host goes online.
An invalid credential cannot change someone else's listing.

The acknowledgement includes `resumedDiscovery` only for a retained invitation.
A transport hold never carries over by itself. A foreground client rechecks
its choice and permissions before republishing. A hidden one can hold a
confirmed invitation but cannot fetch another location. An unanswered resume
can be tried once on the same connection with a fresh check of the choice.
Never queue a resume for the next socket.

See [how discovery resumes](../design/dotify-nearby-discovery-privacy.md#reconnecting-a-host) and
the [order of delivery](../operations/deployment-configuration.md#host-visibility-after-reconnection).

---

### `room:join`

**Direction:** Client → Server (with ack)

Joins an existing room as a listener.

```typescript
// Emit
socket.emit('room:join', {
  roomId: string,
  displayName: string,
  announceArtist?: boolean, // Explicit opt-in; default false
  artistToken?: string,     // Existing Dotify session, verified server-side
  listenerResumeToken?: string, // Opaque in-memory token from the previous ack
}, (response: JoinRoomResponse) => { ... });

// Ack — success
{
  ok: true;
  roomId: string;
  hostId: string;        // Socket ID of the host
  hostName: string;
  listenerCount: number;
  track: TrackInfo | null;
  playerState: PlayerState | null;
  playbackMode?: 'full' | 'preview';
  chatHistory?: RoomChatMessage[];   // Up to the last 50 in-room messages
  activity?: RoomActivity[];        // Last 50 room lifecycle/track/queue events
  pinnedMessage?: RoomChatMessage | null;
  listenerResumeToken?: string;     // Private continuity; never public metadata
  artistAnnounced?: boolean;
  requests?: RoomRequest[];          // Current collaborative request queue
  lineup?: RoomLineupItem[];         // Host-curated playback order, max 12
  expiresAt?: number;
}

// Ack — failure
{ ok: false; error: string; code?: string }
```

Known failure codes include `ROOM_NOT_FOUND`, `HOST_RECONNECTING`,
`ROOM_FULL`, and `JOIN_THROTTLED`. On success, the host receives a
`listener:joined` event for this listener.

---

### `room:turn-capability`

**Direction:** Client → Server (with ack)

Requests short-lived proof that the current socket is already the room host or
a joined listener. The frontend sends this opaque capability to the backend
`GET /api/turn/grant` endpoint; it is not a wallet token and does not grant
content access.

```typescript
socket.emit('room:turn-capability', {}, (response) => { ... });

// Ack — success
{ ok: true; capability: string; expiresAt: number }

// Ack — failure
{ ok: false; error: string; code: 'ROOM_MEMBERSHIP_REQUIRED' | 'TURN_CAPABILITY_NOT_CONFIGURED' }
```

The capability is HMAC-signed, expires after two minutes by default, and is
never returned by room discovery or public status endpoints.

---

### `room:leave`

**Direction:** Client → Server (no ack)

Leaves the current room. If the caller is the host, the room is closed and all listeners receive `room:closed`.

```typescript
socket.emit('room:leave');
```

---

### `room:closed`

**Direction:** Server → Listener(s)

Sent to all listeners when the host closes the room, the room expires, or host
heartbeat times out.

```typescript
socket.on('room:closed', (payload: { reason?: string }) => { ... });
```

---

### `room:track`

**Direction:** Client (host) → Server → Listeners

Updates the track being played in the room. Displayed in the Rooms list and the listener's now-playing panel.

The host sends only public credits and an empty `bulletinRef` on room creation,
track changes and recovery. A host can skip while the creation reply is in
flight. The player keeps the new capture's credits with that opening attempt
and sends them after admission, before publishing the clock. A cancelled
attempt cannot carry its credits into another room.

Each accepted reconnect sends the latest playable
capture's credits once, before the clock and before pairing listeners. The last
packet may have been lost before disconnect. An explicit clear sends `null`.
Neither a failed capture nor a callback from another visit can supply the
resumed room's audio.

The server emits a public room-track snapshot only. It strips `audioRef`,
`metadataRef`, and other source-bearing manifest references before storage or
broadcast; listeners obtain sound exclusively through WebRTC.

For registered tracks include `runtimeAddress` and `hash` together. The
server accepts nonzero hex identifiers of 20 and 32 bytes respectively
and normalizes case. Missing attribution leaves the public description
available. The server never fills in a publisher from a hash-only lookup.
A later host update can identify the release. See
[Room credits](../explanation/listening-rooms.md#whose-credits-are-these).

```typescript
// Host emits
socket.emit('room:track', track /* TrackInfo | null */);

// Listener receives
socket.on('room:track', (track: TrackInfo | null) => { ... });
```

---

### `room:lineup`

**Direction:** Client (host) → Server → Room

Replaces the room's ordered "Up next" list. The server accepts this event only
from the current host socket, removes duplicate or malformed identities, caps
the list at 12, strips source and manifest references, and broadcasts the
sanitized snapshot to every participant. Late join and host-resume replies carry
the same current snapshot. The list is in memory only and dies with the room.
The host keeps its latest chosen order in memory for that visit,
including an empty queue. No edits leave the device while rejoining.
After the server accepts the same visit, the host resends the order only
if it differs from the returned queue. Echoes carry normalized display
fields but no edit ID. An earlier echo cannot put a consumed or removed
song back in the queue, even when two edits had the same order.

```typescript
type RoomLineupItem = {
  trackId: string;
  title: string;
  artist: string;
  imageRef?: string;
  hash: `0x${string}` | '';
  accessMode?: 'free' | 'classic' | 'human-free';
};

socket.emit('room:lineup', lineup /* RoomLineupItem[] */);
socket.on('room:lineup', (lineup: RoomLineupItem[]) => { ... });
```

The event communicates intent, not access. Opening an item still runs the
host's normal access check. It never signs, pays, or releases a content key.

---

### `room:playback-mode`

**Direction:** Client (host) → Server → Listeners

Updates the host-declared room playback mode. Current access-v2 rooms use
`full`; a host without access sends no protected audio. `preview` remains an
accepted legacy wire value only and must not be treated as a product promise.

```typescript
// Host emits
socket.emit('room:playback-mode', { playbackMode: 'full' | 'preview' });

// Listener receives
socket.on('room:playback-mode', (payload: { playbackMode?: 'full' | 'preview' }) => { ... });
```

## Peer relay authorization

`webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`, and
`peer:connected` are relayed only between the verified host and one verified
listener in the same room. Outsiders, cross-room targets, listener-to-listener
targets, and protocol-invalid directions are dropped.

The client also binds these four events, `listener:ready`, `room:stream-ready`
and `host:heartbeat` to the current connection. If its heartbeat expires
before or during a send, the packet stays out of the reconnect queue.
After admission the peers negotiate again. A busy polling transport can
still send on the same live connection.

---

### `host:heartbeat`

**Direction:** Client (host) → Server

Keeps the room alive while the host is connected. Rooms are swept if no host
event or heartbeat arrives before `SIGNAL_HOST_TIMEOUT_MS`.

```typescript
socket.emit('host:heartbeat');
```

---

### `room:listener-count`

**Direction:** Server → Host

Sent to the host whenever a listener joins or leaves.

```typescript
socket.on('room:listener-count', (payload: { listenerCount: number }) => { ... });
```

---

## Listener presence events

### `listener:joined`

**Direction:** Server → Host only

Sent to the host when a new listener joins their room.

```typescript
socket.on('listener:joined', (payload: {
  listenerId: string;      // Listener's Socket.IO socket ID
  displayName: string;
  listenerCount: number;
}) => { ... });
```

On receipt, the host initiates WebRTC negotiation by calling `createOfferForListener(listenerId)`.

---

### `listener:left`

**Direction:** Server → Host only

Sent to the host when a listener disconnects or leaves.

```typescript
socket.on('listener:left', (payload: {
  listenerId: string;
  listenerCount: number;
}) => { ... });
```

On receipt, the host closes and removes the peer connection for that listener.

---

## Solo listening presence

Solo presence is ephemeral and anonymous. The server stores at most one active
track hash per connected socket and broadcasts only aggregate counts. A pause,
track change, disconnect, or room create/join removes the previous declaration;
one socket can never count as both solo and in-room presence.

### `presence:solo`

**Direction:** Client → Server

Declares the bytes32 hash currently playing outside a room. `null` clears the
declaration. Invalid hashes fail closed to a clear. New declarations are
limited per socket (default 6 per 10 seconds) and excess ones are dropped
silently. Clearing is always accepted.

This aggregate is visible even at a count of one. The client sends changes
only on the current live connection. If a heartbeat expires and the listener
pauses offline, there is no queued declaration to flush on reconnect. If
playback continues, the reconnect handler declares only the current track.

```typescript
socket.emit('presence:solo', { trackHash: `0x${string}` | null });
```

### `presence:solo:updated`

**Direction:** Server → All clients

Broadcasts the complete aggregate after a real change, at most once per
interval (default 2 seconds; later changes are coalesced into the next
broadcast), and sends a snapshot to each newly connected client.

```typescript
socket.on('presence:solo:updated', (counts: Record<string, number>) => {
  // keys are normalized lowercase bytes32 track hashes
});
```

`GET /status` exposes the same aggregate as
`soloListeningByTrackHash`; `GET /health` exposes only the total
`soloListeners` count. Neither endpoint exposes socket IDs or identity data.

---

## Room social events

Reactions, chat, and the collaborative request queue are open to every room
participant (host and listeners); queue veto is host-only. The server is the
source of truth: it validates, rate-limits per socket (defaults: 10 reactions /
5 messages / 5 requests per window), and broadcasts to the whole room, sender
included. Malformed, over-limit, non-participant, or non-host-veto events are
dropped silently (fail closed, no error channel to probe). Chat and the queue
live only in the room: the server keeps at most the last 50 messages and 20
requests in memory, replays them in the `room:join` ack, and wipes them when
the room closes. Nothing is persisted and nothing appears on the public
`/status` endpoint.

### `room:reaction`

**Direction:** Client (any participant) → Server → Whole room

Broadcasts one of the six curated reaction emoji. The allowlist lives in
`web/server/signaling-utils.mjs` (`ROOM_REACTION_EMOJI`) with a client mirror
in `web/src/shared/social.ts` (`ROOM_REACTIONS`).

```typescript
// Emit
socket.emit('room:reaction', { emoji: string });

// Whole room receives (sender included)
socket.on('room:reaction', (reaction: {
  id: string;          // Server-assigned UUID
  emoji: string;
  senderId: string;    // Sender's socket ID
  senderName: string;  // Sender's display name
  ts: number;          // Unix ms timestamp
}) => { ... });
```

---

### `room:chat`

**Direction:** Client (any participant) → Server → Whole room

Sends a chat message to the room. The server sanitizes the text to a single
line (max 280 characters) and appends it to the room's in-memory history.

```typescript
// Emit
socket.emit('room:chat', { text: string });

// Whole room receives (sender included)
socket.on('room:chat', (message: {
  id: string;          // Server-assigned UUID
  text: string;        // Sanitized, single line, <= 280 chars
  senderId: string;
  senderName: string;
  ts: number;
}) => { ... });
```

---

### `room:request`

**Direction:** Client (any participant) → Server → Whole room

Proposes a track to hear next in the collaborative request queue. The server
sanitizes the text to a single line (max 120 characters), appends it to the
room's in-memory queue (capped at 20; further adds are dropped silently),
rate-limits per socket, and rebroadcasts the full queue via `room:requests`.
The queue is intent, not playback: the server never claims a request plays
itself.

```typescript
// Emit
socket.emit('room:request', { text: string });

// Whole room receives the full queue after every change (single render path)
socket.on('room:requests', (queue: Array<{
  id: string;          // Server-assigned UUID
  text: string;        // Sanitized, single line, <= 120 chars
  senderId: string;
  senderName: string;
  ts: number;
}>) => { ... });
```

---

### `room:request:remove` / `room:request:clear`

**Direction:** Host → Server → Whole room

Host-only veto. `room:request:remove` drops one request by id;
`room:request:clear` empties the queue. Both are ignored for non-host sockets
(fail closed, no error channel). Each successful change rebroadcasts the full
queue via `room:requests`.

```typescript
// Emit (host only)
socket.emit('room:request:remove', { id: string });
socket.emit('room:request:clear');
```

---

## Player synchronisation events

### `player:state`

**Direction:** Host → Server → Listeners

The host emits this approximately every 900 ms while playing, and immediately on play, pause, and seek.

```typescript
// Host emits
socket.emit('player:state', {
  playing: boolean;
  currentTime: number;   // Seconds
  duration: number;      // Seconds
  updatedAt: number;     // Unix ms timestamp
});

// Listener receives
socket.on('player:state', (state: PlayerState | null) => { ... });
```

The host is the only accepted publisher. Clients send transient samples only
while connected. Forced transitions use reliable emission even when a connected
transport is busy. Periodic samples remain volatile. The client drops both
kinds of update on an expired heartbeat. Track credits, playback mode,
lineup and diagnostics follow the same connection boundary. A resumed
Room uses fresh playback state and the server's lineup. Offline edits have
no guarantee of replay. Forced transitions include
fresh snapshots after room creation/resume and track publication. A changed track clears the previous clock with a `null` payload
on the existing `player:state` event.

Listeners interpolate from local monotonic receipt time, never by subtracting
`updatedAt` from a different device's wall clock. A playing sample may advance
for at most 2.5 seconds without an update; then output is silenced and the player
shows "Syncing with host". A paused sample holds its position. The join ack
projects the stored sample using its age on the server, also bounded to 2.5
seconds. An optional server-derived `stale: true` marker on an aged playing
join snapshot preserves the interruption state while `playing: false` keeps
output silent, including on older clients. Real pauses are not marked stale;
a fresh host sample clears the marker. Host-supplied markers are stripped.
`updatedAt` is diagnostic, not an inter-device latency estimate.

Only the host can seek or repeat. A guest pause silences that guest while the
room clock keeps following the host. Remote media-element events cannot change
the song position. See [playback synchronization](../explanation/room-playback-synchronization.md).

---

## WebRTC signalling events

The offer, answer, candidate and peer connection events use `targetId` when
sent. The server verifies membership and supplies `from` when forwarding.
The separate diagnostic below stays at the server.

### Bounded room diagnostics

In the candidate, `webrtc:diagnostic` is an optional failure report from a
current participant. The client drops it while offline or when the socket
heartbeat has expired. The server checks membership again, derives the role
from the session and never forwards the diagnostic to another participant.

Both endpoints use [the same field rules](../../web/shared/room-diagnostic.mjs).
A recognized failure phase for the participant's role is required. Optional
fields consist of fixed connection, ICE gathering, ICE connection and
signaling states, plus three booleans for peer support, relay availability
and embedding. Only an ICE candidate error may carry a recognized numeric
[STUN code](https://www.iana.org/assignments/stun-parameters/stun-parameters.xhtml)
or [WebRTC code 701](https://www.w3.org/TR/webrtc/#dom-rtcpeerconnectioniceerrorevent-errorcode).
Browser exception text and server replies can include identifying details.
They stay out of this payload.

The [signaling logger](../../web/server/signaling-log.mjs) independently
selects fields per event before serialization. It records server time,
application and event names and, where applicable, bounded counts, roles,
states or fixed reasons. A routed event uses `peerEvent` inside `peer:route`.
There is no room code, socket identifier or substitute tracking key in
these application log entries. Timing can still distinguish quiet sessions.

Signaling still needs the actual invitation and routing data in memory.
The peer protocol, authorized private QA reports and infrastructure logs
have separate data boundaries. See [rollout checks](../operations/deployment-configuration.md#signaling-log-check).

### `webrtc:offer`

**Direction:** Host → Server → Listener

```typescript
// Host emits
socket.emit('webrtc:offer', {
  targetId: string;                      // Listener's socket ID
  offer: RTCSessionDescriptionInit;
});

// Listener receives
socket.on('webrtc:offer', (payload: {
  from: string;                          // Host's socket ID
  offer: RTCSessionDescriptionInit;
}) => { ... });
```

---

### `webrtc:answer`

**Direction:** Listener → Server → Host

```typescript
// Listener emits
socket.emit('webrtc:answer', {
  targetId: string;                      // Host's socket ID
  answer: RTCSessionDescriptionInit;
});

// Host receives
socket.on('webrtc:answer', (payload: {
  from: string;                          // Listener's socket ID
  answer: RTCSessionDescriptionInit;
}) => { ... });
```

---

### `webrtc:ice-candidate`

**Direction:** Either peer → Server → Other peer

```typescript
// Either peer emits
socket.emit('webrtc:ice-candidate', {
  targetId: string;
  candidate: RTCIceCandidateInit;
});

// Either peer receives
socket.on('webrtc:ice-candidate', (payload: {
  from: string;
  candidate: RTCIceCandidateInit;
}) => { ... });
```

---

### `peer:connected`

**Direction:** Listener → Server → Host

Sent by the listener when their `RTCPeerConnection` reports `connectionState === 'connected'`. The host uses this to update the listener's status indicator to `'connected'`.

```typescript
// Listener emits
socket.emit('peer:connected', { targetId: string /* host socket ID */ });

// Host receives
socket.on('peer:connected', (payload: { from: string }) => { ... });
```
## Nearby discovery

Unset or exact `on` includes Nearby for `SIGNAL_NEARBY` and the client setting
`VITE_DOTIFY_NEARBY`. Explicit `off` or an invalid value disables the respective
boundary. The listener shell automatically starts permission-gated foreground searches. Room publication remains explicit, off for every new room.
All requests use connected-only acknowledgements without disconnected buffering.
Connected polling backpressure must preserve the initial search, publication and revocation. Unknown fields,
unsupported schemas, cell arrays and unsupported radii are rejected. Publication and v2 search accept exactly `{ schemaVersion: 2, cell: "n2:<band>:<sector>", radiusKm }`
with an integer radius from 5 through 42, or exactly `{ schemaVersion: 2, worldwide: true }`.
Search additionally accepts these exact shapes with `schemaVersion: 3` or `4`. V3 returns a coarse distance band; v4 also returns exact listener counts and public artwork. Publication still accepts v2 only.
Version 5 adds a `watchId`. The reply carries a monotonically increasing
`sequence`. Scoped `nearby:updated` pushes carry `{watchId, reply}`. A client
can end a watch early with `nearby:unwatch` and `{watchId}`. V5 adds
`roomName`, `introduction`, `artistPresent` and `connection` to each v4 result.
The client requests v5 first and negotiates earlier versions only on
`INVALID_AREA`. The experimental v6 media offer has been retired. Search
rejects v6 and the client rejects results with an unexpected `previewId`.
The worldwide mode has no cell/radius and matches worldwide publications only.
Publishing either mode replaces the previous lease. Neither mode enters legacy
global room snapshots.
The cell is computed on-device; precise fixes never enter Socket.IO.

| Request | Authority / response |
| --- | --- |
| `nearby:publish` | Current room-host socket only; `{ok:true, expiresInMs}`. Server sets 90-second lease; derives metadata from its room. |
| `nearby:off`, `{}` | Authenticated room host only. `{ok:true}` confirms no current lease. Other callers receive `HOST_REQUIRED`. Never rate limited. |
| `nearby:search` | No wallet or room membership. Returns the requested version, expiry, results and watch sequence where applicable. At most 20 matches, respecting both radii for Nearby. |
| `nearby:hold`, `{}` | Current host only. Hold the last active area on this connection without publishing new coordinates. |
| `room:profile:get`, `{}` and `room:profile`, `{name, introduction}` | Current host only. Read or save room text independently of discovery settings. On success, return the authoritative profile. |
| `nearby:report`, `{discoveryId, reason}` | Reason is `unwanted`, `misleading` or `offensive`; `{ok:true}` counts an aggregate safety signal. Not a durable moderation case. |

Each v2 result contains only `roomId`, `discoveryId`, `expiresInMs`, `hostName`,
`title`, `artist`, bucketed `presence`, and `isFull`. v3 adds `distanceBand`: one of `0–5 km`, `5–10 km`, …, `40–45 km`, or `null` for Worldwide. v4 additionally includes `listenerCount` (connected listeners excluding the host) and `imageRef` (validated public artwork or null). V2/v3 retain their exact old shapes. There is no area, precise distance, bearing, wallet or protected source reference. Join uses the existing
room flow. Search leases are bounded at 45 seconds and by remaining host presence (90 seconds maximum); the client subtracts the
request round trip, avoiding dependence on synchronized device/server clocks.
Failures are `{ok:false,code}` with `DISABLED`, `HOST_REQUIRED`,
`INVALID_AREA`, `INVALID_REPORT`, `EXPIRED`, `RATE_LIMITED` or `BUSY`.
Search/publication/report budgets are respectively 6/12/3 per minute per
socket, and 60/120/30 per shared network. Worldwide searches have a separate
search budget, so default public browsing does not consume geographical scans.
Nearby never enters ordinary public room snapshots.
See [privacy contract](../design/dotify-nearby-discovery-privacy.md) for retention,
coarse-boundary uncertainty, residual inference and Product permission limits.
Nearby foreground reads run every 15 seconds, Worldwide every 30; channels render independently. Listener reconnect/foreground resume is automatic unless paused or denied. The host selection persists for the room lifetime: transient suspension does not select Link only. Publication resumes in the foreground only after the required permission/location checks; denial requires explicit recovery. No city-exploration UI remains.

### Room tip consent

All three requests below are limited to the current connection. The client
does not replay a queued quote, account link or chat key after reconnecting.
See [review and recovery](../design/native-contributions.md#reviewing-a-room-tip).

| Request | Action |
| --- | --- |
| `room:tip-bind` | Only the current host can bind a verified account. The exact payload `{token: ""}` unlinks it and cancels earlier pending binds, even when the quote budget is exhausted. |
| `room:tip-quote` | Check the track and runtime. A direct, private tip uses `trackOnly: true`. Host allocations or a chat request also require the sender, amount and intent ID. A final check keeps the original expiry and uses no new chat opt-in. |
| `room:tip-notify` | With explicit permission, check the per-tip disclosure key, final receipt and current membership. Deduplicate by chain, runtime and contribution ID in this Room, including receipts with both native and EVM references. Post the track title only. |

A failed membership check consumes no notification slot. A direct opted-in
intent lasts up to 30 minutes. The Room keeps at most 1,000 such pending
intents and 1,000 announced IDs in memory. A repeated quote does not renew
that permission. Restarting signaling loses Room state.

`room:tip-bind` may return `code: "SESSION_INVALID"` when the API rejects the
listener session with HTTP 401. The host may discard only the rejected token
and establish a fresh signed session once. Network/service failures never
trigger repeated reauthorization; server verification remains authoritative.


## Live preview signaling

The [privacy change](../design/dotify-nearby-discovery-privacy.md#live-audio-previews)
removes the discovery media channel. The server has no handlers for
`preview:publish`, `preview:start`, `preview:signal`, `preview:playing`
or `preview:end`. Such events receive no acknowledgement, trigger no
host notification and allocate no peer, TURN capability or listener entry. The
`room:playback-mode` label is independent and remains wire compatible.

## Artist live room activity — 2026-10-17

`artist:rooms` is a connected-only acknowledgement request with exactly
`{runtime, token}`. It verifies the existing Dotify session through the API and
checks registered runtime ownership. Canonical registered releases determine
which rooms contribute; arbitrary host artist names cannot claim ownership.

A successful snapshot returns `{ok:true, roomCount, connectedCount, rooms,
updatedAt}`. Counts include private rooms with that artist's music. `rooms`
contains only currently opted-in public invitations (Nearby or Worldwide),
regardless of the requesting artist's location. Private codes, host names,
location and per-room details are never included. Public cards carry sanitized
track/playback data, connected listener counts and `visibility`; artwork is
validated and protected audio/manifest references are excluded. Up to 100 public
cards are returned; aggregate totals may exceed that list.

The artist panel requests a bounded snapshot every five seconds while visible
and connected; account changes, disconnect and unmount clear data and invalidate
in-flight reads. Missing/rejected authentication shows an unavailable/connect
state, never a fabricated zero. Errors are `{ok:false, code}` with
`SESSION_INVALID` or `UNAVAILABLE`. Server limits bound polls, in-flight work,
network budgets and caches; tokens are never logged. A short verified-identity
cache does not exceed the token expiry and bounds revocation observation.
This is current session presence, not historical listens or proof of audibility.
