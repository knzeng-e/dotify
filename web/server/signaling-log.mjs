import { safeRoomDiagnostic } from '../shared/room-diagnostic.mjs';

function oneOf(...values) {
  return value => values.includes(value);
}

const boolean = value => typeof value === 'boolean';
// Bound logged counters independently of the configurable room limits.
const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 65_535;
const transport = oneOf('polling', 'websocket', 'webtransport');
const sourceRole = oneOf('host', 'listener');
const peerEvent = oneOf('webrtc:offer', 'webrtc:answer', 'peer:connected');
const dropReason = oneOf('missing-target', 'invalid-source', 'unexpected-source-role', 'target-not-in-room', 'invalid-target', 'unexpected-target-role');
const disconnectReason = oneOf(
  'transport error',
  'transport close',
  'forced close',
  'ping timeout',
  'parse error',
  'server shutting down',
  'forced server close',
  'client namespace disconnect',
  'server namespace disconnect'
);

// Each event has its own fields. In particular a release lookup failure is
// arbitrary exception text, even though its field is also called "reason".
const policies = new Map([
  ['server:listening', { allowMissingOrigin: boolean }],
  ['origin:rejected', {}],
  ['socket:invalid-handler', {}],
  ['network:client-identity', { source: oneOf('fly-client-ip', 'x-forwarded-for'), clientMatchesPeer: boolean }],
  ['room:create-throttled', {}],
  ['room:create-capacity', { rooms: count }],
  ['room:created', { transport }],
  ['room:resumed', { listenerCount: count, transport }],
  ['room:joined', { listenerCount: count }],
  ['room:left', { listenerCount: count }],
  ['room:closed', { listenerCount: count, reason: oneOf('Host left the room') }],
  ['room:expired', { listenerCount: count, reason: oneOf('Room expired') }],
  ['room:host-timeout', { listenerCount: count, reason: oneOf('Host connection lost') }],
  ['room:host-disconnected', { listenerCount: count, transport, reason: disconnectReason }],
  ['room:playback-mode', { playbackMode: oneOf('preview', 'full') }],
  ['room:track-attribution-recovered', {}],
  ['room:track-attribution-unavailable', {}],
  ['listener:ready', { listenerCount: count }],
  ['peer:route', { peerEvent, sourceRole }],
  ['peer:route-dropped', { peerEvent, sourceRole, reason: dropReason }],
  ['webrtc:diagnostic', { sourceRole }]
]);

export function projectSignalingEvent(event, fields = {}) {
  const policy = policies.get(event);
  if (!policy || !fields || typeof fields !== 'object' || Array.isArray(fields)) return null;
  const entry = { event };
  for (const [key, valid] of Object.entries(policy)) {
    if (!Object.hasOwn(fields, key)) continue;
    const value = fields[key];
    if (valid(value)) entry[key] = value;
  }
  if (event === 'webrtc:diagnostic') {
    if (!Object.hasOwn(entry, 'sourceRole') || !Object.hasOwn(fields, 'diagnostic')) return null;
    const summary = safeRoomDiagnostic(entry.sourceRole, fields.diagnostic);
    return Object.hasOwn(summary, 'phase') ? { ...summary, ...entry } : null;
  }
  return entry;
}
