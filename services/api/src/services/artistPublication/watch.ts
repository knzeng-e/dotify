// Private, single-pass observation of an operator's preverified enrollment.
// The signed-in writer alone can reconcile an outbox or change consent.
import assert from 'node:assert/strict';
import { conservationSnapshotSchema, conservationTemplateSchema, type ConservationPlan } from '../bulletinConservation.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { integer } from '../bulletinMediaState.js';
import { withDeadline } from '../deadline.js';
import { active, unregistered, validateReading } from './admission.js';
import { configuration, exclusive, inventory, type Configuration, type Identity, type Limits, type State } from './ledger.js';
import type { archive, Reading } from './read.js';

type Reader = Pick<ReturnType<typeof archive>, 'observe' | 'finalizedHead'>;
const expiry = integer.max(0xffffffff - 1);

function observe(reader: Reader, config: Configuration, state: State, plan: ConservationPlan, owner: AbortSignal) {
  return withDeadline(owner, BULLETIN_RPC_READ_MS, async signal => {
    // Release the account lock even when a disconnected reader never replies.
    let abort!: () => void;
    const interrupted = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      const read = structuredClone(await Promise.race([reader.observe(structuredClone(plan), signal), interrupted]));
      signal.throwIfAborted();
      const point = validateReading(read, state, config, plan);
      if ('inventoryAccount' in read) assert.equal(read.inventoryAccount, config.who.account);
      const pending = state.open?.pending?.point;
      if (pending) {
        assert.ok(point.head >= pending.head && point.nonce >= pending.nonce, 'Observation predates the outbox');
        if (point.head === pending.head) assert.ok(point.blockHash === pending.blockHash && point.nonce === pending.nonce, 'Conflicting observation');
      }
      const tip = await Promise.race([reader.finalizedHead(signal), interrupted]);
      signal.throwIfAborted();
      assert.equal(tip, point.blockHash);
      return read;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  });
}

function activeSchedule(read: Reading, plan: ConservationPlan) {
  // The pinned runtime sweeps at period + 1. Review dates and pending stops
  // do not end a registration. Only count debits still ahead of the artist.
  const interval = read.retention + 1;
  const schedule = read.blocks.filter(active).map(b => {
    const due = b.expiresAt! + 1;
    return { due, firstCharge: b.registration!.paid ? due + interval : due, bytes: b.bytes };
  });
  if (!schedule.length) return { nextDueBlock: null, funding: null };
  const charges = schedule.map(b => b.firstCharge);
  const throughBlock = integer.max(0xffffffff).parse(Math.max(...charges));
  let operations = 0;
  let renewBytes = 0n;
  for (const { firstCharge, bytes } of schedule) {
    // Earlier blocks can be due again before the final first debit.
    const count = 1 + Math.floor((throughBlock - firstCharge) / interval);
    operations += count;
    renewBytes += BigInt(bytes) * BigInt(count);
  }
  const safetyBlocks = plan.warningBlocks;
  const observed = conservationSnapshotSchema.shape.authorization.safeParse(read.authorization);
  const grant = observed.success && read.grantAbsent === false && observed.data && observed.data.expiresAt <= 0xffffffff ? observed.data : null;
  const reasons: string[] = [];
  // At expiresAt the reader no longer reports who paid, but the sweep
  // is still one block away. The known schedule alone cannot establish
  // sufficient quota while a missing or expired block may still be billed.
  if (read.blocks.some(b => (b.state === 'expired' || b.state === 'missing') && !unregistered(b))) reasons.push('registration-unconfirmed');
  if (!grant) reasons.push(read.authorization === null && read.grantAbsent === true ? 'no-grant' : 'grant-unconfirmed');
  else if (grant.expiresAt <= read.head) reasons.push('grant-expired');
  else {
    if (grant.expiresAt - throughBlock <= safetyBlocks) reasons.push('grant-ending');
    if (grant.remainingTransactions < operations) reasons.push('operations');
    if (BigInt(grant.remainingRenewBytes) < renewBytes) reasons.push('renew-bytes');
  }
  // Network headroom is a concurrent margin against the policy reserve.
  // Adding future charges here would count the same space repeatedly.
  const chain = conservationTemplateSchema.shape.retainedReserve.shape.bytes.safeParse(read.remainingChainRenewBytes);
  const chainMargin = !chain.success ? 'unknown' : BigInt(chain.data) < BigInt(plan.retainedReserve.bytes) ? 'low' : 'available';
  return {
    nextDueBlock: Math.min(...schedule.map(b => b.due)),
    funding: {
      scope: 'active-renewals',
      nextChargeBlock: Math.min(...charges),
      throughBlock,
      safetyBlocks,
      operations,
      renewBytes: renewBytes.toString(),
      grantUntil: grant?.expiresAt ?? null,
      sufficient: !reasons.length,
      reasons,
      chainMargin
    } as const
  };
}

function summarize(state: State, read: Reading, checkedAt: number, plan: ConservationPlan) {
  const references = new Map<string, number>();
  const titles = state.tracks.map(({ id, content, months, until, sources }) => {
    const ids = new Set(sources.flatMap(s => s.blocks.map(b => b.cid)));
    for (const cid of ids) references.set(cid, (references.get(cid) ?? 0) + 1);
    const stopping = state.open?.kind === 'stop' && state.open.id === id && state.open.content === content;
    return { months, until, stopping, ids };
  });
  const retiring = titles.find(t => t.stopping)?.ids;
  assert.ok(state.open?.kind !== 'stop' || retiring, 'Missing retirement target');
  const positions = new Map(read.blocks.map(b => [b.cid, b]));
  for (const { registration, expiresAt, renewal, state, absenceConfirmed } of read.blocks) {
    if (registration !== null) {
      assert.ok(!absenceConfirmed, 'Conflicting registration');
      assert.ok(
        typeof registration.own === 'boolean' && typeof registration.recurring === 'boolean' && typeof registration.paid === 'boolean',
        'Invalid registration'
      );
    }
    if (state === 'retained') assert.ok(renewal === 'registered' || renewal === 'eligible' || renewal === 'refused', 'Unknown renewal state');
    if (expiresAt !== null) {
      const stored = expiry.parse(expiresAt) - read.retention;
      assert.ok(stored > 0 && stored <= read.head, 'Invalid storage height');
    }
  }
  function counts(ids: Iterable<string>) {
    const blocks = { total: 0, active: 0, prepaid: 0, uncovered: 0, retiring: 0, shared: 0, missing: 0, expired: 0 };
    for (const cid of ids) {
      const item = positions.get(cid)!;
      const shared = references.get(cid)! > 1;
      blocks.total++;
      if (shared) blocks.shared++;
      if (item.state === 'missing') blocks.missing++;
      if (item.state === 'expired') blocks.expired++;
      if (active(item)) {
        blocks.active++;
        if (item.registration!.paid) blocks.prepaid++;
      } else if (!shared && retiring?.has(cid) && unregistered(item)) blocks.retiring++;
      else blocks.uncovered++;
    }
    return blocks;
  }
  const tracks = titles.map(({ ids, ...title }) => ({ ...title, reviewDue: title.until <= checkedAt, blocks: counts(ids) }));
  const future = tracks.filter(t => !t.reviewDue).map(t => t.until);
  return {
    head: read.head,
    blocks: counts(positions.keys()),
    tracks,
    reviewsDue: tracks.length - future.length,
    nextReviewAt: future.length ? Math.min(...future) : null,
    ...activeSchedule(read, plan)
  };
}

export async function watchRecordings(root: string, artist: Identity, bounds: Limits, reader: Reader, clock = Date.now, signal = new AbortController().signal) {
  try {
    signal.throwIfAborted();
    const config = configuration(root, artist, bounds);
    const report = await exclusive(config, clock, async state => {
      signal.throwIfAborted();
      const { open, tracks } = state;
      // Only completed titles have a durable graph. A draft can already own
      // registrations, even without a receipt. Never infer its coverage here.
      const pending = open ? { kind: open.kind, reconciling: open.pending !== null } : null;
      const coverage = pending ? 'partial' : tracks.length ? 'complete' : 'empty';
      const common = { coverage, pending, completed: tracks.length, writes: 0 } as const;
      if (!tracks.length) {
        assert.ok(open?.kind !== 'stop', 'Missing retirement target');
        return {
          ...common,
          checkedAt: state.lastSeen,
          head: null,
          blocks: null,
          tracks: [],
          reviewsDue: 0,
          nextReviewAt: null,
          nextDueBlock: null,
          funding: null
        };
      }
      const plan = inventory(
        config,
        tracks.flatMap(t => t.sources)
      );
      const read = await observe(reader, config, state, plan, signal);
      const checkedAt = integer.min(state.lastSeen).parse(clock());
      assert.ok(checkedAt - state.lastSeen < BULLETIN_RPC_READ_MS, 'Expired observation');
      return { ...common, checkedAt, ...summarize(state, read, checkedAt, plan) };
    });
    signal.throwIfAborted();
    return report;
  } catch {
    // Filesystem, archive, cancellation and assertion errors can carry private
    // paths, CIDs, account names or receipt hashes. Never forward their cause.
    throw new Error('Recording watch unavailable');
  }
}
