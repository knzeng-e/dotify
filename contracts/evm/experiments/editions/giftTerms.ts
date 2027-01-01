// The wallet signs the reviewed facts. The service keeps their commitment,
// never a proof response or a list of tracks associated with a recipient.
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import type { Address, Hex } from 'viem';
import { balance, itemKey, limit } from './copyLedger';
import { admissionKey, campaignText, type Benefit } from './holderBenefits';
import type { HandoffState } from './localHandoff';
import { address, clock, ref, reference } from './orderTerms';

export type Invitation = Pick<HandoffState, 'contract' | 'copy' | 'artist' | 'runtime' | 'edition' | 'version'> & {
  from: Address;
  to: Address;
  start: number;
  nonce: Hex;
};
export type Challenge = { invitation: Invitation; purpose: 'review' | 'cancel' | 'decline'; start: number; nonce: Hex };
export type Campaigns = (edition: Hex) => readonly Benefit[];
const domain = 'Dotify · local gift only · Hardhat 31337 · v1';
export const expiry = (offer: Invitation) => offer.start + 300000;
export const deadline = (request: Challenge) => Math.min(expiry(request.invitation), request.start + 60000);
const date = (time: number) => new Date(time).toISOString();

function identity(o: Invitation) {
  for (const wallet of [o.contract, o.artist, o.runtime, o.from, o.to]) address(wallet);
  ref(o.edition);
  ref(o.nonce);
  clock(o.start);
  assert.ok(o.from !== o.to && typeof o.copy === 'bigint' && o.copy > 0n && o.copy < 1n << 256n);
  assert.ok(typeof o.version === 'bigint' && o.version >= 0n && o.version < 1n << 256n);
  return [
    'Contract ' + o.contract,
    'Artist ' + o.artist + ' · runtime ' + o.runtime,
    'Edition ' + o.edition,
    'Copy ' + o.copy + ' · ownership version ' + o.version,
    'From ' + o.from,
    'To ' + o.to,
    'Invitation ' + o.nonce + ' · expires ' + date(expiry(o))
  ];
}

export function inviteMessage(o: Invitation) {
  return [
    domain,
    'Offer a copy and privately show this recipient its balances, recording terms and used admissions.',
    'If accepted, official use can pause for up to one minute. Moving this copy still requires a separate wallet transfer.',
    ...identity(o)
  ].join('\n');
}

export function receiptMessage(o: Invitation, tx: Hex) {
  ref(tx);
  return [domain, 'Check this gift against one wallet movement and read the private result once.', 'Transfer ' + tx, ...identity(o)].join('\n');
}

function requestLines(c: Challenge) {
  clock(c.start);
  ref(c.nonce);
  assert.ok(c.start >= c.invitation.start && c.start < expiry(c.invitation));
  return [...identity(c.invitation), 'Request ' + c.nonce + ' · valid until ' + date(deadline(c))];
}
export function requestMessage(c: Challenge) {
  const purpose = c.purpose;
  assert.ok(purpose === 'review' || purpose === 'cancel' || purpose === 'decline');
  const label = { review: 'Read this private offer once. I have yet to decide.', cancel: 'Withdraw my offer.', decline: 'Decline this gift.' };
  return [domain, label[purpose], ...requestLines(c)].join('\n');
}

export function match(o: Invitation, state: HandoffState, received = false) {
  assert.ok(
    state.contract === o.contract &&
      state.artist === o.artist &&
      state.runtime === o.runtime &&
      state.edition === o.edition &&
      state.copy === o.copy &&
      state.holder === (received ? o.to : o.from) &&
      state.version === o.version + (received ? 1n : 0n),
    'Ownership changed'
  );
}

// Read under the same writer lock as new downloads, recharges and admissions.
// Keep internal revisions in the commitment: using all four then recharging
// produces the same visible balance but requires a fresh decision.
export function terms(db: DatabaseSync, state: HandoffState, campaigns: Campaigns, time: number) {
  const { contract, edition, copy } = state;
  const rows = state.tracks.map(({ track, included, route, proof, active, master, bytes }) => {
    const key = itemKey(contract, copy, track);
    const counter = included ? balance(db, key) : null;
    return { track, included, route, proof, active, master, bytes, counter };
  });
  const benefits = campaigns(edition).map(b => {
    assert.ok(b.contract === contract && b.edition === edition && b.artist === state.artist && b.runtime === state.runtime, 'Unrelated offer');
    const policy = campaignText(b);
    const used = b.kind === 'event' && !!db.prepare('SELECT 1 FROM admissions WHERE claim=?').get(admissionKey(contract, b.campaign, copy));
    return { policy, campaign: b.campaign, kind: b.kind, venue: b.venue, until: b.until, used, active: b.until === null || b.until > time };
  });
  assert.ok(benefits.length <= 32 && new Set(benefits.map(b => b.campaign)).size === benefits.length, 'Ambiguous offers');
  const tracks = rows.map(({ track, included, route, proof, active, counter }) => ({
    track,
    included,
    route,
    proof,
    active,
    remaining: counter ? counter.cycle * limit - counter.used : null
  }));
  const items = benefits.map(({ campaign, venue, kind, until, used, active }) => ({ campaign, venue, kind, until, used, active }));
  return { tracks, benefits: items, commitment: reference(JSON.stringify([rows, benefits])) };
}

export function acceptance(c: Challenge, quote: ReturnType<typeof terms>) {
  assert.equal(c.purpose, 'review');
  return [
    domain,
    'Accept this offer for free. Only a separate wallet transfer changes the holder.',
    'Official use can pause until the request expires. Subscriptions, previous files and personal proof stay with each person.',
    ...requestLines(c),
    'Included tracks need no subscription. The new holder supplies any required proof.',
    ...quote.tracks.map(t =>
      [
        t.track,
        t.included ? 'Included · ' + t.remaining + '/4 downloads left' : 'Excluded',
        'Streaming route ' + ['single', 'month', 'humanity', 'free', 'month or single'][t.route],
        'Proof ' + ['none', 'Lite or Full', 'Full'][t.proof],
        t.active ? 'Listed as active' : 'Unavailable'
      ].join(' · ')
    ),
    ...quote.benefits.map(b =>
      [
        b.campaign,
        b.venue,
        b.kind === 'event' ? 'One entry' : 'Standing offer',
        b.used ? 'Already used' : b.active ? 'Offered' : 'Expired',
        b.until === null ? 'While offered' : date(b.until)
      ].join(' · ')
    ),
    'Reviewed terms ' + quote.commitment
  ].join('\n');
}
