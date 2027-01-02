import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { z } from 'zod';
import { assertRenewalAccount } from '../bulletinConservationRpc.js';
import { privateDirectory, integer, save, load, sync } from '../bulletinMediaState.js';
import { acquireBulletinPublisherLock } from '../bulletinPublisherLock.js';
import { BULLETIN_MEDIA_GENESIS } from '../bulletinHttpReader.js';
import { deriveProductAccountH160 } from '../signatures.js';
import { conservationPlanSchema, type ConservationPlan } from '../bulletinConservation.js';
import { reviewWindow, termEnd } from '../artistConservation.js';
import { anchor, hash } from './protocol.js';
import { recordingSourceId } from '../recordingSourceId.js';
import { publicAssetPolicySchema } from '../bulletinPublicAssets.js';
import { assertPrepared, digestOf, fingerprint, recordingIdentity, type Prepared } from './recording.js';

const address = z
  .string()
  .regex(/^0x[0-9a-f]{40}$/)
  .refine(a => a !== '0x' + '0'.repeat(40));
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const identity = z
  .object({
    chainId: z.literal(420420417),
    directoryAddress: address,
    runtime: address,
    owner: address,
    account: z.string(),
    genesis: z.literal(BULLETIN_MEDIA_GENESIS)
  })
  .strict()
  .superRefine(({ account, owner }, ctx) => {
    try {
      assertRenewalAccount(account);
      const id = AccountId(42).enc(account);
      assert.ok(id.some(n => n !== 0) && !id.subarray(20).every(n => n === 0xee) && deriveProductAccountH160(id) === owner);
      assert.ok(!['5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ', '5DnPdzxJWgfFuh1VYzpvz2TzU8BhPzfGKSzsDhGEkhvXEdca'].includes(account));
    } catch {
      ctx.addIssue({ code: 'custom', message: 'A registered artist’s native Product account is required' });
    }
  });
export type Identity = z.infer<typeof identity>;
export const limits = z
  .object({
    maxBlocks: integer.min(1).max(8192),
    maxBytes: integer.min(1),
    maxTracks: integer.min(1).max(64),
    minimumLifetimeBlocks: integer.min(65),
    serviceAccounts: z.array(z.string().min(1)).min(1).max(16)
  })
  .strict();
export type Limits = z.infer<typeof limits>;
const source = z
  .object({
    id: z.string(),
    root: z.string(),
    kind: z.enum(['audio', 'cover', 'metadata']),
    blocks: z.array(z.object({ cid: z.string(), bytes: integer.min(1) }).strict()).min(1)
  })
  .strict();
const track = z
  .object({
    id: digest,
    content: hash,
    months: z.union([z.literal(6), z.literal(12)]),
    start: integer.min(1),
    until: integer.min(1),
    // Earlier journals always carried three roles, without a separate key version.
    keyVersion: publicAssetPolicySchema.shape.scope.shape.keyVersion.optional(),
    sources: z.array(source).min(2).max(3),
    receipts: digest,
    // Keep transaction evidence distinct from a later planning decision.
    lastReview: digest.optional()
  })
  .strict();
export type Track = z.infer<typeof track>;
const projection = z.object({ span: integer.min(1), operations: integer, bytes: z.string().regex(/^(0|[1-9][0-9]{0,30})$/), continuing: integer }).strict();
const reviewRecord = z
  .object({
    schema: z.literal('dotify.recording-review.v1'),
    binding: digest,
    recording: digest,
    receipts: digest,
    previous: digest.nullable(),
    observedAt: integer.min(1),
    previousUntil: integer.min(1),
    from: integer.min(1),
    until: integer.min(1),
    months: track.shape.months,
    retention: integer.min(1),
    forecast: projection
  })
  .strict();

// The prepared release stays in custody. The outbox contains only the
// approved program and one transaction fingerprint, never sendable bytes.
const outbox = z
  .object({
    kind: z.enum(['publish', 'stop', 'withdraw']),
    // Distinguish two holds of the very same recording after a release.
    handoff: z.strictObject({ ticket: digest, decision: digest }).optional(),
    id: digest,
    content: hash,
    months: z.union([z.literal(6), z.literal(12)]),
    expires: integer.min(1),
    // Older unsubmitted drafts must review the cadence before spending.
    retention: integer.min(1).optional(),
    // Absent on older reviews. Recover a pending receipt before re-pricing.
    budget: projection.optional(),
    retiring: z.array(integer.max(8191)).max(8192).optional(),
    program: z.array(z.object({ op: z.enum(['store', 'enable', 'disable']), index: integer.max(8191) }).strict()).max(16384),
    cursor: integer,
    chain: digest,
    pending: z.object({ point: anchor, tx: hash }).strict().nullable()
  })
  .strict()
  .refine(b => b.cursor <= b.program.length && (!b.pending || b.cursor < b.program.length));
export type Outbox = z.infer<typeof outbox>;
const stateSchema = z
  .object({
    schema: z.literal('dotify.artist-recordings.v1'),
    binding: digest,
    lastHead: integer,
    // Older ledgers kept the head and the nonce of the last spent operation.
    // Preserve the full observation even if no operation has been sent yet.
    accountPoint: anchor.optional(),
    lastSeen: integer,
    tracks: z.array(track).max(64),
    // Optional on ledgers created before pre-store preparation. Keep the
    // authoritative ticket separate from the replaceable checkpoint index.
    preparation: z.strictObject({ ticket: digest, point: anchor.nullable(), offer: digest.optional() }).optional(),
    open: outbox.nullable(),
    lastNonce: integer.nullable()
  })
  .strict();
export type State = z.infer<typeof stateSchema>;
const file = 'recordings.json';
// The same enrollment binds a live journal and its independently kept approval.
export function recordingBinding(artist: Identity, bounds: Limits) {
  const who = Object.freeze(identity.parse(artist)),
    cap = limits.parse(bounds);
  assert.ok(!cap.serviceAccounts.includes(who.account));
  return { who, cap, binding: fingerprint([who, cap]) };
}

export function configuration(root: string, artist: Identity, bounds: Limits) {
  const { who, cap, binding } = recordingBinding(artist, bounds);
  // One serial queue for the native account, even across a runtime change.
  return { root, who, cap, binding, directory: join(root, fingerprint([who.genesis, who.account])) };
}
export type Configuration = ReturnType<typeof configuration>;

// Call exactly once on verified enrolment. An absent ledger on resume
// requires recovery, even when the directory itself survived.
export async function initializeRecordings(root: string, artist: Identity, bounds: Limits) {
  const { directory, binding } = configuration(root, artist, bounds);
  await privateDirectory(root);
  await mkdir(directory, { mode: 0o700 });
  await sync(root);
  await save(
    directory,
    file,
    stateSchema.parse({ schema: 'dotify.artist-recordings.v1', binding, lastSeen: 0, lastHead: 0, tracks: [], open: null, lastNonce: null })
  );
}

export function inventory({ cap, who }: Configuration, sources: ConservationPlan['sources']) {
  const plan = conservationPlanSchema.parse({
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: { account: who.account, genesis: who.genesis },
    retainedReserve: { transactions: cap.maxBlocks, bytes: String(cap.maxBytes) },
    warningBlocks: cap.minimumLifetimeBlocks,
    criticalBlocks: 64,
    sources
  });
  const sizes = new Map(plan.sources.flatMap(s => s.blocks.map(b => [b.cid, b.bytes] as const)));
  assert.equal(new Set([...sizes.keys()].map(digestOf)).size, sizes.size, 'Two codecs claim one storage digest');
  assert.ok(sizes.size <= cap.maxBlocks && [...sizes.values()].reduce((n, b) => n + b, 0) <= cap.maxBytes, 'Artist recording limit reached');
  return plan;
}

// The first period starts with the confirmed recording. A later period
// preserves that timestamp and must match its separate review on disk.
async function validatePeriod({ directory, binding }: Configuration, t: Track, now: number) {
  assert.ok(t.start <= now, 'Invalid review period');
  if (!t.lastReview) {
    assert.equal(t.until, termEnd(t.start, t.months), 'Invalid review period');
    return;
  }
  const raw = await load(join(directory, t.lastReview + '.json'));
  assert.equal(fingerprint(raw), t.lastReview, 'Invalid review digest');
  const r = reviewRecord.parse(raw);
  assert.ok(
    r.binding === binding && r.recording === t.id && r.receipts === t.receipts && r.months === t.months && r.until === t.until,
    'Invalid review binding'
  );
  assert.ok(
    t.start <= r.observedAt &&
      r.observedAt <= now &&
      t.start < r.previousUntil &&
      r.from === Math.max(r.observedAt, r.previousUntil) &&
      (r.previousUntil <= r.observedAt || reviewWindow(r.previousUntil, r.observedAt) !== null) &&
      t.until === termEnd(r.from, r.months),
    'Invalid review period'
  );
}

type UsePortfolio<T> = (state: State, persist: () => Promise<void>) => Promise<T>;

export function exclusive<T>(config: Configuration, clock: () => number, work: UsePortfolio<T>) {
  return checkedPortfolio(config, clock, work, new Map());
}

// The first rehearsal recorded the version inside the recording ID only.
// Authenticate every affected title again from its original files. This is
// an explicit local repair, never part of a watch, price or signing request.
export async function recoverRecordingVersions(root: string, artist: Identity, bounds: Limits, drafts: readonly Prepared[], clock = Date.now) {
  const config = configuration(root, artist, bounds);
  assert.ok(drafts.length && drafts.length <= config.cap.maxTracks, 'Expected original recordings');
  const versions = new Map<string, string>();
  for (const draft of drafts) {
    assertPrepared(draft);
    assert.ok(!versions.has(draft.id), 'Duplicate recording');
    versions.set(draft.id, draft.scope.keyVersion);
  }
  return checkedPortfolio(
    config,
    clock,
    async (_state, persist) => {
      await persist();
    },
    versions
  );
}

async function checkedPortfolio<T>(config: Configuration, clock: () => number, work: UsePortfolio<T>, versions: Map<string, string>) {
  const { root, directory, binding, cap, who } = config;
  await privateDirectory(root);
  const unlock = await acquireBulletinPublisherLock({ directory });
  try {
    const state = stateSchema.parse(await load(join(directory, file)));
    assert.equal(state.binding, binding, 'Changed account, generation or budget');
    state.lastSeen = integer.min(Math.max(1, state.lastSeen)).parse(clock());
    if (state.accountPoint) {
      assert.equal(state.accountPoint.head, state.lastHead);
      assert.ok(state.lastNonce === null || state.accountPoint.nonce > state.lastNonce);
    }
    if (state.open?.handoff) {
      assert.ok(state.preparation?.point && state.preparation.ticket === state.open.handoff.ticket);
      assert.ok(!state.preparation.offer && state.open.kind !== 'stop' && state.lastHead === state.preparation.point.head);
      if (state.accountPoint) assert.deepEqual(state.accountPoint, state.preparation.point);
    }
    const seen = new Set<string>();
    for (const t of state.tracks) {
      assert.ok(!seen.has(t.content) && t.start < t.until);
      await validatePeriod(config, t, state.lastSeen);
      seen.add(t.content);
      const hasCover = t.sources.some(s => s.kind === 'cover');
      assert.deepEqual(
        t.sources.map(s => s.kind),
        hasCover ? ['audio', 'cover', 'metadata'] : ['audio', 'metadata'],
        'Incomplete recording roles'
      );
      assert.ok(
        t.sources.every(s => s.id === recordingSourceId(s.kind, who.runtime, t.content, hasCover)),
        'Invalid recording source'
      );
      if (!t.keyVersion) {
        const version = versions.get(t.id);
        assert.ok(hasCover && version, 'Verify the original files before using this legacy inventory');
        t.keyVersion = version;
        versions.delete(t.id);
      }
      const scope = { chainId: who.chainId, runtimeAddress: who.runtime, contentHash: t.content, keyVersion: t.keyVersion };
      assert.equal(recordingIdentity(scope, t.sources), t.id, 'Recording inventory changed');
    }
    assert.ok(!versions.size, 'Another recording was supplied for recovery');
    assert.ok(state.tracks.length <= cap.maxTracks);
    if (state.tracks.length)
      inventory(
        config,
        state.tracks.flatMap(t => t.sources)
      );
    const persist = async () => {
      const next = stateSchema.parse(state);
      assert.ok(Buffer.byteLength(JSON.stringify(next)) <= 2 * 1024 * 1024);
      await save(directory, file, next);
    };
    return await work(state, persist);
  } finally {
    await unlock();
  }
}
