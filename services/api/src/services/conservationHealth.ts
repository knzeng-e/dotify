// Private operator state for one exact plan. No RPC client, signer or scheduler.
import assert from 'node:assert/strict';
import { lstat, open, opendir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { canonicalCheckpointDirectory, checkpointHash, checkpointMetadata } from './bulletinCheckpointFiles.js';
import {
  assessBulletinConservation,
  conservationPlanSchema,
  conservationSnapshotSchema,
  type ConservationPlan,
  type ConservationSnapshot
} from './bulletinConservation.js';
import { integer, save, sync } from './bulletinMediaState.js';

export const HEALTH_MAX_AGE_MS = 30 * 60_000;
const MAX_FUTURE_MS = 60_000;
const file = 'health.json';
const lock = 'health.lock';
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const issue = z.enum(['dependencies', 'authorization', 'reserve']);
const conflict = z.enum(['head-regressed', 'head-conflict']);
const assessment = z.strictObject({
  head: integer,
  blockHash: z.string().regex(/^0x[0-9a-f]{64}$/),
  blockTime: integer.min(1),
  snapshotDigest: digest,
  checkedAt: integer,
  advancedAt: integer,
  severity: z.enum(['ok', 'warning', 'critical']),
  issues: z.array(issue).max(3),
  blocked: conflict.nullable()
});
const record = z.strictObject({
  schema: z.literal('dotify.bulletin.conservation-state.v1'),
  planDigest: digest,
  updatedAt: integer,
  reason: z.enum(['unobserved', 'checking', 'check-failed', 'clock-invalid', ...conflict.options, 'assessed']),
  last: assessment.nullable()
});
const stored = z.strictObject({ state: record, checksum: digest });
type State = z.infer<typeof record>;
type Last = z.infer<typeof assessment>;
export type ConservationHealth = {
  schema: 'dotify.bulletin.conservation-health.v1';
  severity: Last['severity'] | 'unknown';
  reason: State['reason'] | 'check-stale' | 'head-stalled' | 'block-stale';
  checkedAt: number | null;
  advancedAt: number | null;
  head: number | null;
  issues: Last['issues'];
};

const hash = (value: unknown) => checkpointHash(JSON.stringify(value));

async function checkDirectory(directory: string) {
  await canonicalCheckpointDirectory(directory);
  assert.ok(((await lstat(directory)).mode & 0o7777) === 0o700, 'Expected a private health directory');
}

async function entries(directory: string) {
  const names: string[] = [];
  for await (const { name } of await opendir(directory)) {
    // At most the state, one lock and one temporary file during an atomic save.
    assert.ok(names.length < 3, 'Unexpected health files');
    names.push(name);
  }
  return names.sort();
}

async function current(directory: string, plan: ConservationPlan) {
  const path = join(directory, file);
  assert.ok(((await lstat(path)).mode & 0o7777) === 0o600, 'Expected private health state');
  const contents = (await checkpointMetadata(path, 2048, new AbortController().signal)).toString('utf8');
  const { state, checksum } = stored.parse(JSON.parse(contents));
  // Detect accidental corruption. The local owner and filesystem remain trusted.
  assert.ok(contents === JSON.stringify({ state, checksum }) && hash(state) === checksum && hash(plan) === state.planDigest, 'Invalid state or changed plan');
  const { last, reason } = state;
  if (last) {
    assert.ok(last.advancedAt <= last.checkedAt && last.checkedAt <= state.updatedAt, 'Inconsistent observation times');
    assert.ok(last.blockTime - state.updatedAt <= MAX_FUTURE_MS, 'Finalized block time too far ahead');
    assert.ok((last.severity === 'ok') === !last.issues.length && new Set(last.issues).size === last.issues.length, 'Inconsistent assessment');
    if (last.issues.includes('reserve')) assert.equal(last.severity, 'critical', 'A reserve shortfall is critical');
  }
  if (reason === 'assessed') assert.ok(last && !last.blocked, 'No trusted finality');
  if (reason === 'unobserved') assert.ok(!last && !state.updatedAt, 'Unexpected prior observation');
  if (reason === 'head-conflict' || reason === 'head-regressed') assert.ok(last?.blocked === reason, 'Missing finality alert');
  return state;
}

// A crashed writer leaves an exclusive marker, even if it died just before or
// after a state replacement. Never replace or release another writer's marker.
async function write(directory: string, initialize: boolean, run: (persist: (value: State) => Promise<void>) => Promise<State>) {
  await checkDirectory(directory);
  const expected = initialize ? [] : [file];
  assert.deepEqual(await entries(directory), expected, 'Unexpected health files or busy writer');
  const path = join(directory, lock);
  const owner = await open(path, 'wx', 0o600);
  const assertOwner = async () => {
    const held = await owner.stat();
    const found = await lstat(path);
    assert.ok(held.nlink === 1 && held.dev === found.dev && held.ino === found.ino, 'Lost health lock');
  };
  let durable = false;
  let pending: string | undefined;
  try {
    await sync(directory);
    durable = true;
    assert.deepEqual(await entries(directory), [...expected, lock], 'Health directory changed');
    return await run(async value => {
      durable = false;
      await assertOwner();
      if (pending) {
        // A missing or replaced in-flight record needs operator review. Do
        // not recreate it from an RPC response that may belong to an old run.
        await checkDirectory(directory);
        const bytes = await checkpointMetadata(join(directory, file), 2048, new AbortController().signal);
        assert.ok(bytes.toString('utf8') === pending, 'Health state changed during observation');
      }
      const state = record.parse(value);
      const payload = { state, checksum: hash(state) };
      await save(directory, file, payload);
      pending = JSON.stringify(payload);
      durable = true;
    });
  } finally {
    try {
      if (durable) {
        await assertOwner();
        await unlink(path);
        await sync(directory);
      }
    } finally {
      await owner.close();
    }
  }
}

function time(clock: () => number, floor: number) {
  try {
    const now = clock();
    return Number.isSafeInteger(now) && now >= floor ? now : null;
  } catch {
    return null;
  }
}

function report({ last, reason }: State, now: number | null): ConservationHealth {
  let status: ConservationHealth['reason'] = reason;
  if (now === null) status = 'clock-invalid';
  else if (reason === 'assessed' && last) {
    if (last.blockTime - now > MAX_FUTURE_MS) status = 'clock-invalid';
    else if (now - last.checkedAt >= HEALTH_MAX_AGE_MS) status = 'check-stale';
    else if (now - last.advancedAt >= HEALTH_MAX_AGE_MS) status = 'head-stalled';
    else if (now - last.blockTime >= HEALTH_MAX_AGE_MS) status = 'block-stale';
  }
  const valid = status === 'assessed' ? last : null;
  return {
    schema: 'dotify.bulletin.conservation-health.v1',
    severity: valid?.severity ?? 'unknown',
    reason: status,
    checkedAt: last?.checkedAt ?? null,
    advancedAt: last?.advancedAt ?? null,
    head: last?.head ?? null,
    issues: valid?.issues ?? []
  };
}

export async function initializeHealth(directory: string, plan: ConservationPlan): Promise<ConservationHealth> {
  const planDigest = hash(conservationPlanSchema.parse(plan));
  const initial = await write(directory, true, async persist => {
    const state: State = { schema: 'dotify.bulletin.conservation-state.v1', planDigest, updatedAt: 0, reason: 'unobserved', last: null };
    await persist(state);
    return state;
  });
  return report(initial, 0);
}

export async function readHealth(directory: string, plan: ConservationPlan, clock = Date.now): Promise<ConservationHealth> {
  const parsed = conservationPlanSchema.parse(plan);
  await checkDirectory(directory);
  // Bracket the atomic snapshot read with lock checks. A writer visible on
  // either side invalidates this sample, even if it just released its lock.
  const before = await entries(directory);
  const state = await current(directory, parsed);
  const after = await entries(directory);
  if (before.includes(lock) || after.includes(lock)) return report({ ...state, reason: 'checking' }, state.updatedAt);
  assert.deepEqual(before, [file], 'Unexpected health files');
  assert.deepEqual(after, [file], 'Unexpected health files');
  return report(state, time(clock, state.updatedAt));
}

type Reading = { snapshot: ConservationSnapshot; blockTime: number };

function assess(plan: ConservationPlan, reading: Reading, last: Last | null, checkedAt: number): Pick<State, 'last' | 'reason'> {
  const { blockTime } = reading;
  const snapshot = conservationSnapshotSchema.parse(reading.snapshot);
  const result = assessBulletinConservation(plan, snapshot);
  const { head, blockHash, severity } = result;
  // Concurrent RPC responses can arrive in any order. Keep every observed field,
  // including position, counters and unavailable reads, independent of key order.
  const observations = Object.keys(snapshot.observations)
    .sort()
    .map(cid => [cid, snapshot.observations[cid]]);
  const snapshotDigest = hash({ ...snapshot, observations });
  const validTime = Number.isSafeInteger(blockTime) && blockTime > 0;
  if (last) {
    const same = head === last.head;
    if (head < last.head) return { reason: 'head-regressed', last: { ...last, blocked: 'head-regressed' } };
    const timeConflict = validTime && (same ? blockTime !== last.blockTime : blockTime <= last.blockTime);
    if (timeConflict || same !== (blockHash === last.blockHash) || (same && last.snapshotDigest !== snapshotDigest))
      return { reason: 'head-conflict', last: { ...last, blocked: 'head-conflict' } };
    if (same && last.blocked) return { reason: last.blocked, last };
  }
  if (!validTime) return { reason: 'clock-invalid', last };
  // Distinct content identifiers cannot occupy the same storage entry.
  const positions = new Set<string>();
  for (const observed of Object.values(snapshot.observations)) {
    if (observed.state !== 'present') continue;
    const position = observed.block + ':' + observed.index;
    if (positions.has(position)) return { reason: 'check-failed', last };
    positions.add(position);
  }
  const advancedAt = last?.head === head ? last.advancedAt : checkedAt;
  const issues: Last['issues'] = [];
  if (result.blocks.some(block => block.severity !== 'ok')) issues.push('dependencies');
  if (result.accountSeverity !== 'ok') issues.push('authorization');
  if (result.authorizationState === 'active' && !result.quotaSufficient) issues.push('reserve');
  return { reason: 'assessed', last: { head, blockHash, blockTime, snapshotDigest, checkedAt, advancedAt, severity, issues, blocked: null } };
}

export async function observeHealth(directory: string, plan: ConservationPlan, read: () => Promise<Reading>, clock = Date.now): Promise<ConservationHealth> {
  const parsed = conservationPlanSchema.parse(plan);
  const committed = await write(directory, false, async persist => {
    const state = await current(directory, parsed);
    const start = time(clock, state.updatedAt);
    if (start === null) {
      state.reason = 'clock-invalid';
    } else {
      state.updatedAt = start;
      state.reason = 'checking';
      await persist(state);
      let result: Pick<State, 'last' | 'reason'>;
      try {
        result = assess(parsed, await read(), state.last, start);
      } catch {
        // Never retain or forward provider errors, addresses or failed payloads.
        result = { last: state.last, reason: 'check-failed' };
      }
      // Measure freshness from the start and retain the completion clock as a
      // lower bound. A delayed response cannot become a brand new reading.
      const end = time(clock, start);
      state.updatedAt = end ?? start;
      if (end === null || (result.reason === 'assessed' && result.last && result.last.blockTime - end > MAX_FUTURE_MS)) {
        // Clock failure cannot establish progress or erase evidence of a
        // conflicting head. A new, consistent height must clear that alert.
        if (result.last?.blocked) state.last = result.last;
        state.reason = 'clock-invalid';
      } else Object.assign(state, result);
    }
    await persist(state);
    return state;
  });
  // Count time spent persisting and unlocking, even across a suspended process.
  // A later observer cannot replace the result of this invocation.
  return report(committed, committed.reason === 'assessed' ? time(clock, committed.updatedAt) : committed.updatedAt);
}
