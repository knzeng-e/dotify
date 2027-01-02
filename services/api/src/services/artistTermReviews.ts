// The monitor holds the finalized counters. Only the two review flags for
// each available decision enter the private projection. A flag never
// reserves capacity, changes the term or authorizes payment.
import assert from 'node:assert/strict';
import type { Grant } from './artistAllowance.js';
import { renewalCycles, type RenewalRead } from './artistConservation.js';
import type { Offer } from './artistPlans.js';
import type { Enrollment, EnrollmentPolicy } from './artistRenewalPolicy.js';
import type { DraftStorage } from './artistRenewalStatus.js';
import type { ConservationPlan } from './bulletinConservation.js';
import type { CatalogSnapshot } from './catalog/types.js';
import { type Coverage, projectRecordingCoverage } from './recordingCoverage.js';

type Budget = NonNullable<Coverage['budget']>;
type Reviews = NonNullable<Offer['reviews']>;

export function firstTermReview(policy: EnrollmentPolicy, draft: DraftStorage, grant: Grant, now: number) {
  return compare(policy, draft, grant, now);
}

// Keep the artist, inventory, observation time and finalized account
// counters together throughout the assessment. Only the draft can vary.
export function portfolioReview(policy: EnrollmentPolicy, terms: Enrollment, plan: ConservationPlan, read: RenewalRead, catalog: CatalogSnapshot) {
  const projection = projectRecordingCoverage(policy, terms, plan, read, catalog);
  const observedAt = terms.state.lastObserved;
  return { detail: projection.detail, forDraft: (draft: DraftStorage) => compare(policy, draft, read, observedAt, projection) };
}

function compare(
  policy: EnrollmentPolicy,
  draft: DraftStorage,
  read: Grant,
  now: number,
  portfolio?: ReturnType<typeof projectRecordingCoverage>
): Reviews | undefined {
  const grant = read.authorization;
  const [artist] = policy.artists;
  assert.ok(policy.artists.length === 1 && draft.runtime === artist.runtime && draft.owner === artist.owner);
  assert.ok(policy.payer === read.renewalAccount && policy.genesis === read.genesis);
  if (!grant || grant.expiresAt <= read.head || (portfolio && !portfolio.ready)) return;
  const budget = portfolio?.detail.budget;
  const exceeds = (until: number, operations: bigint, bytes: bigint) =>
    grant.expiresAt <= read.head + Math.ceil((until - now) / 6000) ||
    BigInt(grant.remainingTransactions) < operations ||
    BigInt(grant.remainingRenewBytes) < bytes;
  const reviews: Reviews = { extensions: [] };
  const blocks = draft.storeBlocks;
  if (blocks && draft.status === 'fits') {
    // The opening quote includes one store and one first payment per
    // draft block, any pending registrations and a single rolling reserve.
    assert.equal(draft.operations, policy.maxBlocks + 2 * blocks + (budget?.first.operations ?? 0));
    const review = (months: 6 | 12) => {
      const { until, cycles } = renewalCycles(now, months, read.retention);
      const projection = portfolio?.estimateThrough(until);
      if (budget && !projection) return;
      const through = projection?.until ?? until;
      const renewals = Math.max(cycles, Math.ceil((through - now) / (read.retention * 6000)) - 1);
      const operations = BigInt(draft.operations) + BigInt(projection?.later.operations ?? 0) + BigInt(blocks) * BigInt(renewals);
      // The forecast has one spare renewal window. Store bytes have their
      // own admission check and are never deducted from renewal bytes.
      const bytes =
        BigInt(policy.maxBytes) + BigInt(projection?.first.bytes ?? 0) + BigInt(projection?.later.bytes ?? 0) + BigInt(draft.bytes) * BigInt(renewals + 1);
      return exceeds(through, operations, bytes);
    };
    const six = review(6),
      year = review(12);
    if (six !== undefined && year !== undefined) reviews.draft = { six, year };
  }
  if (portfolio && budget) {
    for (const { hash, previousUntil } of portfolio.ends) {
      const review = (months: 6 | 12) => {
        const proposed = portfolio.extension(hash, previousUntil, months);
        if (!proposed) return;
        // An extension keeps the existing graph. No initial store or
        // new first payment is added for an already registered block.
        const total = (key: keyof Budget['reserve']) => BigInt(proposed.first[key]) + BigInt(proposed.later[key]) + BigInt(proposed.reserve[key]);
        return exceeds(proposed.until, total('operations'), total('bytes'));
      };
      const six = review(6),
        year = review(12);
      if (six !== undefined && year !== undefined) reviews.extensions.push({ hash, previousUntil, six, year });
    }
  }
  return reviews.draft || reviews.extensions.length ? reviews : undefined;
}
