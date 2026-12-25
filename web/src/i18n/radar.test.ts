import { describe, expect, it } from 'vitest';
import { roomDistanceLabel } from '../components/RoomRadar';
import { discoveryPresenceLabel } from '../features/rooms/roomDiscoveryPresentation';
import { localizedPresence, useDiscoveryCopy } from './discovery';
import { useRadarCopy } from './radar';

describe('room discovery in French and English', () => {
  it('preserves distance and presence bands without inventing a precise location or count', () => {
    const fr = useDiscoveryCopy.forLanguage('fr');
    expect(roomDistanceLabel({ scope: 'nearby', distanceBand: '5–10 km' }, fr)).toBe('≈ 5-10 km');
    expect(roomDistanceLabel({ scope: 'nearby' }, fr)).toBe('À proximité');
    expect(roomDistanceLabel({ scope: 'worldwide', distanceBand: null }, fr)).toBe('Partout');
    expect(roomDistanceLabel({ scope: 'worldwide', distanceBand: null })).toBe('Worldwide');
    expect(localizedPresence(fr, discoveryPresenceLabel({ presence: '4–9' }))).toBe('4-9 ici');
    expect(localizedPresence(fr, discoveryPresenceLabel({ presence: '4–9', listenerCount: 4 }))).toBe('5 à l’écoute');
  });

  it('distinguishes a host from a listener without translating the room name or artist', () => {
    const fr = useRadarCopy.forLanguage('fr');
    const en = useRadarCopy.forLanguage('en');
    const values = { name: 'Hidden rooms', artist: 'Radar {name}' };
    expect(fr('Inspect your room: {name}, {artist}', values)).toBe('Découvrir ta salle : Hidden rooms, Radar {name}');
    expect(fr('Inspect room you’re in: {name}, {artist}', values)).toBe('Découvrir la salle où tu écoutes : Hidden rooms, Radar {name}');
    expect(en('Inspect room you’re in: {name}, {artist}', values)).toBe('Inspect room you’re in: Hidden rooms, Radar {name}');
    expect(fr('Retry in {seconds}s', { seconds: 12 })).toBe('Réessayer dans 12 s');
  });
});
