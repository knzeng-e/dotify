import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { artistHost, cap, testNoise } from './recordingFixture.mjs';
import { estimateRecording } from '../../src/services/artistPublication/estimate.ts';
import { configuration } from '../../src/services/artistPublication/ledger.ts';
import { txDigest } from '../../src/services/artistPublication/protocol.ts';
import { prepareStudioRecording } from '../../src/services/artistPublication/recording.ts';
import { extendBulletinAdmission } from '../../src/services/bulletinAdmissionExtension.ts';
import { load, save } from '../../src/services/bulletinMediaState.ts';
import { tree } from '../../src/services/bulletinPreparedRecovery.fixture.ts';
import { assetFixture } from '../../src/services/bulletinPublicAssets.fixture.ts';
import { initializeBulletinPublisher, publicationBinding } from '../../src/services/bulletinPublisherProfile.ts';
import { admissionDigest, releaseAudioLayout } from '../../src/services/bulletinReleaseAdmission.ts';
import { PublicationAdmissionError } from '../../src/services/publicationAdmission.ts';
import { packStreamingBundle } from '../../src/services/streamingBundle.ts';
import { StreamingJobs } from '../../src/services/streamingJobs.ts';
import { createStreamingPublicationStore } from '../../src/services/streamingPublicationStore.ts';
import { transcodeStreamingAudio } from '../../src/services/streamingTranscoder.ts';
import { createStreamingWorkerClient } from '../../src/services/streamingWorkerClient.ts';

// Registered artists retain the standard layout. Only a separate, listed
// artist profile can admit an exact packed release before the queue opens.
async function listedQueue(c, owner, scope) {
  const queue = join(c.root, 'listed-queue');
  const profileFile = join(c.root, 'listed.json');
  const policy = c.profile.releasePolicy;
  const profile = {
    ...c.profile,
    directory: join(c.root, 'listed-inventories'),
    releasePolicy: { ...policy, artists: [{ ...policy.artists[0], owner }] }
  };
  await save(c.root, 'listed.json', profile);
  await initializeBulletinPublisher(queue, profile);
  await extendBulletinAdmission(
    {
      schema: 'dotify.bulletin.release-extension.v2',
      queue,
      profileFile,
      expectedProfileSha256: publicationBinding(profile).profileSha256,
      expectedAdmissionSha256: admissionDigest(await load(join(profile.directory, 'release-admission.json'))),
      owner,
      scope,
      audioLayout: 'rendition-pack-v1'
    },
    true
  );
  return { queue, profileFile, profile };
}

for (const packed of [false, true]) {
  const mode = packed ? 'listed packed release with artwork' : 'registered artist without an uploaded cover';
  test('quote the encrypted queue output before storage and after restart, ' + mode, async t => {
    const c = await assetFixture(t, packed ? true : 'registered', { maxBytes: 2 * 1024 * 1024, maxTransactions: 64, minimumLifetimeBlocks: 100 });
    const artist = artistHost(c.root, '22');
    await artist.init();
    const { state, port, who } = artist;
    const { registered, observe, finalizedHead } = port;
    const { owner, chainId } = who;
    const other = artistHost(c.root, '22').who;
    const ledger = configuration(c.root, who, cap).directory;
    const original = await tree(ledger);
    const master = testNoise(53);
    const key = randomBytes(32);
    t.after(() => {
      master.fill(0);
      key.fill(0);
    });
    const scope = { ...c.policy.scope, contentHash: txDigest(master) };
    const { queue, profileFile, profile } = packed ? await listedQueue(c, owner, scope) : c;
    const authority = async (address, runtime, chain) =>
      address === state.registered.owner && runtime === state.registered.runtime && chain === state.registered.chainId;
    let encodes = 0;
    const transcode = createStreamingWorkerClient('http://encoder.internal', 'x'.repeat(32), async (_, { body, signal }) => {
      encodes++;
      try {
        const encoded = await transcodeStreamingAudio({
          master: Buffer.from(body.buffer, body.byteOffset, body.byteLength),
          ffmpegPath: process.env.DOTIFY_TEST_FFMPEG,
          signal
        });
        return new Response(packStreamingBundle(encoded));
      } finally {
        body.fill(0);
      }
    });

    async function prepare(previous) {
      const store = await createStreamingPublicationStore(
        { ...c.options, queue, profileFile, assetAuthority: a => authority(a.address, a.runtimeAddress, a.chainId) },
        c.deps
      );
      let captured;
      const jobs = new StreamingJobs({
        ...store,
        directory: queue,
        deriveKey: () => Buffer.from(key),
        authority,
        transcode,
        pin: async (audio, name) => {
          captured = { audio, name };
          throw new PublicationAdmissionError();
        }
      });
      try {
        await jobs.start(false);
        if (previous) {
          await assert.rejects(jobs.retry(previous, other.owner, chainId), { code: 'STREAMING_JOB_NOT_FOUND' });
          await jobs.retry(previous, owner, chainId);
          state.registered = other;
          await jobs.runNext();
          assert.equal(jobs.get(previous, owner, chainId).failure.stage, 'authority');
          assert.equal(captured, undefined);
          state.registered = who;
        } else await assert.rejects(jobs.enqueue({ owner: other.owner, scope, master }), { code: 'STREAMING_PUBLICATION_NOT_ADMITTED' });
        const { id } = previous ? await jobs.retry(previous, owner, chainId) : await jobs.enqueue({ owner, scope, master });
        await jobs.runNext();
        // runNext handles storage errors internally. Assert the exact stop and
        // authenticate the captured files here so a failed preflight fails the test.
        const job = jobs.get(id, owner, chainId);
        assert.equal(job.state, 'failed');
        assert.equal(job.reason, 'PUBLICATION_NOT_ADMITTED');
        assert.equal(job.attempts, previous ? 3 : 1);
        assert.equal(job.retryableAdmission, !packed && !previous ? true : undefined);
        if (previous) await assert.rejects(jobs.retry(id, owner, chainId), { code: 'STREAMING_RETRY_LIMIT' });
        assert.equal(job.result, undefined);
        assert.equal(jobs.get(id, other.owner, chainId), null);
        assert.equal(captured.name, 'stream-' + id);
        const admission = await load(join(profile.directory, 'release-admission.json'));
        const layout = releaseAudioLayout(admission, scope);
        assert.equal(layout, packed ? 'rendition-pack-v1' : 'unixfs-files-v1');
        assert.deepEqual(admission.releases, [{ scope, audio: captured.name, ...(packed ? { audioLayout: layout } : { owner }) }]);
        const draft = await prepareStudioRecording(
          scope,
          { audio: captured.audio, cover: packed ? c.cover.files : [] },
          key,
          port.session,
          assets => {
            assert.ok(Object.isFrozen(assets));
            // The public-asset fixture exercises bytes only. Use Studio terms
            // that the artist runtime can register before quoting this draft.
            return {
              ...c.metadata,
              assets,
              track: {
                ...c.metadata.track,
                contentHash: scope.contentHash,
                durationSeconds: 9,
                description: 'Generated audio from the queue',
                zone: 'Studio',
                requiredPersonhood: 'None'
              },
              royalties: [{ recipient: who.owner, bps: 10000 }],
              settlement: { target: 'evm', royaltyBps: 10000, pricePlanck: '1000000000000000000' }
            };
          },
          layout
        );
        return { id, draft };
      } finally {
        await jobs.stop();
        await store.close();
      }
    }

    const estimate = (draft, overrides) =>
      estimateRecording(c.root, who, cap, draft, { session: port.session, registered, observe, finalizedHead, ...overrides }, () => state.clock);
    const grant = structuredClone(state.grant);
    state.grant.remainingStoreBytes = '0';
    const first = await prepare();
    const nonces = await tree(join(queue, 'nonces'));
    const publisher = await tree(profile.directory);
    const blocked = await estimate(first.draft);
    assert.equal(blocked.uploadedCover, packed);
    const blocks = new Map(first.draft.sources().flatMap(source => source.blocks.map(b => [b.cid, b.bytes])));
    const bytes = String([...blocks.values()].reduce((sum, size) => sum + size, 0));
    for (const term of [blocked.six, blocked.year]) {
      assert.deepEqual(term.reasons, ['store-bytes']);
      assert.equal(term.shortfall.storeBytes, bytes);
      assert.equal(term.opening.stores, blocks.size);
      assert.equal(term.opening.prepayments, blocks.size);
    }
    assert.deepEqual(state.grant, { ...grant, remainingStoreBytes: '0' });

    state.grant = { ...grant };
    state.head++;
    const session = new AbortController();
    for (const change of [() => (state.registered = other), () => state.head++, () => session.abort()]) {
      await assert.rejects(
        estimate(first.draft, {
          session: session.signal,
          observe: async plan => {
            const reading = await port.observe(plan);
            change();
            return reading;
          }
        }),
        /Recording estimate unavailable/
      );
      state.registered = who;
    }
    const retry = await prepare(first.id);
    assert.equal(retry.id, first.id);
    assert.equal(retry.draft.id, first.draft.id);
    assert.equal(encodes, 1);
    assert.deepEqual(await tree(join(queue, 'nonces')), nonces);
    const priced = await estimate(retry.draft);
    assert.equal(priced.head, state.head);
    assert.deepEqual(priced.six.opening, blocked.six.opening);
    assert.deepEqual(priced.six.reasons, []);
    assert.deepEqual(priced.year.reasons, []);
    assert.deepEqual(await tree(profile.directory), publisher);
    assert.deepEqual(await tree(ledger), original);
    assert.deepEqual(state.grant, grant);
    assert.deepEqual([state.signed, state.actions.length, c.writes], [0, 0, 0]);
  });
}
