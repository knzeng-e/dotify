import { z } from 'zod';
import { artistInventory, type RenewalRead } from './artistConservation.js';
import type { Enrollment, RenewalPolicy } from './artistRenewalPolicy.js';
import type { ConservationPlan } from './bulletinConservation.js';
import { integer } from './bulletinMediaState.js';
import { offerSchema } from './artistPlans.js';
import { coverageSchema } from './recordingCoverage.js';

const address = z.string().regex(/^0x[0-9a-f]{40}$/);

export { reviewWindow } from './artistConservation.js';

export const draftSchema = z
  .object({
    runtime: address,
    owner: address,
    months: z.union([z.literal(6), z.literal(12)]),
    bytes: integer.min(1),
    operations: integer.min(1),
    storeBlocks: integer.min(1).optional(),
    renewals: integer.min(1),
    status: z.enum(['allowance', 'fits', 'shortfall', 'review'])
  })
  .strict();
export type DraftStorage = z.infer<typeof draftSchema>;
export const trialPolicy = z.object({ id: z.string().regex(/^[0-9a-f]{32}$/), admitUntil: integer.min(1) }).strict();
export const trialProjection = trialPolicy
  .extend({
    reserveBytes: integer.min(1),
    reserveOperations: integer.min(1),
    floor: integer.min(1),
    available: z.boolean()
  })
  .strict();
export const statusSchema = z
  .object({
    chainId: integer,
    directoryAddress: address,
    observedAt: integer,
    drafts: z.array(draftSchema).max(64).optional(),
    offers: z.record(address, offerSchema).optional(),
    holdReleases: z.record(address, z.string().regex(/^0x[0-9a-f]{64}$/)).optional(),
    coverage: z.record(address, coverageSchema).optional(),
    trials: z.record(address, trialProjection).optional(),
    tracks: z
      .array(
        z
          .object({
            runtime: address,
            owner: address,
            hash: z.string().regex(/^0x[0-9a-f]{64}$/),
            until: integer.nullable(),
            status: z.enum(['review', 'recover', 'setting-up', 'approval', 'allowance', 'scheduled', 'ended'])
          })
          .strict()
      )
      .max(64)
  })
  .strict()
  .refine(({ offers, holdReleases }) => !holdReleases || (offers && Object.keys(holdReleases).every(runtime => !offers[runtime])), 'Conflicting plan access')
  .refine(({ drafts }) => !drafts || new Set(drafts.map(d => d.runtime)).size === drafts.length, 'Duplicate artist scope')
  .refine(({ tracks }) => new Set(tracks.map(t => t.runtime + ':' + t.hash)).size === tracks.length, 'Duplicate track');

// Derived only from the last finalized observation, never from planned calls.
// Keep the signer, allowance, private inventory and receipts out of the API.
export function studioProjection(policy: RenewalPolicy, terms: Enrollment, plan: ConservationPlan, read: RenewalRead, blockers: readonly string[] = []) {
  const blocks = new Map(read.blocks.map(b => [b.cid, b]));
  const tracks = [...artistInventory(plan)].map(([key, { artist, cids }]) => {
    const term = terms.state.terms[key];
    const records = [...cids].map(cid => blocks.get(cid));
    function observedStatus(): z.infer<typeof statusSchema>['tracks'][number]['status'] {
      if (!term) return 'review';
      if (term.until <= terms.state.lastObserved) return 'ended';
      if (records.some(b => b?.state === 'missing' || b?.state === 'expired')) return 'recover';
      if (
        !read.authorization ||
        read.authorization.expiresAt <= read.head + plan.warningBlocks ||
        !read.checks.accountBytesFit ||
        !read.checks.operationsFit ||
        !read.checks.chainBytesFit
      )
        return 'review';
      let complete = true;
      for (const b of records) {
        if (!b || b.state !== 'retained' || terms.state.pending?.cid === b.cid) return 'review';
        const managed = Object.hasOwn(terms.state.managed, b.cid);
        if (b.registration) {
          if (b.renewal !== 'registered' || !b.registration.own || !b.registration.recurring || !managed) return 'review';
        } else {
          if (
            managed ||
            b.renewal !== 'eligible' ||
            !b.expiresAt ||
            b.expiresAt <= read.head + 100 ||
            b.bytes > policy.maxBatchBytes ||
            terms.state.pending ||
            blockers.includes('protect-next-window')
          )
            return 'review';
          complete = false;
        }
      }
      return complete ? 'scheduled' : 'setting-up';
    }
    const status = observedStatus();
    return { runtime: artist, owner: policy.artists.find(a => a.runtime === artist)!.owner, hash: key.split(':')[1], until: term?.until ?? null, status };
  });
  return statusSchema.parse({ chainId: policy.chainId, directoryAddress: policy.directoryAddress, observedAt: terms.state.lastObserved, tracks });
}
