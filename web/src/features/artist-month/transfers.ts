// Local, per-tab offers only. Neither an offer nor a receipt grants access.
// While someone considers the offer all rights remain with the current holder.
import { albumTrackConditions, checkedRemaining, copyBenefit, copyConditions, digest, type EditionCopy } from './editions';
import { listeners, type Pilot } from './pilot';

export type TransferReceipt = {
  id: string;
  copyId: string;
  version: number;
  title: string;
  artist: string;
  from: string;
  to: string;
};

const listener = (id: string) => listeners.some(account => account === id);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('This copy cannot be transferred.');
}
function uniqueCopy(state: Pilot, copyId: string) {
  const matches = state.book.copies?.filter(c => c.id === copyId);
  check(matches?.length === 1);
  return matches[0];
}

// A superseded offer must not come back to life on a later transfer back.
export function pendingTransfer(copy: EditionCopy) {
  const p = copy.pending;
  if (p?.id && p.copyId === copy.id && p.from === copy.holder && p.version === copy.transfers && listener(p.to) && p.to !== p.from) return p;
}

function pendingFor(state: Pilot, copyId: string, id: string, role: 'from' | 'to') {
  const copy = uniqueCopy(state, copyId);
  const pending = pendingTransfer(copy);
  check(pending && pending.id === id && pending[role] === state.book.payer);
  return { copy, pending };
}

// Project only the terms of this copy. No prior purchase amounts, proof,
// subscriptions, balances or other wallet history enter the recipient review.
function terms(state: Pilot, copy: EditionCopy) {
  const artists = state.offers.filter(o => o.artist === copy.artist && o.runtime === copy.runtime);
  check(artists.length === 1 && listener(copy.holder) && Number.isSafeInteger(copy.transfers + 1) && copy.transfers >= 0);
  const offer = artists[0];
  const albums = offer.albums?.filter(a => a.id === copy.edition && a.artist === copy.artist && a.runtime === copy.runtime);
  const included = copy.songs.map(song => song.id);
  check(included.length && new Set(included).size === included.length);
  const album = copy.kind === 'album' ? albums?.[0] : undefined;
  if (copy.kind === 'album') {
    check(albums?.length === 1 && album && JSON.stringify(album.included) === JSON.stringify(included));
  }
  const price = offer.extensionPrice ?? 0;
  check(!price || (Number.isSafeInteger(price) && price > 0 && price <= 9999999 && offer.recipient));
  return {
    copyId: copy.id,
    edition: copy.edition,
    title: copy.title,
    kind: copy.kind,
    artist: copy.artist,
    runtime: copy.runtime,
    name: offer.name,
    from: copy.holder,
    version: copy.transfers,
    revision: offer.revision,
    // Keep both lifetime counters so a recharge cannot hide intervening use.
    tracks: copy.songs.map(song => ({ ...song, left: checkedRemaining(song), ...copyConditions(offer, song) })),
    excluded: album?.songs.filter(s => !included.includes(s.id)).map(s => ({ id: s.id, title: s.title, ...albumTrackConditions(offer, album, s) })) ?? [],
    benefit: copyBenefit(offer, copy),
    recharge: price ? { price, recipient: offer.recipient } : undefined
  };
}
export type TransferTerms = ReturnType<typeof terms>;

export function reviewOutgoing(state: Pilot, copyId: string) {
  const copy = uniqueCopy(state, copyId);
  check(copy.holder === state.book.payer && !pendingTransfer(copy));
  return terms(state, copy);
}

export function offerTransfer(state: Pilot, reviewed: TransferTerms, to: string) {
  const { copyId, from, version } = reviewed;
  check(listener(to) && to !== state.book.payer);
  const current = reviewOutgoing(state, copyId);
  if (JSON.stringify(current) !== JSON.stringify(reviewed)) throw Error('Review the current edition again.');
  const id = crypto.randomUUID();
  uniqueCopy(state, copyId).pending = { id, copyId, from, to, version, terms: digest(current) };
  return id;
}

export function cancelTransfer(state: Pilot, copyId: string, id: string) {
  const { copy } = pendingFor(state, copyId, id, 'from');
  delete copy.pending;
}

export function reviewIncoming(state: Pilot, copyId: string, id: string) {
  const { copy, pending } = pendingFor(state, copyId, id, 'to');
  const current = terms(state, copy);
  return { ...current, id, to: pending.to, changed: digest(current) !== pending.terms };
}
export type IncomingReview = ReturnType<typeof reviewIncoming>;

export function declineTransfer(state: Pilot, reviewed: IncomingReview) {
  const { copy } = pendingFor(state, reviewed.copyId, reviewed.id, 'to');
  delete copy.pending;
}

export function acceptTransfer(state: Pilot, reviewed: IncomingReview) {
  const { copyId, id } = reviewed;
  const current = reviewIncoming(state, copyId, id);
  if (JSON.stringify(current) !== JSON.stringify(reviewed)) throw Error('Review the current edition again.');
  const { from, to, title, name } = current;
  const sender = state.otherBooks?.[from];
  check(sender && sender.payer === from);
  const copy = uniqueCopy(state, copyId);
  delete copy.pending;
  copy.holder = to;
  copy.transfers++;
  const receipt = { id, copyId, from, to, version: copy.transfers, artist: name, title };
  (state.book.transferReceipts ??= []).push(receipt);
  (sender.transferReceipts ??= []).push({ ...receipt });
}
