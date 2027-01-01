import { describe, it, expect } from 'vitest';
import { initialPilot, switchListener, type Pilot } from './pilot';
import { acceptTransfer, offerTransfer, reviewIncoming, reviewOutgoing } from './transfers';
import { access, activate, begin, buySingle, quote, reconcile, reserve, publish, reviewSingle } from './month';
import {
  compose,
  albumTrackConditions,
  copyConditions,
  listeningProof,
  publishAlbum,
  reviewAlbum,
  buyAlbum,
  type EditionCopy,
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

function transfer(state: Pilot, copy: EditionCopy, to: string) {
  const id = offerTransfer(state, reviewOutgoing(state, copy.id), to);
  switchListener(state, to);
  acceptTransfer(state, reviewIncoming(state, copy.id, id));
}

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
  const buy = () => buyAlbum(state.book, offer, reviewAlbum(state.book, offer, album.id), true);
  return { state, book, offer, free, dual, classic, human, sub, album, ids, buy };
}
describe('Artist editions · local rehearsal', () => {
  it('shows current terms while preserving the proof floor on sold songs, even when a title is withdrawn', () => {
    const { offer, book, album, free, human } = setup();
    const outside = album.songs.find(s => s.id === free.id)!;
    const sold = album.songs.find(s => s.id === human.id)!;
    const row = () => albumTrackConditions(offer, album, outside);
    expect(row()).toEqual({ sold: false, active: true, mode: 'free', proof: 0 });
    publish(book, offer, { ...free, mode: 'subscription' }, 1);
    expect(row()).toEqual({ sold: false, active: true, mode: 'subscription', proof: 0 });
    publish(book, offer, { ...free, active: false }, 2);
    expect(row()).toEqual({ sold: false, active: false, mode: undefined, proof: 0 });
    offer.releases = offer.releases.filter(r => r.id !== free.id);
    expect(row()).toEqual({ sold: false, active: false, mode: undefined, proof: 0 });
    expect(listed(offer, album)).toBe(true);
    offer.releases.push(free, free);
    expect(row()).toEqual({ sold: false, active: false, mode: undefined, proof: 0 });
    publish(book, offer, { ...human, mode: 'free' }, 3);
    expect(albumTrackConditions(offer, album, sold)).toEqual({ sold: true, active: true, mode: 'free', proof: 1 });
    expect(listed(offer, album)).toBe(false);
    expect(sold.mode).toBe('human-free');
    expect(outside.mode).toBe('free');
  });
  it('removes stale subscription routes and shows the stronger live verification tier on a sold title', () => {
    const { offer, book, album, sub } = setup();
    const sold = album.songs.find(s => s.id === sub.id)!;
    const row = () => albumTrackConditions(offer, album, sold);
    expect(row()).toEqual({ sold: true, active: true, mode: 'subscription', proof: 0 });
    publish(book, offer, { ...sub, active: true, mode: 'human-free', level: 2 }, 10);
    expect(row()).toEqual({ sold: true, active: true, mode: 'human-free', proof: 2 });
    expect(listed(offer, album)).toBe(false);
    publish(book, offer, { ...sub, active: false }, 11);
    expect(row()).toEqual({ sold: true, active: false, mode: undefined, proof: 0 });
    expect(sold.mode).toBe('subscription');
  });
  it('requires current proof or an explicit deferral before issuing a copy or debiting credit', () => {
    const { book, offer, album, human } = setup();
    const review = reviewAlbum(book, offer, album.id);
    expect(() => buyAlbum(book, offer, review)).toThrow(/Verify/);
    book.level = 2;
    book.proofOwner = 'Ari';
    expect(() => buyAlbum(book, offer, review, false)).toThrow(/Verify/);
    expect(book.credit).toBe(500);
    expect(book.copies).toBeUndefined();
    const verified = structuredClone(book);
    verified.proofOwner = verified.payer;
    expect(buyAlbum(verified, offer, review).holder).toBe(verified.payer);
    expect(verified.credit).toBe(400);
    const copy = buyAlbum(book, offer, review, true);
    expect(book.credit).toBe(400);
    expect(access(book, offer, human.id, 0)).toBe(false);
    expect(() => reviewDownload(book, offer, copy.id, human.id)).toThrow(/Verify/);
  });
  it('requires the artist to choose sale tracks expressly, regardless of the single price', () => {
    const { offer, ids, classic, dual } = setup();
    expect(compose(offer, 'Only listening', ids, 0).included).toEqual([]);
    expect(() => compose(offer, 'Unreviewed', ids, 100)).toThrow();
    expect(() => compose(offer, 'Empty', ids, 100, [])).toThrow();
    expect(() => compose(offer, 'No price', ids, 0, [classic.id])).toThrow();
    expect(compose(offer, 'My choice', ids, 100, [dual.id]).included).toEqual([dual.id]);
  });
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
    transfer(state, copy, 'Ari');
    expect(() => redeemBenefit(state.book, offer, stale)).toThrow();
    authorizeDownload(state.book, offer, reviewDownload(state.book, offer, copy.id, copy.songs[0].id));
    const valid = read();
    redeemBenefit(state.book, offer, valid);
    expect(() => redeemBenefit(state.book, offer, valid)).toThrow();
    offer.holderOffer = 'Concert · 20h';
    offer.revision++;
    expect(read().used).toBe(true);
    expect(() => redeemBenefit(state.book, offer, read())).toThrow();
    transfer(state, copy, 'demo-listener');
    expect(read().used).toBe(true);
    expect(() => redeemBenefit(state.book, offer, read())).toThrow();
    expect(state.book.credit).toBe(credit);
    expect(copy.songs.map(remaining)).toEqual([3, 4, 4]);
    offer.holderEvent = 2;
    expect(read().used).toBe(false);
    redeemBenefit(state.book, offer, read());
    expect(read().used).toBe(true);
    expect(copy.songs.map(remaining)).toEqual([3, 4, 4]);
  });
  it('mints one album copy with an explicit track list, never a set of independently transferable singles', () => {
    const { book, offer, album, dual, classic, human, sub, free } = setup();
    const review = reviewAlbum(book, offer, album.id);
    const c = buyAlbum(book, offer, review, true);
    expect(book.credit).toBe(400);
    expect(book.copies).toHaveLength(1);
    expect(book.purchases).toHaveLength(0);
    expect(c.songs.map(s => s.id)).toEqual([classic.id, human.id, sub.id]);
    expect(access(book, offer, sub.id, 0)).toBe(true);
    expect(access(book, offer, dual.id, 0)).toBe(false);
    expect(access(book, offer, human.id, 0)).toBe(false);
    expect(access(book, offer, free.id, 0)).toBe(true);
    for (const id of [dual.id, free.id]) expect(() => reviewDownload(book, offer, c.id, id)).toThrow();
    expect(() => buyAlbum(book, offer, review, true)).toThrow();
    expect(() => reviewSingle(book, offer, classic.id)).toThrow();
    expect(book.credit).toBe(400);
  });
  it('allows the included subscription track without a month while Full remains personal to each holder', () => {
    const { state, book, offer, human, sub } = setup();
    publish(book, offer, { ...human, level: 2 }, 10);
    const album = compose(offer, 'Deux rives', [human.id, sub.id], 100, [human.id, sub.id]);
    publishAlbum(offer, album);
    const copy = buyAlbum(book, offer, reviewAlbum(book, offer, album.id), true);
    const download = (id: string) => authorizeDownload(state.book, offer, reviewDownload(state.book, offer, copy.id, id));
    expect(sub.price).toBe(0);
    expect(book.orders).toHaveLength(0);
    download(sub.id);
    book.level = 1;
    expect(access(book, offer, sub.id, 12)).toBe(true);
    expect(access(book, offer, human.id, 12)).toBe(false);
    expect(() => download(human.id)).toThrow(/Verify/);
    expect(copy.songs.map(remaining)).toEqual([4, 3]);
    book.level = 2;
    expect(access(book, offer, human.id, 12)).toBe(true);
    download(human.id);
    transfer(state, copy, 'Ari');
    expect(state.book.orders).toHaveLength(0);
    expect(() => download(human.id)).toThrow(/Verify/);
    download(sub.id);
    expect(copy.songs.map(remaining)).toEqual([3, 2]);
  });
  it('keeps subscriptions separate before and after purchase, transfer and expiry', () => {
    const { state, book, offer, buy, sub } = setup();
    const terms = quote(book, offer, 10);
    begin(book, offer, terms, 'month', 10);
    reconcile(book, { ...terms, id: 'month', finality: 'final' });
    activate(book, offer, 'month', 10);
    expect(access(book, offer, sub.id, 11)).toBe(true);
    expect(book.copies).toBeUndefined();
    expect(() => reviewDownload(book, offer, 'month', sub.id)).toThrow();
    const c = buy();
    expect(access(book, offer, sub.id, terms.end)).toBe(true);
    transfer(state, c, 'Ari');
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
    transfer(state, c, 'Ari');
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
    transfer(state, c, book.payer);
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
    const old = reviewOutgoing(state, c.id);
    const first = get();
    authorizeDownload(book, offer, first);
    expect(() => authorizeDownload(book, offer, first)).toThrow();
    expect(() => offerTransfer(state, old, 'Lou')).toThrow();
    for (let i = 0; i < 8; i++) {
      const to = ['Ari', 'Lou', 'demo-listener'][i % 3];
      const before = get().left;
      const previous = state.book;
      transfer(state, c, to);
      expect(holderOffer(previous, offer, c.id)).toBeUndefined();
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
    const { state, book, offer, buy, classic, sub } = setup();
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
    transfer(state, c, 'Lou');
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
    expect(() => buyAlbum(book, state.offers[1], review, true)).toThrow();
    offer.albums![0].price++;
    expect(() => buyAlbum(book, offer, review, true)).toThrow();
    const replacement = reviewAlbum(book, offer, album.id);
    publish(book, offer, { ...classic, active: false }, 0);
    expect(() => buyAlbum(book, offer, replacement, true)).toThrow();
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
    const { state, book, offer, album } = setup();
    const quote = reviewAlbum(book, offer, album.id);
    const first = buyAlbum(book, offer, quote, true);
    transfer(state, first, 'Lou');
    switchListener(state, book.payer);
    expect(() => buyAlbum(book, offer, quote, true)).toThrow();
    const second = buyAlbum(book, offer, reviewAlbum(book, offer, album.id), true);
    expect(first.id).not.toBe(second.id);
    expect(book.credit).toBe(300);
  });
  it('binds a single review to payer, payee, runtime and issuance even after transfer', () => {
    const { state, book, offer, classic } = setup();
    const reviewed = reviewSingle(book, offer, classic.id);
    switchListener(state, 'Ari');
    reserve(state.book, 500);
    expect(() => buySingle(state.book, offer, reviewed)).toThrow();
    expect(state.book.credit).toBe(500);
    switchListener(state, book.payer);
    for (const patch of [{ runtime: 'other' }, { artist: 'other' }, { recipient: 'other' }]) {
      expect(() => buySingle(state.book, { ...offer, ...patch }, reviewed)).toThrow();
    }
    expect(state.book.credit).toBe(500);
    buySingle(state.book, offer, reviewed);
    const first = state.book.copies![0];
    transfer(state, first, 'Ari');
    switchListener(state, book.payer);
    expect(() => buySingle(state.book, offer, reviewed)).toThrow();
    expect(state.book.credit).toBe(450);
    expect(state.book.purchases).toHaveLength(1);
    buySingle(state.book, offer, reviewSingle(state.book, offer, classic.id));
    expect(state.book.credit).toBe(400);
    expect(state.book.copies![1].id).not.toBe(first.id);
  });
  it('lets Ari verify an exhausted copy for listening despite a relaxed policy, independently of purchase', () => {
    const { state, book, offer, human, sub } = setup();
    publish(book, offer, { ...human, level: 2 }, 10);
    const album = compose(offer, 'Lumière', [human.id, sub.id], 100, [human.id, sub.id]);
    publishAlbum(offer, album);
    const copy = buyAlbum(book, offer, reviewAlbum(book, offer, album.id), true);
    book.level = 2;
    for (let i = 0; i < 4; i++) authorizeDownload(book, offer, reviewDownload(book, offer, copy.id, human.id));
    const classic = { ...human, mode: 'classic' as const, price: 50 };
    publish(book, offer, classic, 12);
    publish(book, offer, { ...sub, active: false }, 13);
    expect(copyConditions(offer, copy.songs[0])).toEqual({ active: true, proof: 2 });
    expect(copyConditions(offer, copy.songs[1]).active).toBe(false);
    transfer(state, copy, 'Ari');
    expect(access(state.book, offer, human.id, 14)).toBe(false);
    expect(() => reviewSingle(state.book, offer, human.id)).toThrow();
    expect(listeningProof(state.book, offer, classic)).toBe(2);
    state.book.level = 1;
    expect(access(state.book, offer, human.id, 14)).toBe(false);
    state.book.level = 2;
    expect(access(state.book, offer, human.id, 14)).toBe(true);
    expect(reviewDownload(state.book, offer, copy.id, human.id).left).toBe(0);
    expect(state.book).toMatchObject({ main: 500, credit: 0, purchases: [], orders: [] });
  });
  it('shows a stricter current proof in the handoff and checks it on an old private copy', () => {
    const { book, offer, buy, classic } = setup();
    const copy = buy();
    const previous = reviewDownload(book, offer, copy.id, classic.id);
    publish(book, offer, { ...classic, mode: 'human-free', price: 0, level: 2 }, 10);
    expect(copyConditions(offer, copy.songs[0])).toEqual({ active: true, proof: 2 });
    expect(() => authorizeDownload(book, offer, previous)).toThrow(/Verify/);
    expect(remaining(copy.songs[0])).toBe(4);
    expect(access(book, offer, classic.id, 11)).toBe(false);
  });
  it('keeps an original Full requirement after the public listening policy changes', () => {
    const { book, offer, human, sub } = setup();
    publish(book, offer, { ...human, level: 2 }, 10);
    const album = compose(offer, 'Echo', [human.id, sub.id], 10, [human.id, sub.id]);
    publishAlbum(offer, album);
    const c = buyAlbum(book, offer, reviewAlbum(book, offer, album.id), true);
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
    const { state, book, offer, album, classic } = setup();
    buySingle(book, offer, reviewSingle(book, offer, classic.id));
    const review = reviewAlbum(book, offer, album.id);
    expect(review.existing).toEqual([classic.id]);
    const c = buyAlbum(book, offer, review, true);
    transfer(state, c, 'Ari');
    switchListener(state, book.payer);
    expect(owns(book, offer, classic.id)).toBe(true);
    transfer(state, book.copies![0], 'Lou');
    expect(owns(book, offer, classic.id)).toBe(false);
    expect(access(book, offer, classic.id, 100)).toBe(false);
    expect(book.purchases).toHaveLength(1);
  });
});
