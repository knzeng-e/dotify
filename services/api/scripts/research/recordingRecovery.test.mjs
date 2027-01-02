import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Bytes, Option, u32 } from '@polkadot-api/substrate-bindings';
import { CID } from 'multiformats/cid';
import { artistHost, at, cap, codecs, grantLimit, makeDraft, metadata } from './recordingFixture.mjs';
import { bulletinHex } from '../../src/services/bulletinReceipt.ts';
import { parts } from '../../src/services/artistPublication/admission.ts';
import { configuration, inventory } from '../../src/services/artistPublication/ledger.ts';
import { archive } from '../../src/services/artistPublication/read.ts';

async function interrupted(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-recovery-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const host = artistHost(dir);
  const { port, state, who } = host;
  await host.init();
  const { draft } = await makeDraft(dir, who);
  const publish = { kind: 'publish', months: 6 };
  const writer = host.writer();
  const { consent } = await writer.review(draft, publish);
  assert.ok((await writer.review(draft, publish, consent)).held);
  assert.equal((await writer.next(draft)).completed, 1);
  state.disconnect = true;
  assert.equal((await writer.next(draft)).status, 'reconcile');
  state.disconnect = false;
  assert.equal(state.receipts.size, 2);
  const [tx, proof] = [...state.receipts].at(-1);
  const item = parts(draft)[0];
  const plan = inventory(configuration(dir, who, cap), [{ kind: 'diagnostic', id: 'current', blocks: [item], root: item.cid }]);
  const readOnly = { ...port, wallet: () => assert.fail('Unexpected prompt'), broadcast: () => assert.fail('Unexpected submission') };
  const recover = overrides => host.writer({ ...readOnly, ...overrides }).next(draft);
  return { host, draft, writer, item, plan, recover, tx, proof };
}

test('cancelling one inclusion lookup stops before reading the block without closing the archive', async () => {
  const session = new AbortController();
  const owner = new AbortController();
  const methods = [];
  const ops = archive(async method => {
    methods.push(method);
    owner.abort();
    return at(100);
  }, session.signal);
  await assert.rejects(ops.included({ at: at(90), height: 90, index: 0 }, owner.signal), { name: 'AbortError' });
  assert.deepEqual(methods, ['chain_getFinalizedHead']);
  assert.equal(await ops.finalizedHead(session.signal), at(100));
});

test('cancelling the watcher during genesis lookup prevents all later account and CID reads', async t => {
  const { plan } = await interrupted(t);
  const watch = new AbortController();
  const lifetime = new AbortController();
  let release;
  const waiting = new Promise(resolve => {
    release = resolve;
  });
  const calls = [];
  let first;
  const entered = new Promise(resolve => {
    first = resolve;
  });
  const ops = archive(async (method, args, signal) => {
    calls.push(method);
    first(signal);
    await waiting;
    return plan.identity.genesis;
  }, lifetime.signal);
  const active = ops.observe(plan, watch.signal);
  const inFlight = await entered;
  watch.abort();
  release();
  await assert.rejects(active, { name: 'AbortError' });
  assert.ok(inFlight.aborted);
  assert.ok(!lifetime.signal.aborted);
  assert.deepEqual(calls, ['chain_getBlockHash']);
});

test('a same-payer replacement cannot be assigned to a draft after a lost reply', async t => {
  const { host, draft, writer, recover } = await interrupted(t);
  host.cycle();
  // Disable and re-enable on the same position, using the same account
  // outside our writer. Both possible histories end at a valid multiple.
  host.state.nonce += 2;
  host.cycle();
  await assert.rejects(recover(), /Unexplained artist transaction/);
  assert.equal((await writer.resume(draft)).reconciling, true);
  await assert.rejects(writer.withdraw(draft), /Reconcile/);
  assert.equal(host.state.signed, 2);
  assert.equal(host.state.actions.length, 2);
});

test('one spent window needs the exact paid inclusion and a fresh recurring position before withdrawal', async t => {
  const { host, draft, writer, item, proof, recover } = await interrupted(t);
  const { port, state } = host;
  const pending = async () => {
    const review = await writer.resume(draft);
    assert.ok(review.reconciling && review.completed === 1);
    assert.equal(state.signed, 2);
    assert.equal(state.actions.length, 2);
  };
  const alter = (method, change) => ({
    [method]: async (...args) => {
      const view = await port[method](...args);
      change(view, view.blocks[0]);
      return view;
    }
  });
  // Later paid ownership alone does not establish this particular enable.
  state.head++;
  await assert.rejects(
    recover({
      observeAt: async () => {
        throw new Error('Pruned archive');
      }
    }),
    /Pruned archive/
  );
  await assert.rejects(recover(alter('observe', (_, b) => (b.registration.paid = false))), /Unconfirmed prepaid/);
  const prepaid = structuredClone(state.grant);
  host.cycle();
  assert.deepEqual(state.grant, prepaid);
  assert.equal(state.blocks.get(item.cid).registration.paid, false);
  const events = codecs.builder.buildStorage('System', 'Events').value;
  const foreign = events.dec(proof.events);
  foreign[0].event.value.value.who = cap.serviceAccounts[0];
  await assert.rejects(recover({ finalized: async () => ({ ...proof, events: events.enc(foreign) }) }));
  for (const change of [
    v => (v.blockHash = at(v.head + 1)),
    v => v.head++,
    v => v.nonce--,
    v => (v.renewalAccount = cap.serviceAccounts[0]),
    (_, b) => b.bytes++,
    (_, b) => (b.registration.paid = false),
    (_, b) => (b.registration.own = false),
    (_, b) => (b.registration.recurring = false),
    (_, b) => Object.assign(b, { registration: null, renewal: 'eligible' })
  ])
    await assert.rejects(recover(alter('observeAt', change)));
  for (const change of [
    (_, b) => (b.registration.own = false),
    (_, b) => (b.registration.recurring = false),
    (_, b) => (b.registration.paid = true),
    (_, b) => b.expiresAt--,
    v => v.retention++
  ])
    await assert.rejects(recover(alter('observe', change)));
  await pending();

  const owner = state.registered;
  await assert.rejects(recover(alter('observeAt', () => (state.registered = { ...owner, runtime: '0x' + '22'.repeat(20) }))), /account or runtime/);
  state.registered = owner;
  const session = new AbortController();
  await assert.rejects(recover({ session: session.signal, ...alter('observeAt', () => session.abort()) }), { name: 'AbortError' });
  // A stale or revoked tip arriving after a good historical response cannot
  // advance the journal, even if the first current read looked healthy.
  for (const [change, refusal] of [
    [v => v.head--, /Stale renewal/],
    [v => (v.blockHash = at(v.head + 1)), /Stale renewal/],
    [v => v.nonce++, /Conflicting renewal/],
    [v => v.blocks[0].expiresAt--, /Conflicting renewal/]
  ]) {
    let reads = 0;
    await assert.rejects(
      recover(
        alter('observe', view => {
          if (++reads === 2) change(view);
        })
      ),
      refusal
    );
  }
  const block = state.blocks.get(item.cid);
  const saved = block.registration;
  await assert.rejects(
    recover(
      alter('observeAt', () => {
        state.head++;
        block.registration = null;
      })
    ),
    /Unconfirmed artist/
  );
  await assert.rejects(writer.withdraw(draft), /Reconcile/);
  await assert.rejects(writer.portfolio(), /withdraw/);
  await pending();
  state.head++;
  block.registration = saved;
  assert.equal((await recover()).completed, 2);
  assert.equal((await writer.resume(draft)).reconciling, false);
  const withdrawal = await writer.withdraw(draft);
  assert.ok(withdrawal.waiting === 0 && withdrawal.stops === 1);
  await writer.withdraw(draft, withdrawal.consent);
  assert.equal((await writer.next(draft)).status, 'confirmed');
  assert.equal((await writer.next(draft)).status, 'withdrawn');
  assert.deepEqual(
    state.actions.map(x => x.op),
    ['store', 'enable', 'disable']
  );
  assert.equal(state.signed, 3);
  assert.equal(await writer.portfolio(), null);
});

test('the archive pins the receipt, prepayment and later spent position to separate canonical blocks', async t => {
  const { host, item, plan, recover, tx, proof } = await interrupted(t);
  host.cycle();
  const { who, state } = host;
  const { at: included, height, index } = proof;
  const tip = at(state.head);
  const historical = { at: included, height };
  const content = CID.parse(item.cid);
  const digest = bulletinHex(content.multihash.digest);
  const { builder } = codecs;
  const snapshots = new Map();
  for (const hash of [included, tip]) {
    const paid = hash === included;
    const position = height - 1 + (paid ? 0 : state.retention + 1);
    const values = new Map();
    const put = (pallet, name, value, ...keys) => {
      const field = builder.buildStorage(pallet, name);
      values.set(field.keys.enc(...keys), bulletinHex(field.value.enc(value)));
    };
    put('TransactionStorage', 'RetentionPeriod', state.retention);
    put('TransactionStorage', 'TransactionByContentHash', [position, 0], digest);
    const row = {
      chunk_root: at(302),
      content_hash: digest,
      hashing: { type: 'Blake2b256' },
      cid_codec: BigInt(content.code),
      size: item.bytes,
      extrinsic_index: 0,
      block_chunks: 1,
      meta: { type: paid ? 'Store' : 'Renew' }
    };
    put('TransactionStorage', 'Transactions', [row], position);
    put('DataRenewal', 'Renewals', { account: who.account, recurring: true, paid }, digest);
    put('DataRenewal', 'PermanentStorageUsed', BigInt(item.bytes));
    if (paid) values.set(builder.buildStorage('System', 'Events').keys.enc(), bulletinHex(proof.events));
    snapshots.set(hash, values);
  }
  const grant = builder.buildRuntimeCall('BulletinTransactionStorageApi', 'account_authorization');
  const number = h => '0x' + h.toString(16);
  const rpc = async (method, args) => {
    const [arg, param] = args;
    if (method === 'chain_getFinalizedHead') return tip;
    if (method === 'chain_getBlockHash') return at(arg);
    if (method === 'chain_getHeader') {
      assert.ok(snapshots.has(arg));
      return { number: number(arg === tip ? state.head : height) };
    }
    if (method === 'chain_getBlock') {
      assert.equal(arg, included);
      return { block: { header: { number: number(height), parentHash: at(height - 1) }, extrinsics: [bulletinHex(proof.encoded)] } };
    }
    if (method === 'state_getStorage') {
      const values = snapshots.get(param);
      assert.ok(values?.has(arg));
      return values.get(arg);
    }
    assert.equal(method, 'state_call');
    if (arg === 'Metadata_metadata_at_version') {
      assert.equal(param, bulletinHex(u32.enc(16)));
      assert.ok(snapshots.has(args[2]) || args[2] === at(height - 1));
      return bulletinHex(Option(Bytes()).enc(metadata));
    }
    assert.ok(snapshots.has(args[2]));
    assert.equal(param, bulletinHex(grant.args.enc([who.account])));
    if (arg === 'AccountNonceApi_account_nonce') return bulletinHex(u32.enc(state.nonce));
    assert.equal(arg, 'BulletinTransactionStorageApi_account_authorization');
    return bulletinHex(
      grant.value.enc({
        expires_at: state.grant.expiresAt,
        bytes_allowance: BigInt(grantLimit.bytes),
        bytes_used: BigInt(item.bytes),
        bytes_permanent_used: BigInt(item.bytes),
        transactions_allowance: grantLimit.operations,
        transactions_used: 2
      })
    );
  };
  const adapter = request => archive(request, host.port.session);
  const ops = adapter(rpc);
  await assert.rejects(ops.observeAt(plan, { ...historical, at: tip }), /canonical/);
  await assert.rejects(ops.observeAt(plan, { at: tip, height: state.head + 1 }), /finality/);
  const wrongHeader = adapter((method, args) => (method === 'chain_getHeader' && args[0] === included ? { number: number(height + 1) } : rpc(method, args)));
  await assert.rejects(wrongHeader.observeAt(plan, historical), /historical block/);
  const wrongRuntime = adapter((method, args) =>
    args[0] === 'Metadata_metadata_at_version' && args[2] === included ? bulletinHex(Option(Bytes()).enc(Uint8Array.of(0))) : rpc(method, args)
  );
  await assert.rejects(wrongRuntime.observeAt(plan, historical), /runtime/);
  const first = await ops.observeAt(plan, historical);
  const latest = await ops.observe(plan);
  assert.equal(first.blockHash, included);
  assert.equal(first.blocks[0].registration.paid, true);
  assert.equal(latest.blockHash, tip);
  assert.equal(latest.blocks[0].registration.paid, false);
  assert.equal(latest.blocks[0].expiresAt - first.blocks[0].expiresAt, state.retention + 1);
  const recovered = await recover({
    ...ops,
    finalized: async (pending, _after, signal) => {
      assert.equal(pending, tx);
      return ops.included({ ...historical, index }, signal);
    }
  });
  assert.equal(recovered.completed, 2);
  assert.equal(state.signed, 2);
  assert.equal(state.actions.length, 2);
});
