import { describe, expect, it } from 'vitest';
import type { CatalogTrack } from '../../shared/types';
import { listeningTerms } from './listeningTerms';

const record = {
  id: 'runtime:hash',
  source: 'artist',
  active: true,
  accessMode: 'classic',
  priceDot: '1.40',
  pricePlanck: 1400000000000000000n
} as CatalogTrack;
const terms = (track: Partial<CatalogTrack>, granted: boolean, current = true, guest = false) =>
  listeningTerms({ ...record, ...track }, { [record.id]: granted }, 'PAS', current, guest);

describe('listening terms across Music and the artist profile', () => {
  it('offers the artist a direct listening action before playback authorization and keeps guests on the live stream', () => {
    for (const accessMode of ['classic', 'human-free', 'free', 'subscription'] as const) {
      const track = { ...record, accessMode };
      const denied = { [record.id]: false };
      expect(listeningTerms(track, denied, 'PAS', true, false, false, true)).toEqual({
        status: 'known',
        canPlay: true,
        ownRelease: true,
        short: 'Your track',
        description: 'Your track'
      });
      expect(listeningTerms(track, denied, 'PAS', true, true, false, true)).toMatchObject({ canPlay: false, short: 'Your track' });
      expect(denied[record.id]).toBe(false);
    }
    expect(listeningTerms(record, {}, '', false, false, false, true)).toMatchObject({ canPlay: true, short: 'Your track', status: 'retry' });
    expect(listeningTerms({ ...record, active: false }, {}, 'PAS', true, false, false, true)).toMatchObject({ canPlay: false, status: 'unavailable' });
  });

  it('offers a check for a recorded Classic payment without promising access or asking to pay again', () => {
    for (const guest of [false, true]) {
      expect(listeningTerms(record, { [record.id]: false }, 'PAS', true, guest, true)).toMatchObject({
        paymentRecorded: true,
        canPlay: false,
        short: 'Payment recorded',
        description: 'Payment recorded · Access not verified'
      });
    }
    expect(listeningTerms(record, {}, 'PAS', false, false, true)).toMatchObject({ paymentRecorded: true, canPlay: false, status: 'unconfirmed' });
    expect(listeningTerms(record, { [record.id]: true }, 'PAS', true, false, true)).toMatchObject({ canPlay: true, short: 'Unlocked' });
  });

  it('keeps a guest on inspection even if the same account could play solo', () => {
    expect(terms({}, true, true, true)).toMatchObject({ canPlay: false, description: 'Solo listening, 1.40 PAS' });
    expect(terms({ accessMode: 'free' }, true, true, true)).toMatchObject({ canPlay: false, short: 'Free' });
    expect(terms({}, true)).toMatchObject({ canPlay: true, short: 'Unlocked' });
    expect(terms({}, false)).toMatchObject({ canPlay: false, short: '1.40 PAS' });
  });

  it('does not convert a failed Free check into a playback promise, price or purchase', () => {
    expect(terms({ accessMode: 'free' }, false)).toEqual({
      canPlay: false,
      status: 'retry',
      short: 'Check terms',
      description: 'Listening terms not confirmed'
    });
    expect(terms({ accessMode: 'free' }, true)).toMatchObject({ canPlay: true, short: 'Free' });
    expect(terms({ accessMode: 'human-free' }, false)).toMatchObject({ canPlay: false, short: 'Polkadot verification' });
    expect(terms({ accessMode: 'human-free' }, true)).toMatchObject({ canPlay: true, short: 'Unlocked' });
    expect(terms({ accessMode: 'subscription' }, false)).toMatchObject({ canPlay: false, short: 'Artist subscription' });
  });

  it('does not quote stale data, missing units, inconsistent amounts or an unresolved policy', () => {
    for (const result of [
      terms({}, true, false),
      terms({ accessMode: 'free' }, true, false),
      terms({ priceDot: '0', pricePlanck: 0n }, true),
      terms({ priceDot: '1.41' }, false),
      terms({ priceDot: '0.0000000000000000001' }, false),
      terms({ priceDot: 'unknown' }, false),
      terms({ accessMode: undefined }, true),
      terms({ id: 'unqualified' }, true),
      listeningTerms(record, {}, 'PAS', true, false),
      listeningTerms(record, { [record.id]: true }, '', true, false)
    ]) {
      expect(result).toEqual({ canPlay: false, status: 'unconfirmed', short: 'Check terms', description: 'Listening terms not confirmed' });
    }
    expect(terms({ active: false }, true)).toMatchObject({ canPlay: false, status: 'unavailable' });
  });
});
