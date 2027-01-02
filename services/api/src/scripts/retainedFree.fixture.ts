// Loopback storage comparison only. The generated 440 Hz master has one
// stable scope. Its encrypted standard root changes with each fresh encode.
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CID } from 'multiformats/cid';
import type { PublicClient } from 'viem';
import { assessBulletinConservation } from '../services/bulletinConservation.js';
import { BULLETIN_MEDIA_GENESIS } from '../services/bulletinHttpReader.js';
import { publicationBinding, type BulletinPublisherProfile } from '../services/bulletinPublisherProfile.js';
import { requireNewReleaseQuota } from '../services/bulletinReleaseCapacity.js';
import type { CatalogMetadata, CatalogSnapshot } from '../services/catalog/types.js';
import { PublicationCapacityError } from '../services/publicationAdmission.js';
import { formatStreamingReference } from '../services/streamingReference.js';
import type { BulletinCodecFixture } from './bulletinCodecTypes.test.js';
import { rehearse } from './storageComparison.fixture.js';

// Both entry points run in dedicated Node processes. The API reads .env
// and initializes session state on import, before accepting injected deps.
// Load it once at startup, before any fixture reads, tests or listeners.
async function loadFixtureApi() {
  const cwd = process.cwd();
  const env = process.env;
  const empty = await mkdtemp(join(tmpdir(), 'dotify-codec-api-'));
  try {
    process.chdir(empty);
    process.env = { NODE_ENV: 'test' };
    const { createKeyRoutes } = await import('../routes/keys.js');
    const { createChainAccessService } = await import('../services/chainAccess.js');
    const { createMediaRoutes } = await import('../routes/media.js');
    const { createMediaDeliveryReader } = await import('../services/mediaDelivery.js');
    return { createKeyRoutes, createChainAccessService, createMediaRoutes, createMediaDeliveryReader };
  } finally {
    process.env = env;
    process.chdir(cwd);
    await rmdir(empty);
  }
}
const { createKeyRoutes, createChainAccessService, createMediaRoutes, createMediaDeliveryReader } = await loadFixtureApi();
export { createMediaRoutes, createMediaDeliveryReader };

export const toneScope = Object.freeze({
  chainId: 420420417,
  runtimeAddress: `0x${'12'.repeat(20)}`,
  contentHash: '0x3a79c6d003a30d99fe03164fdc4f7e0b098cacf5af854f287d8c62b7fbe93af5',
  keyVersion: 'dotify-content-key-v2'
});

// Model one further release and reserve the complete prior recording. No
// publisher, filesystem, signer or transport is opened by either decision.
function checkWriter(fixture: BulletinCodecFixture, info: ReturnType<typeof rehearse>['info']) {
  const identity = { genesis: BULLETIN_MEDIA_GENESIS, account: '5'.repeat(48) } as const;
  const budget = { maxTransactions: info.blocks, maxBytes: info.bytes, minimumLifetimeBlocks: 100 };
  const asset = { maxTransactions: 1, maxBytes: 1024, minimumLifetimeBlocks: 100 };
  const total = { maxTransactions: info.blocks + 2, maxBytes: info.bytes + 2048 };
  const priorRenewalReserve = { transactions: info.blocks, bytes: info.bytes };
  const profile: BulletinPublisherProfile = {
    ...identity,
    schema: 'dotify.bulletin.publisher.v1',
    endpoint: 'wss://fixture.invalid',
    directory: '/synthetic/unused',
    seedFile: '/synthetic/absent',
    pipeline: { concurrency: 1, maxInFlightBytes: 512 * 1024 },
    budget,
    priorRenewalReserve,
    releasePolicy: {
      schema: 'dotify.bulletin.release-policy.v1',
      artists: [],
      registeredArtists: { chainId: toneScope.chainId, keyVersion: toneScope.keyVersion },
      maxReleases: 1,
      cover: asset,
      metadata: asset,
      total
    }
  };
  const ledger = { schema: 'dotify.bulletin.release-admission.v1' as const, profileSha256: publicationBinding(profile).profileSha256, releases: [] };
  // The graph was stored at 900. Advance the simulated finalized head
  // past the same grant's expiry, before the graph is pruned at 1200.
  const firstHead = 950;
  const head = 1101;
  const authorization = Object.freeze({
    expiresAt: 1100,
    remainingTransactions: info.blocks + total.maxTransactions * 2,
    remainingBytes: total.maxBytes,
    remainingRenewBytes: info.bytes + total.maxBytes
  });
  requireNewReleaseQuota(profile, ledger, [], { head: firstHead, authorization });
  assert.throws(
    () => requireNewReleaseQuota(profile, ledger, [], { head, authorization }),
    error => error instanceof PublicationCapacityError && error.capacity.kind === 'bulletin-authorization'
  );

  const { root, playbackBlockCids } = fixture.graphs.standard;
  const blocks = playbackBlockCids.map(cid => ({ cid, bytes: Buffer.from(fixture.blocks[cid], 'base64').length }));
  const report = assessBulletinConservation(
    {
      schema: 'dotify.bulletin.conservation-plan.v1',
      identity,
      retainedReserve: { transactions: info.blocks, bytes: String(info.bytes) },
      warningBlocks: 20,
      criticalBlocks: 10,
      sources: [{ id: 'tone', kind: 'audio', root, blocks }]
    },
    {
      schema: 'dotify.bulletin.conservation-snapshot.v1',
      identity,
      head,
      blockHash: '0x' + '99'.repeat(32),
      authorization: {
        expiresAt: authorization.expiresAt,
        remainingTransactions: authorization.remainingTransactions,
        remainingStoreBytes: String(authorization.remainingBytes),
        remainingRenewBytes: String(authorization.remainingRenewBytes)
      },
      observations: Object.fromEntries(blocks.map((b, index) => [b.cid, { ...b, state: 'present', block: 900, index, expiresAt: 1200 }]))
    }
  );
  assert.equal(report.head, head);
  assert.equal(report.authorizationState, 'expired');
  assert.ok(report.earliestBlockExpiry !== null && report.earliestBlockExpiry > head);
  assert.equal(report.sources[0].counts.retained, blocks.length);
  return report;
}

// Inject only the single catalogue entry and its read-only contract replies.
// The ordinary service resolves the release, verifies finalized/current
// authority for the zero address and derives the corresponding key scope.
function syntheticAccess(audioRef: string, latest: () => 'free' | 'classic') {
  const { runtimeAddress, contentHash: hash, chainId } = toneScope;
  const artistAddress = '0x' + '34'.repeat(20);
  const directoryAddress = `0x${'56'.repeat(20)}` as const;
  const snapshot = {
    chainId,
    directoryAddress,
    artists: [{ artistAddress, runtimeAddress }],
    releases: [{ id: `${runtimeAddress}:${hash}`, hash, artistAddress, runtimeAddress, audioRef, active: true, encrypted: true, sourceBlock: 1 }]
  } as CatalogSnapshot;
  const free = { number: 1n, hash: '0x' + '11'.repeat(32) };
  const classic = { number: 2n, hash: '0x' + '22'.repeat(32) };
  const client = {
    async getBlock({ blockTag }: { blockTag: string }) {
      if (blockTag === 'finalized') return free;
      assert.equal(blockTag, 'latest');
      const mode = latest();
      assert.ok(mode === 'free' || mode === 'classic');
      return mode === 'classic' ? classic : free;
    },
    async readContract({ address, functionName, args, blockHash }: { address: string; functionName: string; args?: readonly unknown[]; blockHash: string }) {
      assert.ok(blockHash === free.hash || blockHash === classic.hash);
      if (functionName === 'runtimeOf') {
        assert.equal(address, directoryAddress);
        assert.deepEqual(args, [artistAddress]);
        return runtimeAddress;
      }
      assert.equal(address, runtimeAddress);
      if (functionName === 'runtimeArtist') return artistAddress;
      if (functionName === 'musicRegGetTrack') {
        assert.deepEqual(args, [hash]);
        return { artist: artistAddress, audioRef, active: true, accessMode: blockHash === free.hash ? 2 : 1 };
      }
      assert.equal(functionName, 'musicAccCanAccess');
      assert.deepEqual(args, [hash, '0x' + '00'.repeat(20)]);
      return blockHash === free.hash;
    }
  };
  return createChainAccessService({
    getClient: () => client as Pick<PublicClient, 'getBlock' | 'readContract'>,
    getChainId: () => chainId,
    getDirectoryAddress: () => directoryAddress,
    catalog: { getSnapshot: () => snapshot, getMetadata: () => ({ state: 'fresh' }) as CatalogMetadata }
  });
}

export function retainedFree(fixture: BulletinCodecFixture, latest: () => 'free' | 'classic' = () => 'free') {
  const { root, ref } = fixture.graphs.standard;
  assert.deepEqual(fixture.scope, toneScope, 'Only the public test tone is supported');
  assert.equal(
    ref,
    formatStreamingReference(root, toneScope.keyVersion, 'unixfs-files-v1', value => CID.parse(value)),
    'Standard reference changed'
  );
  const { read, info } = rehearse(fixture, 'standard', 'none');
  const report = checkWriter(fixture, info);
  const playable = new Set(report.blocks.filter(b => b.state === 'retained').map(b => b.cid));
  const retained = {
    writerBefore: 'allowed' as const,
    writerAfter: report.authorizationState,
    playbackBlocks: report.uniqueBlocks,
    retainedBlocks: playable.size,
    writes: report.writes,
    freeKeyRequests: 0
  };
  return {
    info: { ...info, fault: 'retained' as const, retained },
    read(cid: string) {
      assert.ok(playable.has(cid), 'Outside retained playback inventory');
      return read(cid);
    },
    checkPublicAccess: syntheticAccess(ref, latest).checkPublicAccess
  };
}

export function retainedFreeRoutes(current: () => ReturnType<typeof retainedFree> | undefined) {
  const disabled = { valid: false, code: 'SESSION_INVALID', reason: 'Anonymous fixture only' } as const;
  const denied = { allowed: false, code: 'NOT_FREE', reason: 'No selected Free recording' } as const;
  const routes = createKeyRoutes({
    verifySignedRequest: async () => ({ ...disabled, code: 'SIGNATURE_INVALID' }),
    verifySessionToken: () => disabled,
    checkTrackAccess: async () => denied,
    checkPublicAccess: async request => {
      const trial = current();
      if (!trial) return denied;
      trial.info.retained.freeKeyRequests++;
      const result = await trial.checkPublicAccess(request);
      return current() === trial ? result : denied;
    },
    deriveContentKey: scope =>
      current() && isDeepStrictEqual(scope, toneScope)
        ? { ok: true, contentKey: `0x${'47'.repeat(32)}` }
        : { ok: false, code: 'KEY_SCOPE_INVALID', reason: 'Unknown fixture scope' }
  });

  // Check anonymity at the loopback receiver. Browser request summaries may
  // omit cookies. Leave all policy and release checks to the real routes.
  const identity = new Set(['releaseId', 'artistAddress', 'runtimeAddress', 'audioRef', 'keyVersion']);
  return async (app: FastifyInstance) => {
    app.addHook('preHandler', async (request, reply) => {
      if (!request.routeOptions.url?.endsWith('/free-key')) return;
      if (
        request.headers.authorization !== undefined ||
        request.headers.cookie !== undefined ||
        (request.body && typeof request.body === 'object' && Object.keys(request.body).some(field => !identity.has(field)))
      ) {
        return reply.code(400).send({ error: 'Anonymous fixture only' });
      }
    });
    await routes(app);
  };
}
