// Artist choices affect private planning only. A reservation is never a
// Bulletin signature. The music writer still checks its own admission policy.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { termEnd, renewalCycles, artistInventory, reviewWindow } from './artistConservation.js';
import type { EnrollmentPolicy, Journal } from './artistRenewalPolicy.js';
import type { ConservationPlan } from './bulletinConservation.js';
import { load, save, sync, integer } from './bulletinMediaState.js';
import { acquireBulletinPublisherLock } from './bulletinPublisherLock.js';
import type { DraftStorage, statusSchema } from './artistRenewalStatus.js';

const positive = integer.min(1);
const address = z.string().regex(/^0x[0-9a-f]{40}$/);
const hash = z.string().regex(/^0x[0-9a-f]{64}$/);
const months = z.union([z.literal(6), z.literal(12)]);
const day = 86_400_000;
export const minimumGrantWindow = 20_000;
const filename = 'artist-plans.json';
const choice = z
  .object({
    runtime: address,
    hash,
    months,
    observedAt: positive,
    previousUntil: positive.nullable()
  })
  .strict();
export const planRequest = z.discriminatedUnion('action', [
  choice.extend({ action: z.enum(['reserve', 'extend']) }).strict(),
  choice.extend({ action: z.literal('release'), holdUntil: positive }).strict()
]);
export type Request = z.infer<typeof planRequest>;

const reviewPair = z.object({ six: z.boolean(), year: z.boolean() }).strict();
const reviews = z
  .object({
    draft: reviewPair.optional(),
    extensions: z.array(reviewPair.extend({ hash, previousUntil: positive }).strict()).max(64)
  })
  .strict()
  .refine(r => r.extensions.length === new Set(r.extensions.map(t => t.hash)).size);

// Each projected offer accounts for existing registrations, one full rolling
// reserve and all three publication parts. The shared chain cap is independent.
export const offerSchema = z
  .object({
    binding: hash,
    retention: positive,
    chainFree: z.string().regex(/^(0|[1-9][0-9]{0,19})$/),
    held: positive,
    grantUntil: positive,
    head: positive,
    reviews: reviews.optional()
  })
  .strict();
export type Offer = z.infer<typeof offerSchema>;
const agreement = choice
  .extend({
    binding: hash,
    owner: address,
    recorded: positive,
    until: positive,
    bytes: positive,
    operations: positive,
    commitment: positive,
    accepted: z.boolean()
  })
  .strict();
type Agreement = z.infer<typeof agreement>;
const journal = z
  .object({
    schema: z.literal('dotify.artist-plans.v1'),
    // Older journals have no binding. Only a fresh monitor pass can set one.
    projection: hash.optional(),
    lastWrite: integer,
    agreements: z.array(agreement).max(128),
    cancelled: z.record(address, positive)
  })
  .strict()
  .superRefine(({ agreements, lastWrite, cancelled }, ctx) => {
    const seen = new Set<string>();
    for (const a of agreements) {
      const key = a.runtime + ':' + a.hash;
      if (
        seen.has(key) ||
        a.recorded > lastWrite ||
        a.observedAt > a.recorded ||
        a.until !== termEnd(a.previousUntil ?? a.observedAt, a.months) ||
        (a.previousUntil && !a.accepted)
      )
        ctx.addIssue({ code: 'custom', message: 'Inconsistent artist plan' });
      seen.add(key);
    }
    if (Object.keys(cancelled).length > 64) ctx.addIssue({ code: 'custom', message: 'Too many accounts' });
  });
export type Plans = z.infer<typeof journal>;
export const emptyPlans = (): Plans => ({ schema: 'dotify.artist-plans.v1', lastWrite: 0, agreements: [], cancelled: {} });
export async function initializePlans(directory: string) {
  await mkdir(directory, { mode: 0o700 });
  await save(directory, filename, emptyPlans());
  await sync(dirname(directory));
}
export async function withPlans<T>(directory: string, apply: (plans: Plans) => Promise<T>, write = true) {
  const unlock = await acquireBulletinPublisherLock({ directory });
  try {
    const plans = journal.parse(await load(join(directory, filename)));
    const result = await apply(plans);
    if (write) await save(directory, filename, journal.parse(plans));
    return result;
  } finally {
    await unlock();
  }
}
type Projection = z.infer<typeof statusSchema>;
function projectionDigest(view: Projection) {
  // Both sides use the parsed, bounded status schema. Include the whole pool,
  // even when a caller can see just one artist. A timestamp alone can repeat.
  assert.ok(view.offers);
  return '0x' + createHash('sha256').update(JSON.stringify(view)).digest('hex');
}
export async function commitObservedPlans(directory: string, snapshot: Plans, next: Plans, view: Projection, saveTerms: () => Promise<void>) {
  await withPlans(directory, async current => {
    // A consent that arrived during the RPC read wins. Recompute before committing.
    assert.deepEqual(current, snapshot, 'Artist choices changed during observation');
    // The Studio request identifies an offer by observedAt. Never reuse that
    // time for a later observation, including a pass with no published tracks.
    assert.ok(view.observedAt > current.lastWrite && view.observedAt >= next.lastWrite, 'Artist observation did not advance');
    const projection = projectionDigest(view);
    await saveTerms();
    // Consumed holds and their replacement budget always advance together.
    Object.assign(current, next, { projection, lastWrite: view.observedAt });
  });
}
export async function withObservedPlans<T>(directory: string, view: Projection, apply: (plans: Plans) => Promise<T>, write = true) {
  return withPlans(
    directory,
    async plans => {
      // The status volume may still contain the last pass after an interruption.
      // Recheck inside the same lock as the read or mutation of the agreements.
      requirePlan(plans.projection === projectionDigest(view));
      return apply(plans);
    },
    write
  );
}
export function artistBinding(scope: EnrollmentPolicy) {
  const [a] = scope.artists;
  assert.equal(scope.artists.length, 1);
  return (
    '0x' +
    createHash('sha256')
      .update(JSON.stringify([scope.genesis, scope.chainId, scope.directoryAddress, scope.payer, a.owner, a.runtime]))
      .digest('hex')
  );
}
export function makeOffer(
  scope: EnrollmentPolicy,
  draft: DraftStorage,
  read: {
    retention: number;
    remainingChainRenewBytes: string;
    authorization: { expiresAt: number } | null;
    head: number;
  },
  pendingBytes = 0
): Offer | undefined {
  if (
    !draft.storeBlocks ||
    !read.authorization ||
    read.authorization.expiresAt <= read.head + minimumGrantWindow ||
    !Number.isSafeInteger(pendingBytes) ||
    pendingBytes < 0
  )
    return;
  return offerSchema.parse({
    binding: artistBinding(scope),
    retention: read.retention,
    chainFree: read.remainingChainRenewBytes,
    held: scope.maxBytes + pendingBytes + draft.bytes,
    grantUntil: read.authorization.expiresAt,
    head: read.head
  });
}
// The last term can end (or the first one start) during a 24-hour
// hold. The same observation that prices active windows must move that
// reserve onto or off the hold, even if this artist has no new offer.
// The agreed recording size and the time of the decision stay fixed.
export function pricePendingHolds(plans: Plans, scope: EnrollmentPolicy, active: boolean, now: number) {
  const [artist] = scope.artists;
  let pending = false;
  for (const hold of ongoing(plans, now)) {
    if (hold.accepted || hold.runtime !== artist.runtime) continue;
    assert.ok(hold.owner === artist.owner && hold.binding === artistBinding(scope));
    hold.commitment = positive.parse(hold.bytes + (active ? 0 : scope.maxBytes));
    pending = true;
  }
  return pending;
}
// Compare all participating accounts against the smallest chain headroom
// seen in this pass. Reserve the existing policy windows before new drafts.
export function poolOffers(
  grants: Array<{ remaining: string; obligations: bigint }>,
  offers: Record<string, Offer>,
  drafts: DraftStorage[],
  active: Set<string>
) {
  const free = grants.map(g => BigInt(g.remaining)).reduce((a, b) => (a < b ? a : b));
  const balance = free - grants.reduce((n, g) => n + g.obligations, 0n);
  for (const draft of drafts) {
    const offer = offers[draft.runtime];
    if (!offer) continue;
    offer.chainFree = (balance > 0n ? balance : 0n).toString();
    // The full rolling reserve is already included for an active account.
    if (active.has(draft.runtime)) offer.held = draft.bytes;
    if (draft.status === 'fits' && balance < BigInt(offer.held)) draft.status = 'shortfall';
  }
  return balance >= 0n;
}
export function currentReviews(plans: Plans, offer: Offer, runtime: string, observedAt: number, now: number) {
  // A pending hold has not entered the inventory. An extension accepted
  // after this pass has changed the portfolio, even in the same millisecond.
  if (ongoing(plans, now).some(a => a.runtime === runtime && (!a.accepted || a.observedAt >= observedAt))) return;
  return offer.reviews;
}

export function previewPlan(
  offer: Offer,
  observedAt: number,
  previousUntil: number | null,
  term: 6 | 12,
  draft?: DraftStorage,
  review?: z.infer<typeof reviewPair>
) {
  const { until, cycles } = renewalCycles(previousUntil ?? observedAt, term, offer.retention);
  // An extension has no new initial store window.
  return {
    months: term,
    until,
    cycles: previousUntil === null ? cycles : Math.ceil((until - previousUntil) / (offer.retention * 6000)),
    reviewBlock: offer.grantUntil,
    observedBlock: offer.head,
    ...(review ? { reviewGrant: term === 6 ? review.six : review.year } : {}),
    ...(previousUntil === null && draft?.storeBlocks
      ? {
          // Future renewals, including one extra cycle. This is a forecast,
          // separate from the initial upload and the rolling minimum.
          forecast: {
            operations: draft.storeBlocks * (cycles + 1),
            bytes: draft.bytes * (cycles + 1)
          }
        }
      : {})
  };
}
export function ongoing(plans: Plans, now: number) {
  assert.ok(now >= plans.lastWrite);
  return plans.agreements.filter(a => a.accepted || now < a.recorded + day);
}
export function plannedTerms(plans: Plans, runtime: string, owner: string, now: number) {
  return ongoing(plans, now)
    .filter(a => a.runtime === runtime && a.owner === owner)
    .map(({ hash, months, until, accepted, recorded }) => ({ hash, months, until, accepted, holdUntil: accepted ? null : recorded + day }));
}
export class PlanConflict extends Error {}
function requirePlan(condition: unknown): asserts condition {
  if (!condition) throw new PlanConflict('Check your plan again');
}
// A missing offer alone is ambiguous. The monitor records a separate
// permission for lapsed or expiring grants. The journal digest covers it
// and it can only authorize releasing the existing draft.
type PlanAccess = Offer | { releaseOnly: true; binding: string };
export function planAccess(view: Projection, runtime: string): PlanAccess | undefined {
  const binding = view.holdReleases?.[runtime];
  return binding ? { releaseOnly: true, binding } : view.offers?.[runtime];
}

// Both the preview and the decision run under the plan lock. A monitor
// observation prices active terms. Only pending, unexpired holds still
// compete for the remaining shared capacity at request time.
function availability(plans: Plans, draft: DraftStorage, offer: PlanAccess, observedAt: number, now: number) {
  requirePlan(draft.storeBlocks && draft.storeBlocks * 2 <= draft.operations);
  requirePlan('releaseOnly' in offer || offer.grantUntil > offer.head + minimumGrantWindow);
  const items = ongoing(plans, now);
  const mine = items.filter(a => a.runtime === draft.runtime);
  requirePlan(mine.every(a => a.binding === offer.binding && a.owner === draft.owner));
  const held = mine.some(a => !a.accepted);
  const released = (plans.cancelled[draft.runtime] ?? 0) >= observedAt;
  const commitments = items.reduce((sum, a) => (a.accepted ? sum : sum + BigInt(a.commitment)), 0n);
  const fits = !('releaseOnly' in offer) && commitments + (held ? 0n : BigInt(offer.held)) <= BigInt(offer.chainFree);
  return { items, mine, held, released, fits, initialOperations: draft.storeBlocks * 2 };
}

export function previewAvailability(plans: Plans, draft: DraftStorage, offer: PlanAccess, observedAt: number, now: number) {
  const { held, released, fits } = availability(plans, draft, offer, observedAt, now);
  // A matching hold remains visible for release. Never count that hold a
  // second time or identify a competing reservation in an artist response.
  if ('releaseOnly' in offer) return { status: draft.status, reserve: false, extend: false };
  let status: DraftStorage['status'] | 'released' = draft.status;
  if (status === 'fits') {
    if (released) status = 'released';
    else if (!fits) status = 'shortfall';
  }
  return { status, reserve: status === 'fits' && !held, extend: !released };
}

export function choosePlan(
  plans: Plans,
  input: Request,
  draft: DraftStorage,
  offer: PlanAccess,
  observedAt: number,
  now: number,
  existing?: {
    status: string;
    until: number | null;
    active: boolean;
  }
) {
  const { runtime, hash, months, previousUntil, action } = input;
  requirePlan(draft.runtime === runtime && observedAt === input.observedAt && now >= observedAt && now - observedAt < 600000);
  const { items, mine, held, released, fits, initialOperations } = availability(plans, draft, offer, observedAt, now);
  const old = mine.find(a => a.hash === hash);
  if (action === 'release') {
    // The same observation may straddle a natural expiry. A delayed
    // release must name the hold displayed, even for an identical rebooking.
    requirePlan(old && !old.accepted && !existing && old.months === months && previousUntil === null && observedAt >= old.observedAt);
    requirePlan(input.holdUntil === old.recorded + day);
    plans.cancelled[runtime] = observedAt;
    plans.agreements = items.filter(a => a !== old);
  } else {
    requirePlan(!('releaseOnly' in offer));
    if (
      old &&
      old.observedAt === observedAt &&
      old.months === months &&
      old.previousUntil === previousUntil &&
      ((action === 'reserve' && previousUntil === null) || (action === 'extend' && previousUntil !== null))
    )
      return;
    requirePlan(!released);
    const extending = action === 'extend';
    if (extending) {
      requirePlan(existing?.active && existing.status === 'scheduled' && existing.until === previousUntil && reviewWindow(previousUntil, now));
      requirePlan(!old || (old.accepted && old.until === previousUntil));
    } else {
      requirePlan(!existing && !old && previousUntil === null && draft.status === 'fits' && !held && fits);
    }
    const next: Agreement = {
      runtime,
      hash,
      months,
      previousUntil,
      observedAt,
      owner: draft.owner,
      binding: offer.binding,
      until: termEnd(previousUntil ?? observedAt, months),
      recorded: now,
      accepted: extending,
      bytes: draft.bytes,
      operations: initialOperations,
      commitment: offer.held
    };
    plans.agreements = [...items.filter(a => a !== old), next];
  }
  plans.lastWrite = now;
}

// Apply the exact dates once the independent inventory and catalog agree.
// Existing commitments and shared blocks are re-evaluated by enroll afterwards.
export function applyPlans(plans: Plans, scope: EnrollmentPolicy, plan: ConservationPlan, previous: Journal, current: Journal, now: number) {
  const tracks = artistInventory(plan);
  const sizes = new Map(plan.sources.flatMap(s => s.blocks.map(b => [b.cid, b.bytes] as const)));
  const binding = artistBinding(scope);
  const [artist] = scope.artists;
  const conflicts = new Set<string>();
  for (const a of ongoing(plans, now).filter(r => r.runtime === artist.runtime)) {
    assert.ok(a.owner === artist.owner && a.binding === binding);
    const key = a.runtime + ':' + a.hash;
    const term = current.terms[key],
      track = tracks.get(key);
    if (!term || !track) {
      assert.ok(!a.accepted, 'Lost artist agreement');
      continue;
    }
    if (!a.accepted) {
      const bytes = [...track.cids].reduce((n, cid) => n + sizes.get(cid)!, 0);
      if (bytes > a.bytes || track.cids.size * 2 > a.operations || (previous.terms[key] && previous.terms[key].start !== a.observedAt)) {
        conflicts.add(key);
        continue;
      }
      term.start = a.observedAt;
      a.accepted = true;
    } else {
      assert.ok(previous.terms[key] && (term.until === a.until || term.until === a.previousUntil));
    }
    term.until = a.until;
  }
  plans.lastWrite = now;
  return conflicts;
}
