// The watchdog reads only verified monitor output. No signing material,
// account address, media or per-title data belongs in its external report.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { integer } from './bulletinMediaState.js';
import { artistBinding } from './artistPlans.js';
import type { RenewalRead } from './artistConservation.js';
import type { EnrollmentPolicy } from './artistRenewalPolicy.js';
import { artistScope, type Monitor } from './artistAllowance.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const hex = z.string().regex(/^0x[a-f0-9]{64}$/);
const allowance = z.string().regex(/^(0|[1-9][0-9]{0,19})$/);
const row = z
  .object({
    expires: integer.nullable(),
    through: integer,
    ever: z.boolean(),
    registered: z.boolean(),
    prepaid: z.boolean()
  })
  .strict();
const seen = z
  .object({
    at: hex,
    height: integer,
    movedAt: integer,
    remaining: allowance.nullable(),
    grantUntil: integer.nullable(),
    blocks: z.record(digest, row)
  })
  .strict();
export type ObservedAccount = z.infer<typeof seen>;
const counts = z
  .object({
    blocking: integer,
    reminders: integer,
    atRisk: integer,
    lost: integer,
    collisions: integer,
    moved: integer,
    scheduled: integer,
    blocks: integer
  })
  .strict();
export const watchFile = 'artist-watch.json';
export const watchSchema = z
  .object({
    schema: z.literal('dotify.artist-watch.v1'),
    policy: digest,
    observedAt: integer,
    attempt: integer.nullable(),
    accounts: z.record(hex, seen),
    counts
  })
  .strict()
  .superRefine((w, c) => {
    const accounts = Object.values(w.accounts);
    const blocks = accounts.flatMap(a => Object.values(a.blocks));
    if (
      accounts.length > 64 ||
      blocks.length > 8192 ||
      blocks.length !== w.counts.blocks ||
      w.counts.scheduled !== blocks.filter(b => b.registered).length ||
      w.counts.lost !== blocks.filter(b => b.ever && !b.registered).length ||
      accounts.some(a => a.movedAt > w.observedAt) ||
      blocks.some(b => b.through <= w.observedAt || (b.registered && (!b.ever || b.expires === null)) || (b.prepaid && !b.registered))
    )
      c.addIssue({ code: 'custom', message: 'Incomplete observation' });
  });
type Watch = z.infer<typeof watchSchema>;
const emptyCounts = () => ({ blocking: 0, reminders: 0, atRisk: 0, lost: 0, collisions: 0, moved: 0, scheduled: 0, blocks: 0 });
export function blankWatch(config: Monitor): Watch {
  return {
    schema: 'dotify.artist-watch.v1',
    policy: createHash('sha256').update(JSON.stringify(config)).digest('hex'),
    observedAt: 0,
    attempt: null,
    accounts: {},
    counts: emptyCounts()
  };
}
type Reading = Pick<RenewalRead, 'genesis' | 'head' | 'renewalAccount' | 'blockHash' | 'authorization'> & Partial<Pick<RenewalRead, 'blocks'>>;
export type WatchPass = ReturnType<typeof compareObservations>;
export function compareObservations(
  scope: EnrollmentPolicy,
  previous: Watch,
  read: Reading,
  held: ReadonlyMap<string, number>,
  now: number,
  warning = 20000,
  critical = 5000
) {
  assert.ok(now >= previous.observedAt && read.genesis === scope.genesis && read.renewalAccount === scope.payer);
  const id = artistBinding(scope),
    old = previous.accounts[id];
  assert.ok(!old || read.head > old.height || (read.head === old.height && read.blockHash === old.at), 'Regressed finality');
  const movedAt = old?.height === read.head ? old.movedAt : now;
  assert.ok(now - movedAt < 600000, 'Finalized head stopped');
  const account: ObservedAccount = {
    height: read.head,
    at: read.blockHash,
    movedAt,
    remaining: read.authorization?.remainingRenewBytes ?? null,
    grantUntil: read.authorization?.expiresAt ?? null,
    blocks: {}
  };
  const metrics = emptyCounts(),
    blockers = new Set<string>();
  const prior = old?.blocks ?? {};
  for (const item of read.blocks ?? []) {
    const through = held.get(item.cid);
    if (through === undefined) continue;
    const tag = Buffer.from(CID.parse(item.cid).multihash.digest).toString('hex');
    assert.ok(!account.blocks[tag] && through > now);
    const before = prior[tag];
    const expires = item.expiresAt ?? null;
    const registered = !!(
      item.state === 'retained' &&
      expires &&
      expires > read.head &&
      item.renewal === 'registered' &&
      item.registration?.own &&
      item.registration.recurring
    );
    const ever = registered || !!(before?.ever && before.through > now);
    const prepaid = registered && !!item.registration?.paid;
    account.blocks[tag] = { expires, through, ever, registered, prepaid };
    metrics.blocks++;
    if (registered) metrics.scheduled++;
    if (ever && !registered) {
      metrics.lost++;
      blockers.add('registration-lost');
    }
    if (!expires || item.state !== 'retained' || expires <= read.head) blockers.add('retention-unconfirmed');
    else if (!registered && expires - read.head <= warning) {
      metrics.atRisk++;
      if (expires - read.head <= critical) blockers.add('urgent-expiry');
    }
    if (before?.expires && before.through > now && expires) {
      if (expires < before.expires) blockers.add('expiry-regression');
      if (expires > before.expires && before.registered && registered) metrics.moved++;
    }
  }
  assert.equal(held.size, metrics.blocks, 'Missing current block');
  for (const [tag, b] of Object.entries(prior)) if (b.through > now) assert.ok(account.blocks[tag]?.through >= b.through, 'Unexpired dependency disappeared');
  if (old?.height === read.head) {
    assert.ok(old.remaining === account.remaining && old.grantUntil === account.grantUntil);
    for (const [tag, b] of Object.entries(account.blocks)) {
      const a = prior[tag];
      if (a) assert.ok(a.expires === b.expires && a.registered === b.registered && a.prepaid === b.prepaid, 'Conflicting finalized reads');
    }
  }
  // Delta includes unrelated consumption or replenishment. Attribution
  // requires separate matching events and a dedicated account.
  const delta = old?.remaining != null && account.remaining !== null ? (BigInt(old.remaining) - BigInt(account.remaining)).toString() : null;
  return { id, runtime: scope.artists[0].runtime, account, blockers, metrics, delta };
}
export function collectWatch(config: Monitor, previous: Watch, passes: WatchPass[], now: number) {
  const watch = blankWatch(config);
  const owners = new Map<string, WatchPass>();
  const conflicts = new Set<string>();
  assert.ok(now >= previous.observedAt && passes.length === config.artists.length);
  watch.observedAt = now;
  for (const pass of passes) {
    assert.ok(!watch.accounts[pass.id] && artistBinding(artistScope(config, pass.runtime)) === pass.id);
    watch.accounts[pass.id] = pass.account;
    for (const hash of Object.keys(pass.account.blocks)) {
      const prior = owners.get(hash);
      if (prior) {
        conflicts.add(hash);
        prior.blockers.add('shared-payer-conflict');
        pass.blockers.add('shared-payer-conflict');
      } else owners.set(hash, pass);
    }
    for (const k of Object.keys(watch.counts) as Array<keyof typeof watch.counts>) watch.counts[k] += pass.metrics[k];
  }
  // New artists may enter the policy. Removal or account migration needs
  // explicit reconciliation, even when a catalog is temporarily empty.
  for (const id of Object.keys(previous.accounts)) assert.ok(watch.accounts[id], 'Lost monitor binding');
  watch.counts.collisions = conflicts.size;
  watch.counts.blocking = passes.filter(p => p.blockers.size).length;
  return watchSchema.parse(watch);
}
export function watchHealth(config: Monitor, data: unknown, now: number) {
  const w = watchSchema.parse(data);
  const age = now - w.observedAt;
  const stale =
    !w.observedAt ||
    age < 0 ||
    age >= 600000 ||
    w.policy !== blankWatch(config).policy ||
    (w.attempt !== null && (now < w.attempt || now - w.attempt >= 240000)) ||
    Object.keys(w.accounts).length !== config.artists.length ||
    config.artists.some(a => !w.accounts[artistBinding(artistScope(config, a.runtime))]) ||
    Object.values(w.accounts).some(a => now - a.movedAt >= 600000);
  if (stale) return { code: 1, state: 'incomplete' };
  const c = w.counts;
  const code = c.blocking || c.lost || c.collisions ? 3 : c.reminders || c.atRisk ? 2 : 0;
  return { code, state: code === 3 ? 'attention' : code === 2 ? 'review' : 'observed', ageMs: age, running: w.attempt !== null, ...c };
}
