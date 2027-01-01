import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AccountId, Bytes, Option, compactNumber, u32 } from '@polkadot-api/substrate-bindings';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { archive, batchArchive } from '../../src/services/artistPublication/read.ts';
import { BULLETIN_MEDIA_GENESIS as genesis } from '../../src/services/bulletinHttpReader.ts';
import { bulletinHex, createBulletinCodecs } from '../../src/services/bulletinReceipt.ts';

// Local, pinned runtime. No wallet session, endpoint or content server.
const metadata = Uint8Array.from(readFileSync(new URL('../../../../research/bulletin-prototype/fixtures/bulletin-devnet-2005005-v16.scale', import.meta.url)));
const { builder } = createBulletinCodecs(metadata);
const encoded = bulletinHex(Option(Bytes()).enc(metadata));
const field = (pallet, name) => builder.buildStorage(pallet, name);
const position = field('TransactionStorage', 'TransactionByContentHash');
const rows = field('TransactionStorage', 'Transactions');
const renewal = field('DataRenewal', 'Renewals');
const grant = builder.buildRuntimeCall('BulletinTransactionStorageApi', 'account_authorization');
const canRenew = builder.buildRuntimeCall('BulletinTransactionStorageApi', 'can_renew');
const account = AccountId(42).dec(new Uint8Array(32).fill(61));
const other = AccountId(42).dec(new Uint8Array(32).fill(83));
const hash = n => '0x' + n.toString(16).padStart(64, '0');
const signal = new AbortController().signal;
const mixed = ['registered', 'missing', 'orphan', 'expired', 'eligible', 'refused', 'foreign', 'spent'];

function fixture(kinds, perHeight = 1) {
  const blocks = kinds.map((_, i) => {
    const bytes = new Uint8Array(32);
    bytes.set(u32.enc(i + 1));
    return { cid: CID.createV1(0x55, create(0xb220, bytes)).toString(), bytes: i + 1 };
  });
  const plan = {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: { genesis, account },
    warningBlocks: 80,
    criticalBlocks: 64,
    retainedReserve: { transactions: 200, bytes: '500000' },
    sources: [
      { kind: 'audio', id: 'one', root: blocks[0].cid, blocks },
      { kind: 'cover', id: 'shared', root: blocks[0].cid, blocks: [blocks[0]] }
    ]
  };
  const heads = new Map();
  function snapshot(head, modes = kinds, used = 1) {
    const values = new Map();
    const locations = new Map();
    const eligible = new Map();
    function put(entry, value, ...keys) {
      values.set(entry.keys.enc(...keys), bulletinHex(entry.value.enc(value)));
    }
    put(field('TransactionStorage', 'RetentionPeriod'), 1024);
    put(field('DataRenewal', 'PermanentStorageUsed'), 500n);
    for (const [i, mode] of modes.entries()) {
      const digest = bulletinHex(CID.parse(blocks[i].cid).multihash.digest);
      if (mode === 'eligible' || mode === 'refused') {
        eligible.set(bulletinHex(canRenew.args.enc([account, { type: 'ContentHash', value: digest }])), mode === 'eligible');
      } else if (mode !== 'missing') {
        put(renewal, { account: mode === 'foreign' ? other : account, recurring: true, paid: mode !== 'spent' }, digest);
      }
      if (mode === 'missing' || mode === 'orphan') continue;
      const height = mode === 'expired' ? head - 1024 : head - 1 - Math.floor(i / perHeight);
      if (!locations.has(height)) locations.set(height, []);
      const entries = locations.get(height);
      put(position, [height, entries.length], digest);
      entries.push({
        chunk_root: hash(5000 + i),
        content_hash: digest,
        hashing: { type: 'Blake2b256' },
        cid_codec: 0x55n,
        size: blocks[i].bytes,
        extrinsic_index: entries.length,
        block_chunks: 1,
        meta: { type: mode === 'spent' ? 'Renew' : 'Store' }
      });
    }
    for (const [height, entries] of locations) put(rows, entries, height);
    const auth = grant.value.enc({
      expires_at: 30000,
      bytes_allowance: 5000000n,
      bytes_used: 150n,
      bytes_permanent_used: BigInt(used),
      transactions_allowance: 3000,
      transactions_used: used
    });
    heads.set(hash(head), { head, eligible, values, auth, used });
    return hash(head);
  }
  const calls = [];
  const current = { tip: snapshot(5000) };
  const request = async (method, args, owner) => {
    owner.throwIfAborted();
    calls.push({ method, args });
    if (method === 'chain_getFinalizedHead') return current.tip;
    if (method === 'chain_getBlockHash') return args[0] === 0 ? genesis : hash(args[0]);
    const data = heads.get(args.at(-1));
    assert.ok(data, 'Missing block pin');
    const [arg, param] = args;
    if (method === 'chain_getHeader') return { number: '0x' + data.head.toString(16) };
    if (method === 'state_getStorage') return data.values.get(arg) ?? null;
    if (method === 'state_queryStorageAt') {
      assert.ok(arg.length > 0 && arg.length <= 128);
      return [{ block: param, changes: arg.map(key => [key, data.values.get(key) ?? null]).reverse() }];
    }
    assert.equal(method, 'state_call');
    if (arg === 'Metadata_metadata_at_version') {
      assert.equal(param, bulletinHex(u32.enc(16)));
      return encoded;
    }
    if (arg === 'BulletinTransactionStorageApi_can_renew') {
      assert.ok(data.eligible.has(param));
      return bulletinHex(canRenew.value.enc(data.eligible.get(param)));
    }
    assert.equal(param, bulletinHex(grant.args.enc([account])));
    if (arg === 'AccountNonceApi_account_nonce') return bulletinHex(u32.enc(data.used + 10));
    assert.equal(arg, 'BulletinTransactionStorageApi_account_authorization');
    return bulletinHex(data.auth);
  };
  return { calls, current, plan, snapshot, request };
}

for (const [mode, scalarCount, groupedCount] of [
  ['registered', 497, 22],
  ['missing', 335, 11]
]) {
  test('163 ' + mode + ' parts return the full scalar reading with fewer archive requests', async t => {
    const { calls, plan, request } = fixture(Array(163).fill(mode));
    const before = await archive(request, signal).observe(plan);
    assert.equal(calls.length, scalarCount);
    assert.ok(!calls.some(c => c.method === 'state_queryStorageAt'));
    calls.length = 0;
    const after = await batchArchive(request, signal).observe(plan);
    assert.deepEqual(after, before);
    assert.equal(after.blocks.length, 163);
    assert.equal(calls.length, groupedCount);
    assert.equal(calls.filter(c => c.method === 'state_getStorage').length, 2);
    const queried = calls.filter(c => c.method === 'state_queryStorageAt').flatMap(c => c.args[0]);
    assert.equal(queried.length, (mode === 'missing' ? 2 : 3) * 163);
    assert.equal(new Set(queried).size, queried.length);
    t.diagnostic(mode + ': ' + scalarCount + ' scalar RPCs, ' + groupedCount + ' with batches');
  });
}

test('one pinned mixed snapshot keeps independent absence checks, shared rows and live eligibility', async () => {
  const { calls, plan, request } = fixture(mixed, 4);
  const before = await archive(request, signal).observe(plan);
  calls.length = 0;
  const after = await batchArchive(request, signal).observe(plan);
  assert.deepEqual(after, before);
  const find = mode => after.blocks.find(b => b.cid === plan.sources[0].blocks[mixed.indexOf(mode)].cid);
  assert.equal(find('orphan').absenceConfirmed, false);
  assert.equal(find('expired').absenceConfirmed, false);
  assert.equal(find('missing').absenceConfirmed, true);
  assert.equal(find('foreign').registration.own, false);
  assert.equal(find('spent').registration.paid, false);
  assert.equal(find('eligible').renewal, 'eligible');
  assert.equal(find('refused').renewal, 'refused');
  const batches = calls.filter(c => c.method === 'state_queryStorageAt');
  assert.deepEqual(
    batches.map(c => c.args[0].length),
    [16, 3]
  );
});

test('fresh and historical observations never reuse grants, positions or registrations', async () => {
  const { current, plan, request, snapshot } = fixture(['registered']);
  const first = current.tip;
  const next = snapshot(5001, ['missing'], 50);
  const reader = batchArchive(async (...args) => {
    if (args[0] === 'state_queryStorageAt') current.tip = next;
    return request(...args);
  }, signal);
  const original = await reader.observe(plan);
  assert.equal(original.blockHash, first);
  assert.equal(original.blocks[0].registration.own, true);
  const [fresh, earlier] = await Promise.all([reader.observe(plan), reader.observeAt(plan, { at: first, height: 5000 })]);
  assert.deepEqual(earlier, original);
  assert.equal(fresh.blockHash, next);
  assert.equal(fresh.blocks[0].absenceConfirmed, true);
  assert.equal(fresh.nonce, 60);
  assert.equal(fresh.authorization.remainingTransactions, 2950);
  assert.equal(original.authorization.remainingTransactions, 2999);
  await assert.rejects(reader.observeAt(plan, { at: next, height: 5000 }), /canonical/);
});

test('cancellation and two CID codecs claiming one digest stop before the first RPC', async () => {
  const { calls, request, plan } = fixture(['missing']);
  const reader = batchArchive(request, signal);
  await assert.rejects(reader.observe(plan, AbortSignal.abort()), { name: 'AbortError' });
  const source = plan.sources[0];
  const alias = CID.createV1(0x70, CID.parse(source.root).multihash);
  source.blocks.push({ cid: alias.toString(), bytes: source.blocks[0].bytes });
  await assert.rejects(reader.observe(plan), /Ambiguous storage digest/);
  assert.equal(calls.length, 0);
});

test('unsupported, incomplete, duplicate, foreign or oversized batches cannot fall back to scalar lookups', async () => {
  const { plan, request, calls } = fixture(['registered']);
  const mutate = change => result => {
    change(result[0].changes);
    return result;
  };
  for (const [alter, reason] of [
    [
      () => {
        throw new Error('Unsupported method');
      },
      /Unsupported/
    ],
    [() => [], /one storage change set/],
    [r => r.concat(r), /one storage change set/],
    [r => [{ ...r[0], block: hash(5001) }], /Different storage snapshot/],
    [mutate(changes => changes.pop()), /Incomplete/],
    [mutate(changes => changes.push(['0x01', null])), /Incomplete/],
    [mutate(changes => (changes[0] = changes[1])), /repeated/],
    [mutate(changes => (changes[0][0] = '0x00')), /Unexpected/],
    [mutate(changes => changes[0].pop()), /Unexpected/],
    [mutate(changes => (changes[0][1] = '0xzz')), /Unreadable/],
    [mutate(changes => (changes[0][1] = '0x' + 'ff'.repeat(65))), /bound/],
    [mutate(changes => (changes[0][1] += '00')), /Malformed renewal/],
    [mutate(changes => (changes[1][1] += '00')), /Malformed storage position/],
    [mutate(changes => (changes[1][1] = bulletinHex(position.value.enc([5001, 0])))), /Unfinalized/]
  ]) {
    calls.length = 0;
    const reader = batchArchive(async (...args) => {
      const result = await request(...args);
      return args[0] === 'state_queryStorageAt' ? alter(result) : result;
    }, signal);
    await assert.rejects(reader.observe(plan), reason);
    assert.equal(calls.filter(c => c.method === 'state_queryStorageAt').length, 1);
    assert.equal(calls.filter(c => c.method === 'state_getStorage').length, 1);
  }
  calls.length = 0;
  const unsupported = batchArchive(
    (method, params, owner) =>
      params[0] === 'Metadata_metadata_at_version' ? Promise.resolve(bulletinHex(Option(Bytes()).enc(Uint8Array.of(0)))) : request(method, params, owner),
    signal
  );
  await assert.rejects(unsupported.observe(plan), /Unknown Bulletin runtime/);
  assert.ok(!calls.some(c => c.method === 'state_queryStorageAt'));
});

test('block metadata is bounded per page and across repeated decoding and still goes through canonical CID verification', async () => {
  const large = '0x04' + '00'.repeat(512 * 1024 - 1);
  for (const [count, perHeight, replacement, reason] of [
    [1, 1, null, /Missing storage rows/],
    [1, 1, large + '00', /bound/],
    [5, 1, large, /budget/],
    [40, 40, large, /budget/],
    [1, 1, bulletinHex(compactNumber.enc(4097)), /Invalid number of storage rows/],
    [2, 1, 'swapped', /Invalid batch observation/]
  ]) {
    const { plan, request } = fixture(Array(count).fill('registered'), perHeight);
    let page = 0;
    const reader = batchArchive(async (...args) => {
      const response = await request(...args);
      if (args[0] === 'state_queryStorageAt' && ++page === 2) {
        const changes = response[0].changes;
        if (replacement === 'swapped') [changes[0][1], changes[1][1]] = [changes[1][1], changes[0][1]];
        else for (const pair of changes) pair[1] = replacement;
      }
      return response;
    }, signal);
    await assert.rejects(reader.observe(plan), reason);
  }
});

test('aborting a slow batch stops later pages and a new caller starts with an empty snapshot', async () => {
  const { calls, request, plan } = fixture(Array(65).fill('missing'));
  const waiting = Promise.withResolvers();
  const release = Promise.withResolvers();
  const owner = new AbortController();
  const reader = batchArchive(async (...args) => {
    const response = await request(...args);
    if (args[0] === 'state_queryStorageAt') {
      waiting.resolve(args[2]);
      await release.promise;
    }
    return response;
  }, signal);
  const pending = reader.observe(plan, owner.signal);
  const forwarded = await waiting.promise;
  owner.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.ok(forwarded.aborted);
  release.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.filter(c => c.method === 'state_queryStorageAt').length, 1);
  const fresh = await reader.observe(plan);
  assert.ok(fresh.blocks.every(b => b.absenceConfirmed));
  assert.equal(calls.filter(c => c.method === 'state_queryStorageAt').length, 3);
});
