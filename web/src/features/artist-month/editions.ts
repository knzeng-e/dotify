// Synthetic catalog only. This ledger never authorizes production playback,
// a Host payment, a real NFT, or delivery of an encrypted asset.
import type { Book, Offer, Release } from './month';
import { keccak256, toBytes } from 'viem';

export type Song = Pick<Release, 'id' | 'title' | 'mode' | 'level' | 'price'>;
export type Album = {
  id: string;
  title: string;
  artist: string;
  runtime: string;
  revision: number;
  price: number;
  songs: Song[];
  included: string[];
};
export type EditionCopy = {
  id: string;
  edition: string;
  title: string;
  kind: 'album' | 'track';
  artist: string;
  runtime: string;
  buyer: string;
  holder: string;
  recipient: string;
  amount: number;
  revision: number;
  transfers: number;
  redeemed?: string[];
  songs: CopyTrack[];
};
export type CopyTrack = { id: string; title: string; proof: 0 | 1 | 2; used: number; extensions: number };
export const downloadLimit = 4;
export const remaining = (song: CopyTrack) => downloadLimit * (1 + song.extensions) - song.used;
const digest = (data: unknown) => keccak256(toBytes(JSON.stringify(data)));
const snapshot = ({ id, title, mode, level, price }: Release): Song => ({ id, title, mode, level, price });
export const hasProof = (book: Book, level: 0 | 1 | 2) =>
  level === 0 || (book.proofOwner === book.payer && ((level === 1 && book.level === 1) || ((level === 1 || level === 2) && book.level === 2)));
export const proofFor = (song: Song) => (song.mode === 'human-free' ? song.level : 0);
export const albumEligible = (song: Song) =>
  song.mode === 'classic' || song.mode === 'subscription' || (song.mode === 'human-free' && (song.level === 1 || song.level === 2));
export const sellable = (s: Song) => (s.mode === 'classic' || s.mode === 'subscription') && Number.isSafeInteger(s.price) && s.price > 0;
const check = (condition: unknown, message = 'Review the current edition again.') => {
  if (!condition) throw Error(message);
};
export function compose(offer: Offer, title: string, ids: string[], price: number, selected: string[] = []): Album {
  const name = title.trim().normalize('NFC');
  check(
    name.length > 0 && name.length <= 120 && ids.length >= 2 && ids.length <= 32 && new Set(ids).size === ids.length,
    'Choose a name and at least two different tracks.'
  );
  const songs = ids.map(id => {
    const matches = offer.releases.filter(r => r.id === id && r.active);
    check(matches.length === 1);
    return snapshot(matches[0]);
  });
  // Listing a song or selling it separately never adds it to the album sale.
  const included = songs.filter(s => albumEligible(s) && selected.includes(s.id)).map(s => s.id);
  check(selected.length === included.length && new Set(selected).size === selected.length);
  check(Number.isSafeInteger(price) && price >= 0 && price <= 9999999 && (price > 0 || !included.length), 'Check the album price.');
  check(!price || included.length > 0, 'Choose at least one track to include in the purchase.');
  // Identity commits to the order and inclusion mask. A price change by itself
  // does not turn an unchanged edition into another collectible.
  const id = digest(['dotify.album.demo.1', offer.artist, offer.runtime, name, songs.map(s => [s.id, s.mode, proofFor(s)]), included]);
  return { id, title: name, artist: offer.artist, runtime: offer.runtime, revision: offer.revision, price, songs, included };
}
export function publishAlbum(offer: Offer, reviewed: Album) {
  const next = compose(
    offer,
    reviewed.title,
    reviewed.songs.map(s => s.id),
    reviewed.price,
    reviewed.included
  );
  check(JSON.stringify(reviewed) === JSON.stringify(next));
  check(!offer.albums?.some(a => a.id === next.id), 'This album is already published.');
  (offer.albums ??= []).push(next);
  offer.revision++;
}
export function listed(offer: Offer, album: Album) {
  return (
    Number.isSafeInteger(album.price) &&
    album.price > 0 &&
    album.artist === offer.artist &&
    album.runtime === offer.runtime &&
    album.included.length > 0 &&
    album.included.every(id => {
      const matches = offer.releases.filter(r => r.id === id);
      const original = album.songs.find(s => s.id === id);
      return (
        !!original &&
        matches.length === 1 &&
        matches[0].active &&
        albumEligible(matches[0]) &&
        matches[0].mode === original.mode &&
        proofFor(matches[0]) === proofFor(original)
      );
    })
  );
}
// The edition fixes the inclusion mask and the proof floor. The current
// catalog determines availability, listening options and any stronger proof.
function recordingConditions(offer: Offer, id: string, minimum: CopyTrack['proof']) {
  const matches = offer.releases.filter(r => r.id === id);
  const current = matches[0];
  const active = matches.length === 1 && current.active && [0, 1, 2].includes(minimum) && (current.mode === 'free' || albumEligible(current));
  const level = current ? proofFor(current) : 0;
  return { active, mode: active ? current.mode : undefined, proof: minimum > level ? minimum : level };
}
export function albumTrackConditions(offer: Offer, album: Album, song: Song) {
  const sold = album.included.includes(song.id);
  return { sold, ...recordingConditions(offer, song.id, sold ? proofFor(song) : 0) };
}
export function copies(book: Book, offer: Offer) {
  return (book.copies ?? []).filter(c => c.holder === book.payer && c.runtime === offer.runtime && c.artist === offer.artist);
}
export function owns(book: Book, offer: Offer, id: string) {
  return copies(book, offer).some(c => c.songs.some(t => t.id === id));
}
export function copyConditions(offer: Offer, song: CopyTrack) {
  const { active, proof } = recordingConditions(offer, song.id, song.proof);
  return { active, proof };
}
// Listening through any one held copy is sufficient. Each copy keeps its own
// proof level and download counter, including after a transfer.
export function copyListeningProof(book: Book, offer: Offer, id: string) {
  let minimum: CopyTrack['proof'] | undefined;
  for (const copy of copies(book, offer)) {
    const song = copy.songs.find(s => s.id === id);
    if (!song) continue;
    const { active, proof } = copyConditions(offer, song);
    if (active && (minimum === undefined || proof < minimum)) minimum = proof;
  }
  return minimum;
}
export function ownedListening(book: Book, offer: Offer, id: string) {
  const proof = copyListeningProof(book, offer, id);
  return proof !== undefined && hasProof(book, proof);
}
export function listeningProof(book: Book, offer: Offer, release: Release) {
  // A public human-free listen is independent of the copy's stricter file policy.
  return release.mode === 'human-free' ? release.level : (copyListeningProof(book, offer, release.id) ?? 0);
}
function issue(book: Book, offer: Offer, kind: EditionCopy['kind'], edition: string, title: string, songs: Song[], amount: number) {
  check(
    !!offer.recipient &&
      offer.artist !== book.payer &&
      Number.isSafeInteger(amount) &&
      amount > 0 &&
      Number.isSafeInteger(book.credit) &&
      book.credit >= amount &&
      songs.length > 0 &&
      !!book.payer
  );
  const id = digest(['dotify.copy.demo.1', offer.runtime, edition, book.payer, book.copies?.length ?? 0]);
  check(!book.copies?.some(c => c.id === id));
  const copy: EditionCopy = {
    id,
    edition,
    title,
    kind,
    amount,
    artist: offer.artist,
    runtime: offer.runtime,
    buyer: book.payer,
    holder: book.payer,
    recipient: offer.recipient,
    revision: offer.revision,
    transfers: 0,
    songs: songs.map(s => ({ id: s.id, title: s.title, proof: proofFor(s), used: 0, extensions: 0 }))
  };
  book.credit -= amount;
  (book.copies ??= []).push(copy);
  return copy;
}
export function collectTrack(book: Book, offer: Offer, release: Release) {
  check(release.active && sellable(release) && !owns(book, offer, release.id) && offer.releases.includes(release));
  return issue(book, offer, 'track', digest(['dotify.track.demo.1', offer.artist, offer.runtime, release.id]), release.title, [release], release.price);
}
export function reviewAlbum(book: Book, offer: Offer, id: string) {
  const album = structuredClone(offer.albums?.find(a => a.id === id));
  if (!album || !listed(offer, album) || copies(book, offer).some(c => c.edition === id) || book.payer === offer.artist)
    throw Error('This edition is unavailable.');
  const tracks = album.songs.filter(t => album.included.includes(t.id));
  check(tracks.length === album.included.length && new Set(tracks.map(t => t.id)).size === tracks.length && tracks.every(albumEligible));
  const existing = tracks.filter(t => owns(book, offer, t.id)).map(t => t.id);
  return { album, tracks, existing, payer: book.payer, recipient: offer.recipient, revision: offer.revision, issued: book.copies?.length ?? 0 };
}
export function buyAlbum(book: Book, offer: Offer, reviewed: ReturnType<typeof reviewAlbum>, deferProof = false) {
  const quote = reviewAlbum(book, offer, reviewed.album.id);
  check(JSON.stringify(quote) === JSON.stringify(reviewed));
  const { album, tracks } = quote;
  check(deferProof === true || tracks.every(track => hasProof(book, proofFor(track))), 'Verify now or choose to verify later.');
  return issue(book, offer, 'album', album.id, album.title, tracks, album.price);
}
export function handOver(book: Book, reviewed: EditionCopy, to: string) {
  const copy = book.copies?.find(c => c.id === reviewed.id && c.holder === book.payer);
  if (!copy || JSON.stringify(copy) !== JSON.stringify(reviewed) || to.trim() !== to || to === book.payer || !to)
    throw Error('This copy cannot be transferred.');
  copy.holder = to;
  copy.transfers++;
}

function activeSong(book: Book, offer: Offer, copyId: string, track: string) {
  const copy = copies(book, offer).find(c => c.id === copyId);
  const entry = copy?.songs.find(t => t.id === track);
  if (!copy || !entry) throw Error('Download unavailable.');
  const { active, proof } = copyConditions(offer, entry);
  if (!active) throw Error('Download unavailable.');
  check(hasProof(book, proof), 'Verify your own access first.');
  check(
    Number.isSafeInteger(entry.used) &&
      entry.used >= 0 &&
      Number.isSafeInteger(entry.extensions) &&
      entry.extensions >= 0 &&
      Number.isSafeInteger(remaining(entry)) &&
      remaining(entry) >= 0 &&
      remaining(entry) <= downloadLimit
  );
  return { copy, entry };
}

// The UI rehearses a single explicit save. The separate delivery experiment
// covers private, sequential byte-range continuation on a durable ledger.
export function reviewDownload(book: Book, offer: Offer, copyId: string, track: string) {
  const { copy, entry } = activeSong(book, offer, copyId, track);
  return { copyId, track, holder: book.payer, version: copy.transfers, used: entry.used, left: remaining(entry) };
}
export function authorizeDownload(book: Book, offer: Offer, reviewed: ReturnType<typeof reviewDownload>) {
  const quote = reviewDownload(book, offer, reviewed.copyId, reviewed.track);
  check(JSON.stringify(quote) === JSON.stringify(reviewed));
  check(quote.left > 0, 'No downloads left for this track.');
  activeSong(book, offer, quote.copyId, quote.track).entry.used++;
}
export function reviewExtension(book: Book, offer: Offer, copyId: string, track: string) {
  const download = reviewDownload(book, offer, copyId, track);
  const price = offer.extensionPrice ?? 0;
  check(
    download.left === 0 && offer.recipient && Number.isSafeInteger(price) && price > 0 && price <= 9999999 && book.payer !== offer.artist,
    'This extension is unavailable.'
  );
  return { ...download, artist: offer.artist, runtime: offer.runtime, recipient: offer.recipient, revision: offer.revision, price };
}
export function extend(book: Book, offer: Offer, reviewed: ReturnType<typeof reviewExtension>) {
  const current = reviewExtension(book, offer, reviewed.copyId, reviewed.track);
  check(JSON.stringify(current) === JSON.stringify(reviewed));
  check(Number.isSafeInteger(book.credit) && book.credit >= current.price, 'Check the amount available.');
  const { entry } = activeSong(book, offer, current.copyId, current.track);
  book.credit -= current.price;
  entry.extensions++;
  (book.extensions ??= []).push(current);
}
export function holderOffer(book: Book, offer: Offer, copyId: string) {
  return copies(book, offer).some(c => c.id === copyId) ? offer.holderOffer?.trim() : undefined;
}

// Formatting the offer differently never renews an admission. Only a
// deliberate new event changes its identity. No proof or download is spent.
export function benefitReview(book: Book, offer: Offer, copyId: string) {
  const text = holderOffer(book, offer, copyId);
  const copy = copies(book, offer).find(c => c.id === copyId);
  if (!text || !copy) return;
  check(!offer.holderUse || ['standing', 'event'].includes(offer.holderUse));
  const event = offer.holderUse === 'event' ? offer.holderEvent : null;
  if (event !== null) check(Number.isSafeInteger(event) && Number(event) > 0);
  const key = event ? digest(['holder-event', offer.artist, offer.runtime, event]) : null;
  return { copyId, holder: book.payer, version: copy.transfers, key, text, used: !!key && !!copy.redeemed?.includes(key) };
}
export type BenefitReview = NonNullable<ReturnType<typeof benefitReview>>;
export function redeemBenefit(book: Book, offer: Offer, reviewed: BenefitReview) {
  const current = benefitReview(book, offer, reviewed.copyId);
  if (!current || current.used || JSON.stringify(current) !== JSON.stringify(reviewed)) throw Error('Check this offer again.');
  const copy = copies(book, offer).find(c => c.id === current.copyId)!;
  if (current.key) (copy.redeemed ??= []).push(current.key);
}
