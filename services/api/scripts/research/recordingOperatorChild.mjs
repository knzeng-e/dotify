import '../../src/services/portability/isolated.fixture.ts';
// A disposable second operator. No publisher, artist wallet or version
// secret is needed here. Keep the transfer and every local error off stdout.
import assert from 'node:assert/strict';
import { createPublicKey, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { join, sep } from 'node:path';
import Fastify from 'fastify';
import { CID } from 'multiformats/cid';
import { recordingBinding } from '../../src/services/artistPublication/ledger.ts';
import { recordingIdentity } from '../../src/services/artistPublication/recording.ts';
import { recoverArchivedRecording } from '../../src/services/artistPublication/recordingArchive.ts';
import { canonicalCheckpointDirectory } from '../../src/services/bulletinCheckpointFiles.ts';
import { withVerifiedBulletinTrackBackup } from '../../src/services/bulletinTrackBackup.ts';
import { identityFor, planSchema, scopeFor } from '../../src/services/portability/authority.ts';
import { authorities } from '../../src/services/portability/authority.fixture.ts';
import { receiveArtistPackage } from '../../src/services/portability/handoff.ts';
import { decode, receiverKeys, spki, wallet } from '../../src/services/portability/media.fixture.ts';
import { createSessionTokenService } from '../../src/services/sessionTokens.ts';
import { buildSignedRequestMessage, createWalletNonceChallenge } from '../../src/services/signatures.ts';
import { parseStreamingReference } from '../../src/services/streamingReference.ts';

const unavailable = new Error('Incomplete archive');
async function checkRecording(message, signal) {
  const { artist, bounds, approved, keyVersion, archive, journal, descriptorSha256 } = message;
  const { who, binding } = recordingBinding(artist, bounds);
  const plan = planSchema.parse(message.plan);
  assert.equal(plan.works.length, 1);
  const work = plan.works[0];
  assert.equal(plan.artistAddress, who.owner);
  assert.equal(plan.directoryAddress, who.directoryAddress);
  const scope = { chainId: who.chainId, runtimeAddress: who.runtime, contentHash: approved.content, keyVersion };
  assert.deepEqual(scopeFor(plan, work), scope);
  assert.deepEqual(Object.keys(approved).sort(), ['binding', 'content', 'id', 'sources']);
  assert.equal(approved.binding, binding);
  assert.equal(approved.id, recordingIdentity(scope, approved.sources));
  const ref = parseStreamingReference(work.audioRef, value => CID.parse(value));
  assert.ok(ref && ref.root === approved.sources.find(s => s.kind === 'audio')?.root);

  // Verify placement and all three roles (or the explicit no-cover case)
  // against the independent ledger before importing a recording key.
  await canonicalCheckpointDirectory(archive);
  const descriptorFile = join(archive, 'recovery.json');
  assert.ok(!journal.startsWith(archive + sep));
  await withVerifiedBulletinTrackBackup(
    descriptorFile,
    signal,
    async backup => {
      assert.equal(backup.account, who.account);
      assert.equal(backup.runtimeAddress, who.runtime);
      assert.equal(backup.hash, approved.content);
      assert.deepEqual(backup.sources, approved.sources);
    },
    { outside: [journal], descriptorSha256 }
  ).catch(() => {
    signal.throwIfAborted();
    throw unavailable;
  });
  return { plan, work, descriptorFile, scope };
}

async function signedRequest(person, plan, work) {
  const requester = person.address.toLowerCase();
  const nonce = await createWalletNonceChallenge({ address: requester, chainId: plan.chainId });
  const release = identityFor(plan, work);
  const purpose = 'individual';
  const message = buildSignedRequestMessage({ action: 'REQUEST_CONTENT_KEY', purpose, contentHash: work.contentHash, requester, release, ...nonce });
  return { ...nonce, ...release, purpose, requester, signature: await person.signMessage({ message }) };
}

async function rehearse(message, listener, openingKey, signal) {
  const { artist, bounds, approved, keyVersion, archive, journal, descriptorSha256, issuer, wire, approval, ...rest } = message;
  assert.deepEqual(Object.keys(rest), ['plan']);
  const { plan, work, descriptorFile, scope } = await checkRecording(message, signal);
  const { authority, state } = authorities(plan, { runtimeAddress: artist.runtime, directoryAddress: artist.directoryAddress });
  state.allowed.add(listener.address.toLowerCase());
  const issuerPublic = createPublicKey(issuer);
  assert.ok(spki(issuerPublic) === issuer);
  const secret = randomBytes(32).toString('hex');
  const sessions = createSessionTokenService({ masterSecret: () => secret });
  const input = {
    plan,
    authority,
    signal,
    journal,
    openingKey,
    issuerPublic,
    wire: Buffer.from(wire, 'base64'),
    approval,
    archive: digest => {
      assert.equal(digest, work.archiveManifestSha256);
      return join(archive, 'audio');
    },
    verifySessionToken: sessions.verify
  };
  const app = Fastify({ logger: false });
  let reader;
  try {
    reader = await receiveArtistPackage(input);
    await assert.rejects(receiveArtistPackage(input), /recovery refused/);
    await app.register(reader.routes, { prefix: '/api/tracks' });
    const ask = async (payload, path = 'key-request') => {
      const response = await app.inject({ method: 'POST', url: '/api/tracks/' + work.contentHash + '/' + path, payload });
      assert.equal(response.headers['cache-control'], 'no-store');
      return response;
    };
    const denied = (response, status, reason) => {
      assert.equal(response.statusCode, status);
      assert.ok(!response.body.includes('contentKey'));
      const body = response.json();
      if (status === 200) assert.equal(body.access, 'denied');
      if (reason) assert.equal(body.reason ?? body.code, reason);
    };

    const claim = await signedRequest(listener, plan, work);
    const response = await ask(claim);
    assert.equal(response.statusCode, 200);
    const { contentKey, access, runtime, playbackMode } = response.json();
    assert.equal(access, 'allowed');
    assert.equal(runtime, artist.runtime);
    assert.equal(playbackMode, 'full');
    assert.ok(/^0x[0-9a-f]{64}$/.test(contentKey));
    const releaseKey = Buffer.from(contentKey.slice(2), 'hex');
    try {
      const restored = await recoverArchivedRecording({ descriptorFile, descriptorSha256, artist, bounds, approved, keyVersion, releaseKey, signal });
      assert.equal(restored.id, approved.id);
      assert.deepEqual(restored.scope, scope);
      assert.deepEqual(restored.sources(), approved.sources);
      assert.equal(restored.refs.audio, work.audioRef);
      await decode(join(archive, 'audio'), plan, work, releaseKey, signal, 9);
    } finally {
      releaseKey.fill(0);
    }

    denied(await ask(claim), 401, 'NONCE_REUSED');
    denied(await ask(await signedRequest(wallet(), plan, work)), 200, 'LISTENER_ACCESS_REQUIRED');
    const release = identityFor(plan, work);
    denied(await ask(release, 'free-key'), 200, 'NOT_FREE');
    const session = sessions.issue(listener.address, plan.chainId);
    assert.ok(session.ok);
    denied(await ask({ ...release, sessionToken: session.token, purpose: 'room_listener' }), 400);

    // Both observed blocks must authorize the same listener. Advance beyond
    // the cached pair on each change, including the return to agreement.
    const listen = async () => ask(await signedRequest(listener, plan, work));
    state.head += 2;
    state.latestDenied = true;
    denied(await listen(), 200, 'LISTENER_ACCESS_REQUIRED');
    state.head += 2;
    state.latestDenied = false;
    state.finalizedDenied = true;
    denied(await listen(), 200, 'ACCESS_PENDING_FINALITY');
    state.head += 2;
    state.finalizedDenied = false;
    // A positive register reply arriving after shutdown cannot reopen access.
    const read = authority.publication;
    authority.publication = async (...args) => {
      const record = await read(...args);
      reader.close();
      return record;
    };
    denied(await listen(), 200, 'RELEASE_IDENTITY_MISMATCH');
    denied(await listen(), 200, 'RELEASE_IDENTITY_MISMATCH');
  } finally {
    reader?.close();
    input.wire.fill(0);
    await app.close();
  }
}

const send = data => new Promise((resolve, reject) => process.send(data, error => (error ? reject(error) : resolve())));
const shutdown = new AbortController();
process.once('disconnect', () => shutdown.abort());
const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(90_000)]);
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.connected && !process.env.CONTENT_KEY_MASTER_SECRET && !process.env.CONTENT_KEY_MASTER_SECRETS);
  const listener = wallet();
  const opener = receiverKeys();
  const [[message]] = await Promise.all([
    once(process, 'message', { signal }),
    send({ recipient: spki(opener.publicKey), listener: listener.address.toLowerCase() })
  ]);
  // The publisher is now gone. An incomplete local copy cannot consume
  // the import approval. Retry only after the parent restores the missing
  // graph, with the exact same packet, signature and independent pins.
  await assert.rejects(rehearse(message, listener, opener.privateKey, signal), error => error === unavailable);
  const [[decision]] = await Promise.all([once(process, 'message', { signal }), send({ deferred: 'archive' })]);
  assert.deepEqual(decision, { retry: true });
  await rehearse(message, listener, opener.privateKey, signal);
  signal.throwIfAborted();
  await send({ decoded: 1, verified: true });
} catch {
  process.exitCode = 1;
  if (process.connected) await send({ verified: false }).catch(() => {});
} finally {
  shutdown.abort();
  if (process.connected) process.disconnect();
}
