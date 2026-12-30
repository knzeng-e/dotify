import assert from 'node:assert/strict';
import { termEnd, type Term } from '../artistConservation.js';
import type { Track, Outbox } from './ledger.js';
import type { Reading } from './read.js';

// The runtime sweeps at period + 1. Count at the earlier expiry boundary
// and use period thereafter, as in the catalog's conservative forecast.
// A block at the exclusive end of the reviewed term needs no extra cycle.
const nominalMs = 6000;
const dayMs = 86_400_000;
const blocksBetween = (start: number, end: number) => Math.max(0, Math.ceil((end - start) / nominalMs));
export type Projection = NonNullable<Outbox['budget']>;

// Six calendar months can get longer at midnight even when a wallet
// prompt lasts just seconds. Cover every plausible UTC day up to nominal
// completion. A slower setup is re-priced before each send.
function publicationSpan(now: number, months: Term, steps: number) {
  const completion = now + steps * nominalMs;
  let longest = 0;
  for (let d = Math.floor(now / dayMs) * dayMs; d <= completion; d += dayMs) {
    longest = Math.max(longest, blocksBetween(d, termEnd(d, months)));
  }
  return longest + steps;
}

export function projectTerm(
  view: Reading,
  tracks: Track[],
  draft: readonly { cid: string }[],
  months: Term,
  now: number,
  program: Outbox['program'] = []
): Projection {
  const horizon = publicationSpan(now, months, program.length);
  return portfolioProjection(view, tracks, now, { draft, horizon, program });
}

// An extension adds no setup time. Its proposal carries a fixed observation
// time, so every existing UTC date can be priced from that exact instant.
export function portfolioProjection(
  view: Reading,
  tracks: Track[],
  now: number,
  setup?: { draft: readonly { cid: string }[]; horizon: number; program: Outbox['program'] }
): Projection {
  const expiry = new Map<string, number>();
  function include(blocks: readonly { cid: string }[], until: number) {
    for (const { cid } of blocks) expiry.set(cid, Math.max(until, expiry.get(cid) ?? 0));
  }
  if (setup) include(setup.draft, setup.horizon);
  for (const t of tracks) for (const source of t.sources) include(source.blocks, blocksBetween(now, t.until));
  // The writer waits for a new finalized block for each call. Even with
  // immediate approvals the earliest store ages during the later calls.
  // Recheck remaining work at the actual head if a step takes longer.
  const stores = new Map<string, number>();
  setup?.program.forEach((step, i) => {
    if (step.op === 'store') stores.set(setup.draft[step.index].cid, i + 1);
  });
  const span = Math.max(setup?.horizon ?? 0, ...tracks.map(t => blocksBetween(now, t.until)));
  assert.ok(Number.isSafeInteger(span) && span > 0 && view.retention > 0);
  let operations = 0;
  let bytes = 0n;
  let continuing = 0;
  // A review date does not cancel a registration. Reserve room for still
  // active earlier tracks until the last review in this artist's portfolio.
  for (const b of view.blocks) {
    const end = expiry.get(b.cid);
    assert.ok(end !== undefined && expiry.delete(b.cid), 'Missing or duplicate term');
    const first = b.expiresAt === null ? view.retention + (stores.get(b.cid) ?? 0) : Math.max(0, b.expiresAt - view.head);
    // New registrations pay once at setup. An existing paid:false
    // registration has already used its first renewal.
    const paid = b.registration?.paid === false ? 0 : 1;
    const count = (duration: number) => Math.max(0, Math.ceil((duration - first) / view.retention) - paid);
    const later = count(span);
    continuing += later - count(end);
    operations += later;
    bytes += BigInt(b.bytes) * BigInt(later);
  }
  assert.ok(!expiry.size && Number.isSafeInteger(operations), 'Incomplete term forecast');
  return { span, operations, bytes: bytes.toString(), continuing };
}

// An existing recording has a fixed UTC deadline. Bind it (and the cost)
// instead of the shrinking number of blocks left while the artist decides.
// New recordings begin at completion and retain their relative horizon.
export function reviewedBudget(projection: Projection | undefined, tracks: Track[], months: Term, now: number, steps: number) {
  if (!projection) return null;
  const { operations, bytes, continuing } = projection;
  return { operations, bytes, continuing, newSpan: publicationSpan(now, months, steps), previous: tracks.map(t => [t.id, t.until]) };
}

export function fitsReview(held: Projection | undefined, current: Projection) {
  return !!held && current.span <= held.span && current.operations <= held.operations && BigInt(current.bytes) <= BigInt(held.bytes);
}

export function remainingTerm(view: Reading, opening: { operations: number; renewBytes: string; reasons: string[] }, projection: Projection) {
  const operations = opening.operations + projection.operations;
  const renewBytes = BigInt(opening.renewBytes) + BigInt(projection.bytes);
  const throughBlock = view.head + projection.span;
  assert.ok(Number.isSafeInteger(operations) && Number.isSafeInteger(throughBlock));
  const grant = view.authorization;
  // Keep the first blocker actionable. Chain-wide headroom is a concurrent
  // quota. Never compare the sum of all future cycles with that ceiling.
  if (!opening.reasons.length && grant) {
    if (grant.remainingTransactions < operations) opening.reasons.push('term-operations');
    if (BigInt(grant.remainingRenewBytes) < renewBytes) opening.reasons.push('term-renew-bytes');
    if (grant.expiresAt <= throughBlock) opening.reasons.push('term-grant-ending');
  }
  return {
    laterOperations: projection.operations,
    laterRenewBytes: projection.bytes,
    afterEarlierReviews: projection.continuing,
    operations,
    renewBytes: renewBytes.toString(),
    throughBlock
  };
}
