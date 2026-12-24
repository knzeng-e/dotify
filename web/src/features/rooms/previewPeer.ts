import { PREVIEW_CANDIDATES, PREVIEW_MS, PREVIEW_SETUP_MS } from '../../../shared/room-preview.mjs';
import type { PreviewSignal, RoomRealtimePort } from './roomRealtimePort';
import { directRoomIceServers } from './roomIce';

type PreviewPeer = {
  port: RoomRealtimePort;
  id: string;
  onEnd: (reason: 'ended' | 'unavailable') => void;
} & ({ source: MediaStreamTrack; receive?: never } | { source?: never; receive: (track: MediaStreamTrack) => void });

/** One direction, one song, no reuse or renegotiation. This peer has its own
 * deadline and teardown, completely outside the normal room roster. */
export function openPreviewPeer({ port, id, source, receive, onEnd }: PreviewPeer) {
  const peer = new RTCPeerConnection({ iceServers: directRoomIceServers() });
  let closed = false;
  let connected = false;
  let timer = setTimeout(() => finish('unavailable'), PREVIEW_SETUP_MS);
  const pending: RTCIceCandidateInit[] = [];

  function finish(reason: 'ended' | 'unavailable' = 'ended', notify = true) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    port.off('preview:signal', signal);
    port.off('preview:end', ended);
    port.off('disconnect', lost);
    source?.removeEventListener('ended', lost);
    source?.removeEventListener('mute', lost);
    // Closing this connection must never stop or disable the shared capture.
    peer.close();
    pending.length = 0;
    if (notify && port.connected) port.emit('preview:end', { id });
    onEnd(reason);
  }
  function lost() {
    finish('unavailable');
  }
  function ended(message: { id: string }) {
    if (message.id === id) finish(connected ? 'ended' : 'unavailable', false);
  }
  function checkState() {
    if (closed) return;
    if (['failed', 'disconnected', 'closed'].includes(peer.connectionState) || ['failed', 'disconnected'].includes(peer.iceConnectionState)) return lost();
    if (connected || !(peer.connectionState === 'connected' || ['connected', 'completed'].includes(peer.iceConnectionState))) return;
    connected = true;
    clearTimeout(timer);
    timer = setTimeout(() => finish(), PREVIEW_MS);
    if (source && port.connected) port.emit('preview:playing', { id });
  }
  async function sendDescription() {
    const description = source ? await peer.createOffer() : await peer.createAnswer();
    if (closed) return;
    await peer.setLocalDescription(description);
    if (!closed && port.connected) port.emit('preview:signal', { id, description: { type: description.type, sdp: description.sdp } });
  }
  async function accept(message: PreviewSignal) {
    if ('candidate' in message) {
      if (peer.remoteDescription) await peer.addIceCandidate(message.candidate);
      else if (pending.length < PREVIEW_CANDIDATES) pending.push(message.candidate);
      return;
    }
    if (message.description.type !== (source ? 'answer' : 'offer')) return lost();
    await peer.setRemoteDescription(message.description);
    if (closed) return;
    for (const candidate of pending.splice(0)) await peer.addIceCandidate(candidate);
    if (!source && !closed) await sendDescription();
  }
  function signal(message: PreviewSignal) {
    if (!closed && message.id === id) void accept(message).catch(lost);
  }
  peer.onicecandidate = event => {
    if (!closed && port.connected && event.candidate) port.emit('preview:signal', { id, candidate: event.candidate.toJSON() });
  };
  peer.onconnectionstatechange = checkState;
  peer.oniceconnectionstatechange = checkState;
  peer.ontrack = event => {
    if (closed) return;
    if (!receive || event.track.kind !== 'audio') return lost();
    receive(event.track);
  };
  port.on('preview:signal', signal);
  port.on('preview:end', ended);
  port.on('disconnect', lost);
  if (source) {
    source.addEventListener('ended', lost);
    source.addEventListener('mute', lost);
    try {
      peer.addTransceiver(source, { direction: 'sendonly', streams: [new MediaStream([source])] });
      void sendDescription().catch(lost);
    } catch {
      finish('unavailable');
    }
  }
  return () => finish();
}
