// This test deliberately crosses workspaces. Web supplies the installed Host
// request creator and codecs. The independent API reader accepts or refuses
// each reply. All traffic stays in a memory transport. No device or RPC is contacted.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blake2b } from '@noble/hashes/blake2';
import { AccountId, decAnyMetadata, unifyMetadata } from '@polkadot-api/substrate-bindings';
import { getPublicKey, secretFromSeed, sign } from '@scure/sr25519';
import { getTxCreator } from 'polkadot-api/tx-creator';
import { of } from 'rxjs';
import { trialGraph } from '../../../../web/src/features/artist-studio/storage-trial/fixture.ts';
import { trialApproval } from '../../../../web/src/features/artist-studio/storage-trial/approval.ts';
import { signedOperation } from '../../../../web/src/features/artist-studio/storage-trial/verify.ts';
import { recordingApproval } from '../../../../web/src/features/artist-studio/recordingSignature.ts';
import { testSigner, withProductSigner } from '../../../../web/scripts/research/recordingHostFixture.mjs';
import { buildBulletinDirectoryGraph } from '../../src/services/bulletinGraph.ts';
import { BULLETIN_MEDIA_GENESIS as genesisHash } from '../../src/services/bulletinHttpReader.ts';
import { bulletinHex } from '../../src/services/bulletinReceipt.ts';
import { protocol, txDigest } from '../../src/services/artistPublication/protocol.ts';

const metadata = Uint8Array.from(readFileSync(new URL('../../../../research/bulletin-prototype/fixtures/bulletin-devnet-2005005-v16.scale', import.meta.url)));
const wire = protocol(metadata);
const extensions = unifyMetadata(decAnyMetadata(metadata)).extrinsic.signedExtensions[0].map(e => e.identifier);
const chunk = 256 * 1024;
const hash = n => '0x' + n.toString(16).padStart(64, '0');
const point = { head: 1_234_567, blockHash: hash(1_234_567), nonce: 64 };
const signal = new AbortController().signal;
const graph = await buildBulletinDirectoryGraph(
  [
    { path: 'part.bin', bytes: new Uint8Array(chunk + 1).fill(17) },
    { path: 'limit.bin', bytes: new Uint8Array(164).fill(11) },
    { path: 'digest.bin', bytes: new Uint8Array(165).fill(11) }
  ],
  signal
);
const limit = graph.blocks.find(b => b.bytes.length === 164);
const over = graph.blocks.find(b => b.bytes.length === 165);
const leaf = graph.blocks.find(b => b.bytes.length === chunk);
const tail = graph.blocks.find(b => b.bytes.length === 1);
const root = graph.blocks.find(b => b.cid === graph.root);
const step = (account, block, op, anchor = point) => wire.request(account, anchor, { op, cid: block.cid }, block);

function mockDevice(t) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected transport'));
  const secret = secretFromSeed(randomBytes(32));
  t.after(() => secret.fill(0));
  const publicKey = getPublicKey(secret);
  const account = AccountId(42).dec(publicKey);
  function approve(expected) {
    const signOne = t.mock.fn(data => {
      assert.ok(Buffer.from(expected.signing).equals(data), 'Signing input differs from the writer');
      return sign(secret, data);
    });
    const create = getTxCreator(publicKey, 'Sr25519', signOne);
    return async payload => {
      assert.equal(payload.txExtVersion, 0);
      assert.deepEqual(
        payload.extensions.map(e => e.id),
        extensions
      );
      assert.equal(payload.genesisHash, genesisHash);
      assert.ok(expected.account === account && payload.callData === bulletinHex(expected.call));
      const join = key => '0x' + payload.extensions.map(e => e[key].slice(2)).join('');
      assert.ok(join('extra') === bulletinHex(expected.extra), 'Signed extensions differ');
      assert.ok(join('additionalSigned') === bulletinHex(expected.additional), 'Additional data differs');
      const hex = await create(
        {
          version: 1,
          signer: account,
          callData: payload.callData,
          extensions: payload.extensions,
          txExtVersion: payload.txExtVersion,
          context: { metadata, genesisHash }
        },
        {},
        { hasher: bytes => of(blake2b(bytes, { dkLen: 32 })) },
        false
      );
      assert.equal(signOne.mock.callCount(), 1);
      return hex;
    };
  }
  const prompt = (r, sendToHost = approve(r), options = {}) => {
    const { head, blockHash, nonce, cid, op } = r;
    const signer = testSigner(publicKey, sendToHost);
    const review = {
      account,
      genesis: genesisHash,
      head,
      blockHash,
      nonce,
      op,
      cid,
      bytes: graph.blocks.find(block => block.cid === cid).bytes.length,
      expiresAt: Date.now() + 60_000,
      ...options.review
    };
    const session = { signal, current: () => true, getSigner: () => signer, metadata, ...options.session };
    return recordingApproval(review, session);
  };
  return { account, publicKey, prompt, approve };
}

test('the installed Product creator and both message codecs preserve exact V4 recording calls', async t => {
  const { account, publicKey, prompt, approve } = mockDevice(t);
  for (const [op, block, height, nonce] of [
    ['store', leaf, 1_234_567, 64],
    ['store', limit, 63, 64],
    ['store', over, 64, 64],
    ['store', tail, 63, 0],
    ['store', root, 64, 63],
    ['enable', leaf, 65, 16_384],
    ['disable', root, 0xffffffff - 64, 0xfffffffe]
  ]) {
    const r = step(account, block, op, { head: height, nonce, blockHash: hash(height) });
    if (block === limit) assert.equal(r.signing.length, 256);
    if (block === over) assert.equal(r.signing.length, 32);
    const dimensions = {};
    const signed = await withProductSigner(publicKey, approve(r), getSigner => prompt(r, undefined, { session: { getSigner } })(r), dimensions);
    assert.ok(signed instanceof Uint8Array, String(signed?.constructor?.name));
    assert.equal(wire.checkSigned(r, signed), txDigest(signed));
    if (block === leaf && op === 'store') t.diagnostic('256 KiB store, SCALE request and reply bytes ' + JSON.stringify(dimensions));
  }
});

test('the disposable Studio trial still reaches the installed Product creator for each reviewed call', async t => {
  const { account, publicKey, approve } = mockDevice(t);
  const item = trialGraph('ab'.repeat(16))[2];
  const block = { cid: item.cid, bytes: item.data };
  const before = { number: point.head, hash: point.blockHash, metadata };
  for (const op of ['store', 'enable', 'disable']) {
    const request = step(account, block, op);
    const check = t.mock.fn();
    const intent = { op, hash: item.digest, after: point.head, nonce: point.nonce };
    const hex = await withProductSigner(publicKey, approve(request), getSigner => {
      const { scoped, options } = trialApproval(getSigner(), { publicKey: bulletinHex(publicKey), intent, item, before, check });
      // The installed PAPI tx.create derives the input from the best
      // runtime. Allow it to advance while keeping mortality finalized.
      return scoped(
        {
          version: 1,
          signer: null,
          txExtVersion: null,
          extensions: [],
          callData: bulletinHex(request.call),
          context: { metadata: bulletinHex(metadata), genesisHash, bestBlockHeight: point.head + 1, bestBlockHash: hash(point.head + 1), token: null }
        },
        options,
        { blocks: of([]) },
        false
      );
    });
    assert.equal(check.mock.callCount(), 1);
    const signed = Uint8Array.from(Buffer.from(hex.slice(2), 'hex'));
    signedOperation(metadata, signed, account, intent, item);
    assert.equal(wire.checkSigned(request, signed), txDigest(signed));
  }
});

test('only the single reviewed action can reach the simulated Host', async t => {
  const { account, prompt } = mockDevice(t);
  const normal = step(account, tail, 'store');
  const ask = t.mock.fn(async () => {
    throw Error('Should never ask');
  });
  const denied = async (change, options) => assert.equal(await prompt(normal, ask, options)({ ...normal, ...change }), 'unavailable');
  for (const changed of [
    { account: 'another account' },
    { blockHash: hash(point.head + 1) },
    { head: point.head + 1 },
    { nonce: 0 },
    { op: 'enable' },
    { cid: root.cid },
    { call: step(account, tail, 'disable').call },
    { call: step(account, leaf, 'store').call },
    { call: Uint8Array.of(...normal.call, 0) },
    { call: Uint8Array.from(normal.call, (value, i) => (i === 2 ? 112 : value)) },
    { extra: step(account, tail, 'store', { ...point, nonce: 0 }).extra },
    { additional: step(account, tail, 'store', { ...point, blockHash: hash(1) }).additional },
    { signing: normal.signing.subarray(1) }
  ])
    await denied(changed);
  const stale = Uint8Array.from(metadata);
  stale[stale.length - 1] ^= 1;
  for (const options of [
    { review: { bytes: 2 } },
    { review: { genesis: hash(99) } },
    { review: { expiresAt: Date.now() } },
    { review: { expiresAt: Infinity } },
    { review: { expiresAt: String(Date.now() + 60_000) } },
    { review: { expiresAt: Number.MAX_SAFE_INTEGER + 1 } },
    { session: { metadata: stale } },
    { session: { signal: AbortSignal.abort() } },
    { session: { current: () => false } },
    { session: { getSigner: () => null } },
    { session: { getSigner: () => testSigner(randomBytes(32), ask) } }
  ])
    await denied({}, options);
  // Match artistPublication/ledger.ts even if the caller offers the
  // correct public key for a service account or a mapped EVM address.
  for (const reserved of [
    '5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ',
    '5DnPdzxJWgfFuh1VYzpvz2TzU8BhPzfGKSzsDhGEkhvXEdca',
    AccountId(42).dec(new Uint8Array(32)),
    AccountId(42).dec(new Uint8Array(32).fill(0xee, 20))
  ]) {
    const getSigner = () => testSigner(AccountId(42).enc(reserved), ask);
    await denied({ account: reserved }, { session: { getSigner }, review: { account: reserved } });
  }
  const renewal = step(account, tail, 'enable');
  assert.equal(await prompt(renewal, ask)({ ...renewal, call: step(account, tail, 'disable').call }), 'unavailable');
  assert.equal(ask.mock.callCount(), 0);
});

test('one prompt at most, including refusals, lost replies and cancellation on a return to the same account', async t => {
  const { account, prompt, approve } = mockDevice(t);
  const r = step(account, root, 'enable');
  const pending = Promise.withResolvers();
  const shown = Promise.withResolvers();
  const stop = new AbortController();
  const send = t.mock.fn(async payload => {
    const hex = await approve(r)(payload);
    shown.resolve();
    await pending.promise;
    return hex;
  });
  const signOnce = prompt(r, send, { session: { signal: stop.signal } });
  const first = signOnce(r);
  await shown.promise;
  assert.equal(await signOnce(r), 'unavailable');
  stop.abort();
  const stopped = await Promise.race([first, new Promise(resolve => setImmediate(() => resolve('still waiting')))]);
  pending.resolve();
  assert.equal(stopped, 'unavailable');
  assert.equal(await first, 'unavailable');
  assert.equal(send.mock.callCount(), 1);
  const before = t.mock.fn(async () => {
    throw Error('Closed');
  });
  const owner = new AbortController();
  const started = prompt(r, before, { session: { signal: owner.signal } })(r);
  owner.abort();
  assert.equal(await started, 'unavailable');
  assert.equal(before.mock.callCount(), 0);
  for (const [text, expected] of [
    ['User rejected the request', 'unavailable'],
    ['Lost response', 'unavailable']
  ]) {
    const reply = t.mock.fn(async () => {
      throw Error(text);
    });
    const once = prompt(r, reply);
    assert.equal(await once(r), expected);
    assert.equal(await once(r), 'unavailable');
    assert.equal(reply.mock.callCount(), 1);
  }
  const fresh = prompt(r);
  const signed = await fresh(r);
  assert.ok(signed instanceof Uint8Array);
  assert.equal(wire.checkSigned(r, signed), txDigest(signed));
  assert.equal(await fresh(r), 'unavailable');
});

test('a late reply cannot authorize a different anchor, account, nonce, block or operation', async t => {
  const { account, prompt, approve } = mockDevice(t);
  const original = step(account, leaf, 'enable');
  const signer = mockDevice(t);
  const signed = await prompt(original)(original);
  assert.ok(signed instanceof Uint8Array);
  for (const [other, r] of [
    [prompt, step(account, leaf, 'enable', { ...point, blockHash: hash(31) })],
    [prompt, step(account, leaf, 'enable', { ...point, nonce: 0 })],
    [prompt, step(account, root, 'enable')],
    [prompt, step(account, leaf, 'disable')],
    [signer.prompt, step(signer.account, leaf, 'enable')]
  ]) {
    assert.equal(await other(r, async () => bulletinHex(signed))(r), 'unavailable');
    assert.throws(() => wire.checkSigned(r, signed));
  }
  let active = true;
  const late = prompt(
    original,
    async payload => {
      const hex = await approve(original)(payload);
      active = false;
      return hex;
    },
    { session: { current: () => active } }
  );
  assert.equal(await late(original), 'unavailable');
  const corrupted = Uint8Array.from(signed);
  corrupted[50] ^= 1;
  for (const reply of [undefined, '0x', '0x111', '0xgg', bulletinHex(signed) + '00', bulletinHex(corrupted), bulletinHex(signed).slice(0, -2)]) {
    assert.equal(await prompt(original, async () => reply)(original), 'unavailable');
  }
});

test('only an explicit V2 refusal means the artist declined', async t => {
  const { account, publicKey, prompt } = mockDevice(t);
  const r = step(account, root, 'store');
  for (const [cause, expected] of [
    [{ tag: 'Rejected' }, 'declined'],
    [{ tag: 'PermissionDenied' }, 'unavailable'],
    [{ tag: 'ChainUnavailable', value: { reason: 'connection rejected' } }, 'unavailable'],
    [{ tag: 'Unknown', value: { reason: 'request cancelled' } }, 'unavailable'],
    [{ tag: 'NotSupported', value: { reason: 'permission denied' } }, 'unavailable']
  ]) {
    const status = await withProductSigner(
      publicKey,
      () => cause,
      getSigner => prompt(r, undefined, { session: { getSigner } })(r)
    );
    assert.equal(status, expected, cause.tag);
  }
});

test('expiry settles locally even while a Product reply is missing', async t => {
  const { account, prompt } = mockDevice(t);
  const original = step(account, root, 'store');
  const stalled = Promise.withResolvers();
  const asked = Promise.withResolvers();
  const send = t.mock.fn(() => {
    asked.resolve();
    return stalled.promise;
  });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_823_000_000_000 });
  const one = prompt(original, send);
  const answer = one(original);
  await asked.promise;
  t.mock.timers.tick(60_000);
  const state = await Promise.race([answer, new Promise(resolve => setImmediate(() => resolve('still waiting')))]);
  stalled.reject(Error('Late stale error'));
  assert.equal(state, 'unavailable');
  assert.equal(await answer, 'unavailable');
  assert.equal(await one(original), 'unavailable');
  assert.equal(send.mock.callCount(), 1);
});
