import './isolated.fixture.js';
// Run as a fresh process, with no inherited issuer, session, listener or
// content keys. Only public, synthetic catalog data and a sealed package cross.
import assert from 'node:assert/strict';
import { createPublicKey, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { once } from 'node:events';
import Fastify from 'fastify';
import { buildSignedRequestMessage, createWalletNonceChallenge } from '../signatures.js';
import { createSessionTokenService } from '../sessionTokens.js';
import { receiveArtistPackage } from './handoff.js';
import { identityFor, type Approval, type Plan } from './authority.js';
import { authorities, chainId, guarded } from './authority.fixture.js';
import { decode, receiverKeys, spki, wallet } from './media.fixture.js';

type Transfer = { plan: Plan; archive: string; issuer: string; wire: string; approval: Approval };
async function rehearse() {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(!process.env.CONTENT_KEY_MASTER_SECRET && !process.env.CONTENT_KEY_MASTER_SECRETS);
  const listener = wallet(),
    visitor = wallet();
  const opener = receiverKeys();
  const next = once(process, 'message');
  process.send!({ recipient: spki(opener.publicKey), listener: listener.address.toLowerCase() });
  const [message] = await next;
  const { plan, archive, issuer, wire, approval } = message as Transfer;
  const { authority, state } = authorities(plan);
  state.allowed.add(listener.address.toLowerCase());
  const secret = randomBytes(32).toString('hex');
  const sessions = createSessionTokenService({ masterSecret: () => secret });
  const input = {
    authority,
    plan,
    signal: guarded(),
    openingKey: opener.privateKey,
    issuerPublic: createPublicKey(issuer),
    wire: Buffer.from(wire, 'base64'),
    approval,
    archive: (digest: string) => join(archive, digest),
    journal: join(archive, 'approvals'),
    verifySessionToken: sessions.verify
  };
  const reader = await receiveArtistPackage(input);
  const app = Fastify({ logger: false });
  try {
    await assert.rejects(receiveArtistPackage(input), /recovery refused/);
    await app.register(reader.routes, { prefix: '/api/tracks' });
    const load = async (i: number, person: ReturnType<typeof wallet>) => {
      const { contentHash } = plan.works[i],
        release = identityFor(plan, plan.works[i]);
      const requester = person.address.toLowerCase();
      const nonce = await createWalletNonceChallenge({ address: requester, chainId });
      const message = buildSignedRequestMessage({ action: 'REQUEST_CONTENT_KEY', purpose: 'individual', contentHash, requester, release, ...nonce });
      return { ...nonce, ...release, purpose: 'individual', requester, signature: await person.signMessage({ message }) };
    };
    const ask = (i: number, payload: object, kind = 'key-request') =>
      app.inject({ method: 'POST', url: '/api/tracks/' + plan.works[i].contentHash + '/' + kind, payload });
    const denied = (response: { body: string; statusCode: number }) => {
      assert.ok(response.statusCode === 200 || response.statusCode === 401 || response.statusCode === 400);
      assert.ok(!response.body.includes('contentKey'));
      if (response.statusCode === 200) assert.equal(JSON.parse(response.body).access, 'denied');
    };
    for (const [i, w] of plan.works.entries()) {
      const claim = await load(i, listener);
      const result = await ask(i, claim);
      assert.equal(result.statusCode, 200);
      assert.equal(result.headers['cache-control'], 'no-store');
      const { contentKey, access } = result.json();
      assert.equal(access, 'allowed');
      const material = Buffer.from(contentKey.slice(2), 'hex');
      try {
        await decode(input.archive(w.archiveManifestSha256), plan, w, material);
      } finally {
        material.fill(0);
      }
      const replay = await ask(i, claim);
      assert.equal(replay.statusCode, 401);
      denied(replay);
      denied(await ask(i, await load(i, visitor)));
      denied(await ask(i, identityFor(plan, w), 'free-key'));
    }
    const token = sessions.issue(listener.address, chainId);
    assert.ok(token.ok);
    const identity = identityFor(plan, plan.works[0]);
    const payload = { ...identity, purpose: 'room_host', sessionToken: token.token };
    const batch = await app.inject({
      method: 'POST',
      url: '/api/tracks/keys/prepare',
      payload: { sessionToken: token.token, purpose: 'individual', tracks: plan.works.map(w => ({ ...identityFor(plan, w), contentHash: w.contentHash })) }
    });
    assert.equal(batch.statusCode, 200);
    assert.equal(batch.json().tracks.filter((t: { access: string }) => t.access === 'allowed').length, plan.works.length);
    assert.equal((await ask(0, payload)).json().access, 'allowed');
    denied(await ask(0, { ...payload, purpose: 'room_listener' }));
    denied(await ask(0, { ...payload, audioRef: plan.works[1].audioRef }));
    denied(await ask(0, { ...payload, runtimeAddress: '0x' + '64'.repeat(20) }));
    state.latestDenied = true;
    state.head += 2;
    denied(await ask(0, payload));
    state.latestDenied = false;
    state.head += 2;
    state.stale = true;
    denied(await ask(0, payload));
    state.stale = false;
    state.tipUnavailable = true;
    denied(await ask(0, payload));
    state.tipUnavailable = false;
    state.removed = true;
    denied(await ask(0, payload));
    state.removed = false;
    state.allowed.delete(listener.address.toLowerCase());
    state.head += 2;
    denied(await ask(0, payload));
    state.allowed.add(listener.address.toLowerCase());
    state.head += 2;
    assert.equal((await ask(0, payload)).json().access, 'allowed');
    sessions.revoke(token.token);
    const revoked = await ask(0, payload);
    assert.equal(revoked.statusCode, 401);
    denied(revoked);
    reader.close();
    denied(await ask(0, await load(0, listener)));
    return { decoded: plan.works.length, verified: true };
  } finally {
    reader.close();
    await app.close();
  }
}
try {
  const result = await rehearse();
  process.send!(result);
} catch (e) {
  const frames =
    e instanceof Error
      ? e.stack
          ?.split('\n')
          .filter(line => line.trimStart().startsWith('at '))
          .slice(0, 3)
      : [];
  process.send!({ verified: false, frames });
  process.exitCode = 1;
} finally {
  process.disconnect();
}
