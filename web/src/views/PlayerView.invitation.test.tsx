import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { guestPermissionMessage, usePlayerCopy } from '../i18n/player';
import { PlayerView } from './PlayerView';

// Exercise the real ordering and transport markup without mounting media or a wallet.
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>();
  return { ...react, useLayoutEffect: react.useEffect };
});
vi.mock('../components/PlayerSleeves', () => ({ PlayerSleeves: () => null }));
vi.mock('../components/ArtistDonationButton', () => ({ ArtistDonationButton: () => <button>Tip this track</button> }));
vi.mock('../components/PlayerAccountButton', () => ({ PlayerAccountButton: () => <button>Connect account</button> }));
vi.mock('../app/providers/SessionProvider', () => ({}));
vi.mock('../app/providers', () => ({
  useCatalogContext: () => state.catalog,
  useSessionContext: () => state.session,
  usePlaybackContext: () => ({ playback: state.playback }),
  useUiFeedback: () => ({}),
  useNavigation: () => ({})
}));

const first = {
  id: 'runtime:first',
  hash: 'first',
  title: 'First catalogue track',
  artist: 'Artist',
  source: 'artist',
  accessMode: 'classic',
  description: 'Unrelated story'
};

type Scenario = {
  joining?: boolean;
  browser?: boolean;
  solo?: 'none' | 'paused' | 'playing' | 'source' | 'selection' | 'failed';
  status?: string;
};

function fixture({ joining = false, browser = false, solo = 'none', status = 'Join failed' }: Scenario = {}) {
  const canUseTransport = solo === 'playing' || solo === 'paused';
  const audioStatus = { none: 'idle', paused: 'ready', playing: 'playing', source: 'preparing', selection: 'preparing', failed: 'no-audio' };
  return {
    session: {
      roomId: '',
      mode: 'host',
      sessionAction: joining ? 'joining' : 'idle',
      sessionStatus: status,
      error: guestPermissionMessage.WebRtc,
      productHostWebRtcUnavailable: browser,
      openRoomInBrowser: vi.fn(),
      listeners: [],
      socketRef: { current: null }
    },
    catalog: {
      selectedTrackId: first.id,
      trackInfo: first,
      allCatalogTracks: [first],
      catalogTracks: [first],
      artistReleaseIds: new Set(),
      catalogAccessByTrackId: { [first.id]: solo !== 'none' },
      audioSource: canUseTransport ? 'blob:solo' : null,
      audioSourcePending: solo === 'source',
      trackSelectionPending: solo === 'selection',
      playbackFailure: solo === 'failed' ? { trackId: first.id, kind: 'audio-unavailable' } : null
    },
    playback: { canUseTransport, status: audioStatus[solo], transport: { playing: solo === 'playing', currentTime: 0, duration: 10 } }
  };
}

let state: ReturnType<typeof fixture>;
function render(options?: Scenario) {
  state = fixture(options);
  return renderToStaticMarkup(<PlayerView terms={{}} onShowJoinModal={vi.fn()} onShowCreateModal={vi.fn()} />);
}

it.each([true, false])('keeps the first catalogue release out of a cold invitation (joining=%s)', joining => {
  const html = render({ joining });
  expect(html).toContain('data-testid="room-join-feedback"');
  expect(html.match(/Back to Music/g)).toHaveLength(1);
  expect(html).not.toMatch(/player-stage|First catalogue track|Unrelated story|Unlock listening|Tip this track|Connect account/);
  if (joining) {
    expect(html).toContain('role="status">Joining the room…');
    expect(html).not.toMatch(/session-error|Try another room|role="alert"/);
  } else {
    expect(html).toContain('Couldn’t join the room');
    expect(html).toContain(guestPermissionMessage.WebRtc);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Try another room');
    expect(html).not.toContain('Open Dotify in browser');
  }
});

it('keeps Pause available and reports the solo source accurately while joining', () => {
  const html = render({ joining: true, solo: 'playing' });
  expect(html).toContain('Joining the room…');
  expect(html).toContain('aria-label="Pause"');
  expect(html).toContain('>Playing</span>');
  expect(html).not.toMatch(/Joining live audio|session-error/);
});

it.each(['playing', 'paused', 'source', 'selection', 'failed'] as const)('shows recovery before the existing solo player when %s', solo => {
  const html = render({ solo });
  expect(html.match(/data-testid="session-error"/g)).toHaveLength(1);
  expect(html.indexOf('session-error')).toBeLessThan(html.indexOf('player-stage'));
  expect(html).toContain('Playback controls');
  expect(html.match(/Back to Music/g)).toHaveLength(1);
  if (solo === 'failed') expect(html).toContain('data-testid="playback-failure"');
});

it('retains the browser action when the Product host lacks WebRTC', () => {
  expect(render({ browser: true })).toContain('Open Dotify in browser');
});

it('keeps host failures and ordinary access prompts outside invitation recovery', () => {
  const html = render({ status: 'Error' });
  expect(html).not.toContain('room-join-feedback');
  expect(html).toContain('Try opening a room again');
  expect(html).toContain('Unlock listening');
});

it('explains invitation progress and failure in French', () => {
  const t = usePlayerCopy.forLanguage('fr');
  expect(t('Joining the room…')).toBe('Connexion à la salle…');
  expect(t('Couldn’t join the room')).toBe('Impossible de rejoindre la salle');
  expect(t('Try another room')).toBe('Essayer une autre salle');
  expect(t('Back to Music')).toBe('Retour à la musique');
});

it.each(['Error', 'Join failed'] as const)('offers a single room decision above a playing track after %s', status => {
  const html = render({ status, solo: 'playing' });
  expect(html).not.toContain('solo-room-invite');
  expect(html).toContain(status === 'Error' ? 'Try opening a room again' : 'Try another room');
  expect(html.match(/data-testid="session-error"/g)).toHaveLength(1);
  expect(html.indexOf('session-error')).toBeLessThan(html.indexOf('player-stage'));
  expect(html).toContain('aria-label="Pause"');
});
