import './isolated.fixture.js';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { getPublicKey, secretFromSeed, sign } from '@scure/sr25519';
import { deriveProductAccountH160 } from '../signatures.js';
import { approvalMessage, digest, identityFor, planSchema, requestApproval, requireTime, scopeFor, verifyApproval, type Approval } from './authority.js';
import { authorities, guarded, other } from './authority.fixture.js';
import { consent, generate, receiverKeys, spki, wallet } from './media.fixture.js';
import { exportArtistPackage, receiveArtistPackage } from './handoff.js';
import { operatorId } from './envelope.js';

test('after source loss an independent process authenticates both versions and decodes permitted requests only', { timeout: 120_000 }, async t => {
  const child = fork(new URL('./recovery.fixture.ts', import.meta.url), [], {
    execArgv: ['--import', import.meta.resolve('tsx')],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: { NODE_ENV: 'test', PATH: process.env.PATH, DOTIFY_TEST_FFMPEG: process.env.DOTIFY_TEST_FFMPEG },
    timeout: 100_000
  });
  t.after(() => {
    if (child.exitCode === null && !child.killed) child.kill();
  });
  const exit = once(child, 'exit');
  const message = async () =>
    Promise.race([
      once(child, 'message').then(([data]) => data),
      exit.then(() => {
        throw new Error('Second reader exited early');
      })
    ]);
  const { recipient, listener } = await message();
  const artist = wallet(),
    s = await generate(t, createPublicKey(recipient), artist.address.toLowerCase());
  s.sender.state.allowed.add(listener);
  for (const w of s.plan.works)
    assert.ok(
      (
        await s.sender.authority.access.checkTrackAccess({
          requester: listener,
          purpose: 'individual',
          contentHash: w.contentHash,
          release: identityFor(s.plan, w)
        })
      ).allowed
    );
  const approval = await consent(s.plan, artist);
  const wire = await exportArtistPackage({ ...s.input, approval });
  for (const token of [
    s.plan.artistAddress,
    s.plan.runtimeAddress,
    approval.signature.signature,
    ...s.plan.works.flatMap(w => [w.contentHash, w.audioRef, w.archiveManifestSha256])
  ])
    assert.ok(!wire.includes(token));
  for (const m of s.masters.values()) assert.ok(!wire.includes(m) && !wire.includes(m.toString('hex')));
  for (const w of s.plan.works) {
    const value = s.input.derive(scopeFor(s.plan, w))!;
    assert.ok(!wire.includes(value) && !wire.includes(value.toString('hex')));
    value.fill(0);
  }
  await s.loseSource();
  assert.equal(s.input.derive(scopeFor(s.plan, s.plan.works[0])), null);
  const accept = await consent(s.plan, artist, requestApproval(digest(wire)));
  const result = message();
  child.send({ plan: s.plan, archive: s.destination, issuer: spki(s.issuerPublic), wire: wire.toString('base64'), approval: accept });
  assert.deepEqual(await result, { decoded: 2, verified: true });
  assert.deepEqual(await exit, [0, null]);
});

test('a change of artist, active release, historical authority or grant denies export before key derivation', async t => {
  const artist = wallet(),
    second = wallet(),
    recipient = receiverKeys();
  const { input, plan, sender } = await generate(t, recipient.publicKey, artist.address.toLowerCase(), 1);
  let derivations = 0;
  const tryExport = (approval: Approval) =>
    exportArtistPackage({
      ...input,
      approval,
      derive: s => {
        derivations++;
        return input.derive(s);
      }
    });
  await assert.rejects(tryExport(await consent(plan, second)), /export refused/);
  const approval = await consent(plan, artist);
  const expired = requestApproval(null);
  expired.issuedAt -= 301000;
  expired.expiresAt -= 301000;
  await assert.rejects(tryExport(await consent(plan, artist, expired)), /export refused/);
  for (const change of [
    { original: other },
    { artist: other },
    { stale: true },
    { removed: true },
    { active: false },
    { tipUnavailable: true },
    { latestDenied: true }
  ]) {
    const before = { ...sender.state };
    Object.assign(sender.state, change);
    sender.state.head += 2;
    await assert.rejects(tryExport(approval), /export refused/);
    Object.assign(sender.state, before, { head: sender.state.head });
  }
  const transfer = { ...plan, artistAddress: second.address.toLowerCase() };
  sender.state.artist = transfer.artistAddress;
  sender.state.allowed.add(transfer.artistAddress);
  await assert.rejects(
    exportArtistPackage({
      ...input,
      plan: transfer,
      approval: await consent(transfer, second),
      derive: () => {
        derivations++;
        return null;
      }
    }),
    /export refused/
  );
  assert.equal(derivations, 0);
  assert.throws(() => planSchema.parse({ ...plan, works: [...plan.works, ...plan.works] }));
  assert.throws(() => planSchema.parse({ ...plan, works: [{ ...plan.works[0], keyVersion: 'dotify-content-key-v1' }] }));
});

test('exact signed selection, destination, archive and approval markers survive retries and concurrent attempts', async t => {
  const artist = wallet(),
    recipient = receiverKeys();
  const { input, plan, issuerPublic, destination } = await generate(t, recipient.publicKey, artist.address.toLowerCase(), 1);
  const approval = await consent(plan, artist);
  const results = await Promise.allSettled([exportArtistPackage({ ...input, approval }), exportArtistPackage({ ...input, approval })]);
  const done = results.filter(r => r.status === 'fulfilled');
  assert.equal(done.length, 1);
  const wire = done[0].value;
  await assert.rejects(exportArtistPackage({ ...input, approval }), /export refused/);
  const target = authorities(plan);
  const load = (wire: Buffer, approval: Approval) => ({
    wire,
    approval,
    authority: target.authority,
    plan,
    journal: join(destination, 'approvals'),
    signal: guarded(),
    issuerPublic,
    openingKey: recipient.privateKey,
    archive: (s: string) => join(destination, s),
    verifySessionToken: () => ({ valid: false as const, code: 'SESSION_INVALID' as const, reason: 'Inactive' })
  });
  const accept = await consent(plan, artist, requestApproval(digest(wire)));
  const tampered = JSON.parse(wire.toString());
  tampered.bytes = (tampered.bytes.startsWith('12') ? '34' : '12') + tampered.bytes.slice(2);
  const changed = Buffer.from(JSON.stringify(tampered));
  const open = (b: Buffer, a: Approval) => receiveArtistPackage(load(b, a));
  await assert.rejects(open(wire, approval), /recovery refused/);
  await assert.rejects(open(changed, accept), /recovery refused/);
  await assert.rejects(open(wire, await consent(plan, wallet(), requestApproval(digest(wire)))), /recovery refused/);
  for (const broken of [wire.subarray(0, wire.length - 5), changed, Buffer.concat([wire, Buffer.from(' ')])])
    await assert.rejects(open(broken, await consent(plan, artist, requestApproval(digest(broken)))), /recovery refused/);
  await assert.rejects(receiveArtistPackage({ ...load(wire, accept), issuerPublic: generateKeyPairSync('ed25519').publicKey }), /recovery refused/);
  await assert.rejects(open(wire, accept), /recovery refused/);
  const different = receiverKeys();
  await assert.rejects(
    receiveArtistPackage({ ...load(wire, await consent(plan, artist, requestApproval(digest(wire)))), openingKey: different.privateKey }),
    /recovery refused/
  );
  const redirected = { ...plan, recipient: operatorId(different.publicKey) };
  await assert.rejects(
    exportArtistPackage({ ...input, plan: redirected, recipientPublic: different.publicKey, approval: await consent(plan, artist) }),
    /export refused/
  );
  const reader = await open(wire, await consent(plan, artist, requestApproval(digest(wire))));
  reader.close();
  const directory = join(destination, plan.works[0].archiveManifestSha256, 'objects');
  await rm(join(directory, (await readdir(directory))[0]));
  await assert.rejects(open(wire, await consent(plan, artist, requestApproval(digest(wire)))), /recovery refused/);
});

test('Product artist signs the exact work and both operator identities, with bounded lifetimes and no sign-in fallback', async t => {
  const secret = secretFromSeed(randomBytes(32));
  const pub = getPublicKey(secret),
    artist = deriveProductAccountH160(pub);
  const recipient = receiverKeys();
  const { input, plan, issuerPublic, destination } = await generate(t, recipient.publicKey, artist, 1);
  const signRequest = (c: ReturnType<typeof requestApproval>, wrapped = false): Approval => {
    const message = approvalMessage(plan, c);
    const sig = sign(secret, Buffer.from(wrapped ? '<Bytes>' + message + '</Bytes>' : message));
    return {
      challenge: c,
      signature: {
        signatureScheme: 'product-sr25519-v1',
        signature: '0x' + (wrapped ? '01' : '') + Buffer.from(sig).toString('hex'),
        productPublicKey: '0x' + Buffer.from(pub).toString('hex')
      }
    };
  };
  const approval = signRequest(requestApproval(null));
  requireTime(approval.challenge, approval.challenge.expiresAt - 1);
  assert.throws(() => requireTime(approval.challenge, approval.challenge.expiresAt));
  assert.throws(() => requireTime(approval.challenge, approval.challenge.issuedAt - 1));
  for (const altered of [
    { ...plan, directoryAddress: other },
    { ...plan, artistAddress: other },
    { ...plan, runtimeAddress: other },
    { ...plan, chainId: plan.chainId + 1 },
    { ...plan, issuer: plan.recipient },
    { ...plan, recipient: plan.issuer },
    { ...plan, works: [{ ...plan.works[0], archiveManifestSha256: '42'.repeat(32) }] }
  ])
    await assert.rejects(verifyApproval(altered, approval, null, Date.now()));
  const wire = await exportArtistPackage({ ...input, approval });
  const target = authorities(plan);
  const activation = {
    authority: target.authority,
    plan,
    journal: join(destination, 'approvals'),
    signal: guarded(),
    wire,
    issuerPublic,
    openingKey: recipient.privateKey,
    archive: (s: string) => join(destination, s),
    verifySessionToken: () => ({ valid: false as const, code: 'SESSION_INVALID' as const, reason: 'Inactive' }),
    approval: signRequest(requestApproval(digest(wire)), true)
  };
  secret.fill(0);
  const reader = await receiveArtistPackage(activation);
  assert.ok(reader.until > Date.now() && reader.until <= Date.now() + 30 * 60000);
  reader.close();
});

test('missing retained key, incomplete storage, loss of authorization in flight and abort release no package or raw key', async t => {
  const artist = wallet(),
    recipient = receiverKeys();
  const { input, plan, sender } = await generate(t, recipient.publicKey, artist.address.toLowerCase(), 1);
  const fresh = () => consent(plan, artist);
  await assert.rejects(exportArtistPackage({ ...input, approval: await fresh(), derive: () => null }), /export refused/);
  const wrong = randomBytes(32);
  await assert.rejects(exportArtistPackage({ ...input, approval: await fresh(), derive: () => wrong }), /export refused/);
  assert.ok(wrong.every(x => x === 0));
  const c = new AbortController();
  let observed: Buffer | undefined;
  const guardedDerive = (action: () => void) => (scope: Parameters<typeof input.derive>[0]) => {
    observed = input.derive(scope)!;
    action();
    return observed;
  };
  await assert.rejects(exportArtistPackage({ ...input, approval: await fresh(), signal: c.signal, derive: guardedDerive(() => c.abort()) }), /export refused/);
  assert.ok(observed?.every(x => x === 0));
  await assert.rejects(
    exportArtistPackage({ ...input, approval: await fresh(), derive: guardedDerive(() => (sender.state.removed = true)) }),
    /export refused/
  );
  assert.ok(observed?.every(x => x === 0));
  sender.state.removed = false;
  await rm(join(input.archive(plan.works[0].archiveManifestSha256), 'archive.json'));
  await assert.rejects(exportArtistPackage({ ...input, approval: await fresh() }), /export refused/);
});
