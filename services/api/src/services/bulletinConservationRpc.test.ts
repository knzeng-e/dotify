import assert from 'node:assert/strict';
import test from 'node:test';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { fixture, codecs, rpcFixture } from './bulletinTransport.fixture.js';
import { bulletinHex } from './bulletinReceipt.js';
import { checkBulletinRenewal, readArtistGrant, readBulletinConservation, readTimedConservation, readTimedRenewal } from './bulletinConservationRpc.js';
import { assessBulletinConservation, type ConservationPlan } from './bulletinConservation.js';
import type { BulletinRpc } from './bulletinTransport.js';

const signal = () => new AbortController().signal;
function plan(): ConservationPlan {
  return {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: fixture.identity,
    retainedReserve: { transactions: 10, bytes: '2000' },
    warningBlocks: 500,
    criticalBlocks: 100,
    sources: [{ id: 'audio:marker', kind: 'audio', root: fixture.query.cid, blocks: [{ cid: fixture.query.cid, bytes: 117 }] }]
  };
}
test('captured runtime reads one finalized head, with no signing, nonce, payload or write RPC', async () => {
  const f = rpcFixture(),
    input = plan();
  input.sources.push({ ...input.sources[0], id: 'diagnostic:shared' });
  const state = await readBulletinConservation(input, f.request, signal());
  assert.equal(state.observations[fixture.query.cid].state, 'present');
  assert.equal(assessBulletinConservation(input, state).severity, 'ok');
  assert.equal(f.calls.filter(c => c.method === 'chain_getFinalizedHead').length, 1);
  assert.equal(f.calls.filter(c => c.method === 'state_getStorage').length, 3, 'Shared dependencies are read once');
  for (const c of f.calls) {
    assert.ok(['chain_getBlockHash', 'chain_getFinalizedHead', 'chain_getHeader', 'state_call', 'state_getStorage'].includes(c.method));
    if (c.method === 'state_getStorage' || c.method === 'state_call') assert.equal(c.params.at(-1), state.blockHash);
    if (c.method === 'state_call')
      assert.ok(['Metadata_metadata_at_version', 'BulletinTransactionStorageApi_account_authorization'].includes(String(c.params[0])));
  }
});
test('health samples the clock at the same finalized hash without adding clock reads to the one-shot check', async () => {
  const f = rpcFixture();
  const clock = codecs.builder.buildStorage('Timestamp', 'Now');
  const blockTime = 1_800_000_000_000;
  const encoded = bulletinHex(clock.value.enc(BigInt(blockTime)));
  const heads: unknown[] = [];
  let timestamp: string | null = encoded;
  const request: BulletinRpc = async (method, params, owner) => {
    if (method !== 'state_getStorage' || params[0] !== clock.keys.enc()) return f.request(method, params, owner);
    heads.push(params[1]);
    return timestamp;
  };
  const observed = await readTimedConservation(plan(), request, signal());
  assert.equal(observed.blockTime, blockTime);
  assert.deepEqual(heads, [observed.snapshot.blockHash]);
  assert.equal(f.calls.filter(c => c.method === 'chain_getFinalizedHead').length, 1);
  assert.deepEqual(observed.snapshot, await readBulletinConservation(plan(), request, signal()));
  assert.equal(heads.length, 1);
  for (timestamp of [null, encoded.slice(0, -2), encoded + '00', '0x0000000000000000', '0xffffffffffffffff'])
    await assert.rejects(readTimedConservation(plan(), request, signal()));
});

// Exercise a sponsor distinct from the original account with captured SCALE
// codecs. The only network operation a rehearsal can model is a read.
function rehearsal() {
  const f = rpcFixture();
  const input = plan();
  const payer = '5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ';
  const api = 'BulletinTransactionStorageApi';
  const grant = codecs.builder.buildRuntimeCall(api, 'account_authorization');
  const can = codecs.builder.buildRuntimeCall(api, 'can_renew');
  const usage = codecs.builder.buildStorage('DataRenewal', 'PermanentStorageUsed');
  const registration = codecs.builder.buildStorage('DataRenewal', 'Renewals');
  const digest = bulletinHex(CID.parse(fixture.query.cid).multihash.digest);
  const expectedHashes = [digest];
  const control = {
    renewal: '0x01',
    granted: true,
    auth: {
      expires_at: f.state.head + 10000,
      transactions_allowance: 10,
      transactions_used: 0,
      bytes_allowance: 2100n,
      bytes_used: 2100n,
      bytes_permanent_used: 100n
    },
    hashes: [] as string[]
  };
  const max = codecs.constant('DataRenewal', 'MaxPermanentStorageSize') as bigint;
  const capacity = (remaining: bigint) => f.state.values.set(usage.keys.enc(), bulletinHex(usage.value.enc(max - remaining)));
  capacity(2000n);
  const request: BulletinRpc = async (method, params, s) => {
    assert.ok(['chain_getBlockHash', 'chain_getFinalizedHead', 'chain_getHeader', 'state_getStorage', 'state_call'].includes(method));
    if (method === 'state_call' && params[0] !== 'Metadata_metadata_at_version') {
      f.calls.push({ method, params });
      if (params[0] === api + '_account_authorization') {
        assert.equal(params[1], bulletinHex(grant.args.enc([payer])));
        return bulletinHex(grant.value.enc(control.granted ? control.auth : undefined));
      }
      assert.equal(params[0], api + '_can_renew');
      const requested = expectedHashes.find(value => params[1] === bulletinHex(can.args.enc([payer, { type: 'ContentHash', value }])));
      assert.ok(requested);
      control.hashes.push(requested);
      if (control.renewal === 'error') throw Error('private provider detail');
      return control.renewal;
    }
    return f.request(method, params, s);
  };
  const check = () => checkBulletinRenewal(input, payer, request, signal());
  return { ...f, input, check, capacity, payer, request, control, registration, digest, expectedHashes };
}

test('a first publication reads its own allowance and global limit without a graph', async () => {
  const f = rehearsal();
  const read = () => readArtistGrant(f.payer, f.request, signal());
  const grant = await read();
  assert.equal(grant.authorization?.remainingStoreBytes, '0');
  assert.equal(grant.remainingChainRenewBytes, '2000');
  assert.equal(grant.renewalAccount, f.payer);
  assert.equal(f.calls.filter(c => c.method === 'state_getStorage').length, 2);
  assert.equal(f.control.hashes.length, 0);
  f.control.granted = false;
  assert.equal((await read()).grantAbsent, true);
  f.control.granted = true;
  f.control.auth.transactions_used = 11;
  assert.equal((await read()).grantAbsent, false);
  assert.equal((await read()).authorization, null);
  await assert.rejects(readBulletinConservation({ ...f.input, sources: [] }, f.request, signal()));
});
test('the calendar estimate starts at the same finalized block as the grant, independent of scan time', async () => {
  const f = rehearsal();
  const clock = codecs.builder.buildStorage('Timestamp', 'Now');
  const at = Date.UTC(2027, 0, 31, 23, 59, 59);
  const bytes = bulletinHex(clock.value.enc(BigInt(at)));
  let value: string | null = bytes;
  const observed: unknown[] = [];
  const request: BulletinRpc = async (method, params, owner) => {
    if (method === 'state_getStorage' && params[0] === clock.keys.enc()) {
      observed.push(params[1]);
      return value;
    }
    return f.request(method, params, owner);
  };
  const sample = () => readTimedRenewal(f.input, f.payer, request, signal());
  const { read, blockTime } = await sample();
  assert.equal(blockTime, at);
  assert.deepEqual(observed, [read.blockHash]);
  assert.equal(f.calls.filter(c => c.method === 'chain_getFinalizedHead').length, 1);
  assert.deepEqual(read, await checkBulletinRenewal(f.input, f.payer, request, signal()));
  assert.equal(observed.length, 1);
  for (value of [null, bytes.slice(0, -2), bytes + '00', '0x0000000000000000', '0xffffffffffffffff']) await assert.rejects(sample());
});

test('renewal checks only the proposed payer, pins all reads and counts shared dependencies once', async () => {
  const f = rehearsal();
  f.input.sources.push({ ...f.input.sources[0], id: 'audio:shared' });
  const result = await f.check();
  assert.equal(result.renewalAccount, f.payer);
  assert.equal(result.inventoryAccount, fixture.identity.account);
  assert.deepEqual(f.input.identity, fixture.identity);
  assert.equal(result.severity, 'ok');
  assert.equal(result.writes, 0);
  assert.equal(result.bytesRetrievabilityTested, false);
  assert.equal(result.counts.eligible, 1);
  assert.equal(result.inventory.uniqueBlocks, 1);
  assert.equal(result.inventory.bytes, '117');
  assert.deepEqual(
    result.inventory.sources.map(s => s.otherBlocks),
    [0, 0]
  );
  assert.equal(result.nextKnownDeadline, Math.min(f.control.auth.expires_at, result.earliestBlockExpiry!));
  assert.equal(result.warningAt, result.nextKnownDeadline! - f.input.warningBlocks);
  assert.deepEqual(result.shortfall, { dotifyOperations: 0, payerRenewBytes: '0', chainRenewBytes: '0' });
  assert.equal(result.blocks[0].sources.length, 2);
  assert.equal(result.remainingChainRenewBytes, '2000');
  assert.deepEqual(f.control.hashes, [f.digest]);
  assert.equal(f.calls.filter(c => c.method === 'chain_getFinalizedHead').length, 1);
  for (const c of f.calls) if (c.method.startsWith('state_')) assert.equal(c.params.at(-1), result.blockHash);
});

test('one individually eligible block cannot consume a larger reserve or bypass Dotify operation limits', async () => {
  const f = rehearsal();
  f.capacity(1999n);
  f.control.auth.transactions_used = 1;
  f.control.auth.bytes_permanent_used = 101n;
  const result = await f.check();
  assert.equal(result.severity, 'critical');
  assert.equal(result.checks.individuallyEligible, true);
  assert.deepEqual(result.shortfall, { dotifyOperations: 1, payerRenewBytes: '1', chainRenewBytes: '1' });
  assert.equal(result.checks.accountBytesFit, false);
  assert.equal(result.checks.chainBytesFit, false);
  assert.equal(result.checks.operationsFit, false);
  f.control.auth.expires_at = f.state.head;
  assert.equal((await f.check()).checks.grantConfirmedActive, false);
  f.control.granted = false;
  const missing = await f.check();
  assert.equal(missing.severity, 'critical');
  assert.equal(missing.nextKnownDeadline, null);
  assert.equal(missing.warningAt, null);
  assert.deepEqual(missing.shortfall, { dotifyOperations: null, payerRenewBytes: null, chainRenewBytes: '1' });
});

test('two individually eligible entries can exceed the remaining global and account capacity together', async () => {
  const f = rehearsal();
  const hash = new Uint8Array(32).fill(5);
  const cid = CID.createV1(0x70, create(0xb220, hash)).toString();
  const digest = bulletinHex(hash);
  f.expectedHashes.push(digest);
  f.input.retainedReserve = { transactions: 0, bytes: '0' };
  f.input.sources[0].blocks.push({ cid, bytes: 117 });
  const block = fixture.receipt.block;
  const tx = codecs.builder.buildStorage('TransactionStorage', 'Transactions');
  const original = tx.value.dec(Uint8Array.from(Buffer.from(f.state.values.get(tx.keys.enc(block))!.slice(2), 'hex')));
  const position = codecs.builder.buildStorage('TransactionStorage', 'TransactionByContentHash');
  f.state.values.set(position.keys.enc(digest), bulletinHex(position.value.enc([block - 2, 0])));
  f.state.values.set(tx.keys.enc(block - 2), bulletinHex(tx.value.enc([{ ...original[0], content_hash: digest }])));
  f.capacity(233n);
  f.control.auth.bytes_permanent_used = 2100n - 233n;
  const result = await f.check();
  assert.equal(result.counts.eligible, 2);
  assert.equal(result.inventory.uniqueBlocks, 2);
  assert.equal(result.inventory.sources[0].otherBlocks, 1);
  assert.equal(result.inventory.bytes, '234');
  assert.equal(result.blocks[0].cid, cid);
  assert.deepEqual(result.requiredRenewalReserve, { transactions: 2, bytes: '234' });
  assert.equal(result.checks.accountBytesFit, false);
  assert.equal(result.checks.chainBytesFit, false);
  assert.equal(result.severity, 'critical');
});

test('an existing renewal from any payer is not an invitation to register another one', async () => {
  const f = rehearsal();
  const key = f.registration.keys.enc(f.digest);
  f.state.values.set(key, bulletinHex(f.registration.value.enc({ account: fixture.identity.account, paid: true, recurring: true })));
  const result = await f.check();
  assert.equal(result.counts.registered, 1);
  assert.deepEqual(result.blocks[0].registration, { own: false, paid: true, recurring: true });
  f.state.values.set(key, bulletinHex(f.registration.value.enc({ account: f.payer, paid: false, recurring: true })));
  assert.deepEqual((await f.check()).blocks[0].registration, { own: true, paid: false, recurring: true });
  assert.equal(result.severity, 'critical');
  f.state.values.set(key, '0x12');
  assert.equal((await f.check()).counts.unknown, 1);
  f.state.values.delete(key);
  f.state.values.delete(codecs.builder.buildStorage('TransactionStorage', 'TransactionByContentHash').keys.enc(f.digest));
  assert.equal((await f.check()).counts['not-retained'], 1);
  assert.deepEqual(f.control.hashes, []);
});

test('per-entry refusal, incomplete state, cancellation and invalid public accounts fail closed', async () => {
  const f = rehearsal();
  await assert.rejects(checkBulletinRenewal(f.input, 'not-an-account', f.request, signal()));
  await assert.rejects(checkBulletinRenewal(f.input, f.payer, f.request, AbortSignal.abort()));
  assert.equal(f.calls.length, 0);
  for (const renewal of ['0x00', '0x02', '0x0100', 'error']) {
    f.control.renewal = renewal;
    const result = await f.check();
    assert.equal(result.severity, 'critical');
    assert.equal(result.blocks[0].renewal, renewal === '0x00' ? 'refused' : 'unknown');
    assert.doesNotMatch(JSON.stringify(result), /private provider detail/);
  }
  f.state.values.delete(codecs.builder.buildStorage('DataRenewal', 'PermanentStorageUsed').keys.enc());
  await assert.rejects(f.check());
});

test('Product SHA-256 metadata and media BLAKE2b use explicit matching codec and hashing', async () => {
  const f = rpcFixture(),
    input = plan();
  const original = CID.parse(fixture.query.cid),
    cid = CID.createV1(0x70, create(0x12, original.multihash.digest)).toString();
  input.sources = [{ id: 'app:control', kind: 'application', root: cid, blocks: [{ cid, bytes: 700000 }] }];
  const entry = codecs.builder.buildStorage('TransactionStorage', 'Transactions');
  const key = entry.keys.enc(fixture.receipt.block),
    infos = entry.value.dec(Uint8Array.from(Buffer.from(f.state.values.get(key)!.slice(2), 'hex')));
  infos[0].hashing = { type: 'Sha2_256', value: undefined };
  infos[0].size = 700000;
  f.state.values.set(key, bulletinHex(entry.value.enc(infos)));
  const snapshot = await readBulletinConservation(input, f.request, signal());
  assert.equal(snapshot.observations[cid].state, 'present');
  assert.equal(assessBulletinConservation(input, snapshot).blocks[0].state, 'retained');
  infos[0].hashing = { type: 'Blake2b256', value: undefined };
  f.state.values.set(key, bulletinHex(entry.value.enc(infos)));
  assert.equal((await readBulletinConservation(input, f.request, signal())).observations[cid].state, 'unavailable');
  infos[0].hashing = { type: 'Sha2_256', value: undefined };
  infos[0].cid_codec = 0x55n;
  f.state.values.set(key, bulletinHex(entry.value.enc(infos)));
  assert.equal((await readBulletinConservation(input, f.request, signal())).observations[cid].state, 'unavailable');
});
test('expired authorization is reported rather than hidden behind an active-session preflight', async () => {
  const f = rpcFixture(),
    input = plan();
  const request: BulletinRpc = async (method, params, s) => {
    if (method === 'state_call' && params[0] === 'BulletinTransactionStorageApi_account_authorization') {
      const entry = codecs.builder.buildRuntimeCall('BulletinTransactionStorageApi', 'account_authorization');
      return bulletinHex(
        entry.value.enc({
          expires_at: f.state.head,
          transactions_allowance: 300,
          transactions_used: 10,
          bytes_allowance: 20000000n,
          bytes_used: 1000n,
          bytes_permanent_used: 2000n
        })
      );
    }
    return f.request(method, params, s);
  };
  const report = assessBulletinConservation(input, await readBulletinConservation(input, request, signal()));
  assert.equal(report.accountExpiry, f.state.head);
  assert.equal(report.accountSeverity, 'critical');
  assert.equal(report.authorizationState, 'expired');
  assert.equal(report.authorization?.remainingStoreBytes, '19999000');
  assert.equal(report.authorization?.remainingRenewBytes, '19998000');
  assert.equal(report.quotaSufficient, false);
  assert.equal(report.blocks[0].state, 'retained');
});
test('a finalized None is distinct from a failed or malformed grant read', async () => {
  const f = rpcFixture();
  for (const [result, expected] of [
    ['0x00', 'inactive'],
    ['0x0000', 'unknown']
  ] as const) {
    const request: BulletinRpc = async (method, params, s) =>
      method === 'state_call' && params[0] === 'BulletinTransactionStorageApi_account_authorization' ? result : f.request(method, params, s);
    const state = await readBulletinConservation(plan(), request, signal());
    const report = assessBulletinConservation(plan(), state);
    assert.equal(report.authorizationState, expected);
    assert.equal(report.quotaSufficient, false);
    assert.equal(report.severity, 'critical');
    assert.equal(report.sources[0].severity, 'ok');
  }
});
test('missing and failed reads stay distinguishable, and corrupt permission is critical', async () => {
  const f = rpcFixture(),
    input = plan();
  const position = codecs.builder
    .buildStorage('TransactionStorage', 'TransactionByContentHash')
    .keys.enc(bulletinHex(CID.parse(fixture.query.cid).multihash.digest));
  f.state.values.delete(position);
  assert.equal((await readBulletinConservation(input, f.request, signal())).observations[fixture.query.cid].state, 'missing');
  const failed: BulletinRpc = (method, params, s) => {
    if (
      (method === 'state_getStorage' && params[0] === position) ||
      (method === 'state_call' && params[0] === 'BulletinTransactionStorageApi_account_authorization')
    )
      throw new Error('private provider detail');
    return f.request(method, params, s);
  };
  const state = await readBulletinConservation(input, failed, signal());
  assert.equal(state.authorization, null);
  assert.equal(assessBulletinConservation(input, state).authorizationState, 'unknown');
  assert.equal(state.observations[fixture.query.cid].state, 'unavailable');
  assert.equal(assessBulletinConservation(input, state).severity, 'critical');
  assert.ok(!JSON.stringify(state).includes('private provider detail'));
});
test('wrong genesis and missing runtime metadata abort before a misleading partial report', async () => {
  const f = rpcFixture();
  f.state.genesis = '0x' + 'ff'.repeat(32);
  await assert.rejects(readBulletinConservation(plan(), f.request, signal()), /genesis/);
  assert.equal(f.calls.length, 1);
  const missing = rpcFixture();
  await assert.rejects(
    readBulletinConservation(plan(), (m, p, s) => (m === 'state_call' ? Promise.resolve('0x00') : missing.request(m, p, s)), signal()),
    /metadata/
  );
});
test('caller cancellation settles a non-cooperative RPC without a healthy report', async () => {
  const controller = new AbortController();
  const result = assert.rejects(
    readBulletinConservation(plan(), () => new Promise(() => {}), controller.signal),
    { name: 'AbortError' }
  );
  controller.abort();
  await result;
});

test('only the artist monitor checks the end of a registration at the same head as a lost position', async () => {
  for (const state of ['missing', 'expired'] as const) {
    const f = rehearsal();
    if (state === 'missing') {
      const position = codecs.builder.buildStorage('TransactionStorage', 'TransactionByContentHash').keys.enc(f.digest);
      f.state.values.delete(position);
    } else f.state.head = fixture.receipt.expiresAt;
    const key = f.registration.keys.enc(f.digest);
    const calls = () => f.calls.filter(c => c.method === 'state_getStorage' && c.params[0] === key);
    const read = (activeTerms: Map<string, number>, rpc = f.request) => checkBulletinRenewal(f.input, f.payer, rpc, signal(), { activeTerms });
    const ordinary = await f.check();
    assert.equal(ordinary.blocks[0].state, state);
    assert.ok(!Object.hasOwn(ordinary.blocks[0], 'absenceConfirmed'));
    await read(new Map([[fixture.query.cid, 1]]));
    assert.deepEqual(calls(), []);
    const cleared = await read(new Map());
    assert.equal(cleared.blocks[0].absenceConfirmed, true);
    assert.equal(cleared.blocks[0].renewal, 'not-retained');
    assert.deepEqual(
      calls().map(c => c.params[1]),
      [cleared.blockHash]
    );
    for (const value of [bulletinHex(f.registration.value.enc({ account: f.payer, paid: true, recurring: true })), '0x00']) {
      f.state.values.set(key, value);
      assert.ok(!(await read(new Map())).blocks[0].absenceConfirmed);
    }
    const failed = await read(new Map(), (method, params, s) => {
      if (params[0] === key) throw Error('private provider detail');
      return f.request(method, params, s);
    });
    assert.ok(!failed.blocks[0].absenceConfirmed);
    assert.equal(failed.blocks[0].state, state);
    assert.deepEqual(f.control.hashes, []);
  }
});
