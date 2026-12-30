import { describe, it, expect } from 'vitest';
import { initialPilot, switchListener } from './pilot';
import { access, activate, begin, buySingle, quote, reconcile, reserve, publish } from './month';
import {
  compose,
  publishAlbum,
  reviewAlbum,
  buyAlbum,
  handOver,
  reviewDownload,
  authorizeDownload,
  remaining,
  reviewExtension,
  extend,
  holderOffer,
  benefitReview,
  redeemBenefit,
  owns,
  listed
} from './editions';

function setup() {
  const state = initialPilot();
  const {
    book,
    offers: [offer]
  } = state;
  reserve(book, 500);
  const [free, dual, classic, human, sub] = offer.releases;
  publish(book, offer, { ...sub, active: true }, 0);
  const ids = [classic, dual, human, sub, free].map(r => r.id);
  const album = compose(offer, 'Entre deux rives', ids, 100, [classic.id, human.id, sub.id]);
  publishAlbum(offer, album);
  const buy = () => buyAlbum(state.book, offer, reviewAlbum(state.book, offer, album.id));
  return { state, book, offer, free, dual, classic, human, sub, album, ids, buy };
}
describe('Artist editions · local rehearsal', () => {
  it('keeps a standing benefit and a one-time event separate from the download balance and current wallet', () => {
    const { state, offer, buy } = setup();
    const copy = buy();
    const read = () => benefitReview(state.book, offer, copy.id)!;
    offer.holderOffer = 'Concert';
    const credit = state.book.credit;
    redeemBenefit(state.book, offer, read());
    redeemBenefit(state.book, offer, read());
    expect(read().used).toBe(false);
    offer.holderUse = 'event';
    offer.holderEvent = 1;
    const stale = read();
    handOver(state.book, copy, 'Ari');
    switchListener(state, 'Ari');
    expect(() => redeemBenefit(state.book, offer, stale)).toThrow();
    const valid = read();
    redeemBenefit(state.book, offer, valid);
    expect(() => redeemBenefit(state.book, offer, valid)).toThrow();
    offer.holderOffer = 'Concert · 20h';
    expect(read().used).toBe(true);
    handOver(state.book, copy, 'demo-listener');
    switchListener(state, 'demo-listener');
    expect(read().used).toBe(true);
    expect(state.book.credit).toBe(credit);
    expect(copy.songs[0].used).toBe(0);
    offer.holderEvent = 2;
    expect(read().used).toBe(false);
  });
  it('mints one album copy with an explicit track list, never a set of independently transferable singles', () => {
    const { book, offer, album, dual, classic, human, sub, free } = setup();
    const review = reviewAlbum(book, offer, album.id);
    const c = buyAlbum(book, offer, review);
    expect(book.credit).toBe(400);
    expect(book.copies).toHaveLength(1);
    expect(book.purchases).toHaveLength(0);
    expect(c.songs.map(s => s.id)).toEqual([classic.id, human.id, sub.id]);
    expect(access(book, offer, sub.id, 0)).toBe(true);
    expect(access(book, offer, dual.id, 0)).toBe(false);
    expect(access(book, offer, human.id, 0)).toBe(false);
    expect(access(book, offer, free.id, 0)).toBe(true);
    for (const id of [dual.id, free.id]) expect(() => reviewDownload(book, offer, c.id, id)).toThrow();
    expect(() => buyAlbum(book, offer, review)).toThrow();
    expect(() => buySingle(book, offer, classic.id, classic.price, offer.revision)).toThrow();
    expect(book.credit).toBe(400);
  });
  it('allows the included subscription track without a month while Full remains personal to each holder', () => {
    const { state, book, offer, human, sub } = setup();
    publish(book, offer, { ...human, level: 2 }, 10);
    const album = compose(offer, 'Deux rives', [human.id, sub.id], 100, [human.id, sub.id]);
    publishAlbum(offer, album);
    const copy = buyAlbum(book, offer, reviewAlbum(book, offer, album.id));
    const download = (id: string) => authorizeDownload(state.book, offer, reviewDownload(state.book, offer, copy.id, id));
    expect(sub.price).toBe(0);
    expect(book.orders).toHaveLength(0);
    download(sub.id);
    book.level = 1;
    expect(() => download(human.id)).toThrow(/Verify/);
    book.level = 2;
    download(human.id);
    handOver(book, copy, 'Ari');
    switchListener(state, 'Ari');
    expect(state.book.orders).toHaveLength(0);
    expect(() => download(human.id)).toThrow(/Verify/);
    download(sub.id);
    expect(copy.songs.map(remaining)).toEqual([3, 2]);
  });
  it('keeps subscriptions separate before and after purchase, transfer and expiry', () => {
    const { book, offer, buy, sub } = setup();
    const terms = quote(book, offer, 10);
    begin(book, offer, terms, 'month', 10);
    reconcile(book, { ...terms, id: 'month', finality: 'final' });
    activate(book, offer, 'month', 10);
    expect(access(book, offer, sub.id, 11)).toBe(true);
    expect(book.copies).toBeUndefined();
    expect(() => reviewDownload(book, offer, 'month', sub.id)).toThrow();
    const c = buy();
    expect(access(book, offer, sub.id, terms.end)).toBe(true);
    handOver(book, c, 'Ari');
    expect(access(book, offer, sub.id, 11)).toBe(true);
    expect(access(book, offer, sub.id, terms.end)).toBe(false);
    expect(() => reviewDownload(book, offer, c.id, sub.id)).toThrow();
  });
  it('isolates holder proofs and rechecks them before issuing or charging, even after a transfer back', () => {
    const { offer, book, buy, state, human } = setup();
    const c = buy();
    const review = () => reviewDownload(state.book, offer, c.id, human.id);
    book.level = 1;
    const stale = review();
    state.reminders.push(offer.artist);
    state.following.push(offer.artist);
    book.level = 0;
    expect(() => authorizeDownload(book, offer, stale)).toThrow(/Verify/);
    book.level = 2;
    authorizeDownload(book, offer, review());
    const another = review();
    handOver(book, c, 'Ari');
    switchListener(state, 'Ari');
    expect(state.book.credit).toBe(0);
    expect(state.reminders).toEqual([]);
    expect(state.following).toEqual([]);
    expect(access(state.book, offer, human.id, 1)).toBe(false);
    expect(() => review()).toThrow(/Verify/);
    state.book.level = 2;
    state.book.proofOwner = book.payer;
    expect(() => review()).toThrow(/Verify/);
    state.book.proofOwner = 'Ari';
    expect(review().left).toBe(3);
    handOver(state.book, c, book.payer);
    switchListener(state, book.payer);
    expect(() => authorizeDownload(state.book, offer, another)).toThrow();
    expect(review().left).toBe(3);
    expect(state.book.credit).toBe(400);
    expect(state.reminders).toEqual([offer.artist]);
    expect(state.following).toEqual([offer.artist]);
    publish(state.book, offer, { ...human, level: 2 }, 10);
    state.book.level = 1;
    expect(() => review()).toThrow();
    expect(listed(offer, offer.albums![0])).toBe(false);
  });
  it('ties 4 slots to each recording and copy with no transfer cap or reset, even after exhaustion', () => {
    const { book, state, offer, classic, sub, buy } = setup();
    offer.holderOffer = 'Concert · tarif préférentiel';
    const c = buy();
    const get = () => reviewDownload(state.book, offer, c.id, classic.id);
    const old = structuredClone(c);
    const first = get();
    authorizeDownload(book, offer, first);
    expect(() => authorizeDownload(book, offer, first)).toThrow();
    expect(() => handOver(book, old, 'Lou')).toThrow();
    for (let i = 0; i < 8; i++) {
      const to = ['Ari', 'Lou', 'demo-listener'][i % 3];
      const before = get().left;
      handOver(state.book, c, to);
      expect(holderOffer(state.book, offer, c.id)).toBeUndefined();
      switchListener(state, to);
      expect(get().left).toBe(before);
      if (i < 3) authorizeDownload(state.book, offer, get());
    }
    expect(c.transfers).toBe(8);
    expect(get().left).toBe(0);
    expect(() => authorizeDownload(state.book, offer, get())).toThrow(/No downloads/);
    expect(access(state.book, offer, classic.id, 10)).toBe(true);
    expect(holderOffer(state.book, offer, c.id)).toBe(offer.holderOffer);
    expect(reviewDownload(state.book, offer, c.id, sub.id).left).toBe(4);
  });
  it('recharges one exhausted recording for a reviewed amount, without replay or a new copy', () => {
    const { book, offer, buy, classic, sub } = setup();
    const c = buy();
    offer.extensionPrice = 20;
    const recharge = () => reviewExtension(book, offer, c.id, classic.id);
    expect(() => recharge()).toThrow();
    authorizeDownload(book, offer, reviewDownload(book, offer, c.id, sub.id));
    for (let i = 0; i < 4; i++) authorizeDownload(book, offer, reviewDownload(book, offer, c.id, classic.id));
    const order = recharge();
    offer.extensionPrice = 30;
    expect(() => extend(book, offer, order)).toThrow();
    expect(book.credit).toBe(400);
    const review = recharge();
    extend(book, offer, review);
    expect(() => extend(book, offer, review)).toThrow();
    expect(book.credit).toBe(370);
    expect(book.extensions).toEqual([review]);
    expect(book.copies).toHaveLength(1);
    expect(remaining(c.songs[0])).toBe(4);
    expect(c.songs[0].used).toBe(4);
    expect(reviewDownload(book, offer, c.id, sub.id).left).toBe(3);
    for (let i = 0; i < 4; i++) authorizeDownload(book, offer, reviewDownload(book, offer, c.id, classic.id));
    expect(() => extend(book, offer, review)).toThrow();
    handOver(book, c, 'Lou');
    expect(() => extend(book, offer, review)).toThrow();
  });
  it('guards the final review against changed prices, inclusion, duplicates, inactive tracks and cross-artist substitutions', () => {
    const { book, offer, album, ids, classic, state, free } = setup();
    expect(() => compose(offer, 'a', ids, 1, [free.id])).toThrow();
    expect(() => compose(offer, 'a', [classic.id, classic.id], 1)).toThrow();
    expect(() => compose(offer, 'a', ids, 1, [classic.id, classic.id])).toThrow();
    expect(() => publishAlbum(offer, { ...album, title: 'different' })).toThrow();
    expect(() => publishAlbum(offer, compose(offer, album.title, ids, 1, album.included))).toThrow();
    const review = reviewAlbum(book, offer, album.id);
    expect(() => buyAlbum(book, state.offers[1], review)).toThrow();
    offer.albums![0].price++;
    expect(() => buyAlbum(book, offer, review)).toThrow();
    const replacement = reviewAlbum(book, offer, album.id);
    publish(book, offer, { ...classic, active: false }, 0);
    expect(() => buyAlbum(book, offer, replacement)).toThrow();
    expect(book.credit).toBe(500);
  });
  it('includes new subscription tracks for a paying listener while another account is selected', () => {
    const { state, book, offer, classic } = setup();
    const m = quote(book, offer, 10);
    begin(book, offer, m, 'next', 10);
    reconcile(book, { ...m, id: 'next', finality: 'final' });
    activate(book, offer, 'next', 10);
    switchListener(state, 'Ari');
    publish(state.book, offer, { ...classic, mode: 'subscription' }, 12, Object.values(state.otherBooks ?? {}));
    expect(access(state.book, offer, classic.id, 15)).toBe(false);
    switchListener(state, 'demo-listener');
    expect(access(state.book, offer, classic.id, 15)).toBe(true);
    expect(access(state.book, offer, classic.id, m.end)).toBe(false);
  });
  it('refuses an old checkout after a later transfer and requires an explicit new purchase', () => {
    const { book, offer, album } = setup();
    const quote = reviewAlbum(book, offer, album.id);
    const first = buyAlbum(book, offer, quote);
    handOver(book, first, 'Lou');
    expect(() => buyAlbum(book, offer, quote)).toThrow();
    const second = buyAlbum(book, offer, reviewAlbum(book, offer, album.id));
    expect(first.id).not.toBe(second.id);
    expect(book.credit).toBe(300);
  });
  it('keeps an original Full requirement after the public listening policy changes', () => {
    const { book, offer, human, sub } = setup();
    publish(book, offer, { ...human, level: 2 }, 10);
    const album = compose(offer, 'Echo', [human.id, sub.id], 10, [human.id, sub.id]);
    publishAlbum(offer, album);
    const c = buyAlbum(book, offer, reviewAlbum(book, offer, album.id));
    const review = () => reviewDownload(book, offer, c.id, human.id);
    publish(book, offer, { ...human, mode: 'free' }, 20);
    book.level = 1;
    expect(access(book, offer, human.id, 21)).toBe(true);
    expect(() => review()).toThrow(/Verify/);
    book.level = 2;
    expect(review().left).toBe(4);
    publish(book, offer, { ...human, active: false }, 30);
    expect(() => review()).toThrow(/unavailable/);
  });
  it('discloses overlap and keeps a separate purchased single after an album is transferred', () => {
    const { book, offer, album, classic } = setup();
    buySingle(book, offer, classic.id, classic.price, offer.revision);
    const review = reviewAlbum(book, offer, album.id);
    expect(review.existing).toEqual([classic.id]);
    const c = buyAlbum(book, offer, review);
    handOver(book, c, 'Ari');
    expect(owns(book, offer, classic.id)).toBe(true);
    handOver(book, book.copies![0], 'Lou');
    expect(owns(book, offer, classic.id)).toBe(false);
    expect(access(book, offer, classic.id, 100)).toBe(false);
    expect(book.purchases).toHaveLength(1);
  });
});
