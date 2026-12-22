import assert from 'node:assert/strict';
import type { BulletinMediaInventory } from './bulletinMediaState.js';
import type { BulletinStatus } from './bulletinMedia.js';
import type { BulletinPublisherProfile } from './bulletinPublisherProfile.js';
import { releasePartBudget, type ReleaseAdmissionLedger } from './bulletinReleaseAdmission.js';
import { requireBulletinAuthorization, requireBulletinQuota } from './publicationAdmission.js';

/** Reserve the unfinished parts of existing claims for subsequent admissions
 * and writes. The active write can exclude its own part.
 * Settled parts require only their actual renewal envelope. Existing inventory
 * attempts have already consumed the corresponding store allowance. */
export function releaseQuotaReserve(
  profile: BulletinPublisherProfile,
  state: ReleaseAdmissionLedger,
  jobs: readonly BulletinMediaInventory[],
  options: { excludeJob?: string; activeJob?: string } = {}
) {
  assert.ok(profile.releasePolicy?.registeredArtists, 'Registered artist policy required');
  const parts = ['audio', 'cover', 'metadata'] as const;
  let transactions = profile.priorRenewalReserve.transactions;
  let storageBytes = 0n;
  let renewalBytes = BigInt(profile.priorRenewalReserve.bytes);
  const byId = new Map(jobs.map(job => [job.job, job]));
  for (const claim of state.releases) {
    for (const part of parts) {
      const budget = releasePartBudget(state, claim.scope, part, part === 'audio' ? profile.budget : profile.releasePolicy[part]);
      const id = claim[part];
      if (options.excludeJob && id === options.excludeJob) continue;
      const job = id ? byId.get(id) : undefined;
      if (job?.ready && id !== options.activeJob && !Object.keys(job.pending).length) {
        transactions += job.blocks.length;
        renewalBytes += job.blocks.reduce((sum, block) => sum + BigInt(block.bytes), 0n);
      } else {
        transactions += budget.maxTransactions * 2 - (job?.attemptedStores ?? 0);
        storageBytes += BigInt(budget.maxBytes - (job?.attemptedBytes ?? 0));
        renewalBytes += BigInt(budget.maxBytes);
      }
    }
  }
  assert.ok(
    Number.isSafeInteger(transactions) && storageBytes <= BigInt(Number.MAX_SAFE_INTEGER) && renewalBytes <= BigInt(Number.MAX_SAFE_INTEGER),
    'Invalid release reservation'
  );
  return { transactions, storageBytes: Number(storageBytes), bytes: Number(renewalBytes) };
}

export function requireNewReleaseQuota(
  profile: BulletinPublisherProfile,
  state: ReleaseAdmissionLedger,
  jobs: readonly BulletinMediaInventory[],
  status: BulletinStatus,
  activeJob?: string
) {
  assert.ok(profile.releasePolicy?.registeredArtists, 'Registered artist policy required');
  const budgets = [profile.budget, profile.releasePolicy.cover, profile.releasePolicy.metadata];
  const reserve = releaseQuotaReserve(profile, state, jobs, { activeJob });
  requireReleaseQuota(profile, reserve, budgets, status);
}

/** A larger prepared graph already occupies a slot; account for its proposed
 * reservation without charging another base release. */
export function requirePreparedReleaseQuota(
  profile: BulletinPublisherProfile,
  state: ReleaseAdmissionLedger,
  jobs: readonly BulletinMediaInventory[],
  status: BulletinStatus,
  activeJob?: string
) {
  requireReleaseQuota(profile, releaseQuotaReserve(profile, state, jobs, { activeJob }), [], status);
}

function requireReleaseQuota(
  profile: BulletinPublisherProfile,
  reserve: ReturnType<typeof releaseQuotaReserve>,
  budgets: BulletinPublisherProfile['budget'][],
  status: BulletinStatus
) {
  const transactions = reserve.transactions + budgets.reduce((sum, budget) => sum + budget.maxTransactions * 2, 0);
  const storageBytes = BigInt(reserve.storageBytes) + budgets.reduce((sum, budget) => sum + BigInt(budget.maxBytes), 0n);
  const renewalBytes = BigInt(reserve.bytes) + budgets.reduce((sum, budget) => sum + BigInt(budget.maxBytes), 0n);
  const { authorization, head } = status;
  assert.ok(
    Number.isSafeInteger(head) &&
      head >= 0 &&
      Number.isSafeInteger(authorization.expiresAt) &&
      Number.isSafeInteger(authorization.remainingTransactions) &&
      authorization.remainingTransactions >= 0,
    'Invalid Bulletin authorization status'
  );
  const remainingStorage = BigInt(authorization.remainingBytes);
  const remainingRenewal = BigInt(authorization.remainingRenewBytes);
  assert.ok(remainingStorage >= 0n && remainingRenewal >= 0n, 'Invalid Bulletin byte quota');
  requireBulletinAuthorization(
    profile,
    authorization.expiresAt,
    head +
      Math.max(
        profile.budget.minimumLifetimeBlocks,
        profile.releasePolicy!.cover.minimumLifetimeBlocks,
        profile.releasePolicy!.metadata.minimumLifetimeBlocks
      ) +
      1
  );
  requireBulletinQuota(profile, transactions - authorization.remainingTransactions, storageBytes - remainingStorage, renewalBytes - remainingRenewal);
}
