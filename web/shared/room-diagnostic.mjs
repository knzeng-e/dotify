// Both ends apply the same projection. On the server only the authenticated
// membership supplies the role. Never serialize the browser error or ICE text.
const host = new Set(['host:connection-timeout', 'host:ice-candidate-error', 'host:create-offer-failed']);
const listener = new Set([
  'listener:connection-timeout',
  'listener:offer-timeout',
  'listener:ice-candidate-error',
  'listener:connection-failed',
  'listener:prepare-answer-failed',
  'listener:resolve-ice-failed',
  'listener:create-peer-failed',
  'listener:set-remote-description-failed',
  'listener:flush-remote-candidates-failed',
  'listener:create-answer-failed',
  'listener:set-local-description-failed',
  'listener:send-answer-failed'
]);

const states = {
  connectionState: new Set(['new', 'connecting', 'connected', 'disconnected', 'failed', 'closed']),
  iceConnectionState: new Set(['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed']),
  iceGatheringState: new Set(['new', 'gathering', 'complete']),
  signalingState: new Set(['stable', 'have-local-offer', 'have-remote-offer', 'have-local-pranswer', 'have-remote-pranswer', 'closed'])
};

// Assigned STUN reasons and WebRTC's no reachable server code (701).
// https://www.iana.org/assignments/stun-parameters/stun-parameters.xhtml
// https://www.w3.org/TR/webrtc/#dom-rtcpeerconnectioniceerrorevent-errorcode
const iceErrors = new Set([300, 400, 401, 403, 405, 420, 437, 438, 440, 441, 442, 443, 446, 447, 486, 487, 500, 508, 701]);

export function safeRoomDiagnostic(role, fields) {
  const phases = role === 'host' ? host : role === 'listener' ? listener : null;
  if (!phases || !fields || typeof fields !== 'object' || Array.isArray(fields)) return {};
  const { phase } = fields;
  if (!Object.hasOwn(fields, 'phase') || !phases.has(phase)) return {};
  const summary = { phase };
  if (phase.endsWith(':ice-candidate-error') && Object.hasOwn(fields, 'errorCode')) {
    const { errorCode } = fields;
    if (iceErrors.has(errorCode)) summary.errorCode = errorCode;
  }
  for (const name of ['peerConnectionAvailable', 'turnRelayAvailable', 'embedded']) {
    if (!Object.hasOwn(fields, name)) continue;
    const value = fields[name];
    if (typeof value === 'boolean') summary[name] = value;
  }
  for (const [name, allowed] of Object.entries(states)) {
    if (!Object.hasOwn(fields, name)) continue;
    const value = fields[name];
    if (allowed.has(value)) summary[name] = value;
  }
  return summary;
}
