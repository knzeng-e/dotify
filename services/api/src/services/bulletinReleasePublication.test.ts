import assert from 'node:assert/strict';
import { it } from 'node:test';
import { readFile, writeFile, access, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { blake2b } from '@noble/hashes/blake2';
import sharp from 'sharp';
import fsPromises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { createPapiMediaTransport } from './bulletinPapiTransport.js';
import { bulletinHex } from './bulletinReceipt.js';
import { serializeStoreAdmission } from './bulletinStoreAdmission.js';
import { assetFixture } from './bulletinPublicAssets.fixture.js';
import { createResponsiveCover } from './coverVariants.js';
import { createStreamingPublicationStore, retainedPublicationReserve } from './streamingPublicationStore.js';
import { StreamingJobs } from './streamingJobs.js';
import { PublicationAdmissionError, PublicationCapacityError, requireBulletinAuthorization } from './publicationAdmission.js';
import { CoverReservationConflictError, releaseJob, createReleaseAdmission, admissionDigest } from './bulletinReleaseAdmission.js';
import { measurePublicAssetGraph } from './bulletinPublicAssets.js';
import { initializeBulletinPublisher, publicationBinding } from './bulletinPublisherProfile.js';
import { extendBulletinAdmission } from './bulletinAdmissionExtension.js';
import { jobSchema, load, ownerSchema } from './bulletinMediaState.js';
import { verifyReleaseDependencies } from './bulletinReleasePublication.js';
const signal = () => AbortSignal.timeout(10000);
const scopeFor = (master: Buffer, c: Awaited<ReturnType<typeof assetFixture>>) => ({
  ...c.policy.scope,
  contentHash: `0x${Buffer.from(blake2b(master, { dkLen: 32 })).toString('hex')}`
});
const encoded = {
  durationSeconds: 8,
  integratedLufs: -18,
  gainDb: 2,
  renditions: ([96, 160, 320] as const).map(bitrateKbps => ({ bitrateKbps, init: Buffer.from('structural fixture'), segments: [Buffer.alloc(48, 1)] }))
};
function queueFor(
  c: Awaited<ReturnType<typeof assetFixture>>,
  store: Awaited<ReturnType<typeof createStreamingPublicationStore>>,
  transcode = async () => encoded,
  now = Date.now
) {
  return new StreamingJobs({
    directory: c.queue,
    now,
    deriveKey: () => Buffer.alloc(32, 27),
    authority: async () => true,
    transcode,
    assertCanPrepare: store.assertCanPrepare,
    publicationTurn: store.publicationTurn,
    admitPreparation: store.admitPreparation,
    retryPreparedAdmission: store.retryPreparedAdmission,
    pin: store.pin,
    audioReference: store.audioReference,
    canDiscard: store.canDiscard
  });
}
function metadataFor(c: Awaited<ReturnType<typeof assetFixture>>, contentHash: string, audioCID: string, coverCID: string) {
  return { ...c.metadata, track: { ...c.metadata.track, contentHash }, assets: { ...c.metadata.assets, audioCID, coverCID } };
}
const filesFor = (value: unknown) => [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(value)) }];

// Keep the previews identical so that only the former raw archive changes
// the CID. The legacy graph is measured locally and never sent to transport.
async function coverAcrossUpgrade() {
  const source = await sharp({ create: { width: 640, height: 640, channels: 3, background: '#975312' } })
    .withExif({ IFD0: { Make: 'synthetic-camera' } })
    .png()
    .toBuffer();
  const { files } = await createResponsiveCover(source, 'png');
  const legacy = files.map(file => (file.path === 'cover/original.png' ? { ...file, bytes: source } : file));
  return { source, files, legacy };
}

for (const multi of [true, 'registered'] as const) {
  it(`refuses a changed ${multi === 'registered' ? 'registered' : 'listed'} cover CID after a legacy claim interrupted before storage`, async t => {
    const c = await assetFixture(t, multi);
    const { scope } = c.policy;
    const owner = { ...c.owner, contentHash: scope.contentHash, keyVersion: scope.keyVersion };
    const { legacy, files } = await coverAcrossUpgrade();
    const graph = await measurePublicAssetGraph(legacy, 'cover', scope, signal());
    assert.notEqual((await measurePublicAssetGraph(files, 'cover', scope, signal())).root, graph.root);
    const admission = createReleaseAdmission({
      directory: c.profile.directory,
      profileSha256: publicationBinding(c.profile).profileSha256,
      policy: c.profile.releasePolicy!,
      audio: c.profile.budget
    });
    if (multi === 'registered') {
      await admission.reservePreparedAsset(scope, 'cover', owner.address, { root: graph.root, bytes: graph.bytes, transactions: graph.blocks.length });
    } else {
      await admission.claim(scope, 'cover', graph.root, owner.address);
    }

    const before = await admission.validate();
    assert.equal(before.releases[0].cover, releaseJob(scope, 'cover', graph.root));
    const store = await createStreamingPublicationStore(c.options, c.deps);
    try {
      const sessions = c.reserves.length;
      await assert.rejects(store.pinAsset!(files, 'cover', { ...owner, address: `0x${'44'.repeat(20)}` }, signal()), { name: 'PublicationAdmissionError' });
      await assert.rejects(store.pinAsset!(files, 'cover', owner, AbortSignal.abort()), { name: 'AbortError' });
      await assert.rejects(store.pinAsset!(files, 'cover', owner, signal()), CoverReservationConflictError);
      assert.equal(c.reserves.length, sessions);
      assert.deepEqual(await admission.validate(), before);
      assert.equal(c.writes, 0);
    } finally {
      await store.close();
    }
  });
}

it('preserves an interrupted clean cover on rollback and reconciles the original job after a fresh preparation', async t => {
  const c = await assetFixture(t, 'registered');
  const { scope } = c.policy;
  const owner = { ...c.owner, contentHash: scope.contentHash, keyVersion: scope.keyVersion };
  const { source, files, legacy } = await coverAcrossUpgrade();
  const graph = await measurePublicAssetGraph(files, 'cover', scope, signal());
  const job = releaseJob(scope, 'cover', graph.root);
  const history = () => Promise.all(['release-admission.json', 'owner.json', `${job}.json`].map(file => readFile(join(c.profile.directory, file))));
  const original = c.transport.store;
  c.transport.store = async (...args) => {
    await original(...args);
    throw new Error('Synthetic lost cover response');
  };
  let store = await createStreamingPublicationStore(c.options, c.deps);
  try {
    await assert.rejects(store.pinAsset!(files, 'cover', owner, signal()), /lost cover response/);
    await store.close();
    c.transport.store = original;
    const before = await history();
    assert.equal(JSON.parse(before[1].toString()).activeJob, job);
    const writes = c.writes;
    assert.ok(writes > 0);
    store = await createStreamingPublicationStore(c.options, c.deps);
    const other = { ...owner, address: `0x${'44'.repeat(20)}`, runtimeAddress: `0x${'55'.repeat(20)}` };
    await assert.rejects(store.pinAsset!(files, 'cover', other, signal()), /requires reconciliation/);
    await assert.rejects(store.pinAsset!(legacy, 'cover', owner, signal()), CoverReservationConflictError);
    assert.deepEqual(await history(), before);
    assert.equal(c.writes, writes);

    const retry = await createResponsiveCover(source, 'png');
    assert.equal(await store.pinAsset!(retry.files, 'cover', owner, signal()), graph.root);
    assert.equal(c.writes, graph.blocks.length, 'the included block must not be sent twice');
    const [ledger, cursor] = await history();
    assert.deepEqual(ledger, before[0]);
    assert.equal(JSON.parse(cursor.toString()).activeJob, null);
    // A delayed request prepared by the older encoder cannot supersede the
    // completed retry either.
    await assert.rejects(store.pinAsset!(legacy, 'cover', owner, signal()), CoverReservationConflictError);
    assert.equal(c.writes, graph.blocks.length);
    for (const block of c.stored.values()) assert.ok(!Buffer.from(block.bytes).includes('synthetic-camera'));
  } finally {
    await store.close();
  }
});

it('offers a storage preview only for registered artists on the shared Bulletin writer', async t => {
  for (const multi of [false, true] as const) {
    const c = await assetFixture(t, multi);
    const store = await createStreamingPublicationStore(c.options, c.deps);
    try {
      assert.equal(store.previewPreparation, undefined);
    } finally {
      await store.close();
    }
    const pinata = await createStreamingPublicationStore({ provider: 'pinata', queue: c.root });
    assert.equal(pinata.previewPreparation, undefined);
    await pinata.close();
  }
});

it('previews the complete release against the current writer without charging the artist, queue or nonce ledger', async t => {
  const c = await assetFixture(t, 'registered');
  const { scope } = c.policy;
  const requiredBytes = 3 * c.profile.budget.maxBytes;
  const authorization = {
    expiresAt: 1000,
    remainingTransactions: 105,
    remainingBytes: requiredBytes - 2,
    remainingRenewBytes: requiredBytes + c.profile.priorRenewalReserve.bytes - 3
  };
  let sessions = 0,
    closed = 0;
  c.transport.nextNonce = async () => assert.fail('Unexpected nonce query');
  c.transport.status = async () => ({ head: 1000, authorization });
  const store = await createStreamingPublicationStore(c.options, {
    loadSigner: async () => assert.fail('Unexpected signer load'),
    openSession(profile, signer, reserve) {
      assert.equal(profile.account, c.profile.account);
      assert.equal(profile.genesis, c.profile.genesis);
      assert.equal(signer, null);
      sessions++;
      if (sessions > 1) assert.deepEqual(reserve, { transactions: 0, bytes: 0 });
      return {
        transport: c.transport,
        close() {
          closed++;
        }
      };
    }
  });
  const preview = () => store.previewPreparation!(scope, c.owner.address);
  const history = () =>
    Promise.all([
      readFile(join(c.profile.directory, 'release-admission.json')),
      readFile(join(c.profile.directory, 'owner.json')),
      readFile(join(c.queue, 'jobs.json')),
      readFile(join(c.queue, 'nonces', 'ledger.json')),
      readdir(c.queue, { recursive: true }),
      readdir(c.profile.directory)
    ]);
  try {
    const before = await history();
    await assert.rejects(store.previewPreparation!({ ...scope, chainId: 1 }, c.owner.address), PublicationAdmissionError);
    await assert.rejects(store.previewPreparation!({ ...scope, keyVersion: 'dotify-content-key-v3' }, c.owner.address), PublicationAdmissionError);
    await assert.rejects(store.previewPreparation!(scope, ''), PublicationAdmissionError);
    assert.equal(sessions, 1, 'Invalid scope and owner fail locally after startup');
    await assert.rejects(preview(), {
      code: 'STREAMING_PUBLICATION_CAPACITY',
      capacity: { kind: 'bulletin-authorization', account: c.profile.account, genesis: c.profile.genesis, minimumExpiryBlock: 1101 }
    });
    authorization.expiresAt = 1101;
    await assert.rejects(preview(), {
      code: 'STREAMING_PUBLICATION_CAPACITY',
      capacity: { kind: 'bulletin-quota', account: c.profile.account, genesis: c.profile.genesis, transactions: 1, storageBytes: '2', renewalBytes: '3' }
    });
    assert.deepEqual(await history(), before);
    authorization.remainingTransactions++;
    authorization.remainingBytes += 2;
    authorization.remainingRenewBytes += 3;
    await preview();
    assert.deepEqual(await history(), before);
    assert.equal(c.writes, 0);
    assert.equal(sessions, 4, 'Each new preview checks the current grant exactly once');
    const unavailable = (error: unknown) => error instanceof Error && !(error instanceof PublicationCapacityError);
    c.transport.status = async () => {
      throw new Error('Synthetic writer status unavailable');
    };
    await assert.rejects(preview(), unavailable);
    c.transport.genesis = `0x${'ab'.repeat(32)}`;
    await assert.rejects(preview(), /identity changed/);
    assert.equal(closed, sessions);
    assert.deepEqual(await history(), before);
    await writeFile(join(c.queue, 'publication-store.json'), '{}');
    await assert.rejects(preview(), /profile changed/);
    assert.equal(sessions, 6);
  } finally {
    await store.close();
  }
});

it('reports the longest release lifetime when the read-only transport finds no grant or an expiring grant', async t => {
  const c = await assetFixture(t, 'registered');
  const queue = join(c.root, 'long-cover-queue');
  const policy = c.profile.releasePolicy!;
  const profile = {
    ...c.profile,
    directory: join(c.root, 'long-cover-inventories'),
    releasePolicy: { ...policy, cover: { ...policy.cover, minimumLifetimeBlocks: 250 } }
  };
  await initializeBulletinPublisher(queue, profile);
  await writeFile(c.profileFile, JSON.stringify(profile));
  let expiresAt = 0;
  const store = await createStreamingPublicationStore(
    { ...c.options, queue },
    {
      loadSigner: async () => assert.fail('Unexpected signer load'),
      openSession(selected, signer) {
        assert.equal(signer, null);
        return {
          transport: {
            ...c.transport,
            async status(signal) {
              const result = await c.transport.status(signal);
              requireBulletinAuthorization(selected, expiresAt, result.head + selected.budget.minimumLifetimeBlocks + 1);
              return result;
            }
          },
          close() {}
        };
      }
    }
  );
  try {
    for (expiresAt of [0, 1000]) {
      await assert.rejects(store.previewPreparation!(c.policy.scope, c.owner.address), {
        capacity: { kind: 'bulletin-authorization', account: profile.account, genesis: profile.genesis, minimumExpiryBlock: 1251 }
      });
    }
    assert.equal(c.writes, 0);
  } finally {
    await store.close();
  }
});

function holdStatus() {
  let started!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => {
    started = resolve;
  });
  return {
    entered,
    release: () => release?.(),
    wait: (signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        release = resolve;
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        started();
      })
  };
}

it('bounds previews, frees a disconnected read and lets a real claim take the last slot before a late reply', { timeout: 15000 }, async t => {
  const c = await assetFixture(t, 'registered');
  const store = await createStreamingPublicationStore(c.options, c.deps);
  const { scope } = c.policy;
  const candidate = { ...scope, runtimeAddress: `0x${'44'.repeat(20)}` };
  const winner = { ...scope, runtimeAddress: `0x${'55'.repeat(20)}` };
  const candidateOwner = `0x${'66'.repeat(20)}`,
    winnerOwner = `0x${'77'.repeat(20)}`;
  const disconnected = holdStatus(),
    late = holdStatus(),
    claim = holdStatus();
  const gates = [disconnected, late, claim];
  const read = c.transport.status;
  const stop = new AbortController();
  try {
    await store.admitPreparation!(scope, c.owner.address);
    c.transport.status = async signal => {
      await gates.shift()?.wait(signal);
      return read(signal);
    };
    const first = store.previewPreparation!(candidate, candidateOwner, stop.signal);
    await disconnected.entered;
    const second = store.previewPreparation!(candidate, candidateOwner);
    await late.entered;
    await assert.rejects(store.previewPreparation!(candidate, candidateOwner), /busy/);

    const admitted = store.admitPreparation!(winner, winnerOwner);
    await claim.entered;
    stop.abort();
    await assert.rejects(first, { name: 'AbortError' });
    const retry = store.previewPreparation!(candidate, candidateOwner);
    claim.release();
    assert.equal(`stream-${await admitted}`, releaseJob(winner, 'audio'));
    await assert.rejects(retry, { capacity: { kind: 'release-slots' } });
    const sessions = c.reserves.length;
    late.release();
    await assert.rejects(second, { capacity: { kind: 'release-slots' } });
    assert.equal(c.reserves.length, sessions, 'The slot recheck is local');
    await assert.rejects(store.admitPreparation!(candidate, candidateOwner), { capacity: { kind: 'release-slots' } });
    const ledger = JSON.parse(await readFile(join(c.profile.directory, 'release-admission.json'), 'utf8'));
    assert.deepEqual(
      ledger.releases.map((entry: { owner: string }) => entry.owner),
      [c.owner.address, winnerOwner]
    );
    assert.equal(c.writes, 0);
  } finally {
    for (const gate of [disconnected, late, claim]) gate.release();
    await store.close();
  }
});

it('checks new obligations after a slow reply while reusing an intervening exact owner claim', { timeout: 15000 }, async t => {
  const c = await assetFixture(t, 'registered');
  const store = await createStreamingPublicationStore(c.options, c.deps);
  const { scope } = c.policy;
  const other = { ...scope, runtimeAddress: `0x${'44'.repeat(20)}` };
  const same = holdStatus(),
    competitor = holdStatus();
  const holds = [same, competitor];
  const read = c.transport.status;
  c.transport.status = async signal => {
    await holds.shift()?.wait(signal);
    const status = await read(signal);
    status.authorization.remainingTransactions = 106; // One complete draft plus prior renewals.
    return status;
  };
  try {
    const exact = store.previewPreparation!(scope, c.owner.address);
    await same.entered;
    const competing = store.previewPreparation!(other, `0x${'55'.repeat(20)}`);
    await competitor.entered;
    await store.admitPreparation!(scope, c.owner.address);
    const file = join(c.profile.directory, 'release-admission.json');
    const ledger = await readFile(file);
    const sessions = c.reserves.length;
    same.release();
    await exact;
    competitor.release();
    await assert.rejects(competing, {
      capacity: { kind: 'bulletin-quota', account: c.profile.account, genesis: c.profile.genesis, transactions: 96, storageBytes: '0', renewalBytes: '0' }
    });
    await store.previewPreparation!(scope, c.owner.address);
    assert.equal(c.reserves.length, sessions);
    assert.deepEqual(await readFile(file), ledger);
    assert.equal(c.writes, 0);
  } finally {
    same.release();
    competitor.release();
    await store.close();
  }
});

it('closes an in-flight preview before releasing the publisher lease', { timeout: 15000 }, async t => {
  const c = await assetFixture(t, 'registered');
  const gate = holdStatus();
  let closed = 0;
  const store = await createStreamingPublicationStore(c.options, {
    ...c.deps,
    openSession: () => ({
      transport: c.transport,
      close() {
        closed++;
      }
    })
  });
  const read = c.transport.status;
  c.transport.status = async signal => {
    await gate.wait(); // The transport ignores cancellation and replies after close.
    return read(signal);
  };
  const preview = store.previewPreparation!(c.policy.scope, c.owner.address);
  await gate.entered;
  const cancelled = assert.rejects(preview, { name: 'AbortError' });
  await store.close();
  gate.release();
  await cancelled;
  assert.equal(closed, 2, 'Startup and preview sessions have both closed');
  await assert.rejects(store.previewPreparation!(c.policy.scope, c.owner.address), /closed/);
  await assert.rejects(access(join(c.profile.directory, 'publisher.lock')), { code: 'ENOENT' });
  assert.equal(c.writes, 0);
});

it('publishes from two unlisted registered artists with isolated allowances and binds retries to the approved owner', async t => {
  const c = await assetFixture(t, 'registered', undefined, 1);
  const secondArtist = { address: `0x${'44'.repeat(20)}`, runtimeAddress: `0x${'55'.repeat(20)}`, chainId: c.owner.chainId };
  const authorized = new Map([c.owner, secondArtist].map(artist => [artist.address, artist.runtimeAddress]));
  const options = {
    ...c.options,
    assetAuthority: async ({ address, runtimeAddress, chainId }: typeof c.owner) => chainId === c.owner.chainId && authorized.get(address) === runtimeAddress
  };
  const store = await createStreamingPublicationStore(options, c.deps);
  const queue = queueFor(c, store);
  const firstMaster = Buffer.alloc(64, 51);
  const firstScope = scopeFor(firstMaster, c);
  const secondMaster = Buffer.alloc(64, 52);
  const secondScope = { ...scopeFor(secondMaster, c), runtimeAddress: secondArtist.runtimeAddress };
  const blockedMaster = Buffer.alloc(64, 53);
  const blockedScope = scopeFor(blockedMaster, c);
  const ledgerPath = join(c.profile.directory, 'release-admission.json');
  await queue.start(false);
  try {
    await assert.rejects(queue.enqueue({ owner: secondArtist.address, scope: firstScope, master: firstMaster }), {
      code: 'STREAMING_PUBLICATION_NOT_ADMITTED'
    });
    await assert.rejects(queue.enqueue({ owner: c.owner.address, scope: { ...firstScope, keyVersion: 'dotify-content-key-v3' }, master: firstMaster }), {
      code: 'STREAMING_PUBLICATION_NOT_ADMITTED'
    });
    assert.equal(JSON.parse(await readFile(ledgerPath, 'utf8')).releases.length, 0);
    assert.equal(c.writes, 0);
    const [first, second] = await Promise.all([
      queue.enqueue({ owner: c.owner.address, scope: firstScope, master: firstMaster }),
      queue.enqueue({ owner: secondArtist.address, scope: secondScope, master: secondMaster })
    ]);
    assert.notEqual(first.id, second.id);
    const sessions = c.reserves.length;
    await assert.rejects(store.previewPreparation!(blockedScope, c.owner.address), {
      code: 'STREAMING_PUBLICATION_CAPACITY',
      capacity: { kind: 'release-slots', scope: 'artist' }
    });
    await assert.rejects(store.previewPreparation!(firstScope, secondArtist.address), PublicationAdmissionError);
    await store.previewPreparation!(firstScope, c.owner.address);
    assert.equal(c.reserves.length, sessions, 'Slot checks and existing claims require no additional writer read');
    await assert.rejects(queue.enqueue({ owner: c.owner.address, scope: blockedScope, master: blockedMaster }), {
      code: 'STREAMING_PUBLICATION_CAPACITY',
      capacity: { kind: 'release-slots', scope: 'artist' }
    });
    for (const [artist, master, scope] of [
      [c.owner, firstMaster, firstScope],
      [secondArtist, secondMaster, secondScope]
    ] as const) {
      const job = await queue.enqueue({ owner: artist.address, scope, master });
      await queue.runNext();
      const ready = queue.get(job.id, artist.address, scope.chainId);
      assert.equal(ready?.state, 'ready');
      const reads = c.reserves.length;
      await store.previewPreparation!(scope, artist.address);
      assert.equal(c.reserves.length, reads, 'Ready work has already been charged');
      await assert.rejects(store.assertCanPrepare!(scope, undefined, artist.address), PublicationAdmissionError);
      if (artist === c.owner)
        assert.deepEqual(c.reserves.at(-1), { transactions: 170, bytes: 5 * c.profile.budget.maxBytes + 1000, storageBytes: 5 * c.profile.budget.maxBytes });
      const cover = await store.pinAsset!(c.cover.files, 'cover', { ...artist, contentHash: scope.contentHash, keyVersion: scope.keyVersion }, signal());
      await store.pinAsset!(filesFor(metadataFor(c, scope.contentHash, ready!.result!.ref, `${cover}/cover/640.webp`)), 'metadata', artist, signal());
      assert.equal((await queue.enqueue({ owner: artist.address, scope, master })).id, job.id);
      if (artist === c.owner) {
        await assert.rejects(store.assertCanPrepare!(scope, `stream-${job.id}`, secondArtist.address), PublicationAdmissionError);
        const writes: number = c.writes;
        await assert.rejects(queue.enqueue({ owner: artist.address, scope: blockedScope, master: blockedMaster }), {
          code: 'STREAMING_PUBLICATION_CAPACITY',
          capacity: { kind: 'release-slots', scope: 'artist' }
        });
        assert.equal(c.writes, writes);
        assert.equal(JSON.parse(await readFile(ledgerPath, 'utf8')).releases.length, 2);
      }
    }
    const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
    assert.deepEqual(
      ledger.releases.map((entry: { owner: string }) => entry.owner),
      [c.owner.address, secondArtist.address]
    );
    const thirdArtist = { address: `0x${'66'.repeat(20)}`, runtimeAddress: `0x${'77'.repeat(20)}` };
    authorized.set(thirdArtist.address, thirdArtist.runtimeAddress);
    const third = Buffer.alloc(64, 54);
    await assert.rejects(
      queue.enqueue({ owner: thirdArtist.address, scope: { ...scopeFor(third, c), runtimeAddress: thirdArtist.runtimeAddress }, master: third }),
      {
        code: 'STREAMING_PUBLICATION_CAPACITY',
        capacity: { kind: 'release-slots' }
      }
    );
  } finally {
    await queue.stop();
    await store.close();
  }
  const admission = createReleaseAdmission({
    directory: c.profile.directory,
    profileSha256: publicationBinding(c.profile).profileSha256,
    policy: c.profile.releasePolicy!,
    audio: c.profile.budget
  });
  const before = await admission.validate();
  const protectedBefore = await readFile(join(c.queue, 'nonces', 'ledger.json'));
  const writes = c.writes;
  await extendBulletinAdmission(
    {
      schema: 'dotify.bulletin.release-extension.v1',
      profileFile: c.profileFile,
      queue: c.queue,
      expectedProfileSha256: publicationBinding(c.profile).profileSha256,
      expectedAdmissionSha256: admissionDigest(before),
      owner: c.owner.address,
      scope: blockedScope
    },
    true
  );
  assert.equal(c.writes, writes);
  assert.deepEqual(await readFile(join(c.queue, 'nonces', 'ledger.json')), protectedBefore);
  const restarted = await createStreamingPublicationStore(options, c.deps);
  const restartedQueue = queueFor(c, restarted);
  await restartedQueue.start(false);
  try {
    const sessions = c.reserves.length;
    await assert.rejects(restarted.previewPreparation!(blockedScope, secondArtist.address), PublicationAdmissionError);
    await restarted.previewPreparation!(blockedScope, c.owner.address);
    assert.equal(c.reserves.length, sessions + 1, 'A new exact extension still needs live quota');
    assert.equal(JSON.parse(await readFile(ledgerPath, 'utf8')).releases.length, 2);
    const job = await restartedQueue.enqueue({ owner: c.owner.address, scope: blockedScope, master: blockedMaster });
    await restartedQueue.runNext();
    const ready = restartedQueue.get(job.id, c.owner.address, blockedScope.chainId);
    assert.equal(ready?.state, 'ready');
    assert.equal(`stream-${job.id}`, releaseJob(blockedScope, 'audio'));
    const cover = await restarted.pinAsset!(
      c.cover.files,
      'cover',
      { ...c.owner, contentHash: blockedScope.contentHash, keyVersion: blockedScope.keyVersion },
      signal()
    );
    await restarted.pinAsset!(filesFor(metadataFor(c, blockedScope.contentHash, ready!.result!.ref, `${cover}/cover/640.webp`)), 'metadata', c.owner, signal());
    const settledWrites = c.writes;
    assert.equal((await restartedQueue.enqueue({ owner: c.owner.address, scope: blockedScope, master: blockedMaster })).id, job.id);
    assert.equal(c.writes, settledWrites);
    assert.deepEqual(
      (
        await createReleaseAdmission({
          directory: c.profile.directory,
          profileSha256: publicationBinding(c.profile).profileSha256,
          policy: c.profile.releasePolicy!,
          audio: c.profile.budget
        }).validate()
      ).releases.slice(0, 2),
      before.releases
    );
  } finally {
    await restartedQueue.stop();
    await restarted.close();
  }
});

it('reserves live writer quota before encoding, isolates concurrent drafts and admits the same rejected draft after a refill', async t => {
  const c = await assetFixture(t, 'registered');
  const secondOwner = { address: `0x${'44'.repeat(20)}`, runtimeAddress: `0x${'55'.repeat(20)}`, chainId: c.owner.chainId };
  const originalStatus = c.transport.status.bind(c.transport);
  let expired = false;
  let remainingTransactions = 106; // Prior reserve plus all three parts' store and renewal operations.
  let remainingBytes = 3 * c.profile.budget.maxBytes;
  let remainingRenewBytes = remainingBytes + c.profile.priorRenewalReserve.bytes;
  c.transport.status = async signal => {
    const status = await originalStatus(signal);
    return {
      ...status,
      authorization: { expiresAt: expired ? status.head : status.authorization.expiresAt, remainingTransactions, remainingBytes, remainingRenewBytes }
    };
  };
  const store = await createStreamingPublicationStore(
    { ...c.options, assetAuthority: async owner => [c.owner, secondOwner].some(a => a.address === owner.address && a.runtimeAddress === owner.runtimeAddress) },
    c.deps
  );
  const queue = queueFor(c, store);
  const a = Buffer.alloc(64, 61),
    b = Buffer.alloc(64, 62);
  const first = { owner: c.owner.address, scope: scopeFor(a, c), master: a };
  const second = { owner: secondOwner.address, scope: { ...scopeFor(b, c), runtimeAddress: secondOwner.runtimeAddress }, master: b };
  const ledger = () => readFile(join(c.profile.directory, 'release-admission.json'), 'utf8').then(JSON.parse);
  await queue.start(false);
  try {
    expired = true;
    await assert.rejects(queue.enqueue(first), {
      code: 'STREAMING_PUBLICATION_CAPACITY',
      capacity: { kind: 'bulletin-authorization', account: c.profile.account, genesis: c.profile.genesis, minimumExpiryBlock: 1101 }
    });
    assert.equal((await ledger()).releases.length, 0);
    expired = false;
    const claims = await Promise.allSettled([queue.enqueue(first), queue.enqueue(second)]);
    assert.equal(claims[0].status, 'fulfilled');
    assert.equal(claims[1].status, 'rejected');
    if (claims[1].status === 'rejected')
      assert.deepEqual(claims[1].reason.capacity, {
        kind: 'bulletin-quota',
        account: c.profile.account,
        genesis: c.profile.genesis,
        transactions: 96,
        storageBytes: String(remainingBytes),
        renewalBytes: String(remainingBytes)
      });
    assert.equal((await ledger()).releases.length, 1);
    assert.equal(c.writes, 0);
    remainingTransactions += 96;
    remainingRenewBytes += remainingBytes;
    remainingBytes *= 2;
    const retry = await queue.enqueue(second);
    assert.equal(`stream-${retry.id}`, releaseJob(second.scope, 'audio'));
    assert.equal((await ledger()).releases.length, 2);
    assert.equal((await queue.enqueue(second)).id, retry.id);
    assert.equal(c.writes, 0);
    c.transport.status = originalStatus;
    await queue.runNext();
    await queue.runNext();
    assert.equal(queue.get(retry.id, second.owner, second.scope.chainId)?.state, 'ready');
  } finally {
    await queue.stop();
    await store.close();
  }
});

it('retains failed audio past seven days when the pin finished before the queue saved its reference', async t => {
  const c = await assetFixture(t, 'registered');
  const master = Buffer.alloc(64, 63);
  const scope = scopeFor(master, c);
  const owner = c.owner.address;
  const store = await createStreamingPublicationStore(c.options, c.deps);
  const audioReference = t.mock.fn(store.audioReference!);
  audioReference.mock.mockImplementationOnce(async () => {
    throw new Error('Interrupted after pin');
  });
  const publisher = { ...store, audioReference };
  const transcode = t.mock.fn(async () => encoded);
  const eightDays = 8 * 24 * 60 * 60_000;
  let now = 1;
  let queue = queueFor(c, publisher, transcode, () => now);
  try {
    await queue.start(false);
    const { id } = await queue.enqueue({ owner, scope, master });
    const folder = join(c.queue, 'jobs', id);
    const files = () => Promise.all(['source.bin', 'output/manifest.json', 'output/archive/master.bin'].map(path => readFile(join(folder, path))));
    const inventory = async () => jobSchema.parse(await load(join(c.profile.directory, `stream-${id}.json`)));
    await queue.runNext();
    const failed = queue.get(id, owner, scope.chainId)!;
    assert.equal(failed.state, 'failed');
    assert.equal(failed.failure?.stage, 'persistence');
    assert.equal(failed.result, undefined);
    const pinned = await inventory();
    assert.equal(pinned.ready, true);
    assert.deepEqual(pinned.pending, {});
    assert.deepEqual(audioReference.mock.calls[0].arguments, [scope, pinned.root]);
    assert.equal(c.writes, pinned.blocks.length);
    const prepared = await files();
    const nonces = await readFile(join(c.queue, 'nonces', 'ledger.json'));
    await queue.stop();

    now += eightDays;
    queue = queueFor(c, publisher, transcode, () => now);
    await queue.start(false);
    assert.equal(await store.canDiscard(`stream-${id}`, 'failed'), false);
    assert.equal(queue.get(id, owner, scope.chainId)?.removalReview, undefined);
    await assert.rejects(queue.discard(id, owner, scope.chainId, undefined), { code: 'STREAMING_REVIEW_CHANGED' });
    await queue.runNext();
    assert.equal(queue.get(id, owner, scope.chainId)?.state, 'failed');
    assert.ok((await readdir(join(c.queue, 'jobs'))).includes(id));
    assert.deepEqual(await files(), prepared);
    assert.deepEqual(await inventory(), pinned);

    assert.equal((await queue.retry(id, owner, scope.chainId)).id, id);
    await queue.runNext();
    const ready = queue.get(id, owner, scope.chainId)!;
    assert.equal(ready.state, 'ready');
    assert.equal(ready.attempts, 2);
    assert.equal(ready.result?.ref, await store.audioReference!(scope, pinned.root));
    assert.equal(transcode.mock.callCount(), 1);
    assert.deepEqual(await readFile(join(c.queue, 'nonces', 'ledger.json')), nonces);
    assert.equal(c.writes, pinned.blocks.length);
    await assert.rejects(access(folder), { code: 'ENOENT' });
    now += eightDays;
    await queue.runNext();
    assert.equal(queue.get(id, owner, scope.chainId), null);
    assert.deepEqual(await inventory(), pinned);
  } finally {
    await queue.stop();
    await store.close();
  }
});

it('defers cleanup when a cover replaces the open owner file but rejects the same replacement while idle', async t => {
  const c = await assetFixture(t, 'registered');
  const store = await createStreamingPublicationStore(c.options, c.deps);
  const ownerFile = join(c.profile.directory, 'owner.json');
  const { contentHash, keyVersion } = c.policy.scope;
  const name = releaseJob(c.policy.scope, 'audio');
  const open = fsPromises.open;
  let replace: (() => Promise<unknown>) | undefined;
  const links: number[] = [];
  const mock = t.mock.method(fsPromises, 'open', async (...args: Parameters<typeof open>) => {
    const handle = await open(...args);
    if (replace && String(args[0]) === ownerFile) {
      const replaceOwner = replace;
      replace = undefined;
      try {
        await replaceOwner();
        links.push((await handle.stat()).nlink);
      } catch (error) {
        await handle.close();
        throw error;
      }
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    replace = () => store.pinAsset!(c.cover.files, 'cover', { ...c.owner, contentHash, keyVersion }, signal());
    assert.equal(await store.canDiscard(name), false);
    assert.deepEqual(links, [0]);
    assert.equal(await store.canDiscard(name), true);

    replace = async () => {
      const copy = join(c.profile.directory, 'owner-copy.json');
      await fsPromises.copyFile(ownerFile, copy);
      await fsPromises.rename(copy, ownerFile);
    };
    await assert.rejects(store.canDiscard(name), /Invalid Bulletin state file/);
    assert.deepEqual(links, [0, 0]);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
    await store.close();
  }
});

it('protects another registered artist admitted during the final authorization read', async t => {
  const c = await assetFixture(t, 'registered');
  const first = Buffer.alloc(64, 71);
  const second = Buffer.alloc(64, 72);
  const other = { owner: `0x${'44'.repeat(20)}`, scope: { ...scopeFor(second, c), runtimeAddress: `0x${'55'.repeat(20)}` }, master: second };
  const { account, genesis, directory } = c.profile;
  const { rpcFixture, codecs } = await import('./bulletinTransport.fixture.js');
  const f = rpcFixture();
  f.state.genesis = genesis;
  const initial = await c.transport.nextNonce(signal());
  f.state.head = initial.head;
  const entry = codecs.builder.buildRuntimeCall('BulletinTransactionStorageApi', 'account_authorization');
  let prompts = 0,
    held: number | undefined,
    admitted = false;
  const open = c.deps.openSession;
  c.deps.openSession = (...args) => {
    const [profile, signer, reserved, , currentReserve] = args;
    if (!signer) return open(...args);
    assert.equal(reserved.transactions, 74);
    const client = {
      async _request(method: string, params: unknown[]) {
        if (method !== 'state_call' || params[0] !== 'BulletinTransactionStorageApi_account_authorization') return f.request(method, params, signal());
        // The second claim lands after the signer session opens, even after its
        // last RPC starts. A's two other parts and B's three each need 16
        // stores and 16 renewals. The prior account floor is ten operations.
        if (!admitted) {
          await queue.enqueue(other);
          admitted = true;
        }
        assert.notEqual(held, undefined);
        return bulletinHex(
          entry.value.enc({
            expires_at: f.state.head + 10000,
            transactions_allowance: 10 + 5 * 32 + held!,
            transactions_used: 0,
            bytes_allowance: 20000000n,
            bytes_used: 0n,
            bytes_permanent_used: 0n
          })
        );
      },
      destroy() {},
      getUnsafeApi() {
        prompts++;
        throw Error('No transaction expected');
      }
    } as unknown as Parameters<typeof createPapiMediaTransport>[0]['client'];
    const signed = createPapiMediaTransport({ client, identity: { account, genesis }, signer, budget: profile.budget, reserved, currentReserve });
    return {
      close: signed.close,
      transport: {
        ...c.transport,
        store(block, intent, s) {
          held ??= intent.reserve?.transactions;
          return signed.transport.store(block, intent, s);
        }
      }
    };
  };
  const store = await createStreamingPublicationStore(c.options, c.deps);
  const queue = queueFor(c, store);
  try {
    await queue.start(false);
    const { id } = await queue.enqueue({ owner: c.owner.address, scope: scopeFor(first, c), master: first });
    await queue.runNext();
    const stopped = queue.get(id, c.owner.address, c.owner.chainId)!;
    assert.equal(admitted, true);
    assert.equal(prompts, 0);
    assert.equal(stopped.state, 'failed');
    assert.deepEqual(stopped.failure?.capacity, { kind: 'bulletin-quota', account, genesis, transactions: 1, storageBytes: '0', renewalBytes: '0' });
    assert.equal(stopped.attempts, 0);
    const inventory = jobSchema.parse(await load(join(directory, `stream-${id}.json`)));
    assert.deepEqual(inventory.pending, {});
    assert.equal(inventory.attemptedStores, 0);
    assert.equal(inventory.nextNonce, initial.nonce);
    const owner = ownerSchema.parse(await load(join(directory, 'owner.json')));
    assert.equal(owner.activeJob, null);
    assert.equal(owner.nextNonce, initial.nonce);
  } finally {
    await queue.stop();
    await store.close();
  }
});

for (const refusal of ['quota', 'authorization'] as const) {
  it(`lets a second registered artist finish after a pre-sign ${refusal} refusal and resumes the original graph past seven days`, async t => {
    const c = await assetFixture(t, 'registered', undefined, 1);
    const other = { ...c.owner, address: `0x${'44'.repeat(20)}`, runtimeAddress: `0x${'55'.repeat(20)}` };
    const options = {
      ...c.options,
      assetAuthority: async ({ address, runtimeAddress, chainId }: typeof c.owner) =>
        [c.owner, other].some(artist => artist.address === address && artist.runtimeAddress === runtimeAddress && artist.chainId === chainId)
    };
    const a = Buffer.alloc(64, 61),
      b = Buffer.alloc(64, 62);
    const first = { owner: c.owner.address, scope: scopeFor(a, c), master: a };
    const second = { owner: other.address, scope: { ...scopeFor(b, c), runtimeAddress: other.runtimeAddress }, master: b };
    const { account, genesis, directory } = c.profile;
    const shortfall =
      refusal === 'quota'
        ? ({ kind: 'bulletin-quota', account, genesis, transactions: 1, storageBytes: '0', renewalBytes: '0' } as const)
        : ({ kind: 'bulletin-authorization', account, genesis, minimumExpiryBlock: 501 } as const);
    const original = c.transport.store;
    const initialNonce = (await c.transport.nextNonce(signal())).nonce;
    const signed: number[] = [];
    const signAndStore: typeof original = async (block, intent, s) => {
      signed.push(intent.nonce);
      return original(block, intent, s);
    };
    // Admission and wave checks pass. Only the final reservation refuses.
    const admit = serializeStoreAdmission();
    c.transport.store = async (block, intent, s) => {
      await admit(intent, async () => {
        if (shortfall.kind === 'bulletin-quota') throw new PublicationCapacityError(shortfall);
        requireBulletinAuthorization({ account, genesis }, 500, shortfall.minimumExpiryBlock);
      });
      return signAndStore(block, intent, s);
    };
    let encodes = 0;
    const transcode = async () => {
      encodes++;
      return encoded;
    };
    let store = await createStreamingPublicationStore(options, c.deps);
    let queue = queueFor(c, store, transcode);
    await queue.start(false);
    try {
      const [job, next] = await Promise.all([queue.enqueue(first), queue.enqueue(second)]);
      const inventory = async () => jobSchema.parse(await load(join(directory, `stream-${job.id}.json`)));
      const owner = async () => ownerSchema.parse(await load(join(directory, 'owner.json')));
      const manifest = join(c.queue, 'jobs', job.id, 'output', 'manifest.json');
      await queue.runNext();
      const stopped = queue.get(job.id, first.owner, first.scope.chainId)!;
      assert.equal(stopped.state, 'failed');
      assert.deepEqual(stopped.failure?.capacity, shortfall);
      assert.equal(stopped.attempts, 0);
      assert.equal(encodes, 1);
      assert.equal(signed.length, 0);
      assert.equal(c.writes, 0);
      const prepared = await readFile(manifest);
      const saved = await inventory();
      assert.deepEqual(saved.pending, {});
      assert.deepEqual(saved.receipts, {});
      assert.equal(saved.attemptedStores, 0);
      assert.equal(saved.attemptedBytes, 0);
      assert.equal(saved.nextNonce, initialNonce);
      const released = await owner();
      assert.equal(released.nextNonce, initialNonce);
      assert.equal(released.activeJob, null);
      assert.equal(await store.canDiscard(`stream-${job.id}`, 'failed'), false);
      assert.equal(queue.get(job.id, first.owner, first.scope.chainId)?.removalReview, undefined);
      await assert.rejects(queue.discard(job.id, first.owner, first.scope.chainId, undefined), { code: 'STREAMING_REVIEW_CHANGED' });
      await queue.stop();
      await store.close();

      c.transport.store = signAndStore;
      store = await createStreamingPublicationStore(options, c.deps);
      queue = queueFor(c, store, transcode, () => stopped.updatedAt + 8 * 24 * 60 * 60_000);
      await queue.start(false);
      await queue.runNext(); // Runs expiry cleanup before selecting the second artist.
      const published = queue.get(next.id, second.owner, second.scope.chainId)!;
      assert.equal(published.state, 'ready');
      const { contentHash, keyVersion } = second.scope;
      const status = c.transport.status.bind(c.transport);
      const beforeCover = (await owner()).jobs;
      let pruned = false;
      c.transport.status = async s => {
        const name = (await owner()).jobs.find(id => !beforeCover.includes(id));
        if (name && !pruned) {
          pruned = true;
          // Recreate the first two disk writes for B's cover. A's retained
          // preparation is already old enough to trigger background pruning.
          await c.beforeFirstJobSave(name, () => queue.runNext());
        }
        return status(s);
      };
      const cover = await store.pinAsset!(c.cover.files, 'cover', { ...other, contentHash, keyVersion }, signal());
      c.transport.status = status;
      assert.equal(pruned, true);
      // The same missing inventory while idle is a storage error, not
      // an excuse to drop the draft or silently skip a corrupt journal.
      const coverJob = (await owner()).jobs.find(id => !beforeCover.includes(id))!;
      await assert.rejects(
        c.beforeFirstJobSave(coverJob, async () => {
          await store.canDiscard(`stream-${job.id}`);
        }),
        { code: 'ENOENT' }
      );
      await store.pinAsset!(filesFor(metadataFor(c, contentHash, published.result!.ref, `${cover}/cover/640.webp`)), 'metadata', other, signal());
      assert.equal(queue.get(job.id, first.owner, first.scope.chainId)?.state, 'failed');
      assert.deepEqual(await readFile(manifest), prepared);
      assert.deepEqual(await inventory(), saved);
      await assert.rejects(queue.retry(job.id, second.owner, second.scope.chainId), { code: 'STREAMING_JOB_NOT_FOUND' });
      assert.equal((await queue.retry(job.id, first.owner, first.scope.chainId)).id, job.id);
      await queue.runNext();
      const ready = queue.get(job.id, first.owner, first.scope.chainId)!;
      assert.equal(ready.state, 'ready');
      assert.equal(ready.attempts, 1);
      assert.ok(ready.result?.ref.endsWith(saved.root));
      assert.equal(encodes, 2);
      const completed = await inventory();
      for (const key of ['generation', 'root', 'blocks'] as const) assert.deepEqual(completed[key], saved[key]);
      assert.equal(completed.attemptedStores, saved.blocks.length);
      assert.equal(c.writes, c.stored.size);
      assert.deepEqual(
        signed,
        Array.from({ length: c.writes }, (_, index) => initialNonce + index)
      );
      const settled = await owner();
      assert.equal(settled.nextNonce, initialNonce + c.writes);
      assert.equal(settled.activeJob, null);
    } finally {
      await queue.stop();
      await store.close();
    }
  });
}

it('uses an exact extension window for audio, cover and metadata, retains it on restart and refuses a retrospective edit', async t => {
  const c = await assetFixture(t, true),
    master = Buffer.alloc(64, 77),
    scope = scopeFor(master, c);
  const profileBytes = await readFile(c.profileFile);
  const admission = createReleaseAdmission({
    directory: c.profile.directory,
    profileSha256: publicationBinding(c.profile).profileSha256,
    policy: c.profile.releasePolicy!,
    audio: c.profile.budget
  });
  const writeWindow = { concurrency: 16, maxInFlightBytes: 4 * 1024 * 1024 };
  await extendBulletinAdmission(
    {
      schema: 'dotify.bulletin.release-extension.v1',
      profileFile: c.profileFile,
      queue: c.queue,
      expectedProfileSha256: publicationBinding(c.profile).profileSha256,
      expectedAdmissionSha256: admissionDigest(await admission.validate()),
      owner: c.owner.address,
      scope,
      writeWindow
    },
    true
  );
  let store = await createStreamingPublicationStore(c.options, c.deps);
  const queue = queueFor(c, store);
  await queue.start(false);
  const job = await queue.enqueue({ owner: c.owner.address, scope, master });
  await queue.runNext();
  const ready = queue.get(job.id, c.owner.address, scope.chainId)!;
  assert.equal(ready.state, 'ready');
  const cover = await store.pinAsset!(c.cover.files, 'cover', { ...c.owner, contentHash: scope.contentHash, keyVersion: scope.keyVersion }, signal());
  await store.pinAsset!(filesFor(metadataFor(c, scope.contentHash, ready.result!.ref, `${cover}/cover/640.webp`)), 'metadata', c.owner, signal());
  const owner = (await load(join(c.profile.directory, 'owner.json'))) as { jobs: string[] };
  assert.equal(owner.jobs.length, 3);
  for (const id of owner.jobs) {
    const inventory = (await load(join(c.profile.directory, id + '.json'))) as { pipeline: unknown };
    assert.deepEqual(inventory.pipeline, { ...c.profile.pipeline, writeWindow });
  }
  assert.deepEqual(await readFile(c.profileFile), profileBytes);
  await queue.stop();
  await store.close();
  store = await createStreamingPublicationStore(c.options, c.deps);
  await store.close();
  const file = join(c.profile.directory, 'release-admission.json'),
    ledger = JSON.parse(await readFile(file, 'utf8'));
  ledger.extensions[0].writeWindow.concurrency = 8;
  await writeFile(file, JSON.stringify(ledger));
  await assert.rejects(createStreamingPublicationStore(c.options, c.deps), /pipeline changed/);
});
for (const multi of [true, 'registered'] as const) {
  it(`admits another ${multi === 'registered' ? 'registered-artist' : 'listed-artist'} release while actively writing, then serializes both through the same cursor`, async t => {
    const c = await assetFixture(t, multi),
      original = c.transport.store;
    let release = () => {},
      entered = () => {},
      first = true;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const started = new Promise<void>(resolve => {
      entered = resolve;
    });
    c.transport.store = async (...args) => {
      if (first) {
        first = false;
        entered();
        await gate;
      }
      return original(...args);
    };
    const store = await createStreamingPublicationStore(c.options, c.deps),
      queue = queueFor(c, store);
    await queue.start(false);
    try {
      const one = Buffer.alloc(64, 8),
        two = Buffer.alloc(64, 9);
      const secondOwner = multi === 'registered' ? `0x${'44'.repeat(20)}` : c.owner.address;
      const secondScope = multi === 'registered' ? { ...scopeFor(two, c), runtimeAddress: `0x${'55'.repeat(20)}` } : scopeFor(two, c);
      const job = await queue.enqueue({ owner: c.owner.address, scope: scopeFor(one, c), master: one });
      const publishing = queue.runNext();
      await started;
      let next;
      try {
        if (multi === 'registered') await store.previewPreparation!(secondScope, secondOwner);
        next = await queue.enqueue({ owner: secondOwner, scope: secondScope, master: two });
      } finally {
        release();
      }
      await publishing;
      assert(next);
      assert.equal(queue.get(job.id, c.owner.address, c.policy.scope.chainId)?.state, 'ready');
      await queue.runNext();
      assert.equal(queue.get(next.id, secondOwner, c.policy.scope.chainId)?.state, 'ready');
      assert(c.peak <= 2);
    } finally {
      release();
      await queue.stop();
      await store.close();
    }
  });
}
it('defers a worker poll across a cover write and still refuses an invalid idle snapshot', async t => {
  const fs = (await import('node:fs/promises')).default;
  const { syncBuiltinESMExports } = await import('node:module');
  const c = await assetFixture(t, 'registered');
  const store = await createStreamingPublicationStore(c.options, c.deps);
  const queue = queueFor(c, store);
  const ownerFile = join(c.profile.directory, 'owner.json');
  const master = Buffer.alloc(64, 63);
  const scope = scopeFor(master, c);
  const open = fs.open;
  const linkCounts: number[] = [];
  let replace: (() => Promise<unknown>) | undefined;
  const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const handle = await open(...args);
    if (replace && String(args[0]) === ownerFile) {
      const write = replace;
      replace = undefined;
      try {
        await write();
        linkCounts.push((await handle.stat()).nlink);
      } catch (error) {
        await handle.close();
        throw error;
      }
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await queue.start(false);
    const job = await queue.enqueue({ owner: c.owner.address, scope, master });
    const read = () => queue.get(job.id, c.owner.address, scope.chainId);
    replace = () => store.pinAsset!(c.cover.files, 'cover', { ...c.owner, contentHash: scope.contentHash, keyVersion: scope.keyVersion }, signal());
    await queue.runNext();
    assert.equal(replace, undefined);
    assert.deepEqual(linkCounts, [0]);
    assert.deepEqual(read(), job);
    replace = async () => {
      const copy = join(c.profile.directory, 'owner-replaced.json');
      await fs.copyFile(ownerFile, copy);
      await fs.rename(copy, ownerFile);
    };
    await assert.rejects(queue.runNext(), /Invalid Bulletin state file/);
    assert.deepEqual(linkCounts, [0, 0]);
    assert.deepEqual(read(), job);
    await queue.runNext();
    assert.equal(read()?.state, 'ready');
  } finally {
    opened.mock.restore();
    syncBuiltinESMExports();
    await queue.stop();
    await store.close();
  }
});

it('keeps audio queued when another artist loses a cover receipt during encoding', async t => {
  const c = await assetFixture(t, 'registered');
  const store = await createStreamingPublicationStore(c.options, c.deps);
  const master = Buffer.alloc(64, 64);
  const owner = `0x${'44'.repeat(20)}`;
  const scope = { ...scopeFor(master, c), runtimeAddress: `0x${'55'.repeat(20)}` };
  const cover = { ...c.owner, contentHash: c.policy.scope.contentHash, keyVersion: c.policy.scope.keyVersion };
  const pinCover = () => store.pinAsset!(c.cover.files, 'cover', cover, signal());
  const graph = await measurePublicAssetGraph(c.cover.files, 'cover', c.policy.scope, signal());
  const submit = c.transport.store;
  let encodes = 0;
  let coverWrites = 0;
  const transcode = async () => {
    encodes++;
    c.transport.store = async (...args) => {
      await submit(...args);
      throw new Error('Synthetic lost cover response');
    };
    try {
      await assert.rejects(pinCover(), /lost cover response/);
      coverWrites = c.writes;
    } finally {
      c.transport.store = submit;
    }
    return encoded;
  };
  let queue = queueFor(c, store, transcode);
  await queue.start(false);
  try {
    const job = await queue.enqueue({ owner, scope, master });
    const read = () => queue.get(job.id, owner, scope.chainId);
    await queue.runNext();
    assert.ok(coverWrites > 0);
    assert.deepEqual(await store.publicationTurn!(), { reconcile: releaseJob(c.policy.scope, 'cover', graph.root) });
    assert.equal(c.writes, coverWrites);
    const waiting = read()!;
    assert.deepEqual([waiting.state, waiting.attempts, waiting.reason], ['queued', 0, undefined]);
    await queue.stop();
    queue = queueFor(c, store, transcode);
    await queue.start(false);
    await queue.runNext();
    assert.deepEqual(read(), waiting);
    assert.equal(c.writes, coverWrites);
    assert.equal(await pinCover(), graph.root);
    assert.equal(c.writes, graph.blocks.length);
    await queue.runNext();
    assert.equal(read()?.state, 'ready');
    assert.equal(read()?.attempts, 1);
    assert.equal(encodes, 1);
  } finally {
    await queue.stop();
    await store.close();
  }
});

it('holds other artists without spending their attempts until the interrupted writer reconciles its own recording', async t => {
  const c = await assetFixture(t, 'registered');
  const first = Buffer.alloc(64, 61);
  const second = Buffer.alloc(64, 62);
  const nextOwner = `0x${'44'.repeat(20)}`;
  const nextScope = { ...scopeFor(second, c), runtimeAddress: `0x${'55'.repeat(20)}` };
  const chain = c.owner.chainId;
  const submit = c.transport.store;
  const submitted = new Set<string>();
  let duplicate = false;
  let lose = true;
  c.transport.store = async (block, intent, signal) => {
    if (submitted.has(block.cid)) duplicate = true;
    submitted.add(block.cid);
    const receipt = await submit(block, intent, signal);
    if (lose) {
      lose = false;
      throw new Error('Synthetic loss of the first receipt');
    }
    return receipt;
  };
  let encodedCount = 0;
  const transcode = async () => {
    encodedCount++;
    return encoded;
  };
  let store = await createStreamingPublicationStore(c.options, c.deps);
  let queue = queueFor(c, store, transcode);
  await queue.start(false);
  try {
    const a = await queue.enqueue({ owner: c.owner.address, scope: scopeFor(first, c), master: first });
    const b = await queue.enqueue({ owner: nextOwner, scope: nextScope, master: second });
    await queue.runNext();
    assert.equal(queue.get(a.id, c.owner.address, chain)?.state, 'failed');
    assert.equal(queue.get(a.id, c.owner.address, chain)?.attempts, 1);
    const before = await readFile(join(c.profile.directory, 'owner.json'));
    assert.equal(JSON.parse(before.toString()).activeJob, `stream-${a.id}`);
    const waiting = queue.get(b.id, nextOwner, chain);
    assert.equal(waiting?.attempts, 0);
    await queue.runNext();
    assert.deepEqual(queue.get(b.id, nextOwner, chain), waiting);
    assert.equal(encodedCount, 1);
    assert.deepEqual(await readFile(join(c.profile.directory, 'owner.json')), before);
    await queue.retry(a.id, c.owner.address, chain);
    await queue.stop();
    await store.close();
    store = await createStreamingPublicationStore(c.options, c.deps);
    queue = queueFor(c, store, transcode);
    await queue.start(false);
    await queue.runNext();
    assert.equal(queue.get(a.id, c.owner.address, chain)?.state, 'ready');
    assert.deepEqual(queue.get(b.id, nextOwner, chain), waiting);
    assert.equal(duplicate, false);
    await queue.runNext();
    assert.equal(queue.get(b.id, nextOwner, chain)?.state, 'ready');
    assert.equal(encodedCount, 2);
    assert.equal(duplicate, false);
  } finally {
    await queue.stop();
    await store.close();
  }
});

it('serves refill feedback before opening the signer when Bulletin authorization has expired at startup', async t => {
  const c = await assetFixture(t, true);
  const status = c.transport.status.bind(c.transport);
  let expired = true;
  let signerLoads = 0;
  c.transport.status = async (...args) => {
    const live = await status(...args);
    return expired ? { ...live, authorization: { ...live.authorization, expiresAt: live.head } } : live;
  };
  const store = await createStreamingPublicationStore(c.options, {
    ...c.deps,
    loadSigner: async profile => {
      signerLoads++;
      return c.deps.loadSigner(profile);
    }
  });
  const queue = queueFor(c, store);
  await queue.start(false);
  try {
    const master = Buffer.alloc(64, 61);
    const input = { owner: c.owner.address, scope: scopeFor(master, c), master };
    await assert.rejects(queue.enqueue(input), { code: 'STREAMING_PUBLICATION_CAPACITY' });
    assert.equal(signerLoads, 0);
    assert.equal(c.writes, 0);
    expired = false;
    const job = await queue.enqueue(input);
    await queue.runNext();
    assert.equal(signerLoads, 1);
    assert.equal(queue.get(job.id, input.owner, input.scope.chainId)?.state, 'ready');
  } finally {
    await queue.stop();
    await store.close();
  }
});

it('refuses an audio graph beyond its whole-part cap before any write session can store it', async t => {
  const c = await assetFixture(t, true, { maxBytes: 512 * 1024, maxTransactions: 1, minimumLifetimeBlocks: 100 });
  const store = await createStreamingPublicationStore(c.options, c.deps),
    queue = queueFor(c, store);
  await queue.start(false);
  const master = Buffer.alloc(64, 7),
    scope = scopeFor(master, c);
  const job = await queue.enqueue({ owner: c.owner.address, scope, master });
  await queue.runNext();
  assert.equal(queue.get(job.id, c.owner.address, scope.chainId)?.reason, 'PUBLICATION_NOT_ADMITTED');
  assert.equal(c.writes, 0);
  const owner = (await load(join(c.profile.directory, 'owner.json'))) as { jobs: string[] };
  assert.equal(owner.jobs.length, 0);
  await queue.stop();
  await store.close();
});
it('bounds dependency reads and cancels stalled retention preflight before any store', async t => {
  const c = await assetFixture(t, true);
  const abort = new AbortController();
  let requests = 0;
  c.transport.lookup = async (_cid, signal) => {
    requests++;
    queueMicrotask(() => abort.abort(new Error('Synthetic cancellation')));
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      if (signal.aborted) reject(signal.reason);
    });
  };
  await assert.rejects(
    verifyReleaseDependencies(c.transport, [{ budget: c.profile.budget, blocks: ['a', 'b', 'c'].map(cid => ({ cid, bytes: 1 })) }], abort.signal),
    /Synthetic cancellation/
  );
  assert.equal(requests, 2);
  assert.equal(c.writes, 0);
});
it('publishes two audio/cover/metadata releases through one cursor and recovers references across restart', async t => {
  const c = await assetFixture(t, true);
  let store = await createStreamingPublicationStore(c.options, c.deps);
  const queue = queueFor(c, store);
  await queue.start(false);
  await assert.rejects(
    store.pinAsset!(
      c.cover.files,
      'cover',
      { ...c.owner, address: `0x${'99'.repeat(20)}`, contentHash: c.policy.scope.contentHash, keyVersion: c.policy.scope.keyVersion },
      signal()
    ),
    PublicationAdmissionError
  );
  assert.equal(c.writes, 0);
  const references: Array<{ scope: ReturnType<typeof scopeFor>; cover: string; metadata: string; value: ReturnType<typeof metadataFor> }> = [];
  for (const index of [1, 2]) {
    const master = Buffer.alloc(64, index),
      scope = scopeFor(master, c);
    const cover =
      index === 1
        ? c.cover
        : await createResponsiveCover(
            await sharp({ create: { width: 32, height: 32, channels: 3, background: '#ff7788' } })
              .png()
              .toBuffer(),
            'png'
          );
    const [job, coverRoot] = await Promise.all([
      queue.enqueue({ owner: c.owner.address, scope, master }),
      store.pinAsset!(cover.files, 'cover', { ...c.owner, contentHash: scope.contentHash, keyVersion: scope.keyVersion }, signal())
    ]);
    assert.equal(`stream-${job.id}`, releaseJob(scope, 'audio'));
    await queue.runNext();
    const ready = queue.get(job.id, c.owner.address, scope.chainId)!;
    assert.equal(ready.state, 'ready');
    assert(ready.result);
    // Current Studio stores bare CIDs/paths; explicit ipfs/protected refs also
    // identify exactly the same objects. Reject other roots in either form.
    const value = metadataFor(
      c,
      scope.contentHash,
      index === 1 ? ready.result.ref.split('ipfs://')[1] : ready.result.ref,
      index === 1 ? `${coverRoot}/cover/640.webp` : `ipfs://${coverRoot}/cover/640.webp`
    );
    const metadata = await store.pinAsset!(filesFor(value), 'metadata', c.owner, signal());
    references.push({ scope, cover: coverRoot, metadata, value });
  }
  const count = c.writes;
  assert((await retainedPublicationReserve(c.profile)).transactions > c.profile.priorRenewalReserve.transactions);
  const owner = (await load(join(c.profile.directory, 'owner.json'))) as { jobs: string[]; activeJob: string | null; nextNonce: number };
  assert.equal(owner.jobs.length, 6);
  assert.equal(owner.activeJob, null);
  assert.equal(owner.nextNonce, 10 + count);
  assert(c.peak <= 2);
  await assert.rejects(store.assertCanPrepare!(scopeFor(Buffer.alloc(64, 3), c), undefined, c.owner.address), {
    code: 'STREAMING_PUBLICATION_CAPACITY',
    capacity: { kind: 'release-slots' }
  });
  const before = await readFile(join(c.profile.directory, 'release-admission.json'));
  const wrongAudio = { ...references[1].value, assets: { ...references[1].value.assets, audioCID: references[0].value.assets.audioCID } };
  await assert.rejects(store.pinAsset!(filesFor(wrongAudio), 'metadata', c.owner, signal()), /Metadata audio/);
  const wrongCover = { ...references[1].value, assets: { ...references[1].value.assets, coverCID: references[0].value.assets.coverCID } };
  await assert.rejects(store.pinAsset!(filesFor(wrongCover), 'metadata', c.owner, signal()), /Metadata cover/);
  const edited = { ...references[1].value, track: { ...references[1].value.track, title: 'Different immutable details' } };
  await assert.rejects(store.pinAsset!(filesFor(edited), 'metadata', c.owner, signal()), /different release details/);
  assert.deepEqual(await readFile(join(c.profile.directory, 'release-admission.json')), before);
  assert.equal(c.writes, count);
  const lookup = c.transport.lookup;
  c.transport.lookup = async (cid, s) => {
    const receipt = await lookup(cid, s);
    return receipt ? { ...receipt, expiresAt: 1001 } : null;
  };
  await assert.rejects(store.pinAsset!(filesFor(references[0].value), 'metadata', c.owner, signal()), /retention/);
  assert.equal(c.writes, count, 'Expired dependencies must not trigger metadata stores or renewals');
  c.transport.lookup = lookup;
  await queue.stop();
  await store.close();
  store = await createStreamingPublicationStore(c.options, c.deps);
  for (const r of references)
    assert.equal(await store.pinAsset!(filesFor({ ...r.value, createdAt: '2026-11-08T12:00:00.000Z' }), 'metadata', c.owner, signal()), r.metadata);
  assert.equal(c.writes, count, 'Response-loss retries must not broadcast another store');
  await store.close();
});
for (const compact of [false, true])
  it(`keeps an ambiguous ${compact ? 'compact' : 'standard'} store charged and reconciles the same ciphertext exactly once`, async t => {
    const c = await assetFixture(t, true);
    const master = Buffer.alloc(64, 4),
      scope = scopeFor(master, c);
    if (compact) {
      const admission = createReleaseAdmission({
        directory: c.profile.directory,
        profileSha256: publicationBinding(c.profile).profileSha256,
        policy: c.profile.releasePolicy!,
        audio: c.profile.budget
      });
      await extendBulletinAdmission(
        {
          schema: 'dotify.bulletin.release-extension.v2',
          profileFile: c.profileFile,
          queue: c.queue,
          expectedProfileSha256: publicationBinding(c.profile).profileSha256,
          expectedAdmissionSha256: admissionDigest(await admission.validate()),
          owner: c.owner.address,
          scope,
          audioLayout: 'rendition-pack-v1'
        },
        true
      );
    }
    const original = c.transport.store;
    const submitted = new Map<string, number>();
    let lose = true,
      encodes = 0;
    c.transport.store = async (block, intent, s) => {
      submitted.set(block.cid, (submitted.get(block.cid) ?? 0) + 1);
      const receipt = await original(block, intent, s);
      if (lose) {
        lose = false;
        throw new Error('Synthetic lost response after inclusion');
      }
      return receipt;
    };
    let store = await createStreamingPublicationStore(c.options, c.deps);
    let queue = queueFor(c, store, async () => {
      encodes++;
      return encoded;
    });
    await queue.start(false);
    const job = await queue.enqueue({ owner: c.owner.address, scope, master });
    await queue.runNext();
    assert.equal(queue.get(job.id, c.owner.address, scope.chainId)?.state, 'failed');
    const before = await readFile(join(c.profile.directory, 'release-admission.json'));
    const saved = (await load(join(c.profile.directory, `stream-${job.id}.json`))) as { root: string; generation: string; blocks: unknown; layout?: string };
    await assert.rejects(store.admitPreparation!(scopeFor(Buffer.alloc(64, 5), c), c.owner.address), PublicationAdmissionError);
    await assert.rejects(
      store.pinAsset!(
        c.cover.files,
        'cover',
        { ...c.owner, contentHash: scopeFor(Buffer.alloc(64, 5), c).contentHash, keyVersion: scope.keyVersion },
        signal()
      ),
      /reconciliation/
    );
    assert.deepEqual(await readFile(join(c.profile.directory, 'release-admission.json')), before);
    await queue.stop();
    await store.close();
    store = await createStreamingPublicationStore(c.options, c.deps);
    queue = queueFor(c, store, async () => {
      encodes++;
      return encoded;
    });
    await queue.start(false);
    await queue.retry(job.id, c.owner.address, scope.chainId);
    await queue.runNext();
    assert.equal(queue.get(job.id, c.owner.address, scope.chainId)?.state, 'ready');
    const retained = (await load(join(c.profile.directory, `stream-${job.id}.json`))) as typeof saved;
    for (const field of ['root', 'generation', 'blocks', 'layout'] as const) assert.deepEqual(retained[field], saved[field]);
    assert.equal(queue.get(job.id, c.owner.address, scope.chainId)?.result?.ref.includes(':bulletin-pack-v1://'), compact);
    assert.equal(encodes, 1);
    assert([...submitted.values()].every(count => count === 1));
    await queue.stop();
    await store.close();
  });
it('requires explicit asset selection, immutable policy and intact admission history before reading a signer', async t => {
  const c = await assetFixture(t, true);
  let reads = 0;
  const deps = {
    ...c.deps,
    loadSigner: async (...args: Parameters<typeof c.deps.loadSigner>) => {
      reads++;
      return c.deps.loadSigner(...args);
    }
  };
  await assert.rejects(createStreamingPublicationStore({ ...c.options, releaseAssets: false }, deps), /explicit Bulletin public assets/);
  assert.equal(reads, 0);
  const file = join(c.profile.directory, 'release-admission.json'),
    state = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...state, profileSha256: '0'.repeat(64) }), { mode: 0o600 });
  await assert.rejects(createStreamingPublicationStore(c.options, deps), /profile changed/);
  await assert.rejects(access(join(c.profile.directory, 'publisher.lock')), { code: 'ENOENT' });
  assert.equal(reads, 0);
  await writeFile(file, JSON.stringify(state), { mode: 0o600 });
  await writeFile(c.profileFile, JSON.stringify({ ...c.profile, releasePolicy: { ...c.profile.releasePolicy, maxReleases: 3 } }), { mode: 0o600 });
  await assert.rejects(createStreamingPublicationStore(c.options, deps), /profile changed/);
  assert.equal(reads, 0);
});

it('publishes an exactly admitted compact identity, preserves its reference/details on restart and refuses format drift', async t => {
  const c = await assetFixture(t, true, { maxBytes: 512 * 1024, maxTransactions: 40, minimumLifetimeBlocks: 100 });
  const master = Buffer.alloc(64, 79),
    scope = scopeFor(master, c);
  const admission = createReleaseAdmission({
    directory: c.profile.directory,
    profileSha256: publicationBinding(c.profile).profileSha256,
    policy: c.profile.releasePolicy!,
    audio: c.profile.budget
  });
  await extendBulletinAdmission(
    {
      schema: 'dotify.bulletin.release-extension.v2',
      profileFile: c.profileFile,
      queue: c.queue,
      expectedProfileSha256: publicationBinding(c.profile).profileSha256,
      expectedAdmissionSha256: admissionDigest(await admission.validate()),
      owner: c.owner.address,
      scope,
      audioLayout: 'rendition-pack-v1'
    },
    true
  );
  let store = await createStreamingPublicationStore(c.options, c.deps);
  let queue = queueFor(c, store, async () => ({
    ...encoded,
    renditions: encoded.renditions.map(r => ({ ...r, segments: [Buffer.alloc(48, 1), Buffer.alloc(48, 2), Buffer.alloc(48, 3)] }))
  }));
  await queue.start(false);
  const job = await queue.enqueue({ owner: c.owner.address, scope, master });
  await queue.runNext();
  const ready = queue.get(job.id, c.owner.address, scope.chainId)!;
  assert.equal(ready.state, 'ready');
  assert.match(ready.result!.ref, /^dotify:enc:v3:key-v2:bulletin-pack-v1:\/\/b/);
  const inventory = (await load(join(c.profile.directory, `stream-${job.id}.json`))) as { schema: string; layout: string; root: string };
  assert.equal(inventory.schema, 'dotify.bulletin.media-job.v3');
  assert.equal(inventory.layout, 'rendition-pack-v1');
  const cover = await store.pinAsset!(c.cover.files, 'cover', { ...c.owner, contentHash: scope.contentHash, keyVersion: scope.keyVersion }, signal());
  const writes = c.writes;
  await assert.rejects(
    store.pinAsset!(filesFor(metadataFor(c, scope.contentHash, inventory.root, `${cover}/cover/640.webp`)), 'metadata', c.owner, signal()),
    /Metadata audio differs/
  );
  assert.equal(c.writes, writes);
  await store.pinAsset!(filesFor(metadataFor(c, scope.contentHash, ready.result!.ref, `${cover}/cover/640.webp`)), 'metadata', c.owner, signal());
  const written = c.writes;
  await queue.stop();
  await store.close();
  store = await createStreamingPublicationStore(c.options, c.deps);
  queue = queueFor(c, store);
  await queue.start(false);
  assert.deepEqual(queue.get(job.id, c.owner.address, scope.chainId)?.result, ready.result);
  assert.equal(await store.audioReference!(scope, inventory.root), ready.result!.ref);
  await queue.runNext();
  assert.equal(c.writes, written, 'Ready restart must not republish');
  await queue.stop();
  await store.close();
  const file = join(c.profile.directory, 'release-admission.json');
  const ledger = JSON.parse(await readFile(file, 'utf8'));
  delete ledger.extensions[0].audioLayout;
  await writeFile(file, JSON.stringify(ledger), { mode: 0o600 });
  let loaded = false;
  await assert.rejects(
    createStreamingPublicationStore(c.options, {
      ...c.deps,
      loadSigner: async p => {
        loaded = true;
        return c.deps.loadSigner(p);
      }
    }),
    /claim layout differs/
  );
  assert.equal(loaded, false, 'Layout drift must refuse before loading a signer');
});

it('protects an enlarged release reservation if the publisher stops before creating the first inventory', async t => {
  const c = await assetFixture(t, 'registered');
  const master = Buffer.alloc(c.profile.budget.maxBytes + 1024, 73);
  const scope = scopeFor(master, c);
  let interrupted = false;
  const store = await createStreamingPublicationStore(c.options, {
    ...c.deps,
    openSession(profile, signer, reserve, details) {
      if (signer) {
        interrupted = true;
        throw new Error('Transport unavailable before first inventory');
      }
      return c.deps.openSession(profile, signer, reserve, details);
    }
  });
  const queue = queueFor(c, store);
  await queue.start(false);
  try {
    const job = await queue.enqueue({ owner: c.owner.address, scope, master });
    await queue.runNext();
    assert.equal(interrupted, true);
    const ledger = JSON.parse(await readFile(join(c.profile.directory, 'release-admission.json'), 'utf8'));
    assert.equal(ledger.releases[0].audio, `stream-${job.id}`);
    assert.ok(ledger.releases[0].audioReservation.root, 'reservation already binds the encrypted graph');
    await assert.rejects(access(join(c.profile.directory, `stream-${job.id}.json`)), { code: 'ENOENT' });
    assert.equal(c.writes, 0);
    assert.equal(await store.canDiscard(`stream-${job.id}`, 'failed'), false);
    assert.equal(queue.get(job.id, c.owner.address, scope.chainId)?.removalReview, undefined);
    await assert.rejects(queue.discard(job.id, c.owner.address, scope.chainId, undefined), { code: 'STREAMING_REVIEW_CHANGED' });
  } finally {
    await queue.stop();
    await store.close();
  }
});

it('recovers a legacy oversized registered draft using its unchanged prepared graph and a finalized larger reservation', async t => {
  const c = await assetFixture(t, 'registered');
  const second = { address: `0x${'44'.repeat(20)}`, runtimeAddress: `0x${'55'.repeat(20)}`, chainId: c.owner.chainId };
  const options = {
    ...c.options,
    assetAuthority: async ({ address, runtimeAddress, chainId }: typeof c.owner) =>
      chainId === c.owner.chainId && [c.owner, second].some(artist => artist.address === address && artist.runtimeAddress === runtimeAddress)
  };
  const firstMaster = Buffer.alloc(c.profile.budget.maxBytes + 1024, 51);
  const firstScope = scopeFor(firstMaster, c);
  const secondMaster = Buffer.alloc(64, 52);
  const secondScope = { ...scopeFor(secondMaster, c), runtimeAddress: second.runtimeAddress };
  const ledgerFile = join(c.profile.directory, 'release-admission.json');
  const originalStatus = c.transport.status.bind(c.transport);
  const baseBytes = c.profile.budget.maxBytes + c.profile.releasePolicy!.cover.maxBytes + c.profile.releasePolicy!.metadata.maxBytes;
  c.transport.status = async signal => {
    const status = await originalStatus(signal);
    return {
      ...status,
      authorization: {
        ...status.authorization,
        remainingTransactions: 202,
        remainingBytes: baseBytes * 2,
        remainingRenewBytes: baseBytes * 2 + c.profile.priorRenewalReserve.bytes
      }
    };
  };
  let encodedCount = 0;
  const transcode = async () => {
    encodedCount++;
    return encoded;
  };
  let store = await createStreamingPublicationStore(options, c.deps);
  // Reproduce the old deployed behavior: audio was prepared, but the writer
  // refused its graph before any inventory or transaction was created.
  let queue = queueFor(
    c,
    {
      ...store,
      pin: async () => {
        throw new PublicationAdmissionError();
      }
    },
    transcode
  );
  await queue.start(false);
  try {
    const first = await queue.enqueue({ owner: c.owner.address, scope: firstScope, master: firstMaster });
    await queue.runNext();
    assert.equal(queue.get(first.id, c.owner.address, firstScope.chainId)?.reason, 'PUBLICATION_NOT_ADMITTED');
    assert.equal(c.writes, 0);
    assert.equal(encodedCount, 1);
    const initialClaim = await readFile(ledgerFile, 'utf8');
    const manifestFile = join(c.queue, 'jobs', first.id, 'output', 'manifest.json');
    const prepared = await readFile(manifestFile);
    await queue.stop();
    await store.close();
    store = await createStreamingPublicationStore(options, c.deps);
    queue = queueFor(c, store, transcode);
    await queue.start(false);
    assert.equal(queue.get(first.id, c.owner.address, firstScope.chainId)?.retryableAdmission, true);
    const sessions = c.reserves.length;
    await store.previewPreparation!(firstScope, c.owner.address);
    assert.equal(c.reserves.length, sessions, 'A saved retry does not need another base allowance');
    await queue.retry(first.id, c.owner.address, firstScope.chainId);
    assert.equal(await readFile(ledgerFile, 'utf8'), initialClaim, 'restarting and retrying must preserve the first claim');
    const other = await queue.enqueue({ owner: second.address, scope: secondScope, master: secondMaster });
    const before = await readFile(ledgerFile, 'utf8');
    await queue.runNext();
    const short = queue.get(first.id, c.owner.address, firstScope.chainId)!;
    assert.equal(short.state, 'failed');
    assert.equal(short.attempts, 1, 'quota refill does not exhaust preparation attempts');
    assert.equal(short.failure?.capacity?.kind, 'bulletin-quota');
    assert.equal(await store.canDiscard(`stream-${first.id}`), true, 'No reservation or inventory binds the unaccepted resize');
    assert.equal(await readFile(ledgerFile, 'utf8'), before, 'failed resize must not change the durable claim');
    assert.equal(c.writes, 0);
    assert.deepEqual(await readFile(manifestFile), prepared);
    assert.equal(encodedCount, 1);
    // A recheck before the worker's next tick must still let the waiting
    // artist finish. The prepared recording keeps its claim and ciphertext.
    await queue.retry(first.id, c.owner.address, firstScope.chainId);
    await queue.runNext();
    assert.equal(queue.get(other.id, second.address, secondScope.chainId)?.state, 'ready');
    assert.equal(queue.get(first.id, c.owner.address, firstScope.chainId)?.state, 'queued');
    assert.deepEqual(await readFile(manifestFile), prepared);
    c.transport.status = originalStatus;
    await queue.runNext();
    assert.equal(queue.get(first.id, c.owner.address, firstScope.chainId)?.state, 'ready');
    assert.equal(encodedCount, 2, 'the first prepared audio was reused, the second encoded once');
    const ledger = JSON.parse(await readFile(ledgerFile, 'utf8'));
    assert.equal(ledger.schema, 'dotify.bulletin.release-admission.v4');
    assert.equal(ledger.profileSha256, publicationBinding(c.profile).profileSha256);
    assert.equal(ledger.releases.length, 2);
    assert.equal(ledger.releases[0].audio, `stream-${first.id}`);
    const reservation = ledger.releases[0].audioReservation;
    const inventory = JSON.parse(await readFile(join(c.profile.directory, `stream-${first.id}.json`), 'utf8'));
    assert.equal(reservation.root, inventory.root);
    assert.equal(reservation.transactions, inventory.blocks.length);
    assert.equal(
      reservation.bytes,
      inventory.blocks.reduce((sum: number, block: { bytes: number }) => sum + block.bytes, 0)
    );
    assert.ok(inventory.budget.maxBytes > c.profile.budget.maxBytes);
    assert.equal(ledger.releases[1].audioReservation, undefined);
    await queue.stop();
    await store.close();
    store = await createStreamingPublicationStore(options, c.deps);
    queue = queueFor(c, store, transcode);
    await queue.start(false);
    assert.equal(queue.get(first.id, c.owner.address, firstScope.chainId)?.state, 'ready');
  } finally {
    await queue.stop();
    await store.close();
  }
});

it('reserves an oversized public cover after v4 audio is ready, refuses quota shortfalls atomically and resumes the same complete release', async t => {
  const c = await assetFixture(t, 'registered');
  const storeOptions = c.options;
  let store = await createStreamingPublicationStore(storeOptions, c.deps);
  let queue = queueFor(c, store);
  const master = Buffer.alloc(c.profile.budget.maxBytes + 1024, 51);
  const scope = scopeFor(master, c);
  const ledgerFile = join(c.profile.directory, 'release-admission.json');
  const originalStatus = c.transport.status.bind(c.transport);
  await queue.start(false);
  try {
    const audio = await queue.enqueue({ owner: c.owner.address, scope, master });
    await queue.runNext();
    const ready = queue.get(audio.id, c.owner.address, scope.chainId)!;
    assert.equal(ready.state, 'ready');
    const audioFile = join(c.profile.directory, `stream-${audio.id}.json`);
    const audioBefore = await readFile(audioFile);
    const ledgerBefore = await readFile(ledgerFile);
    const before = JSON.parse(ledgerBefore.toString());
    assert.equal(before.schema, 'dotify.bulletin.release-admission.v4');
    const written = c.writes;
    // Deterministic generated artwork whose original alone exceeds the base
    // cover allowance. The responsive variants are produced by the real code.
    const pixels = Buffer.alloc(512 * 512 * 3);
    let state = 0x12345678;
    for (let i = 0; i < pixels.length; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      pixels[i] = state & 255;
    }
    const png = await sharp(pixels, { raw: { width: 512, height: 512, channels: 3 } })
      .png()
      .toBuffer();
    const cover = await createResponsiveCover(png, 'png');
    assert.ok(cover.files.reduce((sum, file) => sum + file.bytes.length, 0) > c.profile.releasePolicy!.cover.maxBytes);
    const artist = { ...c.owner, contentHash: scope.contentHash, keyVersion: scope.keyVersion };
    const audioInventory = JSON.parse(audioBefore.toString());
    const audioRenewal = audioInventory.blocks.reduce((sum: number, block: { bytes: number }) => sum + block.bytes, 0);
    c.transport.status = async signal => {
      const status = await originalStatus(signal);
      return {
        ...status,
        authorization: {
          ...status.authorization,
          remainingRenewBytes:
            c.profile.priorRenewalReserve.bytes + audioRenewal + c.profile.releasePolicy!.cover.maxBytes + c.profile.releasePolicy!.metadata.maxBytes
        }
      };
    };
    const otherScope = { ...scope, runtimeAddress: `0x${'55'.repeat(20)}` };
    await assert.rejects(store.previewPreparation!(otherScope, `0x${'44'.repeat(20)}`), {
      code: 'STREAMING_PUBLICATION_CAPACITY',
      capacity: {
        kind: 'bulletin-quota',
        account: c.profile.account,
        genesis: c.profile.genesis,
        transactions: 0,
        storageBytes: '0',
        renewalBytes: String(3 * c.profile.budget.maxBytes)
      }
    });
    await assert.rejects(store.pinAsset!(cover.files, 'cover', artist, signal()), { code: 'STREAMING_PUBLICATION_CAPACITY' });
    assert.deepEqual(await readFile(ledgerFile), ledgerBefore, 'shortfall must not bind or enlarge the cover');
    assert.deepEqual(await readFile(audioFile), audioBefore);
    assert.equal(c.writes, written);
    c.transport.status = originalStatus;
    const coverRoot = await store.pinAsset!(cover.files, 'cover', artist, signal());
    const after = JSON.parse(await readFile(ledgerFile, 'utf8'));
    assert.equal(after.schema, 'dotify.bulletin.release-admission.v5');
    assert.equal(after.profileSha256, before.profileSha256);
    assert.equal(after.releases.length, 1);
    assert.deepEqual(after.releases[0].audioReservation, before.releases[0].audioReservation);
    assert.equal(after.releases[0].audio, before.releases[0].audio);
    assert.equal(after.releases[0].coverReservation.root, coverRoot);
    const coverInventory = JSON.parse(await readFile(join(c.profile.directory, `${after.releases[0].cover}.json`), 'utf8'));
    assert.equal(coverInventory.ready, true);
    assert.equal(coverInventory.blocks.length, after.releases[0].coverReservation.transactions);
    assert.equal(
      coverInventory.blocks.reduce((sum: number, block: { bytes: number }) => sum + block.bytes, 0),
      after.releases[0].coverReservation.bytes
    );
    assert.ok(coverInventory.budget.maxBytes > c.profile.releasePolicy!.cover.maxBytes);
    const afterCover = c.writes;
    assert.equal(await store.pinAsset!(cover.files, 'cover', artist, signal()), coverRoot);
    assert.equal(c.writes, afterCover, 'same cover must reuse confirmed writes');
    await assert.rejects(store.pinAsset!(c.cover.files, 'cover', artist, signal()), CoverReservationConflictError);
    assert.deepEqual(JSON.parse(await readFile(ledgerFile, 'utf8')), after);
    assert.equal(c.writes, afterCover);
    const metadata = filesFor(metadataFor(c, scope.contentHash, ready.result!.ref, `${coverRoot}/cover/640.webp`));
    await store.pinAsset!(metadata, 'metadata', c.owner, signal());
    assert.deepEqual(await readFile(audioFile), audioBefore, 'cover and metadata must preserve the finalized audio inventory');
    await queue.stop();
    await store.close();
    store = await createStreamingPublicationStore(storeOptions, c.deps);
    queue = queueFor(c, store);
    await queue.start(false);
    assert.equal(queue.get(audio.id, c.owner.address, scope.chainId)?.state, 'ready');
    assert.equal(JSON.parse(await readFile(ledgerFile, 'utf8')).schema, 'dotify.bulletin.release-admission.v5');
  } finally {
    c.transport.status = originalStatus;
    await queue.stop();
    await store.close();
  }
});
