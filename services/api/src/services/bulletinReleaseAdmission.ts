// Durable storage admission, not listening authority or an on-chain reservation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  budgetSchema,
  integer,
  jobId,
  load,
  privateDirectory,
  save,
  sync,
  bulletinInventoryLayout,
  type BulletinMediaInventory
} from './bulletinMediaState.js';
import { COMPACT_BULLETIN_LAYOUT, STANDARD_BULLETIN_LAYOUT, type BulletinStorageLayout } from './bulletinStorageLayout.js';
import { PublicationAdmissionError, PublicationCapacityError } from './publicationAdmission.js';
import type { StreamingScope } from './streamingFormat.js';
import { writeWindowSchema, type BulletinPipelineLimits } from './bulletinPipeline.js';
import { BULLETIN_BLOCK_COUNT_MAX, BULLETIN_BLOCK_MAX, BULLETIN_GRAPH_MAX } from './bulletinGraph.js';

const address = z.string().regex(/^0x[0-9a-f]{40}$/);
const keyVersion = z
  .string()
  .regex(/^dotify-content-key-v(?:[2-9]|[1-9][0-9]+)$/)
  .max(80);
const artistSchema = z.object({ owner: address, chainId: integer.min(1), runtimeAddress: address, keyVersion }).strict();
export const releaseScopeSchema = artistSchema
  .omit({ owner: true })
  .extend({ contentHash: z.string().regex(/^0x[0-9a-f]{64}$/) })
  .strict();
export const releasePolicySchema = z
  .object({
    schema: z.literal('dotify.bulletin.release-policy.v1'),
    artists: z.array(artistSchema).max(16),
    registeredArtists: artistSchema
      .pick({ chainId: true, keyVersion: true })
      .extend({ maxReleasesPerArtist: integer.min(1).max(64).optional() })
      .strict()
      .optional(),
    maxReleases: integer.min(1).max(64),
    cover: budgetSchema,
    metadata: budgetSchema,
    total: z.object({ maxBytes: integer.min(1), maxTransactions: integer.min(1) }).strict()
  })
  .strict()
  .superRefine((value, ctx) => {
    if (Boolean(value.registeredArtists) === Boolean(value.artists.length))
      ctx.addIssue({ code: 'custom', message: 'Select listed artists or registered artists' });
    if (value.registeredArtists?.maxReleasesPerArtist !== undefined && value.registeredArtists.maxReleasesPerArtist > value.maxReleases)
      ctx.addIssue({ code: 'custom', message: 'Artist release limit exceeds the global release limit' });
    const keys = value.artists.map(a => `${a.chainId}:${a.runtimeAddress}:${a.keyVersion}`);
    if (new Set(keys).size !== keys.length) ctx.addIssue({ code: 'custom', message: 'Duplicate release artist scope' });
  });
export type ReleasePolicy = z.infer<typeof releasePolicySchema>;
export const releasePolicyKeyVersions = (policy: ReleasePolicy) =>
  policy.registeredArtists ? [policy.registeredArtists.keyVersion] : policy.artists.map(artist => artist.keyVersion);
export type ReleasePart = 'audio' | 'cover' | 'metadata';

// The job binds the entire directory, including the full-size image. A new
// encoder can change it even when the artist selects the same source file.
export class CoverReservationConflictError extends PublicationAdmissionError {
  constructor() {
    super();
    this.name = 'CoverReservationConflictError';
    this.message = 'This cover doesn’t match the one already reserved for this track. Keep your draft and contact Dotify before trying again.';
  }
}

const entrySchema = z
  .object({
    scope: releaseScopeSchema,
    owner: address.optional(),
    audio: jobId.optional(),
    cover: jobId.optional(),
    metadata: jobId.optional()
  })
  .strict();
const preparedReservationSchema = z
  .object({
    root: z.string().regex(/^b[a-z2-7]{20,110}$/),
    bytes: integer.min(1).max(BULLETIN_GRAPH_MAX),
    transactions: integer.min(1).max(BULLETIN_BLOCK_COUNT_MAX)
  })
  .strict();
const legacyLedgerSchema = z
  .object({
    schema: z.literal('dotify.bulletin.release-admission.v1'),
    profileSha256: z.string().regex(/^[0-9a-f]{64}$/),
    releases: z.array(entrySchema).max(64)
  })
  .strict();
export const admissionExtensionSchema = z
  .object({
    owner: address,
    scope: releaseScopeSchema,
    previousAdmissionSha256: z.string().regex(/^[0-9a-f]{64}$/),
    writeWindow: writeWindowSchema.optional()
  })
  .strict();
export const compactAdmissionExtensionSchema = admissionExtensionSchema.extend({ audioLayout: z.literal(COMPACT_BULLETIN_LAYOUT) }).strict();
export const releaseAdmissionLedgerSchema = z.discriminatedUnion('schema', [
  legacyLedgerSchema,
  legacyLedgerSchema
    .extend({ schema: z.literal('dotify.bulletin.release-admission.v2'), extensions: z.array(admissionExtensionSchema).min(1).max(63) })
    .strict(),
  legacyLedgerSchema
    .extend({
      schema: z.literal('dotify.bulletin.release-admission.v3'),
      releases: z.array(z.union([entrySchema, entrySchema.extend({ audioLayout: z.literal(COMPACT_BULLETIN_LAYOUT) }).strict()])).max(64),
      extensions: z
        .array(z.union([admissionExtensionSchema, compactAdmissionExtensionSchema]))
        .min(1)
        .max(63)
    })
    .strict(),
  legacyLedgerSchema
    .extend({
      schema: z.literal('dotify.bulletin.release-admission.v4'),
      releases: z
        .array(
          entrySchema
            .extend({
              audioLayout: z.literal(COMPACT_BULLETIN_LAYOUT).optional(),
              audioReservation: preparedReservationSchema.optional()
            })
            .strict()
        )
        .max(64),
      extensions: z.array(z.union([admissionExtensionSchema, compactAdmissionExtensionSchema])).max(63)
    })
    .strict(),
  legacyLedgerSchema
    .extend({
      schema: z.literal('dotify.bulletin.release-admission.v5'),
      releases: z
        .array(
          entrySchema
            .extend({
              audioLayout: z.literal(COMPACT_BULLETIN_LAYOUT).optional(),
              audioReservation: preparedReservationSchema.optional(),
              coverReservation: preparedReservationSchema.optional(),
              metadataReservation: preparedReservationSchema.optional()
            })
            .strict()
        )
        .max(64),
      extensions: z.array(z.union([admissionExtensionSchema, compactAdmissionExtensionSchema])).max(63)
    })
    .strict()
]);
export type ReleaseAdmissionLedger = z.infer<typeof releaseAdmissionLedgerSchema>;
export const admissionExtensions = (state: ReleaseAdmissionLedger) => ('extensions' in state ? state.extensions : []);
export function releasePipeline(pipeline: BulletinPipelineLimits, state: ReleaseAdmissionLedger, scope: StreamingScope): BulletinPipelineLimits {
  const extension = admissionExtensions(state).find(e => releaseIdentity(e.scope) === releaseIdentity(scope));
  return {
    concurrency: pipeline.concurrency,
    maxInFlightBytes: pipeline.maxInFlightBytes,
    ...(extension?.writeWindow ? { writeWindow: extension.writeWindow } : {})
  };
}
export function releaseAudioLayout(state: ReleaseAdmissionLedger, scope: StreamingScope): BulletinStorageLayout {
  const extension = admissionExtensions(state).find(e => releaseIdentity(e.scope) === releaseIdentity(scope));
  return extension && 'audioLayout' in extension && extension.audioLayout === COMPACT_BULLETIN_LAYOUT ? COMPACT_BULLETIN_LAYOUT : STANDARD_BULLETIN_LAYOUT;
}
// Two bounded replacement attempts for an enlarged graph. Its identity and
// exact block set remain immutable across all attempts.
const PREPARED_RETRY_OPERATIONS = 2;
type ReleaseEntry = ReleaseAdmissionLedger['releases'][number];
function assertSameClaim(entry: ReleaseEntry, part: ReleasePart, name: string, owner?: string) {
  if (!entry[part] || entry[part] === name) return;
  if (part === 'cover' && owner) throw new CoverReservationConflictError();
  throw new PublicationAdmissionError();
}

const reservationField = { audio: 'audioReservation', cover: 'coverReservation', metadata: 'metadataReservation' } as const;
function partReservation(entry: ReleaseEntry | undefined, part: ReleasePart): z.infer<typeof preparedReservationSchema> | undefined {
  if (!entry) return undefined;
  if (part === 'audio') return 'audioReservation' in entry ? entry.audioReservation : undefined;
  if (part === 'cover') return 'coverReservation' in entry ? entry.coverReservation : undefined;
  return 'metadataReservation' in entry ? entry.metadataReservation : undefined;
}
export function releasePartBudget(state: ReleaseAdmissionLedger, scope: StreamingScope, part: ReleasePart, base: z.infer<typeof budgetSchema>) {
  const reservation = partReservation(
    state.releases.find(e => releaseIdentity(e.scope) === releaseIdentity(scope)),
    part
  );
  return reservation
    ? {
        ...base,
        maxBytes: Math.max(base.maxBytes, reservation.bytes + PREPARED_RETRY_OPERATIONS * BULLETIN_BLOCK_MAX),
        maxTransactions: Math.max(base.maxTransactions, reservation.transactions + PREPARED_RETRY_OPERATIONS)
      }
    : base;
}
export function releaseAudioBudget(state: ReleaseAdmissionLedger, scope: StreamingScope, base: z.infer<typeof budgetSchema>) {
  return releasePartBudget(state, scope, 'audio', base);
}
// A normalized JSON digest binds the reviewed checkpoint without trusting file whitespace.
export const admissionDigest = (state: ReleaseAdmissionLedger) => createHash('sha256').update(JSON.stringify(state)).digest('hex');
export const admissionArchive = (digest: string) => {
  assert.match(digest, /^[0-9a-f]{64}$/);
  return `admission-before-${digest}.json`;
};
const FILE = 'release-admission.json';
export const releaseIdentity = (input: StreamingScope): string => {
  const s = releaseScopeSchema.parse(input);
  return createHash('sha256')
    .update(JSON.stringify([s.chainId, s.runtimeAddress, s.contentHash, s.keyVersion]))
    .digest('hex');
};
export function releaseJob(scope: StreamingScope, part: ReleasePart, root = ''): string {
  const bytes = createHash('sha256')
    .update(`dotify-release-v1:${releaseIdentity(scope)}:${part}:${root}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = bytes.toString('hex');
  return `stream-${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Only called by fresh-state provisioning. Startup must never recreate this file. */
export async function initializeReleaseAdmission(directory: string, profileSha256: string) {
  await privateDirectory(directory);
  const state = releaseAdmissionLedgerSchema.parse({ schema: 'dotify.bulletin.release-admission.v1', profileSha256, releases: [] });
  const file = await open(join(directory, FILE), 'wx', 0o600);
  try {
    await file.writeFile(JSON.stringify(state));
    await file.sync();
  } finally {
    await file.close();
  }
  await sync(directory);
}

/** The owning publisher lifetime lease excludes other processes. This local tail
 * also serializes audio admission with cover/metadata claims in this process. */
export function createReleaseAdmission(input: {
  directory: string;
  profileSha256: string;
  policy: ReleasePolicy;
  audio: z.infer<typeof budgetSchema>;
  assertCanReserve?: (state: ReleaseAdmissionLedger) => Promise<void>;
  assertCanResizePart?: (state: ReleaseAdmissionLedger) => Promise<void>;
}) {
  const policy = releasePolicySchema.parse(input.policy);
  const perRelease = {
    bytes: input.audio.maxBytes + policy.cover.maxBytes + policy.metadata.maxBytes,
    transactions: input.audio.maxTransactions + policy.cover.maxTransactions + policy.metadata.maxTransactions
  };
  const allowedCount = Math.min(
    policy.maxReleases,
    Math.floor(policy.total.maxBytes / perRelease.bytes),
    Math.floor(policy.total.maxTransactions / perRelease.transactions)
  );
  assert.ok(
    Number.isSafeInteger(perRelease.bytes) && Number.isSafeInteger(perRelease.transactions) && allowedCount > 0,
    'Release policy cannot reserve a complete release'
  );
  // Existing registered profiles retain their digest and previous claims.
  // New claims default to one release per verified owner unless an operator
  // configured a different limit when creating the profile.
  const artistLimit = policy.registeredArtists ? (policy.registeredArtists.maxReleasesPerArtist ?? 1) : undefined;
  const assertNewReleaseCapacity = (state: ReleaseAdmissionLedger, scope: StreamingScope, owner?: string) => {
    const extended = new Map(admissionExtensions(state).map(e => [releaseIdentity(e.scope), e]));
    const extension = extended.get(releaseIdentity(scope));
    if (extension) {
      if (policy.registeredArtists && extension.owner !== owner?.toLowerCase()) throw new PublicationAdmissionError();
      return;
    }
    if (artistLimit !== undefined) {
      if (owner === undefined) throw new PublicationAdmissionError();
      const ownerClaims = state.releases.filter(entry => entry.owner === owner.toLowerCase() && !extended.has(releaseIdentity(entry.scope))).length;
      if (ownerClaims >= artistLimit) throw new PublicationCapacityError({ kind: 'release-slots', scope: 'artist' });
    }
    if (state.releases.filter(e => !extended.has(releaseIdentity(e.scope))).length >= allowedCount)
      throw new PublicationCapacityError({ kind: 'release-slots' });
  };
  let tail: Promise<unknown> = Promise.resolve();
  const assertArtistScope = (scope: StreamingScope, owner?: string) => {
    releaseScopeSchema.parse(scope);
    const normalizedOwner = owner?.toLowerCase();
    if (policy.registeredArtists) {
      // The service checks the current on-chain owner before a new claim.
      const { chainId, keyVersion } = policy.registeredArtists;
      if (scope.chainId !== chainId || scope.keyVersion !== keyVersion || (normalizedOwner !== undefined && !address.safeParse(normalizedOwner).success))
        throw new PublicationAdmissionError();
      return;
    }
    const artist = policy.artists.find(a => a.chainId === scope.chainId && a.runtimeAddress === scope.runtimeAddress && a.keyVersion === scope.keyVersion);
    if (!artist || (normalizedOwner !== undefined && artist.owner !== normalizedOwner)) throw new PublicationAdmissionError();
  };
  const requireClaimOwner = (entry: z.infer<typeof entrySchema> | undefined, owner?: string) => {
    if (policy.registeredArtists && entry && owner !== undefined && entry.owner !== owner.toLowerCase()) throw new PublicationAdmissionError();
  };
  let expectedExtensions: string | undefined;
  const read = async () => {
    await privateDirectory(input.directory);
    const state = releaseAdmissionLedgerSchema.parse(await load(join(input.directory, FILE)));
    assert.equal(state.profileSha256, input.profileSha256, 'Release admission profile changed');
    const ids = state.releases.map(e => releaseIdentity(e.scope));
    assert.equal(new Set(ids).size, ids.length, 'Duplicate release admission');
    const extensions = admissionExtensions(state);
    const extensionIds = extensions.map(e => releaseIdentity(e.scope));
    assert.equal(new Set(extensionIds).size, extensionIds.length, 'Duplicate release extension');
    assert.ok(allowedCount + extensions.length <= 64, 'Release extensions exceed capacity bound');
    const observedExtensions = JSON.stringify(extensions);
    if (expectedExtensions !== undefined)
      assert.equal(observedExtensions, expectedExtensions, 'Release extensions changed; restart after reviewed maintenance');
    for (const [index, extension] of extensions.entries()) {
      assertArtistScope(extension.scope, extension.owner);
      if (policy.registeredArtists) {
        assert.ok(!extension.writeWindow && !('audioLayout' in extension), 'Registered artist extension must use the existing publication profile');
        const claimed = state.releases.find(e => releaseIdentity(e.scope) === extensionIds[index]);
        if (claimed) assert.equal(claimed.owner, extension.owner, 'Registered artist extension owner changed');
      }
      const previous = releaseAdmissionLedgerSchema.parse(await load(join(input.directory, admissionArchive(extension.previousAdmissionSha256))));
      assert.equal(admissionDigest(previous), extension.previousAdmissionSha256, 'Release extension archive changed');
      assert.equal(previous.profileSha256, input.profileSha256, 'Release extension profile changed');
      assert.deepEqual(admissionExtensions(previous), extensions.slice(0, index), 'Release extension history changed');
      assert.ok(!previous.releases.some(e => releaseIdentity(e.scope) === extensionIds[index]), 'Extension cannot refund an existing release');
      for (const entry of previous.releases) {
        const retained = state.releases.find(e => releaseIdentity(e.scope) === releaseIdentity(entry.scope));
        assert.ok(retained, 'Release extension lost a prior reservation');
        assert.deepEqual(retained.scope, entry.scope, 'Release extension changed a prior scope');
        assert.equal(retained.owner, entry.owner, 'Release extension changed a prior owner');
        assert.equal(
          'audioLayout' in retained ? retained.audioLayout : STANDARD_BULLETIN_LAYOUT,
          'audioLayout' in entry ? entry.audioLayout : STANDARD_BULLETIN_LAYOUT,
          'Release extension changed a prior layout'
        );
        for (const part of ['audio', 'cover', 'metadata'] as const) {
          if (partReservation(entry, part))
            assert.deepEqual(partReservation(retained, part), partReservation(entry, part), 'Release extension changed a prior part reservation');
          if (entry[part]) assert.equal(retained[part], entry[part], 'Release extension changed a prior claim');
        }
      }
    }
    assert.ok(state.releases.filter(e => !extensionIds.includes(releaseIdentity(e.scope))).length <= allowedCount, 'Release admission exceeds aggregate cap');
    assert.ok(state.releases.length <= allowedCount + extensions.length, 'Release admission exceeds aggregate cap');
    const jobs = state.releases.flatMap(e => [e.audio, e.cover, e.metadata].filter((j): j is string => Boolean(j)));
    assert.equal(new Set(jobs).size, jobs.length, 'Duplicate release job claim');
    const artistClaims = new Map<string, number>();
    for (const entry of state.releases) {
      assertArtistScope(entry.scope);
      assert.equal(Boolean(entry.owner), Boolean(policy.registeredArtists), 'Release claim owner does not match admission mode');
      if (policy.registeredArtists?.maxReleasesPerArtist !== undefined && entry.owner && !extensionIds.includes(releaseIdentity(entry.scope))) {
        const claims = (artistClaims.get(entry.owner) ?? 0) + 1;
        assert.ok(claims <= policy.registeredArtists.maxReleasesPerArtist, 'Release admission exceeds artist cap');
        artistClaims.set(entry.owner, claims);
      }
      assert.equal(
        'audioLayout' in entry ? entry.audioLayout : STANDARD_BULLETIN_LAYOUT,
        releaseAudioLayout(state, entry.scope),
        'Release claim layout differs from admission'
      );
      if (entry.audio) assert.equal(entry.audio, releaseJob(entry.scope, 'audio'), 'Audio admission identity changed');
      for (const part of ['audio', 'cover', 'metadata'] as const) {
        const reservation = partReservation(entry, part);
        if (!reservation) continue;
        assert.ok(policy.registeredArtists && entry.owner && entry[part], 'Prepared reservation requires an admitted registered artist');
        assert.equal(entry[part], releaseJob(entry.scope, part, part === 'audio' ? '' : reservation.root), 'Prepared reservation job changed');
        const base = part === 'audio' ? input.audio : policy[part];
        assert.ok(reservation.bytes > base.maxBytes || reservation.transactions > base.maxTransactions, 'Prepared reservation must extend the base budget');
      }
    }
    expectedExtensions ??= observedExtensions;
    return state;
  };
  // A replaced file can have nlink=0 between open() and stat(). Keep strict
  // file validation; serialize every public snapshot with atomic claim writes.
  // claim() already holds this tail and therefore calls read() directly.
  const snapshot = () => {
    const task = tail.then(read);
    tail = task.catch(() => undefined);
    return task;
  };
  const checkClaim = (state: ReleaseAdmissionLedger, scope: StreamingScope, owner?: string) => {
    const entry = state.releases.find(e => releaseIdentity(e.scope) === releaseIdentity(scope));
    requireClaimOwner(entry, owner);
    if (!entry) assertNewReleaseCapacity(state, scope, owner);
    return entry;
  };
  const check = async (scope: StreamingScope, owner?: string) => {
    assertArtistScope(scope, owner);
    checkClaim(await snapshot(), scope, owner);
  };
  // The graph is measured by custody after validating the exact files. The
  // proposed ledger remains in memory until its full quota is verified.
  const prepareReservation = async (
    state: ReleaseAdmissionLedger,
    entry: ReleaseEntry,
    part: ReleasePart,
    graph: z.infer<typeof preparedReservationSchema>
  ) => {
    const measured = preparedReservationSchema.parse(graph);
    const base = part === 'audio' ? input.audio : policy[part];
    const previous = partReservation(entry, part);
    if (previous) {
      assert.deepEqual(previous, measured, 'Prepared asset differs from its reserved graph');
      return { state, budget: releasePartBudget(state, entry.scope, part, base) };
    }
    if (measured.bytes <= base.maxBytes && measured.transactions <= base.maxTransactions) return { state, budget: base };
    if (!policy.registeredArtists || !input.assertCanResizePart) throw new PublicationAdmissionError();
    const proposed = releaseAdmissionLedgerSchema.parse({
      ...state,
      schema:
        part === 'audio' && state.schema !== 'dotify.bulletin.release-admission.v5'
          ? 'dotify.bulletin.release-admission.v4'
          : 'dotify.bulletin.release-admission.v5',
      extensions: admissionExtensions(state),
      releases: state.releases.map(e => (e === entry ? { ...e, [reservationField[part]]: measured } : e))
    });
    await input.assertCanResizePart(proposed);
    return { state: proposed, budget: releasePartBudget(proposed, entry.scope, part, base) };
  };
  return {
    check,
    needsReservation(state: ReleaseAdmissionLedger, scope: StreamingScope, owner: string) {
      if (!policy.registeredArtists || !owner) throw new PublicationAdmissionError();
      assertArtistScope(scope, owner);
      return !checkClaim(state, scope, owner);
    },
    validate: snapshot,
    assertArtistScope,
    async audioLayout(scope: StreamingScope) {
      assertArtistScope(scope);
      return releaseAudioLayout(await snapshot(), scope);
    },
    async validateInventories(jobs: BulletinMediaInventory[]) {
      const state = await snapshot();
      assert.ok(jobs.length <= (allowedCount + admissionExtensions(state).length) * 3, 'Too many release inventories');
      for (const job of jobs) {
        const entry = state.releases.find(e => releaseIdentity(e.scope) === releaseIdentity(job.scope));
        const part: ReleasePart = job.generation === 'public-cover-v1' ? 'cover' : job.generation === 'public-metadata-v1' ? 'metadata' : 'audio';
        assert.ok(entry && entry[part] === job.job, 'Publication inventory lacks its durable release claim');
        assert.equal(
          bulletinInventoryLayout(job),
          part === 'audio' ? releaseAudioLayout(state, job.scope) : STANDARD_BULLETIN_LAYOUT,
          'Publication layout differs from immutable admission'
        );
        assert.equal(job.job, releaseJob(job.scope, part, part === 'audio' ? '' : job.root), 'Release inventory job changed');
        const reservation = partReservation(entry, part);
        if (reservation) {
          assert.equal(job.root, reservation.root, 'Prepared reservation root changed');
          assert.equal(job.blocks.length, reservation.transactions, 'Prepared reservation block count changed');
          assert.equal(
            job.blocks.reduce((sum, block) => sum + block.bytes, 0),
            reservation.bytes,
            'Prepared reservation bytes changed'
          );
        }
        assert.deepEqual(
          job.budget,
          releasePartBudget(state, job.scope, part, part === 'audio' ? input.audio : policy[part]),
          'Release inventory allowance changed'
        );
        assert.ok(
          job.blocks.length <= job.budget.maxTransactions &&
            job.blocks.reduce((sum, block) => sum + block.bytes, 0) <= job.budget.maxBytes &&
            job.attemptedStores <= job.budget.maxTransactions &&
            job.attemptedBytes <= job.budget.maxBytes,
          'Release inventory exceeds its allowance'
        );
      }
      return state;
    },
    // The authenticated prepared graph is the authority for a larger audio
    // reservation. No extra release slot or alternate graph is admitted.
    async reservePreparedAudio(scope: StreamingScope, name: string, graph: z.infer<typeof preparedReservationSchema>) {
      const task = tail.then(async () => {
        assertArtistScope(scope);
        const state = await read();
        const entry = state.releases.find(e => releaseIdentity(e.scope) === releaseIdentity(scope));
        assert.ok(entry?.audio === name && name === releaseJob(scope, 'audio'), 'Prepared audio lacks its durable claim');
        const prepared = await prepareReservation(state, entry, 'audio', graph);
        if (prepared.state !== state) await save(input.directory, FILE, prepared.state);
        return prepared.budget;
      });
      tail = task.catch(() => undefined);
      return task;
    },
    async reservePreparedAsset(scope: StreamingScope, part: Exclude<ReleasePart, 'audio'>, owner: string, graph: z.infer<typeof preparedReservationSchema>) {
      const task = tail.then(async () => {
        assertArtistScope(scope, owner);
        if (!policy.registeredArtists) throw new PublicationAdmissionError();
        const state = await read();
        let entry = state.releases.find(e => releaseIdentity(e.scope) === releaseIdentity(scope));
        requireClaimOwner(entry, owner);
        if (!entry) {
          assertNewReleaseCapacity(state, scope, owner);
          await input.assertCanReserve?.(state);
          const layout = releaseAudioLayout(state, scope);
          entry = {
            scope: releaseScopeSchema.parse(scope),
            owner: owner.toLowerCase(),
            ...(layout === COMPACT_BULLETIN_LAYOUT ? { audioLayout: layout } : {})
          };
          state.releases.push(entry);
        }
        const name = releaseJob(scope, part, graph.root);
        assertSameClaim(entry, part, name, owner);
        const newPart = !entry[part];
        entry[part] = name;
        const prepared = await prepareReservation(state, entry, part, graph);
        if (newPart || prepared.state !== state) await save(input.directory, FILE, prepared.state);
        return { name, budget: prepared.budget };
      });
      tail = task.catch(() => undefined);
      return task;
    },
    async claim(scope: StreamingScope, part: ReleasePart, root = '', owner?: string) {
      const task = tail.then(async () => {
        assertArtistScope(scope, owner);
        const state = await read();
        let entry = state.releases.find(e => releaseIdentity(e.scope) === releaseIdentity(scope));
        requireClaimOwner(entry, owner);
        if (!entry) {
          if (policy.registeredArtists && owner === undefined) throw new PublicationAdmissionError();
          assertNewReleaseCapacity(state, scope, owner);
          await input.assertCanReserve?.(state);
          const layout = releaseAudioLayout(state, scope);
          entry = {
            scope: releaseScopeSchema.parse(scope),
            ...(policy.registeredArtists && { owner: owner!.toLowerCase() }),
            ...(layout === COMPACT_BULLETIN_LAYOUT ? { audioLayout: layout } : {})
          };
          state.releases.push(entry);
        }
        const name = releaseJob(scope, part, root);
        assertSameClaim(entry, part, name, owner);
        if (entry[part]) return name;
        entry[part] = name;
        // The whole release allowance remains charged, even if nothing is stored
        // or a queue entry is later pruned. There is deliberately no refund/reset.
        await save(input.directory, FILE, state);
        return name;
      });
      tail = task.catch(() => undefined);
      return task;
    }
  };
}
