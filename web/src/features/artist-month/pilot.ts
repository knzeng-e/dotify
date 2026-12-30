import { useSyncExternalStore } from 'react';
import type { AccessMode, CatalogTrack } from '../../shared/types';
import { access, copyOrigin, forSale, type Book, type Offer, type Release } from './month';

import { authorizeDownload, hasProof, listeningProof, type reviewDownload } from './editions';
import { pilotEnabled } from './mode';
export { pilotEnabled };
const storageKey = 'dotify.artist-month.simulation.v2';
export type Pilot = {
  otherBooks?: Record<string, Book & { following?: string[]; reminders?: string[] }>;
  book: Book;
  offers: Offer[];
  following: string[];
  offset: number;
  reminders: string[];
};
const hex = (n: number, size = 40): `0x${string}` => ('0x' + n.toString(16).padStart(size, '0')) as `0x${string}`;
function release(n: number, title: string, mode: AccessMode, active = true): Release {
  return { id: hex(n, 64), title, mode, active, price: mode === 'classic' || n === 2 ? 50 : 0, level: 1 };
}
function artist(n: number, name: string, price: number, releases: Release[]): Offer {
  return {
    name,
    artist: hex(7100 + n),
    runtime: hex(8100 + n),
    price,
    publicScene: n === 1 ? 'Libreville' : undefined,
    recipient: name + ' Studio',
    revision: 1,
    releases,
    split: { recording: 7500, work: 2500, accepted: true }
  };
}
export function initialPilot(): Pilot {
  return {
    offers: [
      artist(1, 'Naya', 200, [
        release(1, 'Estuaire', 'free'),
        release(2, 'Plein ciel', 'subscription'),
        release(3, 'Sur le quai', 'classic'),
        release(4, 'Les voix du soir', 'human-free'),
        release(5, 'L’aube à Libreville', 'subscription', false)
      ]),
      artist(2, 'Sola', 100, [release(6, 'Bord de mer', 'subscription'), release(7, 'Le large', 'subscription')])
    ],
    book: { payer: 'demo-listener', proofOwner: 'demo-listener', main: 500, credit: 0, purchases: [], level: 0, orders: [] },
    offset: 0,
    following: [],
    reminders: []
  };
}
// The wallet switch is confined to this local simulation. Balances, proofs,
// subscriptions and receipts stay with each listener. Copies move between them.
export const listeners = ['demo-listener', 'Ari', 'Lou'] as const;
export function switchListener(state: Pilot, to: string) {
  const current = state.book;
  if (to === current.payer || !listeners.some(id => id === to) || !listeners.some(id => id === current.payer)) throw Error('Check access first.');
  const saved = (state.otherBooks ??= {});
  const next = saved[to] ?? { payer: to, proofOwner: to, level: 0, orders: [], purchases: [], main: 500, credit: 0 };
  if (next.payer !== to) throw Error('Check access first.');
  const { copies, ...wallet } = current;
  saved[current.payer] = { ...wallet, following: state.following, reminders: state.reminders };
  delete saved[to];
  const { following = [], reminders = [], ...rest } = next;
  state.book = { ...rest, copies };
  state.following = following;
  state.reminders = reminders;
}

// Only the rehearsal uses this browser storage. Never overwrite another
// change (including a transfer) using a snapshot from before an async read.
let persisted = pilotEnabled ? (sessionStorage.getItem(storageKey) ?? null) : null;
let snapshot: Pilot | null = pilotEnabled ? (persisted ? JSON.parse(persisted) : initialPilot()) : null;
let needsReload = false;
class StaleSession extends Error {
  constructor() {
    super('This session changed. Reload to see the latest balance.');
  }
}
function currentSession() {
  if (needsReload) return false;
  try {
    if ((sessionStorage.getItem(storageKey) ?? null) === persisted) return true;
  } catch {
    // An unreadable balance must not be used to approve the next action.
  }
  needsReload = true;
  return false;
}
function uncertain() {
  needsReload = true;
  return 'uncertain' as const;
}
const watchers = new Set<() => void>();
function subscribe(notify: () => void) {
  watchers.add(notify);
  return () => {
    watchers.delete(notify);
  };
}
export const usePilot = () => useSyncExternalStore(subscribe, () => snapshot);
export const pilotNow = () => Date.now() + (snapshot?.offset ?? 0);
function persist(next: Pilot) {
  const saved = JSON.stringify(next);
  if (!currentSession()) throw new StaleSession();
  sessionStorage.setItem(storageKey, saved);
  persisted = saved;
  if (!currentSession()) throw new StaleSession();
  return saved;
}
export function change(update: (state: Pilot, now: number) => void) {
  if (!snapshot) throw Error('Rehearsal unavailable.');
  if (!currentSession()) throw new StaleSession();
  const previous = snapshot;
  const next = structuredClone(previous);
  update(next, pilotNow());
  if (previous !== snapshot) throw new StaleSession();
  persist(next);
  snapshot = next;
  watchers.forEach(notify => notify());
}

// Persist the slot before asking the browser to save. A synchronous refusal
// can undo this reservation only while it is still the exact current state.
// The browser cannot confirm a completed write to the listener's disk.
export function dispatchDownload(
  offer: Offer,
  reviewed: ReturnType<typeof reviewDownload>,
  launch: () => void
): 'started' | 'storage' | 'unavailable' | 'uncertain' {
  const previous = snapshot;
  if (!previous) throw Error('Rehearsal unavailable.');
  if (!currentSession()) return 'uncertain';
  const next = structuredClone(previous);
  const matches = next.offers.filter(o => o.artist === offer.artist && o.runtime === offer.runtime);
  if (matches.length !== 1) throw Error('Download unavailable.');
  authorizeDownload(next.book, matches[0], reviewed);
  let reservation: string;
  try {
    reservation = persist(next);
    snapshot = next;
  } catch {
    return currentSession() ? 'storage' : 'uncertain';
  }
  try {
    launch();
    return 'started';
  } catch {
    try {
      if (snapshot !== next || JSON.stringify(next) !== reservation || persisted !== reservation) return uncertain();
      persist(previous);
      snapshot = previous;
      return 'unavailable';
    } catch {
      return uncertain();
    }
  } finally {
    watchers.forEach(notify => notify());
  }
}

export function artistPortrait(artist: string) {
  return artist === hex(7101) ? '/src/assets/lagon/le-fil-square.webp' : '/src/assets/lagon/sunset.webp';
}

const sleeveByRelease: Record<string, string> = {
  [hex(1, 64)]: 'estuaire',
  [hex(2, 64)]: 'plein-ciel',
  [hex(3, 64)]: 'sur-le-quai',
  [hex(7, 64)]: 'le-large'
};

export function demoTracks(state: Pilot): CatalogTrack[] {
  return state.offers.flatMap(offer =>
    offer.releases.map(
      (r): CatalogTrack => ({
        id: offer.runtime + ':' + r.id,
        source: 'artist',
        zone: 'Studio',
        active: r.active,
        title: r.title,
        artist: offer.name,
        artistAddress: offer.artist as `0x${string}`,
        hash: r.id as `0x${string}`,
        accessMode: r.mode,
        personhoodLevel: r.level === 1 ? 'DIM1' : 'DIM2',
        royaltySplits: [],
        royaltyBps: 0,
        priceDot: '0',
        localUrl: '/e2e/fixtures/continuity-tone.mp3?release=' + r.id,
        encrypted: false,
        audioRef: '',
        imageRef: sleeveByRelease[r.id] ? '/src/features/artist-month/art/' + sleeveByRelease[r.id] + '.svg' : artistPortrait(offer.artist),
        durationLabel: 'Demo',
        bulletinRef: '',
        metadataRef: '',
        description: 'Local rehearsal · synthetic audio'
      })
    )
  );
}
// Display only. The catalog still authorizes each playback separately.
export function pilotAccessLabel(track: CatalogTrack, granted: boolean) {
  if (!snapshot || !track.active) return undefined;
  const offer = snapshot.offers.find(o => o.artist === track.artistAddress && track.id === o.runtime + ':' + track.hash);
  const release = offer?.releases.find(r => r.active && r.id === track.hash);
  if (!offer || !release) return undefined;
  const origin = copyOrigin(snapshot.book, offer, release);
  if (origin) {
    if (granted) return origin;
    if (listeningProof(snapshot.book, offer, release)) return 'Verification needed';
  }
  if (release.mode === 'human-free' && hasProof(snapshot.book, release.level) && granted) return 'Verified';
  if (granted && release.mode !== 'free') return 'Included this month';
  if (release.mode === 'subscription') return forSale(release) ? 'Month or single' : 'Artist subscription';
  if (release.mode === 'human-free') return 'Free with verification';
  return undefined;
}

export function pilotAccess(track: CatalogTrack) {
  if (!snapshot || !currentSession() || track.encrypted || track.audioRef || track.localUrl !== '/e2e/fixtures/continuity-tone.mp3?release=' + track.hash)
    return false;
  const offer = snapshot.offers.find(o => o.artist === track.artistAddress && track.id === o.runtime + ':' + track.hash);
  return Boolean(offer && access(snapshot.book, offer, track.hash, pilotNow()));
}
