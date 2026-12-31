import { describe, it, expect } from 'vitest';
import { initialPilot, switchListener } from './pilot';
import { buyAlbum, compose, publishAlbum, remaining, reviewAlbum } from './editions';
import {
  access,
  activate,
  amount,
  begin,
  buySingle,
  cash,
  forSale,
  fund,
  nextMonth,
  payOutstanding,
  publish,
  quote,
  reconcile,
  reviewSingle,
  reserve,
  shares,
  subscriptionCoverage,
  supportDevelopment,
  type Book,
  type Offer,
  type Receipt
} from './month';

const jan = Date.UTC(2027, 0, 31, 22, 10);
const feb = Date.UTC(2027, 1, 28, 22, 10);
const mar = Date.UTC(2027, 2, 31, 22, 10);
function setup() {
  const {
    book,
    offers: [a, b]
  } = initialPilot();
  reserve(book, 500);
  return { book, a, b, track: a.releases[1] };
}
function pay(book: Book, o: Offer, now = jan, id = 'first') {
  const terms = quote(book, o, now);
  begin(book, o, terms, id, now);
  const receipt: Receipt = { ...terms, id, finality: 'final' };
  expect(reconcile(book, receipt)).toBe(true);
  activate(book, o, id, now);
  return receipt;
}

describe('private artist-month rehearsal', () => {
  it.each([-1, 0, 1])('preserves the UTC month anchor up to the exact expiry boundary, offset %i ms', offset => {
    const { book, a, track } = setup();
    pay(book, a);
    expect(access(book, a, track.id, feb)).toBe(false);
    pay(book, a, feb + offset, 'renewal');
    expect(book.orders[1]).toMatchObject(
      offset > 0 ? { start: feb + 1, end: Date.UTC(2027, 2, 28, 22, 10) + 1, anchor: 28 } : { start: feb, end: mar, anchor: 31 }
    );
    expect(access(book, a, track.id, feb)).toBe(offset <= 0);
  });
  it('uses a stable UTC anchor, preserves leap days and restarts after gaps', () => {
    const { book, a } = setup();
    pay(book, a);
    expect(book.orders[0].end).toBe(feb);
    pay(book, a, jan + 500, 'early');
    expect(book.orders[1]).toMatchObject({ start: feb, end: mar });
    expect(() => quote(book, a, jan + 600)).toThrow();
    expect(nextMonth(Date.UTC(2028, 0, 31)).end).toBe(Date.UTC(2028, 1, 29));
    expect(quote(book, a, mar + 86400000).start).toBe(mar + 86400000);
  });
  it('shows only activated, contiguous coverage, including additions across successive renewals', () => {
    const { book, b } = setup();
    const [shore, sea] = b.releases;
    const dates = (now: number) => subscriptionCoverage(book, b, now).map(c => [c.release.title, c.end]);
    pay(book, b);
    publish(book, b, { ...shore, mode: 'classic', price: 50 }, jan + 1);
    const terms = quote(book, b, jan + 2);
    begin(book, b, terms, 'renew', jan + 2);
    expect(dates(jan - 1)).toEqual([]);
    expect(dates(jan + 2)).toEqual([
      [shore.title, feb],
      [sea.title, feb]
    ]);
    reconcile(book, { ...terms, id: 'renew', finality: 'final' });
    expect(dates(jan + 3)).toEqual([
      [shore.title, feb],
      [sea.title, feb]
    ]);
    activate(book, b, 'renew', jan + 4);
    expect(dates(feb - 1)).toEqual([
      [shore.title, feb],
      [sea.title, mar]
    ]);
    expect(dates(feb)).toEqual([[sea.title, mar]]);
    expect(access(book, b, shore.id, feb)).toBe(false);
    expect(access(book, b, sea.id, feb)).toBe(true);

    publish(book, b, shore, feb + 1);
    publish(book, b, { ...sea, mode: 'classic', price: 50 }, feb + 2);
    pay(book, b, feb + 3, 'again');
    const april = Date.UTC(2027, 3, 30, 22, 10);
    expect(dates(feb + 3)).toEqual([
      [shore.title, april],
      [sea.title, mar]
    ]);
    expect(dates(mar)).toEqual([[shore.title, april]]);
    expect(dates(april)).toEqual([]);
    expect(subscriptionCoverage({ ...book, payer: 'guest' }, b, feb + 3)).toEqual([]);
    expect(subscriptionCoverage(book, { ...b, runtime: 'other' }, feb + 3)).toEqual([]);
  });
  it('keeps an included album recording playable after its month without using a download', () => {
    const state = initialPilot();
    switchListener(state, 'Ari');
    const {
      book,
      offers: [, sola]
    } = state;
    reserve(book, 500);
    const [shore, sea] = sola.releases;
    const album = compose(sola, 'La côte', [shore.id, sea.id], 100, [shore.id]);
    publishAlbum(sola, album);
    const copy = buyAlbum(book, sola, reviewAlbum(book, sola, album.id));
    pay(book, sola);
    publish(book, sola, { ...shore, mode: 'classic', price: 50 }, jan + 1);
    pay(book, sola, jan + 2, 'renew');
    expect(subscriptionCoverage(book, sola, feb - 1)).toMatchObject([
      { release: { id: shore.id }, end: feb, continues: true, withCopy: true },
      { release: { id: sea.id }, end: mar, continues: false, withCopy: false }
    ]);
    expect(access(book, sola, shore.id, feb)).toBe(true);
    expect(access(book, sola, shore.id, mar + 1)).toBe(true);
    expect(access(book, sola, sea.id, mar + 1)).toBe(false);
    expect(remaining(copy.songs[0])).toBe(4);
  });
  it('does not bridge a gap between the current month and a later subscription', () => {
    const { book, a } = setup();
    pay(book, a);
    pay(book, a, feb + 1, 'restart');
    expect(subscriptionCoverage(book, a, feb - 1)).toMatchObject([{ end: feb, continues: false }]);
    expect(subscriptionCoverage(book, a, feb)).toEqual([]);
    expect(subscriptionCoverage(book, a, feb + 1)).toMatchObject([{ end: book.orders[1].end }]);
  });
  it('does not promise continuing playback with an unverified copy or a withdrawn title', () => {
    const { book, a, track } = setup();
    const proof = a.releases[3];
    const album = compose(a, 'Rives', [proof.id, track.id], 100, [proof.id]);
    publishAlbum(a, album);
    buyAlbum(book, a, reviewAlbum(book, a, album.id), true);
    publish(book, a, { ...proof, mode: 'subscription' }, jan);
    pay(book, a);
    publish(book, a, { ...proof, mode: 'classic', price: 50 }, jan + 1);
    const coverage = () => subscriptionCoverage(book, a, feb - 1).find(c => c.release.id === proof.id);
    expect(coverage()).toMatchObject({ end: feb, continues: false, withCopy: false });
    expect(access(book, a, proof.id, feb)).toBe(false);
    book.level = 1;
    expect(coverage()).toMatchObject({ end: feb, continues: true, withCopy: true });
    publish(book, a, { ...proof, active: false }, jan + 2);
    expect(coverage()).toBeUndefined();
  });
  it('keeps artists separate, including namesakes and changes of price', () => {
    const { book, a, b, track } = setup();
    b.name = a.name;
    pay(book, a);
    expect(access(book, b, b.releases[0].id, jan)).toBe(false);
    pay(book, b, jan, 'second');
    expect(book.credit).toBe(200);
    a.price = 300;
    expect(book.orders[0].price).toBe(200);
    expect(() => begin(book, a, quote(book, a, jan + 1), 'new', jan + 1)).toThrow(/Add 1.00/);
    expect(access(book, a, track.id, jan)).toBe(true);
    expect(book.credit).toBe(200);
  });
  it('never promotes an unverified, replayed or mismatched result', () => {
    const { book, a, track } = setup();
    const terms = quote(book, a, jan);
    begin(book, a, terms, 'abc', jan);
    const receipt: Receipt = { ...terms, id: 'abc', finality: 'final' };
    expect(() => begin(book, a, terms, 'abc', jan)).toThrow();
    for (const key of Object.keys(receipt)) expect(reconcile(book, { ...receipt, [key]: 'wrong' })).toBe(false);
    for (const finality of ['partial', 'unknown', 'reverted'] as const) expect(reconcile(book, { ...receipt, finality })).toBe(false);
    expect(reconcile(book, receipt)).toBe(true);
    expect(access(book, a, track.id, jan)).toBe(false);
    const restored = JSON.parse(JSON.stringify(book));
    activate(restored, a, 'abc', jan + 1000);
    activate(restored, a, 'abc', jan + 9999);
    expect(access(restored, a, track.id, jan + 1000)).toBe(true);
    expect(restored.orders[0].end).toBe(feb + 1000);
    expect(reconcile(restored, receipt)).toBe(true);
    expect(restored.credit).toBe(300);
    expect(restored.orders).toHaveLength(1);
  });
  it('holds only the listening purse, handles separate delayed funding once and returns the remainder', () => {
    const { book, a } = setup();
    reserve(book, -500);
    expect(() => begin(book, a, quote(book, a, jan), 'a', jan)).toThrow();
    fund(book, 'f', 'quote', jan);
    expect(() => fund(book, 'f', 'confirm', jan + 120000)).toThrow();
    fund(book, 'f', 'confirm', jan);
    expect(book.main).toBe(500);
    fund(book, 'f', 'check', feb);
    expect(() => fund(book, 'f', 'check', feb)).toThrow();
    expect(book).toMatchObject({ main: 1000, credit: 0, orders: [] });
    expect(amount('0,05')).toBe(5);
    for (const text of ['0.0001', '-1', '1e6', '']) expect(amount(text)).toBe(0);
    expect(cash(500)).toBe('5.00 CASH');
  });
  it('grants no entitlement through another listener, stops at expiry, preserves inclusions and new additions', () => {
    const { book, a, track } = setup();
    const other = { ...book, payer: 'guest' };
    pay(book, a);
    expect(access(other, a, track.id, jan)).toBe(false);
    expect(access(book, a, track.id, jan - 1)).toBe(false);
    expect(access(book, a, a.releases[0].id, jan)).toBe(true);
    expect(access(book, a, a.releases[2].id, jan)).toBe(false);
    expect(access(book, a, a.releases[3].id, jan)).toBe(false);
    book.level = 1;
    expect(access(book, a, a.releases[3].id, jan)).toBe(true);
    const draft = a.releases[4];
    publish(book, a, { ...draft, active: true }, jan);
    publish(book, a, { ...track, mode: 'classic' }, jan);
    for (const r of [track, draft]) {
      expect(access(book, a, r.id, feb - 1)).toBe(true);
      expect(access(book, a, r.id, feb)).toBe(false);
    }
    expect(book.credit).toBe(300);
  });
  it.each([true, false])('allows a permanent purchase independently of the month (subscriber %s)', subscribed => {
    const { book, a, track } = setup();
    if (subscribed) pay(book, a);
    const before = book.credit;
    const single = reviewSingle(book, a, track.id);
    buySingle(book, a, single);
    expect(() => buySingle(book, a, single)).toThrow();
    expect(book.credit).toBe(before - 50);
    expect(book.purchases).toEqual([expect.objectContaining({ price: 50, recipient: a.recipient, revision: a.revision })]);
    expect(access({ ...book, payer: 'guest' }, a, track.id, jan)).toBe(false);
    expect(book.orders).toHaveLength(subscribed ? 1 : 0);
    expect(access(book, a, track.id, mar)).toBe(true);
    publish(book, a, { ...track, active: false }, jan);
    expect(access(book, a, track.id, jan)).toBe(false);
    publish(book, a, { ...track, price: 0 }, jan);
    expect(access(book, a, track.id, mar)).toBe(true);
    expect(forSale(a.releases[1])).toBe(false);
  });
  it('rejects stale reviews and a sale without a separate purchase price', () => {
    const { book, a, b, track } = setup();
    const terms = quote(book, a, jan);
    const single = reviewSingle(book, a, track.id);
    publish(book, a, { ...track, price: 0 }, jan);
    expect(() => begin(book, a, terms, 'a', jan)).toThrow();
    expect(() => buySingle(book, a, single)).toThrow();
    expect(() => reviewSingle(book, b, b.releases[0].id)).toThrow();
    a.split.accepted = false;
    expect(() => quote(book, a, jan)).toThrow();
    expect(book.credit).toBe(500);
  });
  it('returns a settled month once if the entire selection disappears before activation', () => {
    const { book, a, b, track } = setup();
    const terms = quote(book, a, jan);
    begin(book, a, terms, 'abc', jan);
    publish(book, a, { ...track, active: false }, jan);
    const receipt: Receipt = { ...terms, id: 'abc', finality: 'final' };
    expect(reconcile(book, receipt)).toBe(true);
    activate(book, b, 'abc', jan);
    expect(book.credit).toBe(300);
    activate(book, a, 'abc', jan);
    activate(book, a, 'abc', jan);
    expect(reconcile(book, receipt)).toBe(false);
    expect(book.credit).toBe(500);
    expect(book.orders[0].status).toBe('refunded');
  });
  it.each(['human-free', 'free'] as const)('returns a month once if the only track becomes %s before activation', mode => {
    const { book, a, track } = setup();
    const terms = quote(book, a, jan);
    begin(book, a, terms, 'abc', jan);
    publish(book, a, { ...track, mode, price: 0, level: 2 }, jan + 1);
    const receipt: Receipt = { ...terms, id: 'abc', finality: 'final' };
    expect(book.credit).toBe(300);
    expect(reconcile(book, receipt)).toBe(true);
    activate(book, a, 'abc', jan + 2);
    activate(book, a, 'abc', jan + 3);
    expect(book.credit).toBe(500);
    expect(reconcile(book, receipt)).toBe(false);
    expect(book.orders[0].status).toBe('refunded');
    expect(shares(book.orders[0])).toEqual({ recording: 0, work: 0 });
    expect(() => payOutstanding(book.orders[0], 'recording')).toThrow();
    expect(access(book, a, track.id, jan + 4)).toBe(mode === 'free');
  });
  it('still activates a mixed month for a remaining paid title without bypassing a new Full requirement', () => {
    const { book, b } = setup();
    const terms = quote(book, b, jan);
    begin(book, b, terms, 'abc', jan);
    expect(reconcile(book, { ...terms, id: 'abc', finality: 'final' })).toBe(true);
    publish(book, b, { ...b.releases[0], mode: 'human-free', level: 2 }, jan + 1);
    activate(book, b, 'abc', jan + 2);
    expect(book.credit).toBe(400);
    expect(book.orders[0].status).toBe('active');
    expect(access(book, b, b.releases[0].id, jan + 2)).toBe(false);
    expect(access(book, b, b.releases[1].id, jan + 2)).toBe(true);
  });
  it('keeps voluntary development support outside listening credit and artist receipts', () => {
    const { book, a, track } = setup();
    expect(() => supportDevelopment(book, 10)).toThrow();
    reserve(book, -100);
    supportDevelopment(book, 20);
    expect(book).toMatchObject({ credit: 400, main: 80, developmentSupport: 20, orders: [], purchases: [] });
    expect(access(book, a, track.id, jan)).toBe(false);
  });
  it('settles outstanding shares independently without another debit', () => {
    const { book, a } = setup();
    pay(book, a);
    const order = book.orders[0];
    expect(shares(order)).toEqual({ recording: 150, work: 50 });
    payOutstanding(order, 'recording');
    expect(order.paidWork).toBe(0);
    payOutstanding(order, 'recording');
    payOutstanding(order, 'work');
    expect(order.paidRecording + order.paidWork).toBe(200);
    expect(book.credit).toBe(300);
  });
});
