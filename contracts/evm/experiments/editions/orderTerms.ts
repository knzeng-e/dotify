// Signed, exact-price terms for an isolated local exercise. Nothing here
// interprets a Host callback, public ERC-1155 transfer or PAS payment as money.
import assert from 'node:assert/strict';
import { keccak256, toBytes, verifyMessage, type Address, type Hex } from 'viem';

export type Share = { recipient: Address; role: 'master' | 'work' | 'artist'; units: bigint };
export type Original = { digest: Hex; size: number };
export const maximumOriginal = 64 * 1024 * 1024;
export type Line = { track: Hex; proof: 0 | 1 | 2; original: Original | null; shares: Share[] };
export type Offer = {
  network: 31337;
  asset: 'DEMO';
  treasury: Address;
  artist: Address;
  runtime: Address;
  contract: Address;
  revision: Hex;
  kind: 'purchase' | 'month' | 'extend' | 'tip';
  edition: Hex | null;
  price: bigint;
  lines: Line[];
  until: number;
};
export type Period = { start: number; end: number; anchor: number };
export type Selection = { copy: bigint; version: bigint; cycle: number };
export type Purchase = {
  id: Hex;
  listener: Address;
  offer: Offer;
  validFrom: number;
  expires: number;
  period: Period | null;
  selection: Selection | null;
  acceptsProofConditions: boolean;
};
export type SignedOrder = { purchase: Purchase; artistSignature: Hex; listenerSignature: Hex };

export function address(value: unknown): asserts value is Address {
  assert.ok(typeof value === 'string' && /^0x[0-9a-f]{40}$/.test(value) && !/^0x0+$/.test(value), 'Invalid participant');
}
export function ref(value: unknown): asserts value is Hex {
  assert.ok(typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value) && !/^0x0+$/.test(value), 'Invalid reference');
}
export function units(value: unknown): asserts value is bigint {
  assert.ok(typeof value === 'bigint' && value > 0n && value < 1n << 128n, 'Invalid units');
}
export function clock(value: unknown): asserts value is number {
  assert.ok(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 8e15, 'Invalid time');
}
export const reference = (text: string) => keccak256(toBytes(text));
export function nextPeriod(at: number, prior: Period | null): Period {
  clock(at);
  if (prior) {
    clock(prior.start);
    clock(prior.end);
    assert.ok(
      prior.start <= at && prior.end > prior.start && Number.isInteger(prior.anchor) && prior.anchor >= 1 && prior.anchor <= 31,
      'Month already renewed'
    );
  }
  const continued = prior && prior.end >= at;
  const start = continued ? prior.end : at;
  const moment = new Date(start);
  const anchor = continued ? prior.anchor : moment.getUTCDate();
  moment.setUTCMonth(moment.getUTCMonth() + 2, 0);
  moment.setUTCDate(Math.min(anchor, moment.getUTCDate()));
  const end = moment.getTime();
  clock(end);
  return { start, end, anchor };
}

function fields(v: object, expected: string[]) {
  assert.deepEqual(Object.keys(v).sort(), [...expected].sort(), 'Unexpected order field');
}
// Public consistency reference only. The key, bytes and storage path stay private.
export function masterCommitment(contract: Address, track: Hex, original: Original) {
  address(contract);
  ref(track);
  fields(original, ['digest', 'size']);
  ref(original.digest);
  assert.ok(Number.isSafeInteger(original.size) && original.size > 0 && original.size <= maximumOriginal, 'Invalid original length');
  return reference(['Dotify local master v1', '31337', contract, track, original.digest, original.size].join('/'));
}
function editionFor(offer: Offer) {
  if (offer.kind === 'purchase' || offer.kind === 'extend') ref(offer.edition);
  else assert.equal(offer.edition, null);
  return offer.edition ?? 'none';
}

// The human-readable signed text commits to the complete allocation, including
// the artist and vault addresses. Inputs cannot supply a title or a line break.
export function offerMessage(o: Offer): string {
  fields(o, ['network', 'asset', 'treasury', 'artist', 'runtime', 'contract', 'revision', 'kind', 'edition', 'price', 'lines', 'until']);
  assert.ok(o.network === 31337 && o.asset === 'DEMO' && ['purchase', 'month', 'extend', 'tip'].includes(o.kind));
  address(o.treasury);
  address(o.artist);
  address(o.runtime);
  address(o.contract);
  ref(o.revision);
  units(o.price);
  clock(o.until);
  assert.ok(Array.isArray(o.lines) && o.lines.length >= 1 && o.lines.length <= 32);
  if (o.kind === 'extend' || o.kind === 'tip') assert.equal(o.lines.length, 1);
  const details = [
    'Dotify · local terms v2',
    'Chain 31337',
    'Treasury ' + o.treasury,
    'Artist ' + o.artist,
    'Runtime ' + o.runtime,
    'Copies ' + o.contract,
    'Revision ' + o.revision,
    'Purpose ' + o.kind,
    'Edition ' + editionFor(o),
    'Price ' + o.price + ' DEMO units',
    'Until ' + new Date(o.until).toISOString()
  ];
  let total = 0n;
  const recordings = new Set<string>();
  for (const line of o.lines) {
    fields(line, ['track', 'proof', 'original', 'shares']);
    ref(line.track);
    assert.ok(!recordings.has(line.track) && [0, 1, 2].includes(line.proof));
    if (o.kind === 'month' || o.kind === 'tip') assert.equal(line.proof, 0);
    recordings.add(line.track);
    details.push('Track ' + line.track + ' · ' + ['no proof', 'Lite or Full', 'Full'][line.proof]);
    if (o.kind === 'purchase' || o.kind === 'extend') {
      assert.ok(line.original, 'Recording needs an original');
      masterCommitment(o.contract, line.track, line.original);
      details.push('  File SHA-256 ' + line.original.digest + ' · ' + line.original.size + ' bytes');
    } else assert.equal(line.original, null);
    assert.ok(Array.isArray(line.shares) && line.shares.length > 0 && line.shares.length <= 16);
    const recipients = new Set<string>();
    for (const share of line.shares) {
      fields(share, ['recipient', 'role', 'units']);
      address(share.recipient);
      units(share.units);
      assert.ok(['master', 'work', 'artist'].includes(share.role));
      if (o.kind === 'tip') assert.ok(share.role === 'artist' && share.recipient === o.artist);
      const key = share.recipient + share.role;
      assert.ok(!recipients.has(key), 'Duplicate allocation');
      recipients.add(key);
      total += share.units;
      details.push('  ' + share.role + ' · ' + share.units + ' to ' + share.recipient);
    }
  }
  assert.equal(total, o.price, 'Unbalanced allocation');
  return details.join('\n');
}
export function purchaseMessage(p: Purchase) {
  fields(p, ['id', 'listener', 'offer', 'validFrom', 'expires', 'period', 'selection', 'acceptsProofConditions']);
  ref(p.id);
  address(p.listener);
  clock(p.validFrom);
  clock(p.expires);
  const terms = offerMessage(p.offer);
  assert.ok(p.validFrom < p.expires && p.expires - p.validFrom <= 300000 && p.expires <= p.offer.until);
  assert.equal(
    p.acceptsProofConditions,
    p.offer.lines.some(l => l.proof > 0),
    'Confirm proof conditions first'
  );
  const message = [
    'Dotify · local purchase v2',
    'Debit only the displayed DEMO credit',
    'Reference ' + p.id,
    'Listener ' + p.listener,
    terms,
    'Review ' + new Date(p.validFrom).toISOString() + ' to ' + new Date(p.expires).toISOString()
  ];
  if (p.acceptsProofConditions) message.push('I understand that access requires my own current proof for the marked tracks.');
  if (p.offer.kind === 'month') {
    assert.ok(p.period);
    fields(p.period, ['start', 'end', 'anchor']);
    clock(p.period.start);
    clock(p.period.end);
    assert.ok(Number.isInteger(p.period.anchor) && p.period.anchor >= 1 && p.period.anchor <= 31);
    message.push(
      'Listening only, no copy · ' +
        new Date(p.period.start).toISOString() +
        ' to ' +
        new Date(p.period.end).toISOString() +
        ' · day ' +
        p.period.anchor
    );
  } else assert.equal(p.period, null);
  if (p.offer.kind === 'extend') {
    assert.ok(p.selection);
    fields(p.selection, ['copy', 'version', 'cycle']);
    const { copy, version, cycle } = p.selection;
    assert.ok(typeof copy === 'bigint' && copy > 0n && copy < 1n << 256n && typeof version === 'bigint' && version >= 0n && version < 1n << 256n);
    assert.ok(Number.isSafeInteger(cycle) && cycle > 0);
    message.push('Four more downloads · copy ' + copy + ' · holder version ' + version + ' · exhausted cycle ' + cycle);
  } else assert.equal(p.selection, null);
  if (p.offer.kind === 'purchase') message.push('One transferable copy. Four downloads per included recording across all holders.');
  return message.join('\n');
}

export async function verifyOrder({ purchase, artistSignature, listenerSignature }: SignedOrder) {
  const message = purchaseMessage(purchase);
  const [artist, listener] = await Promise.all([
    verifyMessage({ address: purchase.offer.artist, message: offerMessage(purchase.offer), signature: artistSignature }),
    verifyMessage({ address: purchase.listener, message, signature: listenerSignature })
  ]);
  assert.ok(artist && listener, 'Approval mismatch');
  return reference(message);
}
