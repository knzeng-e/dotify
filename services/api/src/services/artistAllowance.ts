// Read-only Product account qualification. An artist's authorization belongs
// to their account. This module never constructs or selects a service signer.
import assert from 'node:assert/strict';
import { isAbsolute } from 'node:path';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { z } from 'zod';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { deriveProductAccountH160 } from './productAccountAddress.js';
import { assertRenewalAccount } from './bulletinConservationRpc.js';
import { integer } from './bulletinMediaState.js';
import { allowance, type Enrollment, type EnrollmentPolicy } from './artistRenewalPolicy.js';
import { artistInventory, renewalCycles, type RenewalRead } from './artistConservation.js';
import { draftSchema, reviewWindow, trialPolicy } from './artistRenewalStatus.js';
import type { BulletinPublisherProfile } from './bulletinPublisherProfile.js';
import type { ConservationPlan } from './bulletinConservation.js';

const path = z.string().refine(isAbsolute);
const artist = allowance.extend({ account: z.string(), trial: trialPolicy.optional() }).strict();
const accounts = AccountId(42);
export const monitorSchema = z
  .object({
    schema: z.literal('dotify.artist-monitor.v1'),
    genesis: z.literal(BULLETIN_MEDIA_GENESIS),
    directory: path,
    publisherFile: path,
    catalogFile: path,
    statusDirectory: path.optional(),
    planningDirectory: path.optional(),
    chainId: integer.min(1),
    directoryAddress: z.string().regex(/^0x[0-9a-f]{40}$/),
    artists: z.array(artist).min(1).max(64)
  })
  .strict()
  .superRefine(({ artists, chainId, statusDirectory }, ctx) => {
    const ids = artists.flatMap(a => (a.trial ? [a.trial.id] : []));
    if (ids.length && (chainId !== 420420417 || !statusDirectory || new Set(ids).size !== ids.length))
      ctx.addIssue({ code: 'custom', message: 'Storage trials require dedicated IDs and the DevNet projection' });
    for (const item of artists) {
      try {
        assertRenewalAccount(item.account);
        const id = accounts.enc(item.account);
        assert.ok(!id.subarray(20).every(n => n === 0xee) && id.some(n => n !== 0));
        assert.notEqual(item.account, '5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ');
        assert.equal(deriveProductAccountH160(id), item.owner);
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Expected the registered artist’s native Product account' });
      }
    }
    for (const field of ['runtime', 'owner', 'account'] as const) {
      if (new Set(artists.map(item => item[field])).size !== artists.length) ctx.addIssue({ code: 'custom', message: 'Repeated artist or runtime' });
    }
    if (artists.reduce((sum, a) => sum + a.maxTracks, 0) > 64) ctx.addIssue({ code: 'custom', message: 'Monitor exceeds the pilot catalog limit' });
  });
export type Monitor = z.infer<typeof monitorSchema>;
export function artistScope(input: Monitor, runtime: string): EnrollmentPolicy {
  const a = input.artists.find(item => item.runtime === runtime);
  assert.ok(a);
  return {
    chainId: input.chainId,
    directoryAddress: input.directoryAddress,
    genesis: input.genesis,
    publisherFile: input.publisherFile,
    artists: [a],
    payer: a.account,
    maxBlocks: a.maxBlocks,
    maxBytes: a.maxBytes
  };
}

// Distinguish the three counters. The first recurring cycle is charged on
// registration. A further full policy window is reserved separately. Any
// simultaneous new stores must also fit the same operation budget.
export type Grant = Pick<RenewalRead, 'genesis' | 'renewalAccount' | 'head' | 'authorization' | 'grantAbsent' | 'remainingChainRenewBytes' | 'retention'>;
type Funding = Pick<EnrollmentPolicy, 'genesis' | 'payer' | 'maxBlocks' | 'maxBytes'>;

export function capacity(read: Grant, policy: Funding, additions: number[], stores: number[] = []) {
  assert.ok(policy.genesis === read.genesis && policy.payer === read.renewalAccount);
  const total = (sizes: number[]) =>
    sizes.reduce((sum, n) => {
      assert.ok(Number.isSafeInteger(n) && n > 0 && n <= 1048576);
      return sum + BigInt(n);
    }, 0n);
  return checkBudget(read, policy, { blocks: additions.length, bytes: total(additions) }, { blocks: stores.length, bytes: total(stores) });
}

function checkBudget(read: Grant, policy: Funding, additions: { blocks: number; bytes: bigint }, stores: { blocks: number; bytes: bigint }) {
  const renew = BigInt(policy.maxBytes) + additions.bytes;
  const store = stores.bytes;
  const operations = policy.maxBlocks + additions.blocks + stores.blocks;
  const grant = read.authorization;
  const reasons: string[] = [];
  if (!grant || grant.expiresAt <= read.head) reasons.push(read.grantAbsent ? 'no-grant' : 'grant-unconfirmed');
  else {
    if (grant.remainingTransactions < operations) reasons.push('operations');
    if (store > 0n && (grant.remainingStoreBytes === undefined || BigInt(grant.remainingStoreBytes) < store)) reasons.push('store-bytes');
    if (BigInt(grant.remainingRenewBytes) < renew) reasons.push('renew-bytes');
  }
  if (BigInt(read.remainingChainRenewBytes) < renew) reasons.push('chain-renew-bytes');
  return { operations, storeBytes: store.toString(), renewBytes: renew.toString(), reasons };
}

// A conservative first-window estimate for one new release. Existing
// obligations take precedence. There is no assumed reuse of a future CID.
export function draftStorage(
  policy: EnrollmentPolicy,
  profile: Pick<BulletinPublisherProfile, 'budget' | 'releasePolicy'>,
  read: Grant,
  now: number,
  existing?: { terms: Enrollment; read: RenewalRead; blockers: string[] }
) {
  const [artist] = policy.artists;
  const publication = profile.releasePolicy;
  assert.ok(policy.artists.length === 1 && publication?.registeredArtists?.chainId === policy.chainId);
  assert.ok(read.genesis === policy.genesis && read.renewalAccount === policy.payer);
  const parts = [profile.budget, publication.cover, publication.metadata];
  const bytes = parts.reduce((sum, p) => sum + p.maxBytes, 0);
  const blocks = parts.reduce((sum, p) => sum + p.maxTransactions, 0);
  const active = existing?.read.blocks.filter(b => existing.terms.held.has(b.cid)) ?? [];
  const pending = active.filter(b => !b.registration);
  const heldBytes = active.reduce((sum, b) => sum + b.bytes, 0);
  const activeTracks = Object.values(existing?.terms.state.terms ?? {}).filter(t => t.until > now).length;
  const additions = { blocks: blocks + pending.length, bytes: BigInt(bytes) + pending.reduce((sum, b) => sum + BigInt(b.bytes), 0n) };
  const budget = checkBudget(read, policy, additions, { blocks, bytes: BigInt(bytes) });
  const { cycles } = renewalCycles(now, artist.months, read.retention);
  const conflicts = existing?.blockers.some(b => !['no-grant', 'operations', 'renew-bytes', 'chain-renew-bytes', 'artist-approval-required'].includes(b));
  const exceeded = activeTracks >= artist.maxTracks || active.length + blocks > artist.maxBlocks || heldBytes + bytes > artist.maxBytes;
  const urgent = read.authorization && read.authorization.expiresAt <= read.head + Math.max(20000, ...parts.map(p => p.minimumLifetimeBlocks));
  let status: 'allowance' | 'fits' | 'shortfall' | 'review' = 'fits';
  if (conflicts || urgent || budget.reasons.includes('grant-unconfirmed')) status = 'review';
  else if (exceeded || budget.reasons.includes('chain-renew-bytes')) status = 'shortfall';
  else if (budget.reasons.includes('no-grant')) status = 'allowance';
  else if (budget.reasons.length) status = 'shortfall';
  return draftSchema.parse({
    runtime: artist.runtime,
    owner: artist.owner,
    months: artist.months,
    bytes,
    operations: budget.operations,
    storeBlocks: blocks,
    renewals: cycles,
    status
  });
}

export function inspectArtist(policy: EnrollmentPolicy, terms: Enrollment, plan: ConservationPlan, read: RenewalRead) {
  const [a] = policy.artists;
  assert.ok(policy.artists.length === 1 && !terms.state.pending && !Object.keys(terms.state.managed).length);
  assert.ok(read.inventoryAccount === plan.identity.account && plan.identity.account !== policy.payer);
  const tracks = artistInventory(plan);
  const sizes = new Map(plan.sources.flatMap(s => s.blocks.map(b => [b.cid, b.bytes] as const)));
  const blocks = new Map(read.blocks.map(b => [b.cid, b]));
  assert.ok(blocks.size === read.blocks.length && sizes.size === blocks.size && [...sizes].every(([cid, n]) => blocks.get(cid)?.bytes === n));
  const held = read.blocks.filter(b => terms.held.has(b.cid));
  const adding = held.filter(b => b.state === 'retained' && b.renewal === 'eligible' && !b.registration);
  const reserved = capacity(
    read,
    policy,
    adding.map(b => b.bytes)
  );
  const reasons = new Set(reserved.reasons);
  const grant = read.authorization;
  if (grant && grant.expiresAt <= read.head + plan.warningBlocks) reasons.add('refresh-grant');
  const accountReady = !reasons.size;
  if (terms.issues.length) reasons.add('artist-budget');
  // The target date is a reminder. Only the artist can cancel an artist
  // registration, and only after the prepaid renewal has run.
  const stop = read.blocks.filter(
    b =>
      !terms.held.has(b.cid) &&
      b.registration?.own &&
      b.registration.recurring &&
      [...tracks].some(([key, t]) => terms.state.terms[key]?.until <= terms.state.lastObserved && t.cids.has(b.cid))
  );
  if (stop.length) reasons.add('review-end-of-term');
  const tracksStatus = [...tracks].map(([key, { artist, cids }]) => {
    assert.equal(artist, a.runtime);
    const t = terms.state.terms[key];
    const items = [...cids].map(cid => blocks.get(cid)!);
    const status = () => {
      if (!t) return 'review' as const;
      if (t.until <= terms.state.lastObserved) return 'ended' as const;
      if (items.some(b => b.state === 'expired' || b.state === 'missing')) {
        reasons.add('restore');
        return 'recover' as const;
      }
      if (items.some(b => b.state !== 'retained' || b.renewal === 'unknown' || !b.expiresAt)) {
        reasons.add('inspect');
        return 'review' as const;
      }
      if (read.grantAbsent && !grant && items.every(b => !b.registration || (b.registration.own && b.registration.recurring))) return 'allowance' as const;
      if (items.some(b => (b.registration ? !b.registration.own || !b.registration.recurring || b.renewal !== 'registered' : b.renewal !== 'eligible'))) {
        reasons.add('registration-conflict-or-refusal');
        return 'review' as const;
      }
      if (items.some(b => !b.registration && b.expiresAt! <= read.head + plan.criticalBlocks)) {
        reasons.add('urgent-expiry');
        return 'review' as const;
      }
      if (!accountReady) return 'review' as const;
      if (items.some(b => !b.registration)) {
        reasons.add('artist-approval-required');
        return 'approval' as const;
      }
      return 'scheduled' as const;
    };
    return { runtime: artist, owner: a.owner, hash: key.split(':')[1], until: t?.until ?? null, status: status() };
  });
  return {
    status: tracksStatus,
    summary: {
      head: read.head,
      at: read.blockHash,
      grantUntil: grant?.expiresAt ?? null,
      additionalRegistrations: adding.length,
      inventoryBlocks: held.length,
      registered: held.filter(b => b.registration?.own && b.registration.recurring).length,
      stopReview: stop.length,
      reviews: tracksStatus.flatMap(({ hash, until }) => {
        const window = reviewWindow(until, terms.state.lastObserved);
        return window ? [{ hash, until, window }] : [];
      }),
      awaitingFirstCycle: stop.filter(b => b.registration?.paid).length,
      reserved,
      blockers: [...reasons],
      writes: 0
    }
  };
}
