// The application's storage choice. There is no retry across providers.
import assert from 'node:assert/strict';
import { aborted } from 'node:util';
import { BULLETIN_CUSTODY_READ_MS, BULLETIN_PUBLICATION_MS, type BulletinPublicationProgress } from './bulletinLimits.js';
import { withDeadline } from './deadline.js';
import { assertFreshContentKey } from './freshContentKey.js';
import type { ContentKeyVaultConfigInput } from './keyVault.js';
import {
  preservePublicMetadata,
  readPublicAssetPolicy,
  assertPublicAssetOwner,
  buildPublicAssetGraph,
  publicAssetJob,
  publicAssetGeneration,
  isPublicAssetGeneration,
  type PublicAssetKind,
  type PublicAssetOwner
} from './bulletinPublicAssets.js';
import { CID } from 'multiformats/cid';
import { formatStreamingReference } from './streamingReference.js';
import { buildBulletinCompactMediaGraph } from './bulletinCompactGraph.js';
import { join } from 'node:path';
import { readMetadataRepair, repairedMetadataFiles, assertRepairInventories } from './bulletinMetadataRepair.js';
import { acquireBulletinPublisherLock } from './bulletinPublisherLock.js';
export { acquireBulletinPublisherLock } from './bulletinPublisherLock.js';
import { createBulletinMediaStore, type BulletinMediaTransport } from './bulletinMedia.js';
import { jobSchema, load, ownerSchema, privateDirectory, bulletinInventoryLayout } from './bulletinMediaState.js';
import { assertStandardBulletinLayout } from './bulletinStorageLayout.js';
import { assertPublicationBinding, readBulletinPublisherProfile, type BulletinPublisherProfile } from './bulletinPublisherProfile.js';
import { pinFilesToPinata, type PinataFile } from './pinata.js';
import { parseStreamingManifest } from './streamingFormat.js';
import type { StreamingScope } from './streamingFormat.js';
import { PublicationAdmissionError, PublicationBlockedError, PublicationCapacityError, requireBulletinAuthorization } from './publicationAdmission.js';
import { CoverReservationConflictError, releaseJob as releaseJobForReference, type ReleaseAdmissionLedger } from './bulletinReleaseAdmission.js';
import { createReleasePublication, verifyReleaseDependencies } from './bulletinReleasePublication.js';
import { releaseQuotaReserve, requireNewReleaseQuota, requirePreparedReleaseQuota } from './bulletinReleaseCapacity.js';
import { buildBulletinMediaGraph } from './bulletinGraph.js';
import type { BulletinReserve as Reserve, BulletinSigner } from './bulletinPapiTransport.js';
import { createPublicationTimings, type PublicationTimings, type PublicationTimingReport } from './bulletinTiming.js';
export type PublicationStore = {
  /** Advisory only, after the route has verified the artist and runtime. */
  previewPreparation?: (scope: StreamingScope, owner: string, signal?: AbortSignal) => Promise<void>;
  /** Check the uploaded recording and queue identity on enqueue or retry. */
  assertCanPrepare?: (scope: StreamingScope, name?: string, owner?: string) => Promise<void>;
  admitPreparation?: (scope: StreamingScope, owner: string) => Promise<string>;
  publicationTimeoutMs?: number;
  /** Advisory queue order only. Publication still checks the cursor under the writer lock. */
  publicationTurn?: () => Promise<PublicationTurn>;
  retryPreparedAdmission?: boolean;
  audioReference?: (scope: StreamingScope, root: string) => Promise<string>;
  pin(files: PinataFile[], name: string, signal: AbortSignal, onProgress?: (progress: BulletinPublicationProgress) => void): Promise<string>;
  pinAsset?: (files: PinataFile[], kind: PublicAssetKind, owner: PublicAssetOwner, signal: AbortSignal) => Promise<string>;
  canDiscard(name: string, queueState?: 'failed' | 'ready'): Promise<boolean>;
  close(): Promise<void>;
};
export type PublicationTurn = 'available' | 'busy' | { reconcile: string };
export type PublisherDependencies = {
  loadSigner(profile: BulletinPublisherProfile): Promise<BulletinSigner>;
  openSession(
    profile: BulletinPublisherProfile,
    signer: BulletinSigner | null,
    reserve: Reserve,
    timings?: PublicationTimings,
    currentReserve?: () => Promise<Reserve>
  ): {
    transport: BulletinMediaTransport;
    close(): void;
  };
};
async function readPublicationOwner(profile: BulletinPublisherProfile) {
  const owner = ownerSchema.parse(await load(join(profile.directory, 'owner.json')));
  assert.equal(owner.account, profile.account);
  assert.equal(owner.genesis, profile.genesis);
  assert.equal(new Set(owner.jobs).size, owner.jobs.length, 'Duplicate publication inventory');
  assert.ok(!owner.activeJob || owner.jobs.includes(owner.activeJob), 'Missing active inventory');
  return owner;
}
async function inventories(profile: BulletinPublisherProfile) {
  const owner = await readPublicationOwner(profile);
  const jobs = [];
  for (const name of owner.jobs) {
    const job = jobSchema.parse(await load(join(profile.directory, `${name}.json`)));
    if (!profile.releasePolicy || isPublicAssetGeneration(job.generation)) assertStandardBulletinLayout(bulletinInventoryLayout(job));
    assert.equal(job.job, name);
    assert.equal(job.account, profile.account);
    assert.equal(job.genesis, profile.genesis);
    jobs.push(job);
  }
  return { owner, jobs };
}
export async function retainedPublicationReserve(profile: BulletinPublisherProfile, current?: string): Promise<Reserve> {
  const { jobs } = await inventories(profile);
  const reserve = { ...profile.priorRenewalReserve };
  for (const job of jobs) {
    if (job.job === current || (!job.ready && !job.attemptedStores && !Object.keys(job.pending).length && !Object.keys(job.receipts).length)) continue;
    reserve.transactions += job.blocks.length;
    reserve.bytes += job.blocks.reduce((total, block) => total + block.bytes, 0);
  }
  assert.ok(Number.isSafeInteger(reserve.transactions) && Number.isSafeInteger(reserve.bytes), 'Invalid accumulated renewal reserve');
  return reserve;
}

export async function createStreamingPublicationStore(
  options: {
    provider: 'pinata' | 'bulletin';
    queue: string;
    profileFile?: string;
    assetPolicyFile?: string;
    releaseAssets?: boolean;
    /** Trusted server configuration override for deterministic tests/composition. */
    contentKeyVault?: ContentKeyVaultConfigInput;
    assetAuthority?: (owner: PublicAssetOwner) => Promise<boolean>;
    metadataRepairAuthority?: (owner: PublicAssetOwner, contentHash: string) => Promise<boolean>;
    /** Trusted operator composition: authenticate a saved recovery plan while
     * holding the publisher lease, before the private signer is loaded. */
    validateBeforeSigner?: () => Promise<void>;
    /** One private, allowlisted summary per attempt; never changes durable state. */
    onTiming?: (report: PublicationTimingReport & { kind: 'audio' | PublicAssetKind; jobId?: string }) => void | Promise<void>;
  },
  deps?: PublisherDependencies
): Promise<PublicationStore> {
  if (options.provider === 'pinata') {
    assert.ok(!options.assetPolicyFile, 'Public Bulletin assets require the Bulletin publisher');
    assert.ok(!options.profileFile, 'A Bulletin profile requires explicit Bulletin audio storage');
    await assertPublicationBinding(options.queue);
    return {
      pin: (files, name, signal) => pinFilesToPinata(files, name, { app: 'dotify', type: 'streaming-audio' }, signal),
      canDiscard: async () => true,
      close: async () => undefined
    };
  }
  assert.ok(options.profileFile, 'Explicit Bulletin publication profile required');
  const profile = await readBulletinPublisherProfile(options.profileFile);
  assertFreshContentKey(profile.freshContentKey, options.contentKeyVault);
  assert.ok(
    !profile.releasePolicy || (options.releaseAssets === true && !options.assetPolicyFile),
    'Multi-release admission requires explicit Bulletin public assets without a pilot asset policy'
  );
  const assetPolicy = options.assetPolicyFile ? await readPublicAssetPolicy(options.assetPolicyFile, profile) : undefined;
  assert.ok(!options.releaseAssets || profile.releasePolicy || assetPolicy, 'Explicit public asset policy required');
  assert.ok(!(assetPolicy || profile.releasePolicy) || options.assetAuthority, 'Canonical artist authority check required for public assets');
  const sessionModule = deps ? undefined : await import('./bulletinPublicationSession.js');
  const selected: PublisherDependencies = deps ?? { loadSigner: sessionModule!.loadBulletinSigner, openSession: sessionModule!.openBulletinPublicationSession };
  await privateDirectory(profile.directory);
  await assertPublicationBinding(options.queue, profile);
  let signer: BulletinSigner | undefined;
  let admittedRepair: Awaited<ReturnType<typeof readMetadataRepair>> = null;
  let closed = false;
  let activeSession: ReturnType<PublisherDependencies['openSession']> | undefined;
  let activeSessionJob: string | undefined;
  let writerRevision = 0;
  let lastStableJobs: Awaited<ReturnType<typeof inventories>>['jobs'] = [];
  const idleInventories = async (purpose: 'read' | 'cleanup' = 'read') => {
    // A live local writer saves owner/job files in separate durable steps.
    // Admission can use its atomic allowance ledger while those files change;
    // final publication validates the complete history under the writer tail.
    if (activeSession) return undefined;
    // A writer may start and finish while a read spans several files.
    const observed = writerRevision;
    try {
      const snapshot = await inventories(profile);
      if (activeSession || observed !== writerRevision) return undefined;
      lastStableJobs = snapshot.jobs;
      return snapshot;
    } catch (error) {
      // Cleanup is optional. Even an already-open file may lose its link
      // during replacement. Recheck on an idle pass before deleting anything.
      if ((activeSession || observed !== writerRevision) && (purpose === 'cleanup' || (error as NodeJS.ErrnoException).code === 'ENOENT')) return undefined;
      throw error;
    }
  };
  const quotaSnapshot = async () => {
    // A concurrent writer may already have consumed more than our last stable
    // snapshot records. Counting its earlier remaining budget is conservative.
    const activeJob = activeSessionJob;
    const idle = await idleInventories();
    return { jobs: idle?.jobs ?? lastStableJobs, activeJob, interrupted: idle?.owner.activeJob };
  };
  const readReleaseStatus = async (signal?: AbortSignal) => {
    // The transport can reject a missing or expiring grant before returning
    // counters. Its minimum must already cover every part of this release.
    const policy = profile.releasePolicy;
    assert.ok(policy?.registeredArtists);
    const budget = {
      ...profile.budget,
      minimumLifetimeBlocks: Math.max(profile.budget.minimumLifetimeBlocks, policy.cover.minimumLifetimeBlocks, policy.metadata.minimumLifetimeBlocks)
    };
    // The full outstanding release budget includes all renewal obligations, so
    // ask for the raw finalized quota rather than subtracting the floor twice.
    const session = selected.openSession({ ...profile, budget }, null, { transactions: 0, bytes: 0 });
    try {
      assert.ok(session.transport.genesis === profile.genesis && session.transport.account === profile.account, 'Publication transport identity changed');
      // A stalled preview transport must release its dedicated session on
      // disconnect or shutdown even if it has stopped observing cancellation.
      const status = signal
        ? await Promise.race([session.transport.status(signal), aborted(signal, session)])
        : await session.transport.status(AbortSignal.timeout(BULLETIN_CUSTODY_READ_MS));
      signal?.throwIfAborted();
      assert.ok(status, 'Missing Bulletin authorization status');
      return status;
    } finally {
      session.close();
    }
  };
  const checkReleaseQuota = async (state: ReleaseAdmissionLedger, requireQuota: typeof requireNewReleaseQuota) => {
    const { jobs, activeJob } = await quotaSnapshot();
    const status = await readReleaseStatus();
    requireQuota(profile, state, jobs, status, activeSessionJob ?? activeJob);
  };
  const releases = profile.releasePolicy
    ? createReleasePublication(
        profile,
        async () => (await idleInventories())?.jobs ?? [],
        profile.releasePolicy.registeredArtists ? state => checkReleaseQuota(state, requireNewReleaseQuota) : undefined,
        profile.releasePolicy.registeredArtists ? state => checkReleaseQuota(state, requirePreparedReleaseQuota) : undefined
      )
    : undefined;
  const unlock = await acquireBulletinPublisherLock(profile);
  const release = async () => {
    signer?.dispose();
    await unlock();
  };
  // Check the finalized public state before loading a private signer.
  const preflight = async (signal: AbortSignal) => {
    const reserve = await retainedPublicationReserve(profile);
    const session = selected.openSession(profile, null, reserve);
    try {
      assert.ok(session.transport.genesis === profile.genesis && session.transport.account === profile.account, 'Publication transport identity changed');
      const state = await session.transport.status(signal);
      assert.ok(Number.isSafeInteger(state.authorization.expiresAt) && Number.isSafeInteger(state.head), 'Invalid Bulletin authorization status');
      requireBulletinAuthorization(profile, state.authorization.expiresAt, state.head + profile.budget.minimumLifetimeBlocks + 1);
    } finally {
      session.close();
    }
  };
  const loadSigner = async () => {
    await options.validateBeforeSigner?.();
    const loaded = await selected.loadSigner(profile);
    if (loaded.account !== profile.account) {
      loaded.dispose();
      throw new Error('Publication signer identity changed');
    }
    signer = loaded;
  };
  try {
    await releases?.validate();
    if (assetPolicy) {
      admittedRepair = await readMetadataRepair(profile, assetPolicy, AbortSignal.timeout(30_000));
      const { jobs } = await inventories(profile);
      if (admittedRepair) {
        assert.ok(options.metadataRepairAuthority, 'Canonical unregistered-release check required for metadata repair');
        assertRepairInventories(admittedRepair, jobs);
      } else {
        assert.ok(jobs.filter(job => job.generation === publicAssetGeneration('metadata')).length <= 1, 'Metadata repair permit missing');
      }
    }
    let canLoadSigner = true;
    try {
      await preflight(AbortSignal.timeout(30_000));
    } catch (error) {
      if (!releases || options.validateBeforeSigner || !(error instanceof PublicationCapacityError)) throw error;
      // Keep the hosted API responsive so an authenticated artist can see
      // the refill requirement even if quota was already low at startup.
      canLoadSigner = false;
    }
    if (canLoadSigner) await loadSigner();
  } catch (error) {
    await release();
    throw error;
  }
  // All admitted work uses one publisher and account cursor. The upload service
  // permits two requests, so a cover may wait behind the single audio job.
  let waiting = 0;
  let tail: Promise<unknown> = Promise.resolve();
  const pendingAdmissions = new Set<Promise<string>>();
  const pendingPreviews = new Set<Promise<void>>();
  const stopPreviews = new AbortController();
  const assertAudioAdmission = (scope: StreamingScope, jobs: Awaited<ReturnType<typeof inventories>>['jobs'], name?: string) => {
    if (!profile.pilotScope) return;
    const audioJobs = jobs.filter(job => !isPublicAssetGeneration(job.generation));
    if (
      (audioJobs.length > 0 && !(audioJobs.length === 1 && audioJobs[0].job === name)) ||
      (['chainId', 'runtimeAddress', 'contentHash', 'keyVersion'] as const).some(field => scope[field] !== profile.pilotScope![field])
    )
      throw new PublicationAdmissionError();
  };
  const publish = (
    files: PinataFile[],
    name: string,
    signal: AbortSignal,
    asset?: { kind: PublicAssetKind; owner: PublicAssetOwner },
    onProgress?: (progress: BulletinPublicationProgress) => void
  ): Promise<string> => {
    assert.ok(!closed && waiting < 3, 'Publisher is closed or busy');
    waiting++;
    const timings = options.onTiming ? createPublicationTimings() : undefined;
    const finishQueue = timings?.start('queue');
    let finishPrepare: ReturnType<PublicationTimings['start']> | undefined;
    let outcome: PublicationTimingReport['outcome'] = 'failed';
    const task = tail.then(async () => {
      finishQueue?.();
      finishPrepare = timings?.start('prepare');
      assert.ok(!closed, 'Publisher is closed');
      signal.throwIfAborted();
      await assertPublicationBinding(options.queue, profile);
      assertFreshContentKey(profile.freshContentKey, options.contentKeyVault);
      const { owner, jobs } = await inventories(profile);
      lastStableJobs = jobs;
      // A cover or metadata submission can take the cursor while audio encodes.
      // Check under the writer lock, before either audio path can make a write.
      if (!asset && owner.activeJob && owner.activeJob !== name) throw new PublicationBlockedError();
      if (releases) {
        let graph: Awaited<ReturnType<typeof buildPublicAssetGraph>> | undefined;
        let dependencies: Awaited<ReturnType<typeof inventories>>['jobs'] = [];
        let budget = profile.budget;
        if (asset) {
          assert.ok(await options.assetAuthority!(asset.owner), 'Artist authority changed before public asset storage');
          const prepared = await releases.asset(files, asset.kind, asset.owner, signal, owner.activeJob);
          ({ files, name, graph, budget, dependencies } = prepared);
        } else {
          const manifest = files.find(f => f.path === 'manifest.json');
          assert.ok(manifest, 'Release manifest required');
          const { chainId, runtimeAddress, contentHash, keyVersion } = parseStreamingManifest(manifest.bytes);
          await releases.audio({ chainId, runtimeAddress, contentHash, keyVersion }, name);
          graph = await (
            (await releases.audioLayout({ chainId, runtimeAddress, contentHash, keyVersion })) === 'rendition-pack-v1'
              ? buildBulletinCompactMediaGraph
              : buildBulletinMediaGraph
          )(files, signal);
          const existing = jobs.find(job => job.job === name);
          if (existing) {
            assert.equal(existing.root, graph.root, 'Prepared graph differs from its existing inventory');
            assert.equal(existing.blocks.length, graph.blocks.length, 'Prepared block count changed');
            assert.equal(
              existing.blocks.reduce((sum, block) => sum + block.bytes, 0),
              graph.bytes,
              'Prepared graph bytes changed'
            );
          }
          budget = await releases.reservePreparedAudio(graph.scope, name, { root: graph.root, bytes: graph.bytes, transactions: graph.blocks.length });
        }
        assert.ok(!owner.activeJob || owner.activeJob === name, 'Previous publication requires reconciliation');
        activeSessionJob = name;
        try {
          // This writer owns the only mutable inventory. Other jobs stay
          // fixed for its lifetime, but admission can still reserve new parts.
          const currentReserve = profile.releasePolicy?.registeredArtists
            ? async () => releaseQuotaReserve(profile, await releases.admissionState(), jobs, { excludeJob: name })
            : undefined;
          const reserve = currentReserve ? await currentReserve() : await retainedPublicationReserve(profile, name);
          const pipeline = await releases.pipeline(graph!.scope);
          finishPrepare?.();
          finishPrepare = undefined;
          if (!signer) {
            await preflight(signal);
            signal.throwIfAborted();
            await loadSigner();
          }
          const session = selected.openSession({ ...profile, budget }, signer!, reserve, timings, currentReserve);
          writerRevision++;
          activeSession = session;
          await verifyReleaseDependencies(session.transport, dependencies, signal);
          return await createBulletinMediaStore({
            directory: profile.directory,
            identity: { genesis: profile.genesis, account: profile.account },
            transport: session.transport,
            budget,
            pipeline,
            publicationTimeoutMs: BULLETIN_PUBLICATION_MS,
            onProgress,
            ...(graph ? { buildGraph: async () => graph! } : {})
          }).pin(files, name, signal);
        } finally {
          activeSession?.close();
          activeSession = undefined;
          activeSessionJob = undefined;
        }
      }
      let effectiveAssetPolicy = assetPolicy;
      if (asset) {
        assert.ok(assetPolicy, 'Public assets are not activated');
        await readPublicAssetPolicy(options.assetPolicyFile!, profile);
        assert.deepEqual(
          await readMetadataRepair(profile, assetPolicy, signal),
          admittedRepair,
          'Metadata repair permit changed; restart after reviewed maintenance'
        );
        assertPublicAssetOwner(assetPolicy, asset.owner);
        assert.ok(await options.assetAuthority!(asset.owner), 'Artist authority changed before public asset storage');
        assert.ok(
          !owner.activeJob || jobs.some(job => job.job === owner.activeJob && job.generation === publicAssetGeneration(asset.kind)),
          'Previous publication requires reconciliation'
        );
        if (asset.kind === 'metadata') {
          if (admittedRepair) {
            assertRepairInventories(admittedRepair, jobs);
            assert.ok(await options.metadataRepairAuthority!(asset.owner, assetPolicy.scope.contentHash), 'Metadata repair requires an unregistered release');
            files = repairedMetadataFiles(admittedRepair, files);
            effectiveAssetPolicy = { ...assetPolicy, metadata: admittedRepair.budget };
          } else {
            await buildPublicAssetGraph(files, asset.kind, assetPolicy, signal);
            files = await preservePublicMetadata(profile.directory, files);
          }
        }
        const graph = await buildPublicAssetGraph(files, asset.kind, effectiveAssetPolicy!, signal);
        name = publicAssetJob(asset.kind, graph.root);
        const sameKind = jobs.filter(job => job.generation === publicAssetGeneration(asset.kind));
        if (asset.kind === 'metadata' && admittedRepair) {
          assert.equal(graph.root, admittedRepair.newRoot, 'Repaired metadata root changed');
        } else {
          if (asset.kind === 'cover' && sameKind.length === 1 && sameKind[0].job !== name) throw new CoverReservationConflictError();
          assert.ok(!sameKind.length || (sameKind.length === 1 && sameKind[0].job === name), 'Public asset pilot already owns this asset');
        }
      }
      assert.ok(!owner.activeJob || owner.activeJob === name, 'Previous publication requires reconciliation');
      if (!asset && profile.pilotScope) {
        const bytes = files.find(file => file.path === 'manifest.json')?.bytes;
        assert.ok(bytes, 'Bulletin pilot manifest required');
        const { chainId, runtimeAddress, contentHash, keyVersion } = parseStreamingManifest(bytes);
        assertAudioAdmission({ chainId, runtimeAddress, contentHash, keyVersion }, jobs, name);
      }
      const selectedProfile = asset ? { ...profile, budget: effectiveAssetPolicy![asset.kind] } : profile;
      const reserved = await retainedPublicationReserve(profile, name);
      finishPrepare?.();
      finishPrepare = undefined;
      const session = selected.openSession(selectedProfile, signer!, reserved, timings);
      writerRevision++;
      activeSession = session;
      try {
        return await createBulletinMediaStore({
          directory: profile.directory,
          identity: { genesis: profile.genesis, account: profile.account },
          transport: session.transport,
          budget: selectedProfile.budget,
          pipeline: profile.pipeline,
          ...(asset
            ? { buildGraph: (input: PinataFile[], bounded: AbortSignal) => buildPublicAssetGraph(input, asset.kind, effectiveAssetPolicy!, bounded) }
            : {})
        }).pin(files, name, signal);
      } finally {
        session.close();
        activeSession = undefined;
      }
    });
    tail = task.catch(() => undefined);
    return task
      .then(result => {
        outcome = 'succeeded';
        return result;
      })
      .finally(() => {
        waiting--;
        finishPrepare?.(false);
        if (timings) {
          // A diagnostic sink cannot convert a settled transaction into a failure.
          try {
            void Promise.resolve(
              options.onTiming!({
                ...timings.snapshot(outcome),
                kind: asset?.kind ?? 'audio',
                ...(/^stream-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(name) ? { jobId: name.slice(7) } : {})
              })
            ).catch(() => undefined);
          } catch {}
        }
      });
  };
  return {
    ...(releases && profile.releasePolicy?.registeredArtists
      ? {
          async previewPreparation(scope: StreamingScope, owner: string, request?: AbortSignal) {
            // Bound work before any file or RPC read. Only the local snapshot
            // runs in the admission queue. The RPC cannot delay a new claim.
            assert.ok(!closed && pendingPreviews.size < 2, 'Publisher is closed or busy');
            const lifetime = request ? AbortSignal.any([request, stopPreviews.signal]) : stopPreviews.signal;
            const task = withDeadline(lifetime, BULLETIN_CUSTODY_READ_MS, async signal => {
              await assertPublicationBinding(options.queue, profile);
              assertFreshContentKey(profile.freshContentKey, options.contentKeyVault);
              const snapshot = await quotaSnapshot();
              signal.throwIfAborted();
              const initial = await releases.preview(scope, owner, snapshot.jobs);
              signal.throwIfAborted();
              if (!initial) return;
              if (snapshot.interrupted && !activeSession) throw new PublicationAdmissionError();
              const status = await readReleaseStatus(signal);
              // Claims can settle during the read. Check the latest ledger
              // against the same inventory so later stores cannot be credited
              // against an earlier observation of the writer's remaining quota.
              const latest = await releases.preview(scope, owner, snapshot.jobs);
              signal.throwIfAborted();
              if (latest) requireNewReleaseQuota(profile, latest, snapshot.jobs, status, activeSessionJob ?? snapshot.activeJob);
            });
            pendingPreviews.add(task);
            try {
              await task;
            } finally {
              pendingPreviews.delete(task);
            }
          }
        }
      : {}),
    async assertCanPrepare(scope, name, owner) {
      assert.ok(!closed, 'Publisher is closed');
      await assertPublicationBinding(options.queue, profile);
      assertFreshContentKey(profile.freshContentKey, options.contentKeyVault);
      if (releases) {
        const state = await idleInventories();
        if (state?.owner.activeJob && state.owner.activeJob !== name && !activeSession) throw new PublicationAdmissionError();
        await releases.check(scope, name, owner);
        if (!signer) await preflight(AbortSignal.timeout(30_000));
        return;
      }
      assertAudioAdmission(scope, (await inventories(profile)).jobs, name);
    },
    ...(releases
      ? {
          async admitPreparation(scope: StreamingScope, owner: string) {
            assert.ok(!closed, 'Publisher is closed');
            const task = (async () => {
              await assertPublicationBinding(options.queue, profile);
              assertFreshContentKey(profile.freshContentKey, options.contentKeyVault);
              if ((await idleInventories())?.owner.activeJob && !activeSession) throw new PublicationAdmissionError();
              if (
                profile.releasePolicy?.registeredArtists &&
                !(await options.assetAuthority!({ address: owner, runtimeAddress: scope.runtimeAddress, chainId: scope.chainId }))
              ) {
                throw new PublicationAdmissionError();
              }
              assert.ok(!closed, 'Publisher is closed');
              return releases.admit(scope, owner);
            })();
            pendingAdmissions.add(task);
            try {
              return await task;
            } finally {
              pendingAdmissions.delete(task);
            }
          }
        }
      : {}),
    ...(releases ? { publicationTimeoutMs: BULLETIN_PUBLICATION_MS } : {}),
    ...(profile.releasePolicy?.registeredArtists ? { retryPreparedAdmission: true } : {}),
    ...(releases
      ? {
          async audioReference(scope: StreamingScope, root: string) {
            assert.ok(!closed, 'Publisher is closed');
            const jobs = await releases.validate();
            const job = jobs.find(j => j.job === releaseJobForReference(scope, 'audio'));
            assert.ok(job && job.ready && !Object.keys(job.pending).length && job.root === root, 'Ready reference lacks its admitted inventory');
            return formatStreamingReference(root, scope.keyVersion, bulletinInventoryLayout(job), value => CID.parse(value));
          }
        }
      : {}),
    async publicationTurn() {
      assert.ok(!closed, 'Publisher is closed');
      // Don't spend a different artist's attempt while a publication is in
      // flight. Only the small owner record is needed for an idle poll.
      if (waiting) return 'busy';
      // Each accepted write synchronously replaces the tail. Even a cover
      // that finishes during our read can unlink the open owner file.
      const observed = tail;
      try {
        const { activeJob } = await readPublicationOwner(profile);
        if (tail !== observed) return 'busy';
        return activeJob ? { reconcile: activeJob } : 'available';
      } catch (error) {
        if (tail !== observed) return 'busy';
        throw error;
      }
    },
    pin: (files, name, signal, onProgress) => publish(files, name, signal, undefined, onProgress),
    ...(assetPolicy || releases
      ? {
          pinAsset: async (files: PinataFile[], kind: PublicAssetKind, owner: PublicAssetOwner, signal: AbortSignal) => {
            if (assetPolicy) assertPublicAssetOwner(assetPolicy, owner);
            return publish(files, '', signal, { kind, owner });
          }
        }
      : {}),
    async canDiscard(name, queueState) {
      assert.ok(!closed, 'Publisher is closed');
      const snapshot = await idleInventories('cleanup');
      if (!snapshot) return false;
      const { owner, jobs } = snapshot;
      const job = jobs.find(job => job.job === name);
      // A release inventory or an enlarged reservation already fixes the
      // encrypted root. Pruning that graph would make the claim impossible to resume.
      // The writer finishes first. A failed queue can still need that same
      // graph to verify and save its audio reference without another store.
      if (releases && (!job?.ready || queueState !== 'ready')) {
        if (job) return false;
        const claims = await releases.admissionState();
        if (claims.releases.some(entry => entry.audio === name && 'audioReservation' in entry && entry.audioReservation)) return false;
      }
      return (
        owner.activeJob !== name &&
        (!job ||
          (!Object.keys(job.pending).length &&
            ((job.ready && job.blocks.every(block => job.receipts[block.cid]?.cid === block.cid && job.receipts[block.cid]?.bytes === block.bytes)) ||
              (!job.attemptedStores && !Object.keys(job.receipts).length))))
      );
    },
    async close() {
      if (closed) return;
      closed = true;
      // The app stops/awaits StreamingJobs first. Closing an in-flight client
      // stops observation only; its nonce barrier remains on disk for recovery.
      activeSession?.close();
      stopPreviews.abort();
      await tail;
      await Promise.allSettled([...pendingAdmissions, ...pendingPreviews]);
      await release();
    }
  };
}
