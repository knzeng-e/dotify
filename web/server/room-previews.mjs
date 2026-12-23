import { randomUUID } from 'node:crypto';
import { exactKeys } from '../shared/nearby-v2.mjs';
import { PREVIEW_CANDIDATES, PREVIEW_MS, PREVIEW_PEERS, PREVIEW_SETUP_MS } from '../shared/room-preview.mjs';
import { boundedCandidate, boundedDescription } from './signaling-boundaries.mjs';

const unavailable = { ok: false, code: 'UNAVAILABLE' };

// This broker never joins a Socket.IO room. It relays a single audio offer,
// its answer and bounded ICE only between the pair chosen at admission.
// No roster, TURN grant, chat, key, archive or source is part of this path.
export function createRoomPreviews({ rooms, nearby, getSocket, maxListeners, now = Date.now }) {
  const pairs = new Map();
  const byRoom = new Map();
  const byListener = new Map();

  function end(pair) {
    if (!pair || !pairs.delete(pair.id)) return;
    byListener.delete(pair.listener);
    const group = byRoom.get(pair.roomId);
    group.delete(pair);
    if (!group.size) byRoom.delete(pair.roomId);
    for (const client of [pair.host, pair.listener]) {
      if (client.connected) client.emit('preview:end', { id: pair.id });
    }
  }

  function current(pair) {
    if (!pair) return false;
    const { host, listener, roomId, previewId, deadline } = pair;
    if (
      now() >= deadline ||
      !host.connected ||
      !listener.connected ||
      listener.data.roomId ||
      rooms.get(roomId)?.hostId !== host.id ||
      !nearby.canPreview(listener, roomId, previewId)
    ) {
      end(pair);
      return false;
    }
    return true;
  }

  function checkRoom(roomId) {
    const group = byRoom.get(roomId);
    if (!group) return;
    // A real listener always takes precedence over a preview.
    const slots = maxListeners - (rooms.get(roomId)?.listeners.size ?? maxListeners);
    for (const pair of group) if (current(pair) && group.size > slots) end(pair);
  }

  function register(socket) {
    socket.on('preview:start', (payload, reply) => {
      if (typeof reply !== 'function') return;
      if (
        socket.data.roomId ||
        byListener.has(socket) ||
        !nearby.allowPreviewRequest(socket) ||
        !exactKeys(payload, ['roomId', 'previewId']) ||
        typeof payload.roomId !== 'string' ||
        typeof payload.previewId !== 'string' ||
        !nearby.canPreview(socket, payload.roomId, payload.previewId)
      )
        return reply(unavailable);
      const { roomId, previewId } = payload;
      const room = rooms.get(roomId);
      const host = getSocket(room.hostId);
      if (!host?.connected || host === socket) return reply(unavailable);
      const group = byRoom.get(roomId) ?? new Set();
      if (group.size >= Math.min(PREVIEW_PEERS, maxListeners - room.listeners.size)) return reply({ ok: false, code: 'BUSY' });
      const id = randomUUID();
      const pair = { id, roomId, previewId, host, listener: socket, deadline: now() + PREVIEW_SETUP_MS, stage: 'offer', candidates: [0, 0] };
      pairs.set(id, pair);
      group.add(pair);
      byRoom.set(roomId, group);
      byListener.set(socket, pair);
      reply({ ok: true, id });
      host.emit('preview:request', { id, previewId });
    });

    function own(payload) {
      const pair = pairs.get(payload?.id);
      return pair && (pair.listener === socket || pair.host === socket) ? pair : null;
    }
    socket.on('preview:signal', payload => {
      const pair = own(payload);
      if (!current(pair)) return;
      const hosting = socket === pair.host;
      const other = hosting ? pair.listener : pair.host;
      const id = pair.id;
      if (exactKeys(payload, ['id', 'candidate'])) {
        const candidate = boundedCandidate(payload.candidate);
        if (candidate && ++pair.candidates[hosting ? 0 : 1] <= PREVIEW_CANDIDATES) other.emit('preview:signal', { id, candidate });
        return;
      }
      const type = hosting ? 'offer' : 'answer';
      if (pair.stage !== type || !exactKeys(payload, ['id', 'description'])) return;
      const description = boundedDescription(payload.description, type);
      if (!description || !audioOnly(description.sdp, hosting)) return end(pair);
      pair.stage = hosting ? 'answer' : 'connecting';
      other.emit('preview:signal', { id, description });
    });
    socket.on('preview:playing', payload => {
      const pair = own(payload);
      if (!current(pair) || pair.host !== socket || pair.stage !== 'connecting') return;
      pair.stage = 'playing';
      pair.deadline = now() + PREVIEW_MS;
    });
    socket.on('preview:end', payload => end(own(payload)));
    socket.on('nearby:unwatch', () => current(byListener.get(socket)));
  }

  return {
    register,
    checkRoom,
    detach(socket) {
      end(byListener.get(socket));
      const id = socket.data.roomId;
      if (rooms.get(id)?.hostId === socket.id) nearby.revokePreview(id);
    },
    prune() {
      for (const pair of pairs.values()) current(pair);
    },
    close() {
      for (const pair of pairs.values()) end(pair);
    }
  };
}

function audioOnly(sdp, hosting) {
  const lines = sdp.split(/\r?\n/);
  const media = lines.filter(line => line.startsWith('m='));
  const directions = lines.filter(line => /^a=(sendonly|recvonly|sendrecv|inactive)$/.test(line));
  return media.length === 1 && media[0].startsWith('m=audio ') && directions.length === 1 && directions[0] === (hosting ? 'a=sendonly' : 'a=recvonly');
}
