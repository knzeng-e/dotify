import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { withoutRoomInvitation } from '../app/routing';
import { ensureProductHostRoomPermissions, openProductHostExternalUrl } from '../features/productHost/productHost';
import { RoomRequestNotSent, type RoomIncomingEvents } from '../features/rooms/roomRealtimePort';
import { publishPlayerState } from '../features/rooms/signalClient';
import { diagnoseSignalFailure } from '../features/rooms/signalDiagnostics';
import { usePlayerCopy } from '../i18n/player';
import { getTurnIceServers } from '../services/turn';
import type { JoinRoomResponse } from '../shared/types';
import { useSession, type UseSessionDeps } from './useSession';

const port = vi.hoisted(() => {
  // Exercise the membership capability and TURN steps even without a local API.
  vi.stubEnv('VITE_DOTIFY_API_URL', 'https://api.invalid');
  vi.stubEnv('VITE_E2E_ROOM_JOIN', 'false');
  return { id: 'guest-id', connected: true, on: vi.fn(), off: vi.fn(), emit: vi.fn(), request: vi.fn(), disconnect: vi.fn() };
});
vi.mock('../features/rooms/signalClient', () => ({ createRoomRealtime: () => port, publishPlayerState: vi.fn(), describeSignalConnectError: () => 'offline' }));
vi.mock('../features/rooms/signalDiagnostics', () => ({ diagnoseSignalFailure: vi.fn() }));
vi.mock('../features/productHost/productHost', () => ({
  requiresExplicitProductRoomEntry: () => false,
  ensureProductHostRoomPermissions: vi.fn(),
  openProductHostExternalUrl: vi.fn(),
  isProductHostWebRtcUnavailable: () => false
}));
vi.mock('../services/turn', () => ({ getTurnIceServers: vi.fn(), hasTurnIceServer: () => false }));

let root: Root;
let session: ReturnType<typeof useSession>;
const permission = vi.mocked(ensureProductHostRoomPermissions);
const local = {
  paused: false,
  readyState: 0,
  pause: vi.fn(),
  getAttribute: () => 'blob:host',
  captureStream: () => ({ getAudioTracks: () => [{ kind: 'audio', readyState: 'live' }] })
};
const offer = { type: 'offer', sdp: 'm=audio 9 UDP/TLS/RTP/SAVPF 111' } satisfies RTCSessionDescriptionInit;
const answer = { ...offer, type: 'answer' } satisfies RTCSessionDescriptionInit;
const createOffer = vi.fn();
const setRemoteDescription = vi.fn();
class TestPeer extends EventTarget {
  close = vi.fn();
  connectionState = 'new';
  addTrack = vi.fn();
  addIceCandidate = vi.fn();
  createOffer = createOffer;
  setRemoteDescription = setRemoteDescription;
  localDescription: RTCSessionDescriptionInit & { toJSON: () => RTCSessionDescriptionInit } = { ...answer, toJSON: () => answer };
  createAnswer = vi.fn().mockResolvedValue(answer);
  setLocalDescription = vi.fn(async (description: RTCSessionDescriptionInit) => {
    this.localDescription = { ...description, toJSON: () => description };
  });
}
const hosted = { ok: true, roomId: 'OLD234', hostName: 'Guest', hostResumeToken: 'first-room' };
const resumed = { ...hosted, listeners: [], listenerCount: 0 };
const nextTrack = { title: 'After Rain', artist: 'River', hash: `0x${'02'.repeat(32)}`, bulletinRef: '', duration: 35, updatedAt: 1 } as const;
const lineup = [{ title: nextTrack.title, artist: nextTrack.artist, hash: nextTrack.hash, trackId: 'second' }];
const listener = { listenerId: 'visitor', displayName: 'River', listenerCount: 1 };
const admitted = {
  ok: true,
  roomId: 'NEW234',
  hostId: 'host-id',
  hostName: 'Host',
  track: null,
  playerState: null,
  listenerCount: 1
} satisfies JoinRoomResponse;
const deps = {
  signalUrl: 'https://signal.invalid',
  publicAppUrl: 'https://dotify.invalid',
  onListenerAdmission: vi.fn(),
  audioSource: null,
  trackInfo: null,
  setTrackInfo: vi.fn(),
  setPlayerState: vi.fn(),
  localAudioRef: { current: local as unknown as HTMLAudioElement },
  objectUrlsRef: { current: new Set<string>() },
  resolvedAudioSourcesRef: { current: new Map<string, string>() },
  navigateToView: vi.fn(),
  clearRoomLink: vi.fn(() => {
    window.location.href = withoutRoomInvitation(window.location.href);
  }),
  setAudioSource: vi.fn()
} satisfies UseSessionDeps;

function Probe({ audioSource = null }: { audioSource?: string | null }) {
  const current = useSession({ ...deps, audioSource });
  useLayoutEffect(() => {
    session = current;
  });
  return null;
}

function receive<K extends keyof RoomIncomingEvents>(event: K, ...args: RoomIncomingEvents[K]) {
  const handler = port.on.mock.calls.find(([key]) => key === event)![1];
  act(() => handler(...args));
}

async function hostRoom() {
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }));
  act(() => port.request.mock.lastCall![3](null, hosted));
  await act(async () => session.prepareLocalStream('blob:host', null));
}

async function selectHostTrack(audioSource: string) {
  vi.spyOn(local, 'getAttribute').mockReturnValue(audioSource);
  await act(async () => root.render(<Probe audioSource={audioSource} />));
}

function reconnectHost() {
  port.connected = false;
  receive('disconnect', 'transport close');
  port.connected = true;
  port.id = 'new-host';
  receive('connect');
  const resume = port.request.mock.lastCall!;
  expect(resume[0]).toBe('room:resume');
  port.emit.mockClear();
  vi.mocked(publishPlayerState).mockClear();
  return resume[3];
}

async function pair(event: 'listener:joined' | 'listener:ready' = 'listener:joined') {
  await act(async () => receive(event, listener));
  return session.hostPeersRef.current.get(listener.listenerId)!;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((finish, fail) => {
    resolve = finish;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(async () => {
  vi.stubEnv('VITE_E2E_READINESS_PANEL', 'false');
  vi.stubEnv('VITE_DOTIFY_DEBUG_PANEL', 'false');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', ownerDocument);
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      document: ownerDocument,
      HTMLIFrameElement: class {},
      RTCPeerConnection: TestPeer,
      location: new URL('https://dotify.invalid/?app=test#/rooms/OLD234'),
      setTimeout,
      clearTimeout
    })
  );
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  root = createRoot(container as unknown as HTMLElement);
  permission.mockResolvedValue({ ok: true });
  port.request.mockImplementation((event, _input, _options, reply) => {
    if (event === 'room:turn-capability') reply(null, { ok: true, capability: 'current-visit' });
  });
  vi.mocked(getTurnIceServers).mockResolvedValue([]);
  createOffer.mockResolvedValue(offer);
  setRemoteDescription.mockResolvedValue(undefined);
  await act(async () => root.render(<Probe />));
  act(() => {
    session.setJoinCode('OLD234');
    session.setDisplayName('Guest');
  });
});

afterEach(() => {
  act(() => {
    session.destroySession();
    root.unmount();
  });
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  port.connected = true;
  port.id = 'guest-id';
  local.readyState = 0;
  deps.resolvedAudioSourcesRef.current.clear();
  deps.objectUrlsRef.current.clear();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

it('keeps transport local until admission and accepts only the new invitation after refusal', async () => {
  await act(async () => session.joinRoom('OLD234'));
  expect(port.request).toHaveBeenCalledExactlyOnceWith(
    'room:join',
    expect.objectContaining({ roomId: 'OLD234', displayName: 'Guest' }),
    expect.anything(),
    expect.any(Function)
  );
  expect(session).toMatchObject({ mode: 'host', sessionAction: 'joining', roomId: '' });
  expect(deps.navigateToView).toHaveBeenCalledWith('player', { replace: true });
  const reply = port.request.mock.calls[0][3];
  act(() => reply(null, { ok: false, error: 'Room is full.' }));
  expect(session).toMatchObject({ mode: 'host', sessionAction: 'idle', roomId: '', joinCode: '', displayName: 'Guest', error: 'Room is full.' });
  expect(session.modeRef.current).toBe('host');
  expect(window.location.href).toBe('https://dotify.invalid/?app=test');
  expect(deps.onListenerAdmission).not.toHaveBeenCalled();
  expect(local.pause).not.toHaveBeenCalled();
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[1][3](null, admitted));
  expect(deps.onListenerAdmission).toHaveBeenCalledOnce();
  expect(local.pause).toHaveBeenCalledOnce();
  expect(session).toMatchObject({ mode: 'listener', roomId: 'NEW234', joinCode: 'NEW234', error: null });
  act(() => reply(null, { ok: false, error: 'Obsolete response' }));
  expect(session).toMatchObject({ mode: 'listener', roomId: 'NEW234', error: null });
});

it.each([
  {
    denied: 'WebRtc',
    english: 'To hear this room, allow WebRTC in Polkadot. You can still listen on your own.',
    french: 'Pour écouter cette salle, autorise WebRTC dans Polkadot. Tu peux toujours écouter en solo.'
  },
  {
    denied: 'Remote',
    english: 'To join this room, allow remote access in Polkadot. You can still listen on your own.',
    french: 'Pour rejoindre cette salle, autorise l’accès à distance dans Polkadot. Tu peux toujours écouter en solo.'
  }
] as const)('explains a $denied refusal in either language without sending a name or exposing service details', async ({ denied, english, french }) => {
  permission.mockResolvedValueOnce({ ok: false, denied, reason: 'Remote permission for private-service.invalid' });
  await act(async () => session.joinRoom('OLD234'));
  expect(session).toMatchObject({ mode: 'host', sessionAction: 'idle', roomId: '', joinCode: '', error: english });
  expect(usePlayerCopy.forLanguage('fr').known(session.error!)).toBe(french);
  expect(port.request).not.toHaveBeenCalled();
  expect(window.location.href).toBe('https://dotify.invalid/?app=test');
  await act(async () => session.joinRoom('NEW234'));
  expect(session.error).toBeNull();
  expect(permission).toHaveBeenCalledTimes(2);
  expect(port.request).toHaveBeenCalledExactlyOnceWith('room:join', expect.objectContaining({ roomId: 'NEW234' }), expect.anything(), expect.any(Function));
});

it.each(['create', 'join'] as const)('keeps the explicit %s retry after a refused dispatch, without a buffered leave or an automatic replay', async action => {
  const create = action === 'create';
  const open = () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' });
  port.request.mockImplementationOnce((_event, _input, _options, reply) => reply(new RoomRequestNotSent(), undefined));
  await act(async () => (create ? open() : session.joinRoom('OLD234')));
  const stopped = {
    roomId: '',
    sessionAction: 'idle',
    sessionStatus: create ? 'Error' : 'Join failed',
    error: 'The connection dropped before your request was sent.'
  };
  expect(session).toMatchObject(stopped);
  expect(port.emit).not.toHaveBeenCalledWith('room:leave');
  expect(local.pause).not.toHaveBeenCalled();
  receive('disconnect', 'ping timeout');
  port.id = 'fresh';
  receive('connect');
  expect(session).toMatchObject(stopped);
  expect(port.request).toHaveBeenCalledTimes(1);
  expect(port.emit).not.toHaveBeenCalledWith('room:leave');
  await act(async () => (create ? open() : session.joinRoom('NEW234')));
  expect(permission).toHaveBeenCalledTimes(2);
  expect(session.error).toBeNull();
  act(() => port.request.mock.lastCall![3](null, create ? hosted : admitted));
  expect(session.roomId).toBe(create ? hosted.roomId : admitted.roomId);
});

it.each(['create', 'join'] as const)('leaving during the %s permission prompt keeps discovery and solo presence intact', async action => {
  const reply = deferred<{ ok: true }>();
  permission.mockReturnValueOnce(reply.promise);
  act(() => {
    session.connectSocket();
  });
  await act(async () => (action === 'create' ? session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }) : session.joinRoom('OLD234')));
  act(() => session.leaveSession());
  await act(async () => reply.resolve({ ok: true }));
  expect(port.request).not.toHaveBeenCalled();
  expect(port.emit).not.toHaveBeenCalledWith('room:leave');
  expect(local.pause).not.toHaveBeenCalled();
  expect(session).toMatchObject({ roomId: '', sessionAction: 'idle', error: null });
});

it.each(['create', 'join'] as const)('leaving once after sending %s releases only the original connection', async action => {
  const create = action === 'create';
  const open = () => (create ? session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }) : session.joinRoom('NEW234'));
  await act(async () => open());
  const abandoned = port.request.mock.lastCall![3];
  act(() => session.leaveSession());
  act(() => abandoned(null, create ? hosted : admitted));
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:leave')).toHaveLength(1);
  await act(async () => open());
  receive('disconnect', 'ping timeout');
  receive('connect');
  act(() => session.leaveSession());
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:leave')).toHaveLength(1);
  expect(session).toMatchObject({ roomId: '', sessionAction: 'idle', error: null });
  expect(local.pause).not.toHaveBeenCalled();
});

it('cancels a dispatched guest before a new permission prompt, and ignores the earlier reply', async () => {
  await act(async () => session.joinRoom('OLD234'));
  const early = port.request.mock.lastCall![3];
  permission.mockResolvedValueOnce({ ok: false, denied: 'Remote', reason: 'unavailable' });
  await act(async () => session.joinRoom('NEW234'));
  act(() => early(null, admitted));
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:leave')).toHaveLength(1);
  expect(session).toMatchObject({ roomId: '', sessionStatus: 'Join failed' });
  expect(port.request).toHaveBeenCalledTimes(1);
  expect(local.pause).not.toHaveBeenCalled();
});

it('does not send a cancellation to a replacement connection after discovery reconnects', async () => {
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }));
  const reply = port.request.mock.lastCall![3];
  receive('disconnect', 'ping timeout');
  receive('connect');
  act(() => session.cancelRoomCreation());
  act(() => reply(null, hosted));
  expect(session).toMatchObject({ roomId: '', sessionAction: 'idle', error: null });
  expect(port.emit).not.toHaveBeenCalledWith('room:leave');
});

it('retains an uncertain creation after reconnect without accepting late success', async () => {
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }));
  const reply = port.request.mock.lastCall![3];
  act(() => reply(new Error('timeout')));
  expect(port.emit).toHaveBeenCalledExactlyOnceWith('room:leave');
  receive('connect');
  act(() => reply(null, hosted));
  expect(session).toMatchObject({ roomId: '', sessionAction: 'idle', sessionStatus: 'Error', error: 'We couldn’t confirm that your room opened.' });
  expect(port.request).toHaveBeenCalledTimes(1);
  expect(local.pause).not.toHaveBeenCalled();
  act(() => session.dismissRoomFailure());
  expect(session.error).toBeNull();
});

it.each([
  ['Remote', 'remote access'],
  ['WebRtc', 'WebRTC']
] as const)('shows a private host recovery on a declined %s prompt', async (denied, permissionName) => {
  permission.mockResolvedValueOnce({ ok: false, denied, reason: 'private-service.invalid' });
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }));
  expect(session).toMatchObject({
    roomId: '',
    sessionAction: 'idle',
    sessionStatus: 'Error',
    error: 'To open this room, allow ' + permissionName + ' in Polkadot.'
  });
  expect(port.request).not.toHaveBeenCalled();
  expect(port.emit).not.toHaveBeenCalledWith('room:leave');
});
it.each(['create', 'join'] as const)('ignores a late %s result from a former connection even with the same socket ID', async action => {
  const create = action === 'create';
  await act(async () => (create ? session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }) : session.joinRoom('NEW234')));
  const reply = port.request.mock.lastCall![3];
  receive('disconnect', 'ping timeout');
  receive('connect');
  act(() => reply(null, create ? hosted : admitted));
  expect(session).toMatchObject({
    roomId: '',
    sessionAction: 'idle',
    error: create ? 'We couldn’t confirm that your room opened.' : 'We couldn’t confirm you joined.'
  });
  expect(port.emit).not.toHaveBeenCalledWith('room:leave');
  expect(port.request).toHaveBeenCalledTimes(1);
  expect(local.pause).not.toHaveBeenCalled();
  expect(deps.onListenerAdmission).not.toHaveBeenCalled();
});

it('keeps a failed invitation and its recovery action across public socket errors, diagnosis and reconnect', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(diagnoseSignalFailure).mockResolvedValue('Service details');
  await act(async () => session.joinRoom('OLD234'));
  act(() => port.request.mock.calls[0][3](null, { ok: false, error: 'Room is full.' }));
  const connectError = port.on.mock.calls.find(([event]) => event === 'connect_error')![1];
  const reconnect = port.on.mock.calls.find(([event]) => event === 'connect')![1];
  port.connected = false;
  await act(async () => connectError(new Error('offline')));
  expect(session).toMatchObject({ sessionStatus: 'Join failed', socketStatus: 'error', error: 'Room is full.' });
  port.connected = true;
  act(() => reconnect());
  expect(session).toMatchObject({ sessionStatus: 'Join failed', socketStatus: 'online', error: 'Room is full.' });
  expect(port.request).toHaveBeenCalledTimes(1);
  act(() => {
    session.beginRoomCreation();
  });
  expect(session.error).toBeNull();
});

it.each(['WebRtc', 'Remote'] as const)('checks a revoked %s grant again before sending another invitation or nickname', async denied => {
  await act(async () => session.joinRoom('OLD234'));
  act(() => port.request.mock.calls[0][3](null, { ok: false, error: 'Room not found. It may have ended or expired.' }));
  permission.mockResolvedValue({ ok: false, denied, reason: 'Revoked' });
  await act(async () => session.joinRoom('NEW234', { displayName: 'Private alias' }));
  expect(port.request).toHaveBeenCalledTimes(1);
  expect(permission).toHaveBeenCalledTimes(2);
  expect(session).toMatchObject({ mode: 'host', sessionStatus: 'Join failed', roomId: '', sessionAction: 'idle' });
});

it('drops public connection details when returning to Music before diagnosis completes', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let finishDiagnosis!: () => void;
  vi.mocked(diagnoseSignalFailure).mockReturnValueOnce(
    new Promise(resolve => {
      finishDiagnosis = () => resolve('Service details');
    })
  );
  await act(async () => session.joinRoom('OLD234'));
  act(() => port.request.mock.calls[0][3](null, { ok: false, error: 'Room is full.' }));
  const connectError = port.on.mock.calls.find(([event]) => event === 'connect_error')![1];
  port.connected = false;
  act(() => connectError(new Error('offline')));
  act(() => session.dismissRoomFailure());
  expect(session).toMatchObject({ sessionStatus: 'Ready', socketStatus: 'error', error: null });
  await act(async () => finishDiagnosis());
  expect(session.error).toBeNull();
});

it('keeps raw permission errors out of guest feedback after a Product failure', async () => {
  permission.mockRejectedValueOnce(new Error('private-service.invalid'));
  await act(async () => session.joinRoom('OLD234'));
  expect(session.error).toBe('Room service unavailable.');
  expect(port.request).not.toHaveBeenCalled();
});

it('does not let a cancelled Product prompt send a name or overwrite a later admission', async () => {
  let deny!: () => void;
  permission.mockReturnValueOnce(
    new Promise(resolve => {
      deny = () => resolve({ ok: false, denied: 'WebRtc', reason: 'Obsolete refusal' });
    })
  );
  await act(async () => session.joinRoom('OLD234'));
  const signal = permission.mock.calls[0][2]?.signal;
  act(() => session.leaveSession());
  expect(signal?.aborted).toBe(true);
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  await act(async () => deny());
  expect(session).toMatchObject({ mode: 'listener', roomId: 'NEW234', error: null });
  expect(port.request).toHaveBeenCalledTimes(1);
});

it('leaves a possible membership on timeout and ignores late success', async () => {
  await act(async () => session.joinRoom('OLD234'));
  const reply = port.request.mock.calls[0][3];
  act(() => reply(new Error('timeout')));
  expect(port.emit).toHaveBeenCalledExactlyOnceWith('room:leave');
  expect(session).toMatchObject({ sessionStatus: 'Join failed', mode: 'host', roomId: '', joinCode: '', error: 'We couldn’t confirm you joined.' });
  act(() => reply(null, { ...admitted, roomId: 'OLD234' }));
  expect(session).toMatchObject({ mode: 'host', roomId: '' });
  expect(local.pause).not.toHaveBeenCalled();
});

it('discards a reconnect acknowledgement after leaving and entering the same room again', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  const reconnect = port.on.mock.calls.find(([event]) => event === 'connect')![1];
  act(() => reconnect());
  const staleRejoin = port.request.mock.calls[1][3];
  act(() => session.leaveSession());
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[2][3](null, admitted));
  act(() => staleRejoin(null, { ok: false, error: 'Obsolete response' }));
  expect(session).toMatchObject({ mode: 'listener', roomId: 'NEW234', error: null });
});

it('keeps reconnect credentials out of the offline buffer and does not rejoin after leaving', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, { ...admitted, listenerResumeToken: 'membership' }));
  receive('connect');
  expect(port.request).toHaveBeenLastCalledWith(
    'room:join',
    { roomId: 'NEW234', displayName: 'Guest', listenerResumeToken: 'membership' },
    expect.objectContaining({ connectedOnly: true }),
    expect.any(Function)
  );
  expect(permission).toHaveBeenCalledTimes(1);
  act(() => session.leaveSession());
  receive('connect');
  expect(port.request).toHaveBeenCalledTimes(2);
});

it('reconnects with the replacement invitation alias, independent of the first socket name, artist roster and draft', async () => {
  await act(async () => session.joinRoom('OLD234'));
  act(() => port.request.mock.calls[0][3](null, { ok: false, error: 'Room is full.' }));
  act(() => session.setDisplayName('Second alias'));
  await act(async () => session.joinRoom('NEW234', { announceArtist: true }));
  act(() => port.request.mock.calls[1][3](null, { ...admitted, artistAnnounced: true, listeners: [{ id: port.id, displayName: 'Artist' }] }));
  act(() => session.setDisplayName('Unsent draft'));
  receive('connect');
  expect(port.request.mock.lastCall![1]).toMatchObject({ displayName: 'Second alias' });
});

it('only resumes with a confirmed nickname and ignores a superseded rename acknowledgement', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  act(() => session.updateDisplayName('First'));
  act(() => session.updateDisplayName('Second'));
  const first = port.request.mock.calls[1];
  const second = port.request.mock.calls[2];
  expect(second.slice(0, 3)).toEqual(['room:rename', { displayName: 'Second' }, expect.objectContaining({ connectedOnly: true })]);
  act(() => second[3](null, { ok: true, displayName: 'Confirmed' }));
  act(() => first[3](null, { ok: true, displayName: 'First' }));
  expect(session.displayName).toBe('Confirmed');
  act(() => session.updateDisplayName('Rejected'));
  act(() => port.request.mock.calls[3][3](null, { ok: false, error: 'Please retry' }));
  receive('connect');
  expect(port.request.mock.lastCall![1]).toMatchObject({ displayName: 'Confirmed' });
});

it('ignores a rename reply from an old membership even when the same room is reopened', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  act(() => session.updateDisplayName('Old rename'));
  const rename = port.request.mock.calls[1][3];
  act(() => session.leaveSession());
  act(() => session.setDisplayName('New visit'));
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[2][3](null, admitted));
  act(() => rename(null, { ok: true, displayName: 'Old rename' }));
  expect(session.displayName).toBe('New visit');
  receive('connect');
  expect(port.request.mock.lastCall![1]).toMatchObject({ displayName: 'New visit' });
});

it('ignores a pending rename after the connection changes', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  act(() => session.updateDisplayName('Old connection'));
  const rename = port.request.mock.calls[1][3];
  port.id = 'new-id';
  receive('connect');
  act(() => port.request.mock.calls[2][3](null, admitted));
  act(() => rename(null, { ok: false, error: 'Old rename failure' }));
  expect(session.error).toBeNull();
});

it('ignores a delayed closure between leaving a room and admission to another', async () => {
  await act(async () => session.joinRoom('OLD234'));
  act(() => port.request.mock.calls[0][3](null, { ...admitted, roomId: 'OLD234' }));
  act(() => session.leaveSession());
  await act(async () => session.joinRoom('NEW234'));
  receive('room:closed', { reason: 'Host left the room' });
  act(() => port.request.mock.calls[1][3](null, admitted));
  expect(session).toMatchObject({ mode: 'listener', roomId: 'NEW234', error: null });
  receive('room:closed', { reason: 'Host left the room' });
  expect(session).toMatchObject({ mode: 'host', roomId: '', error: 'Host left the room' });
});

it.each(['resolved', 'rejected'])('discards a previous room’s %s ICE lookup without replacing the new peer or timer', async outcome => {
  await act(async () => session.joinRoom('OLD234'));
  act(() => port.request.mock.calls[0][3](null, { ...admitted, roomId: 'OLD234', hostId: 'first-host' }));
  const lookup = deferred<RTCIceServer[]>();
  vi.mocked(getTurnIceServers).mockReturnValueOnce(lookup.promise);
  let unfinished!: Promise<void>;
  await act(async () => {
    unfinished = session.acceptOffer('first-host', offer);
  });
  expect(getTurnIceServers).toHaveBeenCalledOnce();
  act(() => session.leaveSession());
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.lastCall![3](null, admitted));
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  const current = session.listenerPeerRef.current;
  expect(current).toBeInstanceOf(TestPeer);
  const clearTimer = vi.spyOn(window, 'clearTimeout');
  await act(async () => {
    if (outcome === 'resolved') lookup.resolve([]);
    else lookup.reject(new Error('Old relay failure'));
    await unfinished;
  });
  expect(session.listenerPeerRef.current).toBe(current);
  expect(session.error).toBeNull();
  expect(clearTimer).not.toHaveBeenCalled();
  expect(port.emit.mock.calls.filter(([event]) => event === 'webrtc:answer')).toEqual([
    ['webrtc:answer', { targetId: admitted.hostId, answer: current!.localDescription }]
  ]);
});

it('drops an old capability after reconnect and accepts offers once the new connection rejoins', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  port.request.mockImplementationOnce(() => undefined);
  let unfinished!: Promise<void>;
  await act(async () => {
    unfinished = session.acceptOffer(admitted.hostId, offer);
  });
  const capability = port.request.mock.lastCall!;
  expect(capability[0]).toBe('room:turn-capability');
  expect(capability[2]).toMatchObject({ connectedOnly: true });
  receive('disconnect', 'transport close');
  port.id = 'new-id';
  receive('connect');
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  expect(getTurnIceServers).not.toHaveBeenCalled();
  act(() => port.request.mock.lastCall![3](null, admitted));
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  await act(async () => {
    capability[3](null, { ok: true, capability: 'old-visit' });
    await unfinished;
  });
  expect(getTurnIceServers).toHaveBeenCalledExactlyOnceWith({ roomCapability: 'current-visit' });
  expect(port.emit).toHaveBeenCalledWith('webrtc:answer', expect.objectContaining({ targetId: admitted.hostId }));
});

it('retires guest audio immediately on an explicit track clear, then accepts the next offer', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  const remote = { srcObject: null as MediaStream | null, pause: vi.fn() };
  session.remoteAudioRef.current = remote as unknown as HTMLAudioElement;
  const connect = async () => {
    await act(async () => session.acceptOffer(admitted.hostId, offer));
    const peer = session.listenerPeerRef.current!;
    const stream = {} as MediaStream;
    Object.assign(peer, { connectionState: 'connected' });
    act(() => peer.ontrack?.call(peer, { streams: [stream] } as unknown as RTCTrackEvent));
    expect(session.remoteReady).toBe(true);
    expect(remote.srcObject).toBe(stream);
    return peer;
  };
  const old = await connect();
  receive('room:track', null);
  receive('room:playback-mode', { playbackMode: 'full' });
  expect(session).toMatchObject({ remoteReady: false, roomId: 'NEW234', sessionStatus: 'Waiting for host audio' });
  expect(remote.srcObject).toBeNull();
  expect(old.close).toHaveBeenCalledOnce();
  act(() => old.ontrack?.call(old, { streams: [{}] } as unknown as RTCTrackEvent));
  expect(remote.srcObject).toBeNull();
  receive('room:track', nextTrack);
  expect(await connect()).not.toBe(old);
  session.remoteAudioRef.current = null;
});

it('allows a new offer in the same visit and discards late descriptions, errors and ICE from the replaced peer', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  const description = deferred<void>();
  setRemoteDescription.mockReturnValueOnce(description.promise);
  let unfinished!: Promise<void>;
  await act(async () => {
    unfinished = session.acceptOffer(admitted.hostId, offer);
  });
  const previous = session.listenerPeerRef.current!;
  act(() => session.requestRoomAudio());
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  const current = session.listenerPeerRef.current!;
  expect(current).not.toBe(previous);
  const iceError = Object.assign(new Event('icecandidateerror'), { errorCode: 701, errorText: 'private route' }) as RTCPeerConnectionIceErrorEvent;
  await act(async () => {
    previous.onicecandidate?.call(previous, { candidate: { toJSON: () => ({ candidate: 'obsolete' }) } } as unknown as RTCPeerConnectionIceEvent);
    previous.onicecandidateerror?.(iceError);
    description.reject(new Error('Old peer closed'));
    await unfinished;
  });
  expect(session.error).toBeNull();
  expect(port.emit.mock.calls.map(([event]) => event)).not.toContain('webrtc:ice-candidate');
  expect(session.listenerPeerRef.current).toBe(current);
  expect(port.emit.mock.calls.map(([event]) => event)).not.toContain('webrtc:diagnostic');
  current.onicecandidateerror?.(iceError);
  const diagnostics = port.emit.mock.calls.filter(([event]) => event === 'webrtc:diagnostic');
  expect(diagnostics).toEqual([['webrtc:diagnostic', expect.objectContaining({ phase: 'listener:ice-candidate-error', errorCode: 701 })]]);
  expect(JSON.stringify(diagnostics)).not.toContain(iceError.errorText);
});

it('only accepts offers from the admitted host, including the host’s new connection after resume', async () => {
  await act(async () => session.joinRoom('NEW234'));
  await act(async () => session.acceptOffer('old-host', offer));
  act(() => port.request.mock.calls[0][3](null, admitted));
  await act(async () => session.acceptOffer('old-host', offer));
  expect(getTurnIceServers).not.toHaveBeenCalled();
  receive('room:host-connection', { status: 'reconnecting' });
  receive('room:host-connection', { status: 'online' });
  await act(async () => session.acceptOffer('resumed-host', offer));
  expect(session.hostIdRef.current).toBe('resumed-host');
  expect(port.emit).toHaveBeenCalledWith('webrtc:answer', expect.objectContaining({ targetId: 'resumed-host' }));
});

it('withdraws an unsent artist visit on account change and ignores the subsequent permission grant', async () => {
  let grant!: () => void;
  permission.mockReturnValueOnce(
    new Promise(resolve => {
      grant = () => resolve({ ok: true });
    })
  );
  await act(async () => session.joinRoom('OLD234', { announceArtist: true }));
  act(() => session.clearArtistPresence());
  await act(async () => grant());
  expect(session).toMatchObject({ sessionStatus: 'Join failed', mode: 'host', roomId: '', joinCode: '' });
  expect(port.request).not.toHaveBeenCalled();
});

it('keeps a failed host action distinct from a refused invitation', async () => {
  permission.mockRejectedValueOnce(new Error('Host unavailable at private-service.invalid'));
  await act(async () => session.createSession(null));
  expect(session).toMatchObject({ sessionStatus: 'Error', sessionAction: 'idle', mode: 'host', roomId: '' });
  expect(session.error).toBe('Room service unavailable.');
  expect(deps.clearRoomLink).not.toHaveBeenCalled();
  expect(port.request).not.toHaveBeenCalled();
});

it.each(['resolved', 'rejected'])('retires a %s host offer when the listener leaves before creation finishes', async outcome => {
  await hostRoom();
  const pending = deferred<RTCSessionDescriptionInit>();
  createOffer.mockReturnValueOnce(pending.promise);
  const previous = await pair();
  expect(createOffer).toHaveBeenCalledOnce();
  receive('listener:left', { listenerId: listener.listenerId, listenerCount: 0 });
  expect(previous.close).toHaveBeenCalledOnce();
  port.emit.mockClear();
  await act(async () => {
    if (outcome === 'resolved') pending.resolve(offer);
    else pending.reject(new Error('Closed peer'));
  });
  expect(session).toMatchObject({ error: null, listenerCount: 0, listeners: [] });
  expect(previous.setLocalDescription).not.toHaveBeenCalled();
  expect(port.emit).not.toHaveBeenCalled();
});

it.each([false, true])('observes only the current connected guest while the QA panel is enabled (%s)', async enabled => {
  vi.stubEnv('VITE_E2E_READINESS_PANEL', String(enabled));
  await act(async () => root.render(null));
  await act(async () => root.render(<Probe />));
  act(() => session.setDisplayName('Guest'));
  session.connectSocket();
  receive('connect');
  await hostRoom();
  const connected = (peer: RTCPeerConnection) => {
    act(() => {
      Object.assign(peer, { connectionState: 'connected' });
      peer.dispatchEvent(new Event('connectionstatechange'));
    });
  };
  const first = await pair();
  expect(session.liveGuest).toBeNull();
  connected(first);
  const previous = session.liveGuest;
  expect(previous?.connection.active ?? false).toBe(enabled);
  const next = await pair('listener:ready');
  expect(previous?.connection.active ?? false).toBe(false);
  connected(first);
  expect(session.liveGuest).toBeNull();
  connected(next);
  const beforeDenial = session.liveGuest;
  expect(beforeDenial?.connection.active ?? false).toBe(enabled);
  act(() => session.closeHostPeers());
  expect(beforeDenial?.connection.active ?? false).toBe(false);
  expect(session.liveGuest).toBeNull();
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', null));
  const fresh = session.hostPeersRef.current.get(listener.listenerId)!;
  connected(fresh);
  const current = session.liveGuest;
  expect(current?.connection.active ?? false).toBe(enabled);
  receive('disconnect', 'transport close');
  expect(current?.connection.active ?? false).toBe(false);
  connected(fresh);
  expect(session.liveGuest).toBeNull();
});

const delayedSource = '/__dotify_e2e__/room-sequence.wav';

it.each([false, true])('leaves a solo URL playing until this visit opens a Room (cached %s)', async cached => {
  const fetchAudio = vi.fn(async () => new Response('test audio'));
  vi.stubGlobal('fetch', fetchAudio);
  const objectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:prepared');
  if (cached) deps.resolvedAudioSourcesRef.current.set(delayedSource, 'blob:previous');
  await selectHostTrack(delayedSource);
  // Solo metadata, play and playing all use the same local player.
  for (let i = 0; i < 3; i++) await act(async () => session.prepareLocalStream(delayedSource, nextTrack));
  expect(fetchAudio).not.toHaveBeenCalled();
  expect(objectUrl).not.toHaveBeenCalled();
  expect(deps.setAudioSource).not.toHaveBeenCalled();
  expect(session.localStreamReady).toBe(false);

  act(() => {
    session.beginRoomCreation();
  });
  await act(async () => session.prepareLocalStream(delayedSource, nextTrack));
  expect(fetchAudio).toHaveBeenCalledTimes(cached ? 0 : 1);
  expect(objectUrl).toHaveBeenCalledTimes(cached ? 0 : 1);
  expect(deps.setAudioSource).toHaveBeenCalledExactlyOnceWith(cached ? 'blob:previous' : 'blob:prepared');
});

async function openWithPendingSource() {
  const response = deferred<Response>();
  const fetchAudio = vi.fn(() => response.promise);
  vi.stubGlobal('fetch', fetchAudio);
  const objectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:prepared');
  await selectHostTrack(delayedSource);
  let signal!: AbortSignal;
  act(() => {
    signal = session.beginRoomCreation();
  });
  const preparation = session.prepareLocalStream(delayedSource, nextTrack);
  await act(async () => session.createSession(nextTrack, 'full', undefined, { creationSignal: signal, audioSourceHint: delayedSource }));
  const accept = port.request.mock.lastCall![3];
  const finish = async () => {
    await act(async () => {
      response.resolve(new Response('test audio'));
      await preparation;
    });
  };
  return { accept, finish, fetchAudio, objectUrl };
}

it('keeps one pending audio read through admission even when every media event precedes the reply', async () => {
  const opening = await openWithPendingSource();
  await act(async () => session.prepareLocalStream(delayedSource, nextTrack));
  local.readyState = 4;
  act(() => opening.accept(null, hosted));
  expect(session.localStreamReady).toBe(false);
  await opening.finish();
  await act(async () => session.prepareLocalStream(delayedSource, nextTrack));
  expect(opening.fetchAudio).toHaveBeenCalledOnce();
  expect(deps.setAudioSource).toHaveBeenCalledExactlyOnceWith('blob:prepared');
  await selectHostTrack('blob:prepared');
  await act(async () => session.prepareLocalStream('blob:prepared', nextTrack));
  expect(session.localStreamReady).toBe(true);
  expect(session.sessionStatus).toBe('Live');
  await pair();
  expect(createOffer).toHaveBeenCalledOnce();
});

it.each(['refused', 'cancelled', 'left', 'denied', 'replaced'])('drops the pending URL read if its room was %s', async reason => {
  const opening = await openWithPendingSource();
  if (reason === 'refused') act(() => opening.accept(null, { ok: false, error: 'Unavailable' }));
  else if (reason === 'cancelled') act(() => session.cancelRoomCreation());
  else {
    act(() => opening.accept(null, hosted));
    if (reason === 'denied') act(() => session.closeHostPeers());
    else act(() => session.leaveSession());
    if (reason === 'replaced') {
      await act(async () => session.createSession(nextTrack, 'full', undefined, { audioSourceHint: delayedSource }));
      act(() => port.request.mock.lastCall![3](null, hosted));
    }
  }
  port.emit.mockClear();
  await opening.finish();
  expect(opening.objectUrl).not.toHaveBeenCalled();
  expect(deps.setAudioSource).not.toHaveBeenCalled();
  expect(session.localStreamReady).toBe(false);
  expect(port.emit).not.toHaveBeenCalled();
});

it('captures when audio becomes ready between the create reply and React committing the visit', async () => {
  await selectHostTrack('blob:host');
  await act(async () => session.createSession(nextTrack, 'full', undefined, { audioSourceHint: 'blob:host' }));
  const prepare = session.prepareLocalStream;
  await act(async () => {
    port.request.mock.lastCall![3](null, hosted);
    local.readyState = 4;
    await prepare('blob:host', nextTrack);
  });
  expect(session.localStreamReady).toBe(true);
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toHaveLength(1);
});

it('captures a ready source on admission without depending on another play event', async () => {
  await selectHostTrack('blob:host');
  await act(async () => session.createSession(nextTrack, 'full', undefined, { audioSourceHint: 'blob:host' }));
  local.readyState = 4;
  await act(async () => port.request.mock.lastCall![3](null, hosted));
  expect(session.localStreamReady).toBe(true);
  expect(port.emit).toHaveBeenCalledWith('room:track', expect.objectContaining({ title: nextTrack.title }));
});

it('does not give a new selection the opening track’s credits when the reply is late', async () => {
  await selectHostTrack('blob:host');
  await act(async () => session.createSession(nextTrack, 'full', undefined, { audioSourceHint: 'blob:host' }));
  await selectHostTrack('blob:next');
  local.readyState = 4;
  await act(async () => port.request.mock.lastCall![3](null, hosted));
  expect(session.localStreamReady).toBe(false);
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toEqual([]);
});

it('a later visit can read the same URL while a cancelled response is still in flight', async () => {
  const opening = await openWithPendingSource();
  act(() => session.cancelRoomCreation());
  const current = deferred<Response>();
  opening.fetchAudio.mockReturnValueOnce(current.promise);
  await act(async () => session.createSession(nextTrack, 'full', undefined, { audioSourceHint: delayedSource }));
  act(() => port.request.mock.lastCall![3](null, hosted));
  const pending = session.prepareLocalStream(delayedSource, nextTrack);
  await opening.finish();
  expect(deps.setAudioSource).not.toHaveBeenCalled();
  await act(async () => {
    current.resolve(new Response('current'));
    await pending;
  });
  expect(opening.fetchAudio).toHaveBeenCalledTimes(2);
  expect(opening.objectUrl).toHaveBeenCalledOnce();
  expect(deps.setAudioSource).toHaveBeenCalledExactlyOnceWith('blob:prepared');
});

it('supersedes a not-yet-dispatched opening before selecting a solo source', async () => {
  const grant = deferred<{ ok: true }>();
  permission.mockReturnValueOnce(grant.promise);
  await act(async () => session.createSession(nextTrack, 'full'));
  const signal = permission.mock.calls[0][2]?.signal;
  expect(port.request).not.toHaveBeenCalled();
  let selected!: ReturnType<typeof session.beginPlaybackSelection>;
  act(() => {
    selected = session.beginPlaybackSelection();
  });
  expect(selected.forRoomCapture).toBe(false);
  expect(selected.current()).toBe(true);
  expect(signal?.aborted).toBe(true);
  await act(async () => grant.resolve({ ok: true }));
  expect(port.request).not.toHaveBeenCalled();
  expect(session.sessionAction).toBe('idle');
  await hostRoom();
  expect(selected.current()).toBe(false);
});

it.each(['before', 'after'])('retires the first capture on denial %s admission and keeps guests waiting', async timing => {
  await selectHostTrack('blob:host');
  await act(async () => session.createSession(nextTrack, 'full', undefined, { audioSourceHint: 'blob:host' }));
  const accept = port.request.mock.lastCall![3];
  await act(async () => session.prepareLocalStream('blob:host', nextTrack));
  const audience = session.beginPlaybackSelection();
  expect(audience.forRoomCapture).toBe(true);
  expect(audience.current()).toBe(true);
  if (timing === 'after') act(() => accept(null, hosted));
  const peer = timing === 'after' ? await pair() : undefined;
  port.emit.mockClear();
  createOffer.mockClear();
  act(() => {
    audience.closeHostPeers();
    audience.socketEmit('room:track', null);
  });
  if (timing === 'before') {
    expect(port.emit).not.toHaveBeenCalled();
    act(() => accept(null, hosted));
  } else expect(peer?.close).toHaveBeenCalledOnce();
  expect(audience.current()).toBe(true);
  expect(session.localStreamReady).toBe(false);
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toEqual([['room:track', null]]);
  await pair('listener:ready');
  expect(createOffer).not.toHaveBeenCalled();
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', nextTrack));
  expect(createOffer).toHaveBeenCalledOnce();
});

it('binds a system skip during the acknowledgement to this opening, before React commits it', async () => {
  await act(async () => session.createSession(null, 'full'));
  const begin = session.beginPlaybackSelection;
  let during!: ReturnType<typeof begin>;
  act(() => {
    port.request.mock.lastCall![3](null, hosted);
    during = begin();
  });
  expect(during.forRoomCapture).toBe(true);
  expect(during.current()).toBe(true);
  act(() => session.leaveSession());
  await hostRoom();
  expect(during.current()).toBe(false);
  expect(begin().current()).toBe(false);
});

it('limits a pending choice to the dispatched visit across resume and reuse of the room code', async () => {
  await act(async () => session.createSession(null, 'full'));
  const pending = session.beginPlaybackSelection();
  act(() => port.request.mock.lastCall![3](null, hosted));
  const admitted = session.beginPlaybackSelection();
  const resume = reconnectHost();
  const offline = session.beginPlaybackSelection();
  expect(offline.current()).toBe(true);
  pending.socketEmit('room:track', nextTrack);
  expect(port.emit).not.toHaveBeenCalled();
  act(() => resume(null, resumed));
  for (const audience of [pending, admitted, offline]) expect(audience.current()).toBe(true);
  act(() => session.leaveSession());
  await hostRoom();
  const otherPeer = await pair();
  port.emit.mockClear();
  for (const audience of [pending, admitted, offline]) {
    expect(audience.current()).toBe(false);
    audience.closeHostPeers();
    audience.socketEmit('room:track', nextTrack);
  }
  expect(otherPeer.close).not.toHaveBeenCalled();
  expect(port.emit).not.toHaveBeenCalled();
});

it.each(['cancelled', 'refused'])('retires a pending choice when creation is %s', async reason => {
  await act(async () => session.createSession(null, 'full'));
  const pending = session.beginPlaybackSelection();
  const respond = port.request.mock.lastCall![3];
  if (reason === 'cancelled') act(() => session.cancelRoomCreation());
  else act(() => respond(null, { ok: false, error: 'Unavailable' }));
  expect(pending.current()).toBe(false);
  await hostRoom();
  if (reason === 'cancelled') act(() => respond(null, hosted));
  expect(pending.current()).toBe(false);
  expect(session.beginPlaybackSelection().current()).toBe(true);
});

it('publishes the new credits before playback when the selection finishes before admission', async () => {
  const opening = { ...nextTrack, hash: `0x${'01'.repeat(32)}` as const, title: 'The Shore' };
  const skippedTo = { ...nextTrack, audioRef: 'private-audio', metadataRef: 'private-manifest', bulletinRef: 'private-publication' };
  await selectHostTrack('blob:host');
  await act(async () => session.createSession(opening, 'full', undefined, { audioSourceHint: 'blob:host' }));
  const accept = port.request.mock.lastCall![3];
  port.emit.mockClear();
  vi.mocked(publishPlayerState).mockClear();
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', skippedTo));
  const stream = session.localStreamRef.current;
  expect(port.emit).not.toHaveBeenCalled();
  expect(publishPlayerState).not.toHaveBeenCalled();
  act(() => accept(null, hosted));
  const credits = expect.objectContaining({ title: nextTrack.title, hash: nextTrack.hash, bulletinRef: '' });
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toEqual([['room:track', credits]]);
  expect(JSON.stringify(port.emit.mock.calls)).not.toContain('private-');
  expect(port.emit.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(publishPlayerState).mock.invocationCallOrder[0]);
  const peer = await pair('listener:ready');
  expect(peer.addTrack).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'audio' }), stream);
  const resume = reconnectHost();
  act(() => resume(null, resumed));
  expect(port.emit).toHaveBeenCalledWith('room:track', credits);
});

it('does not publish the captured credits from a cancelled opening on the next visit', async () => {
  await selectHostTrack('blob:host');
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }));
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', nextTrack));
  act(() => session.cancelRoomCreation());
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:next' }));
  port.emit.mockClear();
  act(() => port.request.mock.lastCall![3](null, hosted));
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toEqual([]);
});

it('keeps playback private until resume, then sends the latest capture’s credits before player state and guest audio', async () => {
  session.connectSocket();
  receive('connect');
  session.socketEmit('room:track', nextTrack);
  session.emitPlayerState(true);
  expect(port.emit).not.toHaveBeenCalledWith('room:track', nextTrack);
  expect(publishPlayerState).not.toHaveBeenCalled();
  await hostRoom();
  const resume = reconnectHost();
  await selectHostTrack('blob:skipped');
  await act(async () => session.prepareLocalStream('blob:skipped', null));
  await selectHostTrack('blob:next');
  session.socketEmit('room:track', nextTrack);
  await act(async () => session.prepareLocalStream('blob:next', nextTrack));
  const stream = session.localStreamRef.current;
  const credits = deps.setTrackInfo.mock.lastCall![0];
  expect(credits).toMatchObject({ title: nextTrack.title, artist: nextTrack.artist, hash: nextTrack.hash });
  expect(session.sessionStatus).toBe('Reconnecting room');
  await pair('listener:ready');
  expect(port.emit).not.toHaveBeenCalled();
  expect(publishPlayerState).not.toHaveBeenCalled();
  act(() => resume(null, resumed));
  expect(port.emit).toHaveBeenNthCalledWith(1, 'room:track', credits);
  expect(publishPlayerState).toHaveBeenCalledExactlyOnceWith(port, expect.anything(), true);
  expect(port.emit.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(publishPlayerState).mock.invocationCallOrder[0]);
  const peer = await pair('listener:ready');
  expect(peer.addTrack).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'audio' }), stream);
  expect(port.emit).toHaveBeenCalledWith('webrtc:offer', { targetId: listener.listenerId, offer });
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toHaveLength(1);
  const again = reconnectHost();
  act(() => again(null, resumed));
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toEqual([['room:track', credits]]);
});

it('keeps content references local through room creation, a new track and repeated reconnects', async () => {
  const runtimeAddress = '0x1111111111111111111111111111111111111111';
  const track = { ...nextTrack, runtimeAddress, audioRef: 'private-audio', metadataRef: 'private-manifest', bulletinRef: 'private-publication' } as const;
  const credits = expect.objectContaining({ title: nextTrack.title, runtimeAddress, hash: nextTrack.hash, bulletinRef: '' });
  await act(async () => session.createSession(track, 'full', undefined, { audioSourceHint: 'blob:host' }));
  expect(port.request.mock.lastCall![1]).toMatchObject({ track: credits });
  expect(JSON.stringify(port.request.mock.lastCall![1])).not.toContain('private-');
  act(() => port.request.mock.lastCall![3](null, hosted));
  session.socketEmit('room:track', track);
  await act(async () => session.prepareLocalStream('blob:host', track));
  expect(deps.setTrackInfo.mock.lastCall![0]).toMatchObject({ audioRef: track.audioRef, metadataRef: track.metadataRef });
  expect(port.emit).toHaveBeenCalledWith('room:track', credits);
  expect(JSON.stringify(port.emit.mock.calls)).not.toContain('private-');
  for (let count = 0; count < 2; count++) {
    const resume = reconnectHost();
    act(() => resume(null, resumed));
    expect(port.emit).toHaveBeenCalledWith('room:track', credits);
    expect(JSON.stringify(port.emit.mock.calls)).not.toContain('private-');
  }
});

it('restores a clear sent just before a disconnect without offering the retired capture', async () => {
  await hostRoom();
  act(() => session.socketEmit('room:track', null));
  const resume = reconnectHost();
  act(() => resume(null, resumed));
  await pair('listener:ready');
  expect(port.emit).toHaveBeenCalledWith('room:track', null);
  expect(createOffer).not.toHaveBeenCalled();
});

it('keeps the latest queue consumption in this visit while waiting for the host acknowledgement', async () => {
  await hostRoom();
  const tail = [{ ...lineup[0], title: 'Sunday', trackId: 'third' }];
  const all = [...lineup, ...tail];
  act(() => session.updateRoomLineup(all));
  receive('room:lineup', all);
  const resume = reconnectHost();
  act(() => session.updateRoomLineup(tail));
  receive('room:lineup', all);
  expect(session.roomLineup).toEqual(tail);
  expect(port.emit).not.toHaveBeenCalled();
  act(() => resume(null, { ...resumed, lineup: all }));
  expect(session.roomLineup).toEqual(tail);
  expect(port.emit.mock.calls.filter(([event]) => event === 'room:lineup')).toEqual([['room:lineup', tail]]);
  receive('room:lineup', tail);
  const again = reconnectHost();
  act(() => session.updateRoomLineup([]));
  expect(port.emit).not.toHaveBeenCalled();
  act(() => again(null, { ...resumed, lineup: tail }));
  expect(session.roomLineup).toEqual([]);
  expect(port.emit).toHaveBeenCalledWith('room:lineup', []);
});

it('cannot restore a removed song from an older echo with the same final order', async () => {
  await hostRoom();
  const both = [...lineup, { ...lineup[0], title: 'Sunday', trackId: 'third' }];
  act(() => {
    session.updateRoomLineup(lineup);
    session.updateRoomLineup(both);
    session.updateRoomLineup(lineup);
  });
  // Only the first edit echoed before the connection dropped. The server
  // saw the second edit and missed the removal.
  receive('room:lineup', lineup);
  const resume = reconnectHost();
  act(() => resume(null, { ...resumed, lineup: both }));
  expect(session.roomLineup).toEqual(lineup);
  expect(port.emit.mock.calls.filter(([event]) => event === 'room:lineup')).toEqual([['room:lineup', lineup]]);
  receive('room:lineup', lineup);
  const again = reconnectHost();
  act(() => again(null, { ...resumed, lineup }));
  expect(port.emit.mock.calls.filter(([event]) => event === 'room:lineup')).toHaveLength(0);
});

it('only the current host can change the lineup, even after switching rooms', async () => {
  await hostRoom();
  const oldUpdate = session.updateRoomLineup;
  const oldPublish = session.socketEmit;
  const oldCapture = session.prepareLocalStream;
  const resume = reconnectHost();
  act(() => session.updateRoomLineup(lineup));
  expect(port.emit).not.toHaveBeenCalled();
  expect(session.roomLineup).toEqual(lineup);
  act(() => resume(null, resumed));
  expect(port.emit).toHaveBeenCalledWith('room:lineup', lineup);
  expect(session.roomLineup).toEqual(lineup);
  act(() => session.leaveSession());
  await hostRoom();
  port.emit.mockClear();
  act(() => oldUpdate(lineup));
  oldPublish('room:track', nextTrack);
  await selectHostTrack('blob:next');
  await act(async () => oldCapture('blob:next', nextTrack));
  expect(port.emit).not.toHaveBeenCalled();
  expect(session.roomLineup).toEqual([]);
});

it.each(['cleared', 'denied', 'retired'])('does not resume a %s capture or offer it to a new guest', async reason => {
  await hostRoom();
  const resume = reconnectHost();
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', nextTrack));
  if (reason === 'cleared') act(() => session.socketEmit('room:track', null));
  if (reason === 'denied') act(() => session.closeHostPeers());
  if (reason === 'retired') vi.spyOn(local, 'getAttribute').mockReturnValue('');
  expect(port.emit).not.toHaveBeenCalled();
  act(() => resume(null, resumed));
  expect(session).toMatchObject({ sessionStatus: 'Room open', localStreamReady: false });
  await pair('listener:ready');
  expect(session).toMatchObject({ sessionStatus: 'Room open', listeners: [{ id: listener.listenerId, status: 'waiting' }] });
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toEqual(reason === 'cleared' ? [['room:track', null]] : []);
  expect(createOffer).not.toHaveBeenCalled();
});

it('waits for live audio instead of offering a previous capture when the new source is still silent', async () => {
  await hostRoom();
  const resume = reconnectHost();
  await selectHostTrack('blob:next');
  vi.spyOn(local, 'captureStream').mockReturnValueOnce({ getAudioTracks: () => [] });
  act(() => resume(null, resumed));
  await pair('listener:ready');
  expect(createOffer).not.toHaveBeenCalled();
  await act(async () => session.prepareLocalStream('blob:next', nextTrack));
  expect(port.emit).toHaveBeenCalledWith('room:track', expect.objectContaining({ title: nextTrack.title }));
  expect(createOffer).toHaveBeenCalledOnce();
});

it('retires an in-flight capture on denial before it can restore a stream or send credits', async () => {
  await hostRoom();
  await selectHostTrack('blob:next');
  port.emit.mockClear();
  await act(async () => {
    const pending = session.prepareLocalStream('blob:next', nextTrack);
    session.closeHostPeers();
    await pending;
  });
  await pair();
  expect(session.localStreamReady).toBe(false);
  expect(port.emit).not.toHaveBeenCalled();
  expect(createOffer).not.toHaveBeenCalled();
});

it('waits for the matching resume across repeated disconnects and out-of-order or wrong-room replies', async () => {
  await hostRoom();
  const first = reconnectHost();
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', nextTrack));
  const second = reconnectHost();
  act(() => first(null, resumed));
  act(() => second(null, { ...resumed, roomId: 'NEW234' }));
  await pair('listener:ready');
  expect(port.emit).not.toHaveBeenCalled();
  expect(publishPlayerState).not.toHaveBeenCalled();
  expect(session.roomId).toBe(hosted.roomId);
  const third = reconnectHost();
  act(() => third(null, resumed));
  expect(port.emit).toHaveBeenCalledWith('room:track', expect.objectContaining({ title: nextTrack.title }));
});

it.each(['denial', 'leave'])('forgets pending host credits after %s even if the room code is reused', async reason => {
  await hostRoom();
  const resume = reconnectHost();
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', nextTrack));
  if (reason === 'denial') act(() => resume(null, { ok: false, error: 'Room expired' }));
  else act(() => session.leaveSession());
  expect(session.roomId).toBe('');
  await act(async () => session.createSession(nextTrack, 'full', undefined, { audioSourceHint: 'blob:next' }));
  act(() => port.request.mock.lastCall![3](null, hosted));
  const current = reconnectHost();
  act(() => resume(null, resumed));
  act(() => current(null, resumed));
  expect(port.emit.mock.calls.filter(([name]) => name === 'room:track')).toEqual([]);
});

it('drops a disconnected host capability and waits for resume before pairing the first ready listener', async () => {
  await hostRoom();
  port.request.mockImplementationOnce(() => undefined);
  await pair();
  const capability = port.request.mock.lastCall!;
  expect(capability[0]).toBe('room:turn-capability');
  port.connected = false;
  receive('disconnect', 'transport close');
  port.connected = true;
  port.id = 'new-host';
  receive('connect');
  const resume = port.request.mock.lastCall!;
  expect(resume[0]).toBe('room:resume');
  await act(async () => capability[3](null, { ok: true, capability: 'old-visit' }));
  await pair('listener:ready');
  expect(getTurnIceServers).not.toHaveBeenCalled();
  act(() => resume[3](null, { ...hosted, listeners: [], listenerCount: 0 }));
  const peer = await pair('listener:ready');
  expect(getTurnIceServers).toHaveBeenCalledExactlyOnceWith({ roomCapability: 'current-visit' });
  expect(peer.addTrack).toHaveBeenCalledOnce();
  expect(port.emit).toHaveBeenCalledWith('webrtc:offer', { targetId: listener.listenerId, offer });
  await act(async () => session.acceptAnswer(listener.listenerId, answer));
  expect(peer.setRemoteDescription).toHaveBeenCalledWith(answer);
  Object.assign(peer, { connectionState: 'connected' });
  await act(async () => peer.onconnectionstatechange?.(new Event('connectionstatechange')));
  expect(session).toMatchObject({ sessionStatus: 'Live', error: null, listeners: [{ id: listener.listenerId, status: 'connected' }] });
});

it('resumes host pairing privately while an offline withdrawal waits for confirmation', async () => {
  await hostRoom();
  const discovery = session.hostDiscovery!;
  port.request.mockImplementationOnce((_event, _input, _options, reply) => reply(null, { ok: true, expiresInMs: 90_000 }));
  await discovery.start({ kind: 'worldwide' }, 5);
  expect(discovery.snapshot().phase).toBe('active');

  port.connected = false;
  receive('disconnect', 'transport close');
  discovery.stop();
  port.connected = true;
  port.id = 'returning-host';
  receive('connect');
  const resume = port.request.mock.lastCall!;
  expect(resume.slice(0, 2)).toEqual(['room:resume', { roomId: hosted.roomId, hostResumeToken: hosted.hostResumeToken }]);
  act(() => resume[3](null, { ...hosted, listeners: [], listenerCount: 0 }));
  const withdrawal = port.request.mock.lastCall!;
  expect(withdrawal[0]).toBe('nearby:off');
  expect(session.hostDiscovery).toBe(discovery);
  expect(discovery.snapshot().revocationPending).toBe(true);

  await pair('listener:ready');
  expect(port.emit).toHaveBeenCalledWith('webrtc:offer', { targetId: listener.listenerId, offer });
  await act(async () => withdrawal[3](null, { ok: true }));
  expect(discovery.snapshot().revocationPending).toBeUndefined();
  expect(port.request.mock.calls.filter(([event]) => event === 'nearby:publish')).toHaveLength(1);
});

it.each(['resolved', 'rejected'])('discards a %s host ICE lookup after entering a guest room', async outcome => {
  await hostRoom();
  const lookup = deferred<RTCIceServer[]>();
  vi.mocked(getTurnIceServers).mockReturnValueOnce(lookup.promise);
  await pair();
  expect(getTurnIceServers).toHaveBeenCalledOnce();
  act(() => session.leaveSession());
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.lastCall![3](null, admitted));
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  expect(port.emit).toHaveBeenCalledWith('webrtc:answer', expect.objectContaining({ targetId: admitted.hostId }));
  port.emit.mockClear();
  await act(async () => {
    if (outcome === 'resolved') lookup.resolve([]);
    else lookup.reject(new Error('Old relay failure'));
  });
  await pair('listener:ready');
  expect(session).toMatchObject({ mode: 'listener', roomId: admitted.roomId, error: null, listeners: [] });
  expect(session.hostPeersRef.current.size).toBe(0);
  expect(createOffer).not.toHaveBeenCalled();
  expect(port.emit).not.toHaveBeenCalled();
});

it('keeps the first visitor paired when capture starts before the roster commits', async () => {
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }));
  act(() => port.request.mock.lastCall![3](null, hosted));
  const peer = await pair();
  expect(createOffer).toHaveBeenCalledOnce();
  expect(peer.addTrack).toHaveBeenCalledOnce();
  expect(port.emit).toHaveBeenCalledWith('webrtc:offer', { targetId: listener.listenerId, offer });
});

it('ignores a late ICE result after the same listener retries and connects', async () => {
  await hostRoom();
  const lookup = deferred<RTCIceServer[]>();
  vi.mocked(getTurnIceServers).mockReturnValueOnce(lookup.promise);
  await pair();
  const current = await pair('listener:ready');
  await act(async () => lookup.resolve([]));
  expect(current.close).not.toHaveBeenCalled();
  expect(session.hostPeersRef.current.get(listener.listenerId)).toBe(current);
  expect(createOffer).toHaveBeenCalledOnce();
});

it('cancels a denied capture and offers the next playable track to the same visitor', async () => {
  await hostRoom();
  const pending = deferred<RTCSessionDescriptionInit>();
  createOffer.mockReturnValueOnce(pending.promise);
  const previous = await pair();
  act(() => session.closeHostPeers());
  expect(previous.close).toHaveBeenCalledOnce();
  await selectHostTrack('blob:next');
  await act(async () => session.prepareLocalStream('blob:next', null));
  const current = session.hostPeersRef.current.get(listener.listenerId)!;
  expect(current).not.toBe(previous);
  expect(current.addTrack).toHaveBeenCalledOnce();
  await act(async () => pending.resolve(offer));
  expect(previous.setLocalDescription).not.toHaveBeenCalled();
  expect(port.emit.mock.calls.filter(([event]) => event === 'webrtc:offer')).toHaveLength(1);
});

it('does not renegotiate a superseded track replacement or announce the old stream', async () => {
  await hostRoom();
  const previous = await pair();
  const replacement = deferred<void>();
  const replaceTrack = vi.fn(() => replacement.promise);
  Object.assign(previous, { getSenders: () => [{ track: { kind: 'audio' }, replaceTrack }] });
  await selectHostTrack('blob:next');
  let publication!: Promise<void>;
  await act(async () => {
    publication = session.prepareLocalStream('blob:next', null);
  });
  expect(replaceTrack).toHaveBeenCalledOnce();
  const current = await pair('listener:ready');
  port.emit.mockClear();
  await act(async () => {
    replacement.reject(new Error('Closed peer'));
    await publication;
  });
  expect(session.hostPeersRef.current.get(listener.listenerId)).toBe(current);
  expect(current.close).not.toHaveBeenCalled();
  expect(port.emit).not.toHaveBeenCalled();
});

it('ignores stale local descriptions and callbacks without touching the replacement timer for the same listener', async () => {
  await hostRoom();
  const offerPending = deferred<RTCSessionDescriptionInit>();
  const description = deferred<void>();
  createOffer.mockReturnValueOnce(offerPending.promise);
  const previous = await pair();
  vi.mocked(previous.setLocalDescription).mockReturnValueOnce(description.promise);
  await act(async () => offerPending.resolve(offer));
  expect(previous.setLocalDescription).toHaveBeenCalledOnce();
  const current = await pair('listener:ready');
  expect(current).not.toBe(previous);
  expect(previous.close).toHaveBeenCalledOnce();
  const clearTimer = vi.spyOn(window, 'clearTimeout');
  const setTimer = vi.spyOn(window, 'setTimeout');
  port.emit.mockClear();
  await act(async () => {
    description.resolve();
    previous.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: 'obsolete' }) } } as unknown as RTCPeerConnectionIceEvent);
    previous.onicecandidateerror?.(new Event('icecandidateerror') as RTCPeerConnectionIceErrorEvent);
    Object.assign(previous, { connectionState: 'connected' });
    previous.onconnectionstatechange?.(new Event('connectionstatechange'));
  });
  expect(port.emit).not.toHaveBeenCalled();
  expect(setTimer).not.toHaveBeenCalled();
  expect(clearTimer).not.toHaveBeenCalled();
  expect(session).toMatchObject({ error: null, listeners: [{ id: listener.listenerId, status: 'connecting' }] });
});

it('keeps the replacement listener connected when an ICE-only peer reports late statistics and callbacks', async () => {
  await hostRoom();
  class IceOnlyPeer extends TestPeer {
    constructor() {
      super();
      Reflect.deleteProperty(this, 'connectionState');
    }
  }
  window.RTCPeerConnection = IceOnlyPeer as unknown as typeof RTCPeerConnection;
  const previous = await pair();
  const report = deferred<RTCStatsReport>();
  const getStats = vi.fn(() => report.promise);
  Object.assign(previous, { iceConnectionState: 'completed', getStats });
  const connected = vi.fn();
  window.addEventListener('dotify:room-quality', event => {
    if ((event as CustomEvent).detail.phase === 'peer-connected') connected();
  });
  await act(async () => previous.oniceconnectionstatechange?.(new Event('iceconnectionstatechange')));
  expect(getStats).toHaveBeenCalledOnce();
  const current = await pair('listener:ready');
  Object.assign(current, { iceConnectionState: 'completed' });
  await act(async () => current.oniceconnectionstatechange?.(new Event('iceconnectionstatechange')));
  expect(connected).toHaveBeenCalledOnce();
  // An empty report can trigger a second read after 250 ms. Drain that
  // window before checking that only the replacement reported a connection.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await act(async () => report.resolve(new Map() as RTCStatsReport));
    await act(async () => vi.advanceTimersByTimeAsync(250));
  } finally {
    vi.useRealTimers();
  }
  expect(getStats).toHaveBeenCalledOnce();
  expect(connected).toHaveBeenCalledOnce();
  await act(async () => {
    Object.assign(previous, { iceConnectionState: 'failed' });
    previous.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
  });
  expect(session).toMatchObject({ sessionStatus: 'Live', error: null, listeners: [{ id: listener.listenerId, status: 'connected' }] });
});

it.each(['resolved', 'rejected'])('protects the new listener’s queued ICE from a %s previous answer', async outcome => {
  await hostRoom();
  const previous = await pair();
  const description = deferred<void>();
  setRemoteDescription.mockReturnValueOnce(description.promise);
  const pending = session.acceptAnswer(listener.listenerId, answer);
  const current = await pair('listener:ready');
  const candidate = { candidate: 'new' };
  await act(async () => session.addRemoteCandidate(listener.listenerId, candidate));
  await act(async () => {
    if (outcome === 'resolved') description.resolve();
    else description.reject(new Error('Superseded answer'));
    await pending;
  });
  expect(session.error).toBeNull();
  expect(previous.addIceCandidate).not.toHaveBeenCalled();
  await act(async () => session.acceptAnswer(listener.listenerId, answer));
  expect(current.addIceCandidate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(candidate));
});

it('reports a current host failure and accepts an immediate retry', async () => {
  await hostRoom();
  createOffer.mockRejectedValueOnce(new Error('Offer failed'));
  await pair();
  expect(session.error).toBe('Offer failed');
  expect(port.emit).toHaveBeenCalledWith('webrtc:diagnostic', expect.objectContaining({ phase: 'host:create-offer-failed' }));
  await pair('listener:ready');
  expect(port.emit).toHaveBeenCalledWith('webrtc:offer', { targetId: listener.listenerId, offer });
  setRemoteDescription.mockRejectedValueOnce(new Error('Answer failed'));
  await act(async () => session.acceptAnswer(listener.listenerId, answer));
  expect(session.error).toBe('Answer failed');
});

it('cannot start hosting from an old socket’s creation reply', async () => {
  await act(async () => session.createSession(null, 'full', undefined, { audioSourceHint: 'blob:host' }));
  const create = port.request.mock.lastCall![3];
  receive('disconnect', 'transport close');
  port.id = 'other-connection';
  receive('connect');
  act(() => create(null, hosted));
  await pair();
  expect(session).toMatchObject({ roomId: '', sessionAction: 'idle', error: 'We couldn’t confirm that your room opened.' });
  expect(getTurnIceServers).not.toHaveBeenCalled();
});

it('leaves a resumed host intact when an older resume fails with the same socket ID', async () => {
  await hostRoom();
  receive('disconnect', 'transport close');
  receive('connect');
  const stale = port.request.mock.lastCall![3];
  receive('disconnect', 'transport close');
  receive('connect');
  act(() => port.request.mock.lastCall![3](null, { ...hosted, listeners: [], listenerCount: 0 }));
  const current = await pair('listener:ready');
  act(() => stale(null, { ok: false, error: 'Old resume failed' }));
  expect(current.close).not.toHaveBeenCalled();
  expect(session).toMatchObject({ mode: 'host', roomId: hosted.roomId, error: null });
});

it('cannot resume the old host while the invitation to a different room is pending', async () => {
  await hostRoom();
  await act(async () => session.joinRoom('NEW234'));
  expect(port.request.mock.lastCall![0]).toBe('room:join');
  port.connected = false;
  receive('disconnect', 'transport close');
  port.id = 'other-socket';
  port.connected = true;
  receive('connect');
  expect(port.request.mock.calls.map(([event]) => event)).not.toContain('room:resume');
  expect(session.hostPeersRef.current.size).toBe(0);
});

it('ignores a late host resume after switching to a guest invitation', async () => {
  await act(async () => session.createSession(null));
  act(() => port.request.mock.calls[0][3](null, { ok: true, roomId: 'OLD234', hostName: 'Guest', hostResumeToken: 'first-room' }));
  expect(session).toMatchObject({ mode: 'host', roomId: 'OLD234' });
  act(() => session.joinRoom('OLD234'));
  expect(port.request).toHaveBeenCalledTimes(1);
  const reconnect = port.on.mock.calls.find(([event]) => event === 'connect')![1];
  act(() => reconnect());
  expect(port.request.mock.calls[1][0]).toBe('room:resume');
  expect(port.request.mock.calls[1][2]).toMatchObject({ connectedOnly: true });
  act(() => session.leaveSession());
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[2][3](null, admitted));
  act(() => port.request.mock.calls[1][3](null, { ok: false, error: 'Old host session expired' }));
  expect(session).toMatchObject({ mode: 'listener', roomId: 'NEW234', error: null });
});

it('requires a new acknowledged membership to retry after an unanswered reconnect', async () => {
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[0][3](null, admitted));
  receive('disconnect', 'transport close');
  port.id = 'other-socket';
  receive('connect');
  const first = port.request.mock.lastCall![3];
  act(() => first(new Error('operation has timed out')));
  receive('room:host-connection', { status: 'online' });
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  expect(getTurnIceServers).not.toHaveBeenCalled();
  act(() => session.requestRoomAudio());
  act(() => session.requestRoomAudio());
  expect(port.request.mock.calls.filter(([event]) => event === 'room:join')).toHaveLength(3);
  const retry = port.request.mock.lastCall![3];
  expect(retry).not.toBe(first);
  act(() => first(null, admitted));
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  expect(getTurnIceServers).not.toHaveBeenCalled();
  act(() => retry(null, admitted));
  expect(session.error).toBeNull();
  await act(async () => session.acceptOffer(admitted.hostId, offer));
  expect(getTurnIceServers).toHaveBeenCalledExactlyOnceWith({ roomCapability: 'current-visit' });
  expect(deps.onListenerAdmission).toHaveBeenCalledOnce();
});

it('replaces a failed invitation with a safe browser fallback error and keeps the submitted name', async () => {
  await act(async () => session.joinRoom('OLD234', { displayName: '  Brume  ' }));
  act(() => port.request.mock.calls[0][3](null, { ok: false, error: 'Room is full.' }));
  vi.mocked(openProductHostExternalUrl).mockRejectedValueOnce(new Error('secret marker'));
  await act(async () => session.openRoomInBrowser());
  expect(session.error).toBe('Couldn’t open the browser. Try again or return to Music.');
  expect(session.displayName).toBe('Brume');
  expect(openProductHostExternalUrl).toHaveBeenCalledWith('https://dotify.invalid/');
});
it('does not replace another failure with a late browser error', async () => {
  await act(async () => session.joinRoom('OLD234'));
  act(() => port.request.mock.calls[0][3](null, { ok: false, error: 'Room is full.' }));
  const navigation = deferred<Awaited<ReturnType<typeof openProductHostExternalUrl>>>();
  vi.mocked(openProductHostExternalUrl).mockReturnValueOnce(navigation.promise);
  let pending!: Promise<void>;
  await act(async () => {
    pending = session.openRoomInBrowser();
  });
  await act(async () => session.joinRoom('NEW234'));
  act(() => port.request.mock.calls[1][3](null, { ok: false, error: 'Room is full.' }));
  await act(async () => {
    navigation.reject(new Error('sensitive'));
    await pending;
  });
  expect(session.error).toBe('Room is full.');
});

it('uses the submitted host name and ignores a cancelled modal draft', async () => {
  await act(async () => session.createSession(null, 'full', undefined, { displayName: ' Host alias ' }));
  expect(port.request.mock.calls[0][1].displayName).toBe('Host alias');
  expect(session.displayName).toBe('Host alias');
});
