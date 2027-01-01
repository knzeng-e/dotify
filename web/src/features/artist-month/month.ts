import { collectTrack, copies, ownedListening, hasProof, sellable, type Album, type EditionCopy, type reviewExtension } from './editions';
import type { TransferReceipt } from './transfers';
import type { AccessMode } from '../../shared/types';

// All amounts are integer hundredths of simulated CASH. No Host denomination
// is inferred from this display precision.
export const cash = (units: number) => (units / 100).toFixed(2) + ' CASH';
export function amount(text: string) {
  if (!/^\d{1,5}([.,]\d{1,2})?$/.test(text)) return 0;
  const [whole, fraction = ''] = text.split(/[.,]/);
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export type Release = { id: string; title: string; mode: AccessMode; active: boolean; level: 1 | 2; price: number };
export type Offer = {
  albums?: Album[];
  extensionPrice?: number;
  holderOffer?: string;
  holderUse?: 'standing' | 'event';
  holderEvent?: number;
  artist: string;
  runtime: string;
  name: string;
  publicScene?: 'Libreville';
  revision: number;
  price: number;
  recipient: string;
  split: { recording: number; work: number; accepted: boolean };
  releases: Release[];
};
type Period = { start: number; end: number; anchor: number };
export type Terms = Period & {
  reviewedAt: number;
  artist: string;
  runtime: string;
  revision: number;
  payer: string;
  recipient: string;
  price: number;
  currency: 'CASH';
  network: 'rehearsal';
  purse: 'listening';
  releases: string[];
  recordingBps: number;
};
export type Order = Terms & {
  id: string;
  status: 'pending' | 'received' | 'active' | 'refunded';
  quotedPeriod?: Period;
  additions: string[];
  paidRecording: number;
  paidWork: number;
};
export type Receipt = Terms & { id: string; finality: 'partial' | 'unknown' | 'reverted' | 'final' };
export type Book = {
  copies?: EditionCopy[];
  transferReceipts?: TransferReceipt[];
  extensions?: ReturnType<typeof reviewExtension>[];
  payer: string;
  main: number;
  developmentSupport?: number;
  credit: number;
  orders: Order[];
  purchases: {
    copyId?: string;
    payer: string;
    artist: string;
    runtime: string;
    release: string;
    price: number;
    recipient: string;
    revision: number;
  }[];
  proofOwner?: string;
  level: 0 | 1 | 2;
  funding?: { id: string; expires: number; state: 'quoted' | 'pending' | 'credited' };
};

export function nextMonth(now: number, previous?: Period): Period {
  const contiguous = previous && previous.end >= now;
  const start = contiguous ? previous.end : now;
  const date = new Date(start);
  const anchor = contiguous ? previous.anchor : date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 2, 0);
  date.setUTCDate(Math.min(anchor, date.getUTCDate()));
  return { start, end: date.getTime(), anchor };
}

export function periods(book: Book, offer: Offer) {
  return book.orders.filter(o => o.payer === book.payer && o.artist === offer.artist && o.runtime === offer.runtime && o.status !== 'refunded');
}

function includesRelease(order: Order, id: string) {
  return order.releases.includes(id) || order.additions.includes(id);
}

// Separate what changed in a paid selection from what grants playback now.
export function selectionChanges(book: Book, offer: Offer, renewal: Terms) {
  const paid = periods(book, offer).filter(order => order.status === 'active' && order.end > renewal.reviewedAt);
  return offer.releases.filter(release => !renewal.releases.includes(release.id) && paid.some(order => includesRelease(order, release.id)));
}

// For display only. Follow consecutive activated months for each recording,
// then check whether another right applies at its exclusive end.
export function subscriptionCoverage(book: Book, offer: Offer, now: number) {
  const active = periods(book, offer).filter(o => o.status === 'active' && o.end > now);
  return offer.releases.flatMap(release => {
    if (!release.active || (release.mode !== 'classic' && release.mode !== 'subscription')) return [];
    let end = now;
    for (const order of active) {
      if (order.start <= end && end < order.end && includesRelease(order, release.id)) end = order.end;
    }
    if (end === now) return [];
    const continues = access(book, offer, release.id, end);
    return [{ release, end, continues, withCopy: continues && ownedListening(book, offer, release.id) }];
  });
}

export function quote(book: Book, offer: Offer, now: number): Terms {
  const orders = periods(book, offer);
  const { recording, work, accepted } = offer.split;
  const releases = offer.releases.filter(r => r.active && r.mode === 'subscription').map(r => r.id);
  if (
    !accepted ||
    ![recording, work].every(n => Number.isInteger(n) && n >= 0) ||
    recording + work !== 10000 ||
    !offer.recipient ||
    !releases.length ||
    !Number.isSafeInteger(offer.price) ||
    offer.price <= 0
  )
    throw Error('Offer unavailable.');
  if (orders.some(o => o.status !== 'active')) throw Error('Check the existing payment first.');
  const last = orders[orders.length - 1];
  if (last && last.start > now) throw Error('Next month is already covered.');
  return {
    reviewedAt: now,
    ...nextMonth(now, last),
    artist: offer.artist,
    runtime: offer.runtime,
    revision: offer.revision,
    payer: book.payer,
    recipient: offer.recipient,
    price: offer.price,
    currency: 'CASH',
    network: 'rehearsal',
    purse: 'listening',
    releases,
    recordingBps: recording
  };
}

function matches(expected: Terms, actual: Terms) {
  return (
    [
      'reviewedAt',
      'start',
      'end',
      'anchor',
      'artist',
      'runtime',
      'revision',
      'payer',
      'recipient',
      'price',
      'currency',
      'network',
      'purse',
      'releases',
      'recordingBps'
    ] as const
  ).every(k => (k === 'releases' ? JSON.stringify(expected.releases) === JSON.stringify(actual.releases) : expected[k] === actual[k]));
}

export function reserve(book: Book, units: number) {
  if (!Number.isSafeInteger(units) || units > book.main || -units > book.credit || units === 0) throw Error('Check the amount available.');
  book.main -= units;
  book.credit += units;
}

// Persist this hold before attempting settlement. A missing or ambiguous
// result leaves it held, never available for a second request.
export function begin(book: Book, offer: Offer, reviewed: Terms, id: string, now: number) {
  const current = quote(book, offer, reviewed.reviewedAt);
  if (!id || book.orders.some(o => o.id === id) || !matches(current, reviewed) || reviewed.reviewedAt > now || reviewed.reviewedAt < now - 120000)
    throw Error('Review the current offer again.');
  if (book.credit < reviewed.price) throw Error('Add ' + cash(reviewed.price - book.credit) + ' to listening credit.');
  book.credit -= reviewed.price;
  book.orders.push({ ...current, id, status: 'pending', additions: [], paidRecording: 0, paidWork: 0 });
}

// Rehearsal only. In a real adapter this result must come from an
// independently verified final settlement, never a wallet callback.
export function reconcile(book: Book, receipt: Receipt) {
  const order = book.orders.find(o => o.id === receipt.id && o.payer === book.payer);
  if (!order || receipt.finality !== 'final') return false;
  if (!matches({ ...order, ...order.quotedPeriod }, receipt) || order.status === 'refunded') return false;
  if (order.status === 'pending') order.status = 'received';
  return true;
}

export function activate(book: Book, offer: Offer, id: string, now: number) {
  const order = book.orders.find(o => o.id === id && o.payer === book.payer);
  if (!order || order.status !== 'received' || order.artist !== offer.artist || order.runtime !== offer.runtime) return;
  // A free track or a personal proof can grant access independently. Neither
  // can deliver the paid month if every other inclusion has disappeared.
  if (
    !offer.releases.some(
      r => r.active && (r.mode === 'subscription' || r.mode === 'classic') && (order.releases.includes(r.id) || order.additions.includes(r.id))
    )
  ) {
    // Simulate a confirmed reversal if nothing can be delivered. A live
    // service would need evidence of the refund before restoring credit.
    order.status = 'refunded';
    book.credit += order.price;
    return;
  }
  if (order.start < now) {
    order.quotedPeriod = { start: order.start, end: order.end, anchor: order.anchor };
    Object.assign(order, nextMonth(now));
  }
  order.status = 'active';
}

export function shares(o: Order) {
  if (o.status !== 'active') return { recording: 0, work: 0 };
  const work = Math.floor((o.price * (10000 - o.recordingBps)) / 10000);
  return { recording: o.price - work, work };
}

export function payOutstanding(order: Order, part: 'recording' | 'work') {
  if (order.status !== 'active') throw Error('Check settlement first.');
  if (part === 'recording') order.paidRecording = shares(order).recording;
  else order.paidWork = shares(order).work;
}

// Preserve acquired inclusions at each change, including new releases added
// during a paid period. A withdrawn release still fails the active check.
export function publish(book: Book, offer: Offer, release: Release, now: number, others: Book[] = []) {
  if (
    !offer.releases.some(r => r.id === release.id) ||
    !release.title.trim() ||
    !Number.isSafeInteger(release.price) ||
    release.price < 0 ||
    (release.mode === 'classic' && !release.price) ||
    (release.mode === 'subscription' && (!offer.split.accepted || offer.price <= 0))
  )
    throw Error('Check the listening terms.');
  offer.releases = offer.releases.map(r => (r.id === release.id ? release : r));
  offer.revision++;
  if (release.mode === 'subscription' && release.active) {
    for (const order of [book, ...others].flatMap(b => periods(b, offer))) {
      if ((order.status !== 'active' || now < order.end) && !order.releases.includes(release.id) && !order.additions.includes(release.id))
        order.additions.push(release.id);
    }
  }
}

export function access(book: Book, offer: Offer, releaseId: string, now: number) {
  const release = offer.releases.find(r => r.id === releaseId);
  if (!release?.active) return false;
  if (book.payer === offer.artist || release.mode === 'free') return true;
  if (release.mode === 'human-free') return hasProof(book, release.level);
  if (ownedListening(book, offer, release.id) || legacyListening(book, offer, release)) return true;
  return periods(book, offer).some(o => o.status === 'active' && o.start <= now && now < o.end && includesRelease(o, releaseId));
}

export function copyOrigin(book: Book, offer: Offer, release: Release) {
  const held = copies(book, offer).filter(c => c.songs.some(song => song.id === release.id));
  if (held.some(c => c.transfers > 0)) return 'Received';
  if (held.length || legacyListening(book, offer, release)) return 'Purchased';
}
export function hasPurchase(book: Book, offer: Offer, release: Release) {
  return !!copyOrigin(book, offer, release);
}
function legacyListening(book: Book, offer: Offer, release: Release) {
  return book.purchases.some(p => !p.copyId && p.payer === book.payer && p.artist === offer.artist && p.runtime === offer.runtime && p.release === release.id);
}
export function forSale(r: Release) {
  return r.active && sellable(r);
}
export function reviewSingle(book: Book, offer: Offer, id: string) {
  const matches = offer.releases.filter(r => r.id === id);
  const release = matches[0];
  if (matches.length !== 1 || !offer.recipient || !forSale(release) || hasPurchase(book, offer, release) || book.payer === offer.artist)
    throw Error('Check access first.');
  return {
    kind: 'single' as const,
    payer: book.payer,
    artist: offer.artist,
    runtime: offer.runtime,
    recipient: offer.recipient,
    release: structuredClone(release),
    revision: offer.revision,
    issued: book.copies?.length ?? 0
  };
}
export function buySingle(book: Book, offer: Offer, reviewed: ReturnType<typeof reviewSingle>) {
  const id = reviewed.release.id;
  if (JSON.stringify(reviewSingle(book, offer, id)) !== JSON.stringify(reviewed)) throw Error('Review the current offer again.');
  const release = offer.releases.find(r => r.id === id)!;
  if (book.credit < release.price) throw Error('Add ' + cash(release.price - book.credit) + ' to listening credit.');
  const copy = collectTrack(book, offer, release);
  book.purchases.push({
    copyId: copy.id,
    payer: book.payer,
    artist: offer.artist,
    runtime: offer.runtime,
    release: id,
    price: release.price,
    recipient: offer.recipient,
    revision: offer.revision
  });
}

// This voluntary contribution is separate from all musical entitlements.
export function supportDevelopment(book: Book, units: number) {
  if (!Number.isSafeInteger(units) || units <= 0 || units > book.main) throw Error('Check your main purse balance.');
  book.main -= units;
  book.developmentSupport = (book.developmentSupport ?? 0) + units;
}

export function fund(book: Book, id: string, action: 'quote' | 'confirm' | 'check', now: number) {
  const f = book.funding;
  if (action === 'quote' && f?.state !== 'pending' && id && id !== f?.id) book.funding = { id, expires: now + 120000, state: 'quoted' };
  else if (f && f.id === id) {
    if (action === 'confirm' && f.state === 'quoted' && now < f.expires) f.state = 'pending';
    else if (action === 'check' && f.state === 'pending') {
      book.main += 500;
      f.state = 'credited';
    } else throw Error('Check your latest top-up quote.');
  } else throw Error('Check the existing top-up.');
}
