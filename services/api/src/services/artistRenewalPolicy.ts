import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { integer } from './bulletinMediaState.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { artistInventory, termEnd, type RenewalRead } from './artistConservation.js';
import { assertRenewalAccount } from './bulletinConservationRpc.js';
import { conservationPlanSchema, type ConservationPlan } from './bulletinConservation.js';

const positive = integer.min(1);
const address = z.string().regex(/^0x[0-9a-f]{40}$/);
const path = z.string().refine(isAbsolute);
export const allowance = z
  .object({
    runtime: address,
    owner: address,
    months: z.union([z.literal(6), z.literal(12)]),
    maxTracks: positive.max(64),
    maxBlocks: positive.max(8192),
    maxBytes: positive
  })
  .strict();
export const renewalPolicySchema = z
  .object({
    schema: z.literal('dotify.artist-renewals.v1'),
    funding: z.literal('explicit-service-sponsorship'),
    genesis: z.literal(BULLETIN_MEDIA_GENESIS),
    payer: z.string(),
    statusDirectory: path.optional(),
    directory: path,
    seedFile: path,
    publisherFile: path,
    catalogFile: path,
    chainId: positive,
    directoryAddress: address,
    maxBatch: positive.max(64),
    maxBatchBytes: positive,
    maxBlocks: positive.max(8192),
    maxBytes: positive,
    artists: z.array(allowance).min(1).max(64)
  })
  .strict()
  .superRefine((policy, ctx) => {
    assertRenewalAccount(policy.payer);
    if (policy.payer === '5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ')
      ctx.addIssue({ code: 'custom', message: 'Product deployment pool cannot sponsor artist renewals' });
    if (
      new Set(policy.artists.map(a => a.runtime)).size !== policy.artists.length ||
      new Set(policy.artists.map(a => a.owner)).size !== policy.artists.length ||
      policy.artists.reduce((n, a) => n + BigInt(a.maxBytes), 0n) > BigInt(policy.maxBytes) ||
      policy.artists.reduce((n, a) => n + a.maxBlocks, 0) > policy.maxBlocks
    )
      ctx.addIssue({ code: 'custom', message: 'Duplicate artist or oversubscribed per-window budget' });
  });
export type RenewalPolicy = z.infer<typeof renewalPolicySchema>;
export type EnrollmentPolicy = Pick<
  RenewalPolicy,
  'genesis' | 'chainId' | 'directoryAddress' | 'publisherFile' | 'payer' | 'artists' | 'maxBlocks' | 'maxBytes'
>;
const id = z.string().regex(/^0x[0-9a-f]{40}:0x[0-9a-f]{64}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const action = z.enum(['enable_auto_renew', 'disable_auto_renew']);
export const journalSchema = z
  .object({
    schema: z.literal('dotify.artist-terms.v1'),
    binding: digest,
    lastObserved: integer,
    terms: z.record(id, z.object({ fingerprint: digest, start: positive, until: positive }).strict()),
    managed: z.record(z.string(), integer),
    pending: z.object({ cid: z.string(), method: action, nonce: integer, head: integer }).strict().nullable()
  })
  .strict();
export type Journal = z.infer<typeof journalSchema>;
export type Intent = NonNullable<Journal['pending']>;
const fingerprint = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
export function initialJournal(policy: EnrollmentPolicy): Journal {
  return {
    schema: 'dotify.artist-terms.v1',
    binding: fingerprint([policy.genesis, policy.chainId, policy.directoryAddress, policy.payer, policy.publisherFile]),
    lastObserved: 0,
    terms: {},
    managed: {},
    pending: null
  };
}

// A term starts once, on first accepted catalog observation. The private
// catalog and the publisher must agree before the caller can enroll it.
// Previously enrolled sources cannot silently disappear from the inventory.
export function enroll(policy: EnrollmentPolicy, previous: Journal, plan: ConservationPlan, now: number, inactive: Set<string> = new Set()) {
  const state = journalSchema.parse(previous);
  assert.equal(state.binding, initialJournal(policy).binding);
  assert.ok(now >= state.lastObserved && Number.isSafeInteger(now) && now > 0);
  assert.ok(plan.identity.genesis === policy.genesis && plan.identity.account !== policy.payer);
  const tracks = artistInventory(conservationPlanSchema.parse(plan));
  for (const key of Object.keys(state.terms)) assert.ok(tracks.has(key), 'Missing previously enrolled track');
  const held = new Map<string, number>();
  const issues: string[] = [];
  const bytes = new Map(plan.sources.flatMap(s => s.blocks.map(b => [b.cid, b.bytes] as const)));
  // Existing commitments have priority over a new release regardless of input order.
  for (const [key, track] of [...tracks].sort(([a], [b]) => Number(!!state.terms[b]) - Number(!!state.terms[a]) || a.localeCompare(b))) {
    const artist = policy.artists.find(a => a.runtime === track.artist);
    assert.ok(artist, 'Unapproved artist');
    const fp = fingerprint([artist.owner, plan.identity, plan.sources.filter(s => s.id.endsWith(':' + key)).sort((a, b) => a.id.localeCompare(b.id))]);
    const old = state.terms[key];
    if (old) assert.ok(old.fingerprint === fp && old.start <= now && old.until > old.start, 'Track changed under an existing term');
    if (!old && inactive.has(key)) continue;
    if (old && old.until <= now) continue;
    const siblings = [...tracks].filter(([other, t]) => other !== key && t.artist === track.artist && state.terms[other]?.until > now);
    const ids = new Set([...track.cids, ...siblings.flatMap(([, t]) => [...t.cids])]);
    if (siblings.length + 1 > artist.maxTracks || ids.size > artist.maxBlocks || [...ids].reduce((n, c) => n + bytes.get(c)!, 0) > artist.maxBytes) {
      assert.ok(!old, 'Cannot cut a committed budget');
      issues.push(key);
      continue;
    }
    const term = (state.terms[key] ??= { fingerprint: fp, start: now, until: termEnd(now, artist.months) });
    for (const cid of track.cids) held.set(cid, Math.max(held.get(cid) ?? 0, term.until));
  }
  state.lastObserved = now;
  return { state, held, issues };
}

export type Enrollment = ReturnType<typeof enroll>;
export function decideRenewals(policy: RenewalPolicy, terms: Enrollment, read: RenewalRead) {
  assert.ok(read.renewalAccount === policy.payer && read.genesis === policy.genesis);
  const { held, state } = terms;
  const observed = new Map(read.blocks.map(b => [b.cid, b]));
  const blockers = new Set<string>();
  const candidates: Pick<Intent, 'cid' | 'method'>[] = [];
  assert.ok([...held.keys(), ...Object.keys(state.managed)].every(cid => observed.has(cid)));
  if (terms.issues.length) blockers.add('artist-budget');
  if (state.pending) {
    const p = state.pending,
      b = observed.get(p.cid);
    // Only positive, later evidence resolves a lost enable acknowledgement.
    // An absent entry cannot prove a disable. Never submit twice on a timeout.
    if (p.method === 'enable_auto_renew' && b?.registration?.own && b.registration.recurring && read.head > p.head) {
      state.managed[p.cid] = read.head;
      state.pending = null;
    } else return { blockers: ['pending'], actions: [] };
  }
  const grant = read.authorization;
  const granted = !!grant && grant.expiresAt > read.head + 100;
  if (!granted) blockers.add('authorization');
  else if (grant.expiresAt <= read.head + 20000) blockers.add('refresh-grant');
  const funded = read.checks.operationsFit && read.checks.accountBytesFit && read.checks.chainBytesFit;
  if (!funded) blockers.add('reserve');
  for (const b of read.blocks) {
    const reg = b.registration;
    const managed = Object.hasOwn(state.managed, b.cid);
    if (!held.has(b.cid) && !managed) continue;
    if (b.state !== 'retained' || b.renewal === 'unknown') {
      blockers.add(b.state === 'missing' || b.state === 'expired' ? 'restore' : 'inspect');
      continue;
    }
    if (reg && (!reg.own || !reg.recurring || !managed)) {
      blockers.add('registration-conflict');
      continue;
    }
    if (!held.has(b.cid)) {
      if (!reg) {
        blockers.add('registration-lost');
        continue;
      }
      if (reg.paid) {
        blockers.add('prepaid');
        continue;
      }
      if (granted) candidates.push({ cid: b.cid, method: 'disable_auto_renew' });
    } else if (!reg) {
      if (managed) {
        blockers.add('registration-lost');
        continue;
      }
      if (b.renewal !== 'eligible' || !b.expiresAt || b.expiresAt <= read.head + 100) {
        blockers.add('not-eligible');
        continue;
      }
      if (granted && funded) candidates.push({ cid: b.cid, method: 'enable_auto_renew' });
    }
  }
  // Protect the next window while prepaying the current batch. A grant
  // that just covers existing obligations cannot onboard another release.
  const additions = candidates.filter(a => a.method === 'enable_auto_renew');
  const incremental = additions.reduce((n, a) => n + observed.get(a.cid)!.bytes, 0);
  const enough =
    !!grant &&
    grant.remainingTransactions >= policy.maxBlocks + additions.length &&
    BigInt(grant.remainingRenewBytes) >= BigInt(policy.maxBytes) + BigInt(incremental) &&
    BigInt(read.remainingChainRenewBytes) >= BigInt(policy.maxBytes) + BigInt(incremental);
  if (additions.length && !enough) blockers.add('protect-next-window');
  let bytes = 0;
  const actions = candidates
    .filter(a => {
      if (a.method === 'enable_auto_renew' && !enough) return false;
      const size = a.method === 'enable_auto_renew' ? observed.get(a.cid)!.bytes : 0;
      if (bytes + size > policy.maxBatchBytes) {
        blockers.add('batch-limit');
        return false;
      }
      bytes += size;
      return true;
    })
    .slice(0, Math.min(policy.maxBatch, grant?.remainingTransactions ?? 0));
  if (actions.length < candidates.length) blockers.add('batch-limit');
  return { blockers: [...blockers], actions };
}
