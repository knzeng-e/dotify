import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ArtistMonth } from './ArtistMonth';
import { ReviewDialog } from './ReviewDialog';
import { subscriptionDate, TrackCoverage } from './SubscriptionCoverage';
import { buyAlbum, compose, publishAlbum, reviewAlbum } from './editions';
import { activate, begin, buySingle, publish, quote, reconcile, reserve, reviewSingle, type Terms } from './month';
import { demoTracks, initialPilot, pilotNow, switchListener, usePilot } from './pilot';

vi.mock('../../components/Dialog', () => ({ Dialog: ({ children }: { children: ReactNode }) => children }));
vi.mock('./pilot', async importOriginal => ({ ...(await importOriginal<typeof import('./pilot')>()), usePilot: vi.fn(), pilotNow: vi.fn() }));

it('shows the retiring title and its own end before renewal, on the profile and during playback', () => {
  const state = initialPilot();
  switchListener(state, 'Ari');
  const {
    book,
    offers: [, offer]
  } = state;
  const [shore, sea] = offer.releases;
  const start = Date.UTC(2027, 0, 31, 20);
  const end = Date.UTC(2027, 1, 28, 20);
  const now = start + 1000;
  vi.mocked(usePilot).mockReturnValue(state);
  vi.mocked(pilotNow).mockReturnValue(now);
  const profile = () => renderToStaticMarkup(<ArtistMonth artist={offer.artist} play={vi.fn()} />);
  const caption = (id: string) => renderToStaticMarkup(<TrackCoverage track={demoTracks(state).find(track => track.hash === id)!} />);
  const settle = (terms: Terms, id: string) => {
    begin(book, offer, terms, id, terms.reviewedAt);
    reconcile(book, { ...terms, id, finality: 'final' });
    activate(book, offer, id, terms.reviewedAt);
  };
  reserve(book, 500);
  settle(quote(book, offer, start), 'first');
  expect(caption(shore.id)).toBe('');
  vi.mocked(pilotNow).mockReturnValue(end - 60_001);
  expect(caption(shore.id)).toBe('');
  vi.mocked(pilotNow).mockReturnValue(end - 60_000);
  expect(caption(shore.id)).toContain('role="status"');
  state.reminders.push(offer.artist);
  vi.mocked(pilotNow).mockReturnValue(end - 86_400_000);
  expect(caption(shore.id)).toContain('month-track-coverage is-ending');
  state.reminders.pop();
  vi.mocked(pilotNow).mockReturnValue(now);
  publish(book, offer, { ...shore, mode: 'classic', price: 50 }, now);
  const terms = quote(book, offer, now);
  const review = renderToStaticMarkup(<ReviewDialog state={state} offer={offer} review={{ kind: 'month', terms }} close={vi.fn()} />);
  const ends = 'Included with your subscription until Feb 28, 2027, 20:00 UTC.';
  expect(review).toContain('Le large and new additions');
  expect(review).toContain('Not in this renewal');
  expect(review).toContain('Bord de mer</strong> · ' + ends);
  expect(review.indexOf(ends)).toBeLessThan(review.indexOf('Confirm simulated payment'));
  settle(terms, 'renewal');
  expect(profile()).toContain('Bord de mer</strong> · ' + ends);
  expect(profile()).toContain('Le large</strong> · Subscription · Active until Mar 31, 2027, 20:00 UTC');
  expect(caption(shore.id)).toContain(ends);
  expect(caption(sea.id)).toContain('Mar 31, 2027, 20:00 UTC');
  expect(caption(shore.id)).not.toContain('with your copy');
  buySingle(book, offer, reviewSingle(book, offer, shore.id));
  expect(caption(shore.id)).toContain(ends + ' You can still listen with your copy.');
  vi.mocked(pilotNow).mockReturnValue(end);
  expect(caption(shore.id)).toBe('');
  expect(profile()).not.toContain(ends);
  expect(profile()).toContain('Purchased · yours while the track is available');
  expect(subscriptionDate(end, 'fr-FR')).toBe('28 févr. 2027 à 20:00 UTC');
});

it.each([
  ['free', true, 1, 'Now free for everyone'],
  ['human-free', true, 1, 'Now requires Lite or Full verification'],
  ['human-free', true, 2, 'Now requires Full verification'],
  ['subscription', false, 2, 'Withdrawn from the catalog']
] as const)('discloses a previous selection with a new rule: %s, active %s, level %s', (mode, active, level, explanation) => {
  const state = initialPilot();
  const {
    book,
    offers: [, offer]
  } = state;
  const [shore] = offer.releases;
  const start = Date.UTC(2027, 0, 31, 20);
  vi.mocked(usePilot).mockReturnValue(state);
  vi.mocked(pilotNow).mockReturnValue(start + 3);
  reserve(book, 500);
  const terms = quote(book, offer, start);
  begin(book, offer, terms, 'first', start);
  reconcile(book, { ...terms, id: 'first', finality: 'final' });
  activate(book, offer, 'first', start);
  publish(book, offer, { ...shore, mode, active, level }, start + 1);
  const renewal = quote(book, offer, start + 2);
  const review = renderToStaticMarkup(<ReviewDialog state={state} offer={offer} review={{ kind: 'month', terms: renewal }} close={vi.fn()} />);
  expect(review).toContain('Bord de mer</strong> · ' + explanation);
  expect(review).not.toContain('Included with your subscription until');
  expect(review.indexOf(explanation)).toBeLessThan(review.indexOf('Confirm simulated payment'));
});

it('keeps the copy verification prompt visible while the month still allows playback', () => {
  const state = initialPilot();
  const {
    book,
    offers: [offer]
  } = state;
  const [, track, , proof] = offer.releases;
  const start = Date.UTC(2027, 0, 31, 20);
  vi.mocked(usePilot).mockReturnValue(state);
  vi.mocked(pilotNow).mockReturnValue(start + 2);
  reserve(book, 500);
  const album = compose(offer, 'Rives', [proof.id, track.id], 100, [proof.id]);
  publishAlbum(offer, album);
  buyAlbum(book, offer, reviewAlbum(book, offer, album.id), true);
  publish(book, offer, { ...proof, mode: 'subscription' }, start);
  const terms = quote(book, offer, start);
  begin(book, offer, terms, 'first', start);
  reconcile(book, { ...terms, id: 'first', finality: 'final' });
  activate(book, offer, 'first', start);
  publish(book, offer, { ...proof, mode: 'classic', price: 50 }, start + 1);
  const profile = () => renderToStaticMarkup(<ArtistMonth artist={offer.artist} play={vi.fn()} />);
  expect(profile()).toContain('Verify to listen with your copy');
  expect(profile()).not.toContain('You can still listen with your copy.');
  book.level = 1;
  expect(profile()).toContain('You can still listen with your copy.');
});
