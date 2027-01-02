import '../../src/services/portability/isolated.fixture.ts';
// One synthetic recording across publication, independent storage and signed
// access. The destination never receives the publisher's wallet or master.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { getPublicKey, secretFromSeed, sign } from '@scure/sr25519';
import { artistHost, cap, recordingInput } from './recordingFixture.mjs';
import { artistPreparation } from '../../src/services/artistPublication/draftPreparation.ts';
import { archiveStagedRecording } from '../../src/services/artistPublication/localBackup.ts';
import { readPublicAsset } from '../../src/services/bulletinPublicAssets.ts';
import { deriveReleaseKeyMaterial } from '../../src/services/contentKeyMaterial.ts';
import { authorities, guarded } from '../../src/services/portability/authority.fixture.ts';
import { approvalMessage, digest, identityFor, requestApproval } from '../../src/services/portability/authority.ts';
import { operatorId } from '../../src/services/portability/envelope.ts';
import { exportArtistPackage } from '../../src/services/portability/handoff.ts';
import { spki } from '../../src/services/portability/media.fixture.ts';
import { initializeStreamingNonceLedger } from '../../src/services/streamingNonces.ts';
import { transcodeStreamingAudio } from '../../src/services/streamingTranscoder.ts';

// Each approval belongs to a single operation. Import also pins the exact
// encrypted selection after the operator has prepared it.
function approve(identity, plan, packageHash = null) {
  const challenge = requestApproval(packageHash);
  const bytes = Buffer.from(approvalMessage(plan, challenge));
  return {
    challenge,
    signature: {
      signatureScheme: 'product-sr25519-v1',
      productPublicKey: '0x' + Buffer.from(getPublicKey(identity)).toString('hex'),
      signature: '0x' + Buffer.from(sign(identity, bytes)).toString('hex')
    }
  };
}

async function publish(t, root, archive, identity, deriveKey) {
  const host = artistHost(root, '71', identity);
  const { who: artist, state, port } = host;
  await host.init();
  const nonceDirectory = join(root, 'nonces');
  await initializeStreamingNonceLedger(nonceDirectory);
  const source = await recordingInput(artist, 48, 9);
  const scope = source.scope;
  const transcode = t.mock.fn((master, signal) => transcodeStreamingAudio({ master, signal, ffmpegPath: process.env.DOTIFY_TEST_FFMPEG }));
  const custody = { nonceDirectory, deriveKey };
  const clock = () => state.clock;
  const draft = artistPreparation(root, artist, cap, { ...port, ...custody, transcode }, clock);
  const { ticket } = await draft.stage(source);
  source.master.fill(0);
  const offer = await draft.select(ticket, 6);
  await offer.decide('hold');
  const held = await host.writer().reopenPreparation(custody);
  assert.ok(held.total > 0 && held.total <= 2 * cap.maxBlocks);
  for (let i = 0; i < held.total; i++) assert.equal((await held.next()).status, 'confirmed');
  assert.equal((await held.next()).status, 'covered');
  const portfolio = await host.writer().portfolio();
  assert.equal(portfolio.uncovered, 0);
  assert.equal(portfolio.tracks.length, 1);
  assert.equal(portfolio.tracks[0].content, scope.contentHash);
  const sources = portfolio.plan.sources;
  assert.deepEqual(
    sources.map(s => s.kind),
    ['audio', 'cover', 'metadata']
  );
  // Read the reference from the committed publication before losing the
  // gateway. Never accept a replacement reference from the export.
  const { bytes } = await readPublicAsset(port.read, sources[2].root, 'release.json', port.session);
  const { track, assets } = JSON.parse(bytes.toString());
  assert.equal(track.contentHash, scope.contentHash);
  assert.equal(track.accessMode, 'classic');
  assert.equal(assets.keyVersion, scope.keyVersion);
  assert.equal(assets.audioCID, 'dotify:enc:v3:key-v3:ipfs://' + sources[0].root);
  state.blocks.clear();
  state.receipts.clear();
  const backup = await archiveStagedRecording(
    {
      root,
      artist,
      bounds: cap,
      ticket,
      custody,
      destination: archive,
      port: { registered: port.registered, session: port.session }
    },
    clock
  );
  assert.equal(backup.approved.content, scope.contentHash);
  assert.deepEqual(backup.approved.sources, sources);
  assert.equal(backup.keyVersion, scope.keyVersion);
  assert.equal(state.signed, held.total);
  assert.equal(transcode.mock.callCount(), 1);
  const work = { contentHash: scope.contentHash, audioRef: assets.audioCID, keyVersion: scope.keyVersion, archiveManifestSha256: backup.manifests.audio };
  return { artist, work, scope, approved: backup.approved, descriptorSha256: backup.descriptorSha256 };
}

function secondOperator(t) {
  const child = fork(new URL('./recordingOperatorChild.mjs', import.meta.url), [], {
    execArgv: ['--import', import.meta.resolve('tsx')],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: { NODE_ENV: 'test', PATH: process.env.PATH, DOTIFY_TEST_FFMPEG: process.env.DOTIFY_TEST_FFMPEG },
    timeout: 100_000
  });
  t.after(() => {
    if (child.exitCode === null && !child.killed) child.kill();
  });
  const exit = once(child, 'exit');
  const message = () =>
    Promise.race([
      once(child, 'message').then(([data]) => data),
      exit.then(() => {
        throw new Error('Second operator exited without confirming the request');
      })
    ]);
  return { message, send: packet => child.send(packet), exit };
}

test('a different operator plays the same covered recording only through a permitted wallet request', { timeout: 180_000 }, async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'dotify-cold-listener-')));
  const root = join(base, 'publisher'),
    archive = join(base, 'archive');
  const outgoing = join(base, 'outgoing'),
    journal = join(base, 'incoming');
  const identity = secretFromSeed(randomBytes(32));
  const version = randomBytes(32);
  t.after(async () => {
    identity.fill(0);
    version.fill(0);
    await rm(base, { recursive: true, force: true });
  });
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  for (const path of [root, outgoing, journal]) await mkdir(path, { mode: 0o700 });
  let online = true;
  const deriveKey = scope => (online ? deriveReleaseKeyMaterial(version, scope) : null);
  const { artist, work, scope, approved, descriptorSha256 } = await publish(t, root, archive, identity, deriveKey);
  const peer = secondOperator(t);
  const { recipient, listener } = await peer.message();
  const recipientPublic = createPublicKey(recipient);
  const signer = generateKeyPairSync('ed25519');
  const plan = {
    schema: 'dotify.artist-handoff.v1',
    artistAddress: artist.owner,
    runtimeAddress: artist.runtime,
    chainId: artist.chainId,
    directoryAddress: artist.directoryAddress,
    issuer: operatorId(signer.publicKey),
    recipient: operatorId(recipientPublic),
    works: [work]
  };
  const sender = authorities(plan, { runtimeAddress: artist.runtime, directoryAddress: artist.directoryAddress });
  sender.state.allowed.add(listener);
  const access = await sender.authority.access.checkTrackAccess({
    requester: listener,
    purpose: 'individual',
    contentHash: scope.contentHash,
    release: identityFor(plan, work)
  });
  assert.equal(access.allowed, true);
  let derived = 0;
  const input = {
    plan,
    journal: outgoing,
    authority: sender.authority,
    signal: guarded(),
    signingKey: signer.privateKey,
    recipientPublic,
    archive: pin => {
      assert.equal(pin, work.archiveManifestSha256);
      return join(archive, 'audio');
    },
    derive: request => {
      assert.deepEqual(request, scope);
      derived++;
      return deriveKey(request);
    }
  };
  const stranger = secretFromSeed(randomBytes(32));
  try {
    await assert.rejects(exportArtistPackage({ ...input, approval: approve(stranger, plan) }), /Artist export refused/);
  } finally {
    stranger.fill(0);
  }
  const changed = { ...plan, works: [{ ...work, archiveManifestSha256: '0'.repeat(64) }] };
  await assert.rejects(exportArtistPackage({ ...input, plan: changed, approval: approve(identity, plan) }), /Artist export refused/);
  assert.equal(derived, 0);
  const wire = await exportArtistPackage({ ...input, approval: approve(identity, plan) });
  assert.equal(derived, 1);
  assert.ok(!wire.includes(version) && !wire.includes(version.toString('hex')));
  const approval = approve(identity, plan, digest(wire));

  // Model the loss of the working publisher only after saving an independent
  // encrypted archive and both approvals. Keep the two journals separate.
  online = false;
  version.fill(0);
  identity.fill(0);
  await rm(root, { recursive: true });
  await assert.rejects(stat(root), { code: 'ENOENT' });
  assert.equal(deriveKey(scope), null);
  // Audio alone is not a recoverable publication. Withhold the metadata
  // graph until the recipient has checked the independently pinned set.
  const withheld = join(base, 'withheld');
  await rename(join(archive, 'metadata'), withheld);
  const incomplete = peer.message();
  peer.send({
    plan,
    archive,
    journal,
    issuer: spki(signer.publicKey),
    wire: wire.toString('base64'),
    approval,
    artist,
    bounds: cap,
    approved,
    descriptorSha256,
    keyVersion: scope.keyVersion
  });
  assert.deepEqual(await incomplete, { deferred: 'archive' });
  assert.deepEqual(await readdir(journal), []);
  await rename(withheld, join(archive, 'metadata'));
  const result = peer.message();
  peer.send({ retry: true });
  assert.deepEqual(await result, { decoded: 1, verified: true });
  assert.equal((await readdir(journal)).length, 1);
  assert.deepEqual(await peer.exit, [0, null]);
  assert.equal(network.mock.callCount(), 0);
});
