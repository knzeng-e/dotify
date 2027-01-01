# Manual smoke test - real room audio across two devices

The automated room-join coverage (`web/e2e/room-join.spec.ts`) runs real Socket.IO
signaling and real WebRTC negotiation, but it streams a synthetic near-silent audio
track so it stays deterministic in CI. It deliberately does **not** verify that real
music is audible end to end.

This manual checklist covers that last mile: a host on one device and a listener on
another actually hearing the same track in sync, with no wallet friction for the guest.

## Prerequisites

- Two devices (or two machines) on networks that can reach the signaling server.
- A running signaling server and web app:

  ```bash
  cd web
  npm install
  npm run dev:listen    # starts the signaling server + Vite dev server
  ```

- For hostile networks (symmetric NAT, carrier NAT, VPN), configure a TURN
  relay before testing. Preferred production path: set API `TURN_URLS` plus
  `TURN_REST_SECRET` and confirm `GET /api/turn/grant` returns `iceServers`.
  `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` are only
  browser-visible DevNet/static fallbacks. STUN alone is not enough.

## Steps

1. **Host** - open the app, pick a playable track, and open a room ("Start a room" ->
   "Open the room"). Confirm the room header shows a room code and a copy link.
2. **Host** - press play. Confirm audio plays locally and the room shows you as host.
3. **Listener** - open the copied `#/rooms/<id>` link on the second device. Confirm:
   - no wallet connection, signature, or payment is requested;
   - the listener enters the room and shows the host as "In sync";
   - audio is audible and tracks the host's playback position.
4. **Sync** - on the host, pause/seek/resume. Confirm the listener follows within a
   second or two.
5. **Protected track, authorized host** - host a track the host has access to. Confirm
   the host hears full audio and the listener hears the full stream without any key
   prompt.
6. **Protected track, unauthorized host** - host a protected track the host lacks access
   to. Confirm the host sees the discreet unlock CTA, no protected audio streams, and
   the listener is never asked for a wallet or key. Then switch the host to a playable
   track and confirm the room resumes normally.
7. **Host leaves** - close the host tab/app. Confirm the listener sees a clear "host left"
   / "room closed" state rather than a frozen player.

## What to record

- Devices, browsers, and network types used.
- Time-to-audio for the listener after opening the link.
- Any case where audio did not start (note whether a "Start audio" tap was required -
   browsers can block autoplay until the listener interacts).
- Any sync drift beyond a couple of seconds.
- In an isolated test, note the time window, transport and failed step.
  Keep invitation links, codes and raw network traces private. In candidate
  [signaling logs](../reference/socket-events.md#bounded-room-diagnostics),
  look for the `webrtc:diagnostic` phase and role. A missing event can mean
  the connection failed before a report could be sent. Concurrent attempts
  cannot be matched reliably to a specific Room from these logs.
- For executable `[0, 1, 11]` or later, verify that a Product Mobile runtime with no
  `RTCPeerConnection` shows **Continue in browser**, opens the same
  `#/rooms/<id>` URL externally, and does not keep sending retry offers.
- Do not expect a coturn allocation when the diagnostic phase is
  `listener:create-peer-failed` and `peerConnectionAvailable=false`. TURN is
  reached only after a peer exists and ICE gathering begins.

## Notes

- Room access is host-based: only the host satisfies the track access policy. Guests
  receive only the ephemeral WebRTC stream - never the encrypted source or a content key.
- This is product-policy verification, not a DRM guarantee: a listener can of course hear
  (and record) what is streamed to them, and Dotify does not claim otherwise.
