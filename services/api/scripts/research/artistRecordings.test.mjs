import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bytes, Option, u32 } from '@polkadot-api/substrate-bindings';
import { CID } from 'multiformats/cid';
import { BULLETIN_RPC_READ_MS } from '../../src/services/bulletinLimits.ts';
import { bulletinHex } from '../../src/services/bulletinReceipt.ts';
import { archive } from '../../src/services/artistPublication/read.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { artistHost, at, cap, codecs, grantLimit, makeDraft, metadata, start, sum, wire } from './recordingFixture.mjs';
import { configuration, inventory } from '../../src/services/artistPublication/ledger.ts';
import { parts } from '../../src/services/artistPublication/admission.ts';
import { prepareRecording } from '../../src/services/artistPublication/recording.ts';
import { protocol } from '../../src/services/artistPublication/protocol.ts';
import { readBulletinMediaPath } from '../../src/services/bulletinGraph.ts';
import { verifyStreamingManifest, parseStreamingManifest, decryptStreamingObject } from '../../src/services/streamingFormat.ts';

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-artist-recordings-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const publish = { kind: 'publish', months: 6 },
  stop = { kind: 'stop' };
async function hold(writer, draft, choice = publish) {
  const preview = await writer.review(draft, choice);
  assert.equal(preview.held, false);
  assert.deepEqual(preview.reasons, []);
  const approved = await writer.review(draft, choice, preview.consent);
  assert.equal(approved.held, true);
  return approved;
}
async function complete(host, draft) {
  for (let i = 0; i < 500; i++) {
    const current = await host.writer().next(draft);
    if (current.status === 'covered' || current.status === 'stopped') return current;
    assert.equal(current.status, 'confirmed', JSON.stringify(current));
  }
  assert.fail('Unexpected step count');
}
const signal = new AbortController().signal;
async function listen(host, { key, scope, root }) {
  const get = path => readBulletinMediaPath(host.port.read, root, path, 1024 * 1024, signal);
  const manifest = parseStreamingManifest(await get('manifest.json'));
  verifyStreamingManifest(manifest, key, scope);
  const first = manifest.renditions[0];
  const segment = decryptStreamingObject(await get(first.segments[0].path), key, manifest, first.segments[0]);
  assert.ok(segment.length > 8000 && segment.includes(Buffer.from('moof')));
  segment.fill(0);
}

test('two unlisted native artists, refill and exactly one submission after a lost acknowledgement', async t => {
  const dir = await directory(t),
    a = artistHost(dir),
    b = artistHost(dir, '22');
  await Promise.all([a.init(), b.init()]);
  await assert.rejects(a.init(), { code: 'EEXIST' });
  const [one, two] = await Promise.all([makeDraft(dir, a.who), makeDraft(dir, b.who, 2)]);
  const d = one.draft,
    items = parts(d);
  assert.ok(items.length > 20);
  assert.ok(d.sources().some(s => s.kind === 'audio' && s.blocks.length > 15));
  const [p] = await Promise.all([hold(a.writer(), d), hold(b.writer(), two.draft, { kind: 'publish', months: 12 })]);
  assert.equal(p.stores, items.length);
  assert.equal(p.prepayments, items.length);
  assert.equal(p.operations, cap.maxBlocks + items.length * 2);
  assert.equal(p.storeBytes, String(sum(items)));
  assert.equal(p.renewBytes, String(cap.maxBytes + sum(items)));
  assert.equal(a.state.actions.length, 0);
  await assert.rejects(a.writer().next(two.draft), /exact held recording/);
  const both = await Promise.allSettled([a.writer().next(d), a.writer().next(d)]);
  assert.equal(both.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(both.find(r => r.status === 'rejected').reason.code, 'EEXIST');
  const remaining = a.state.grant.remainingTransactions;
  a.state.grant.remainingTransactions = 2;
  const [blocked, done] = await Promise.all([a.writer().next(d), complete(b, two.draft)]);
  assert.deepEqual(blocked, { status: 'blocked', reasons: ['operations'] });
  assert.equal(a.state.actions.length, 1);
  assert.equal(done.status, 'covered');
  assert.equal(done.until, Date.UTC(2027, 7, 31));
  await listen(b, two);
  a.state.grant.remainingTransactions = remaining;
  a.state.clock += 86400001;
  assert.equal((await a.writer().next(d)).status, 'review-expired');
  const resume = await a.writer().resume(d);
  assert.equal(resume.stores, items.length - 1);
  assert.equal(resume.prepayments, items.length);
  await a.writer().resume(d, resume.consent);
  a.state.disconnect = true;
  assert.equal((await a.writer().next(d)).status, 'reconcile');
  a.state.disconnect = false;
  await assert.rejects(a.writer().release(d), /Reconcile/);
  const pending = await a.writer().resume(d);
  assert.equal(pending.reconciling, true);
  assert.ok(!('consent' in pending));
  await assert.rejects(a.writer().resume(d, resume.consent), /Reconcile/);
  assert.equal((await a.writer({ ...a.port, finalized: async () => null }).next(d)).status, 'reconcile');
  assert.equal(a.state.signed, 2);
  const tx = [...a.state.receipts.keys()].at(-1);
  const proof = a.state.receipts.get(tx);
  await assert.rejects(a.writer({ ...a.port, finalized: async () => ({ ...proof, index: 1 }) }).next(d), /succeed/);
  const corrupt = Uint8Array.from(proof.encoded);
  corrupt[44] ^= 1;
  await assert.rejects(a.writer({ ...a.port, finalized: async () => ({ ...proof, encoded: corrupt }) }).next(d), /signature/);
  assert.equal((await a.writer().next(d)).completed, 2);
  const result = await complete(a, d);
  assert.equal(result.status, 'covered');
  assert.equal(a.state.actions.length, items.length * 2);
  assert.equal(a.state.signed, a.state.actions.length);
  assert.equal(new Set(a.state.actions.map(x => x.op + x.cid)).size, a.state.actions.length);
  assert.equal(a.state.grant.remainingRenewBytes, String(grantLimit.bytes - sum(items)));
  assert.equal(a.state.grant.remainingStoreBytes, String(grantLimit.bytes - sum(items)));
  assert.equal(a.state.grant.remainingTransactions, grantLimit.operations - 2 * items.length);
  const log = join(configuration(dir, a.who, cap).directory, 'recordings.json');
  assert.equal((await stat(log)).mode & 0o777, 0o600);
  const journal = await readFile(log, 'utf8');
  assert.ok(!journal.includes(one.key.toString('hex')) && !journal.includes('Test noise') && !journal.includes('encoded'));
  const published = await a.writer().review(d, publish, p.consent);
  assert.ok(published.alreadyEnrolled && !published.held);
  b.state.grant = null;
  await listen(b, two);
  await assert.rejects(listen(b, { ...two, key: one.key }));
  assert.equal(b.state.signed, done.actions);
  t.diagnostic('Distinct parts ' + items.length + ', confirmed wallet calls ' + result.actions + ', interrupted calls re-sent 0');
});

test('one shared cover, prepaid window, recurring debit and artist-approved stop only after the last reference', async t => {
  const dir = await directory(t),
    a = artistHost(dir);
  await a.init();
  const { draft: d } = await makeDraft(dir, a.who);
  const { draft: e } = await makeDraft(dir, a.who, 3);
  const p = await hold(a.writer(), d);
  const first = await complete(a, d);
  assert.equal(first.until, Date.UTC(2027, 1, 28));
  assert.deepEqual((await a.writer().review(d, stop)).reasons, ['first-cycle-pending']);
  const q = await hold(a.writer(), e, { kind: 'publish', months: 12 });
  const cover = d.sources().find(s => s.kind === 'cover').blocks;
  assert.equal(q.shared, cover.length);
  assert.equal(q.stores, parts(e).length - cover.length);
  await complete(a, e);
  const unique = [...new Map([...parts(d), ...parts(e)].map(b => [b.cid, b])).values()];
  assert.equal(unique.length, p.stores + q.stores);
  const portfolio = await a.writer().portfolio();
  assert.equal(portfolio.plan.sources.length, 6);
  assert.equal(portfolio.tracks.length, 2);
  assert.equal(portfolio.tracks[0].receipts, first.receipts);
  assert.equal(portfolio.prepaid, unique.length);
  assert.equal(portfolio.uncovered, 0);
  const after = structuredClone(a.state.grant);
  const calls = a.state.signed;
  a.cycle();
  assert.deepEqual(a.state.grant, after);
  assert.equal((await a.writer().portfolio()).prepaid, 0);
  a.cycle();
  assert.equal(a.state.signed, calls);
  assert.equal(a.state.grant.remainingRenewBytes, String(Number(after.remainingRenewBytes) - sum(unique)));
  assert.equal(a.state.grant.remainingTransactions, after.remainingTransactions - unique.length);
  const closing = await hold(a.writer(), d, stop);
  assert.equal(closing.stops, parts(d).length - cover.length);
  assert.equal((await complete(a, d)).status, 'stopped');
  assert.ok(cover.every(b => a.state.blocks.get(b.cid).registration?.recurring));
  await hold(a.writer(), e, stop);
  assert.equal((await complete(a, e)).status, 'stopped');
  assert.equal(await a.writer().portfolio(), null);
  assert.ok(unique.every(b => a.state.blocks.get(b.cid).registration === null));
  assert.equal(a.state.signed, calls + unique.length);
  t.diagnostic('Shared cover parts ' + q.shared + ', combined distinct parts ' + unique.length);
});

test('a spending review is bound to the artist, all three roots, term, signature and fresh independent counters', async t => {
  const dir = await directory(t),
    a = artistHost(dir),
    b = artistHost(dir, '22');
  await a.init();
  const { draft: d, key, scope, files, release } = await makeDraft(dir, a.who);
  const w = a.writer();
  const cover = structuredClone(release);
  cover.assets.coverCID = cover.assets.audioCID;
  await assert.rejects(
    prepareRecording(scope, { ...files, metadata: [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(cover)) }] }, key, signal),
    /references/
  );
  const corrupt = structuredClone(files);
  corrupt.audio[0].bytes[242] ^= 8;
  await assert.rejects(prepareRecording(scope, corrupt, key, signal));
  await assert.rejects(prepareRecording({ ...scope, runtimeAddress: b.who.runtime }, files, key, signal), /identity/);
  const unknown = Uint8Array.from(metadata);
  unknown[933] ^= 1;
  assert.throws(() => protocol(unknown), /Unknown Bulletin runtime/);
  assert.throws(() => configuration(dir, { ...a.who, account: b.who.account }, cap));
  assert.throws(() => configuration(dir, a.who, { ...cap, serviceAccounts: [a.who.account] }));
  const consent = (await w.review(d, publish)).consent;
  await assert.rejects(w.review(d, { kind: 'publish', months: 12 }, consent), /changed/);
  const initial = a.state.grant;
  for (const [changes, reason] of [
    [{ remainingTransactions: 10 }, 'operations'],
    [{ remainingStoreBytes: '1' }, 'store-bytes'],
    [{ remainingRenewBytes: '1' }, 'renew-bytes'],
    [{ expiresAt: a.state.head + 2 }, 'grant-ending'],
    [null, 'no-grant']
  ]) {
    a.state.grant = changes ? { ...initial, ...changes } : null;
    const q = await w.review(d, publish, consent);
    assert.ok(!q.held && q.reasons.includes(reason), reason);
  }
  a.state.grant = initial;
  a.state.chain = 0n;
  assert.deepEqual((await w.review(d, publish)).reasons, ['chain-renew-bytes']);
  a.state.chain = 1000000000n;
  const first = parts(d)[0].cid;
  a.state.blocks.set(first, { data: d.block(first).bytes, expiresAt: a.state.head + 1000, registration: { own: false, paid: false, recurring: true } });
  assert.deepEqual((await w.review(d, publish)).reasons, ['other-registration']);
  a.state.blocks.clear();
  await hold(w, d);
  a.state.refuse = 'unavailable';
  assert.equal((await w.next(d)).status, 'unavailable');
  a.state.refuse = 'declined';
  assert.equal((await w.next(d)).status, 'declined');
  a.state.refuse = null;
  a.state.tip = 1n;
  await assert.rejects(w.next(d), /extensions/);
  a.state.tip = 0n;
  const signThen = cb =>
    a.writer({
      ...a.port,
      wallet: async request => {
        const encoded = await a.port.wallet(request);
        cb();
        return encoded;
      }
    });
  await assert.rejects(signThen(() => (a.state.registered = b.who)).next(d), /account or runtime changed/);
  a.state.registered = a.who;
  // The held block is immutable. A changed nonce there is contradictory.
  await assert.rejects(signThen(() => a.state.nonce++).next(d), /Finalized observation changed/);
  assert.equal(a.state.actions.length, 0);
  a.state.nonce--;
  // Another spend can legitimately land in a later finalized block.
  const spendWhileSigning = signThen(() => {
    a.state.head++;
    a.state.nonce++;
  });
  assert.equal((await spendWhileSigning.next(d)).status, 'review-changed');
  assert.equal((await signThen(() => (a.state.head += 35)).next(d)).status, 'review-changed');
  assert.equal((await signThen(() => (a.state.grant = null)).next(d)).status, 'blocked');
  assert.equal(a.state.actions.length, 0);
  await w.release(d);
  await assert.rejects(w.next(d), /held recording/);
});

test('only the final pre-send check can release a pending fingerprint without a receipt', async t => {
  const dir = await directory(t),
    a = artistHost(dir),
    b = artistHost(dir, '22');
  await a.init();
  const { draft } = await makeDraft(dir, a.who);
  const w = a.writer();
  await hold(w, draft);
  // The job has now been written to the private journal but no broadcast
  // has been attempted. Read that journal to fail exactly that identity check.
  const root = configuration(dir, a.who, cap).directory;
  for (const change of ['switch', 'unavailable', 'expired', 'renewal', 'head']) {
    let sawPending = false;
    let broadcasts = 0;
    const remaining = a.state.grant.remainingTransactions;
    const adapter = a.writer({
      ...a.port,
      broadcast: async body => {
        broadcasts++;
        await a.port.broadcast(body);
      },
      registered: async () => {
        const state = JSON.parse(await readFile(join(root, 'recordings.json'), 'utf8'));
        if (state.open.pending) {
          sawPending = true;
          if (change === 'switch') return b.who;
          if (change === 'unavailable') throw new Error('registration read interrupted');
          if (change === 'expired') a.state.clock = state.open.expires;
          else {
            // A recurring debit moves finality without changing the artist nonce.
            a.state.head++;
            if (change === 'renewal') a.state.grant.remainingTransactions = 1;
          }
        }
        return a.who;
      }
    });
    if (change === 'expired') assert.equal((await adapter.next(draft)).status, 'review-expired');
    else if (change === 'renewal' || change === 'head') assert.equal((await adapter.next(draft)).status, 'review-changed');
    else await assert.rejects(adapter.next(draft), /changed|interrupted/);
    assert.ok(sawPending);
    assert.equal(broadcasts, 0);
    assert.equal(a.state.actions.length, 0);
    if (change === 'renewal') {
      assert.deepEqual(await w.next(draft), { status: 'blocked', reasons: ['operations'] });
      a.state.grant.remainingTransactions = remaining;
      a.state.head++;
    }
    const review = await w.resume(draft);
    assert.equal(review.reconciling, false);
    assert.equal(review.completed, 0);
    await w.resume(draft, review.consent);
  }
  assert.equal((await w.next(draft)).status, 'confirmed');
  assert.equal(a.state.actions.length, 1);
});

test('a late final head cannot send after a session change, timeout or expired review', async t => {
  const dir = await directory(t),
    a = artistHost(dir);
  await a.init();
  const { draft } = await makeDraft(dir, a.who);
  const w = a.writer();
  await hold(w, draft);
  const broadcast = t.mock.fn(a.port.broadcast);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const cause of ['switch', 'timeout', 'expired']) {
    const session = new AbortController();
    const waiting = Promise.withResolvers();
    const reply = Promise.withResolvers();
    const attempt = a
      .writer({
        ...a.port,
        session: session.signal,
        broadcast,
        finalizedHead: signal => {
          waiting.resolve(signal);
          return reply.promise; // An archive ignoring cancellation.
        }
      })
      .next(draft);
    const signal = await waiting.promise;
    if (cause === 'expired') {
      a.state.clock += 86400000;
      reply.resolve(at(a.state.head));
      assert.equal((await attempt).status, 'review-expired');
    } else {
      if (cause === 'switch') session.abort(new Error('account switched'));
      else t.mock.timers.tick(BULLETIN_RPC_READ_MS);
      await assert.rejects(attempt, cause === 'switch' ? /account switched/ : { name: 'TimeoutError' });
      assert.ok(signal.aborted);
      reply.resolve(at(a.state.head));
    }
    const review = await w.resume(draft);
    assert.ok(!review.reconciling && !review.completed);
    assert.equal(broadcast.mock.callCount(), 0);
    await w.resume(draft, review.consent);
  }
  t.mock.timers.reset();
  assert.equal((await w.next(draft)).status, 'confirmed');
  assert.equal(a.state.actions.length, 1);
});

test('a shorter retention window needs new consent even when all other limits still fit', async t => {
  const dir = await directory(t),
    a = artistHost(dir);
  await a.init();
  const { draft } = await makeDraft(dir, a.who);
  const w = a.writer();
  const current = await hold(w, draft);
  assert.equal(current.retention, 1024);
  const stale = await w.resume(draft);
  const changing = a.writer({
    ...a.port,
    wallet: async request => {
      const signed = await a.port.wallet(request);
      a.state.retention = 512;
      return signed;
    }
  });
  const blocked = { status: 'blocked', reasons: ['retention-changed'] };
  assert.deepEqual(await changing.next(draft), blocked);
  assert.deepEqual(await w.next(draft), blocked);
  assert.equal(a.state.signed, 1);
  assert.equal(a.state.actions.length, 0);
  await assert.rejects(w.resume(draft, stale.consent), /review/);
  const fresh = await w.resume(draft);
  assert.equal(fresh.retention, 512);
  await w.resume(draft, fresh.consent);
  assert.equal((await w.next(draft)).status, 'confirmed');
  a.state.retention = 384;
  assert.deepEqual(await w.next(draft), blocked);
  assert.equal(a.state.actions.length, 1);
});

test('a sibling outage does not block retirement and a shared cover is never touched', async t => {
  const dir = await directory(t),
    a = artistHost(dir);
  await a.init();
  const { draft: d } = await makeDraft(dir, a.who);
  const { draft: e } = await makeDraft(dir, a.who, 3);
  const w = a.writer();
  await hold(w, d);
  await complete(a, d);
  await hold(w, e);
  await complete(a, e);
  a.cycle();
  const cover = d
    .sources()
    .find(s => s.kind === 'cover')
    .blocks.map(b => b.cid);
  const own = parts(d)
    .map(b => b.cid)
    .filter(cid => !cover.includes(cid));
  const other = parts(e).find(b => !cover.includes(b.cid)).cid;
  const before = a.state.actions.length;
  a.state.blocks.get(other).registration = null;
  const first = a.state.blocks.get(own[0]);
  first.registration.own = false;
  await assert.rejects(w.review(d, stop), /lost its registration/);
  first.registration = null;
  a.state.blocks.delete(own[1]);
  const uncertain = a.writer({
    ...a.port,
    observe: async plan => {
      const view = await a.port.observe(plan);
      const missing = view.blocks.find(b => b.cid === own[1]);
      delete missing.absenceConfirmed;
      return view;
    }
  });
  await assert.rejects(uncertain.review(d, stop), /lost its registration/);
  const accepted = await hold(w, d, stop);
  assert.equal(accepted.stops, own.length - 2);
  assert.equal((await w.next(d)).status, 'confirmed');
  a.state.blocks.get(own[3]).registration = null;
  assert.deepEqual(await w.next(d), { status: 'blocked', reasons: ['position-changed'] });
  const smaller = await w.resume(d);
  assert.equal(smaller.stops, own.length - 4);
  await w.resume(d, smaller.consent);
  assert.equal((await complete(a, d)).status, 'stopped');
  assert.deepEqual(
    a.state.actions.slice(before).map(action => action.cid),
    own.filter((_, index) => index === 2 || index > 3)
  );
  assert.ok(cover.every(cid => a.state.blocks.get(cid).registration.recurring));
  const left = await w.portfolio();
  assert.equal(left.tracks.length, 1);
  assert.equal(left.uncovered, 1);
});

test('wrong bytes, incomplete statuses and a lost renewal never certify a recording', async t => {
  const dir = await directory(t),
    a = artistHost(dir);
  await a.init();
  const { draft: d } = await makeDraft(dir, a.who);
  const w = a.writer();
  const view = modifier =>
    a.writer({
      ...a.port,
      observe: async p => {
        const v = await a.port.observe(p);
        modifier(v);
        return v;
      }
    });
  await assert.rejects(view(v => v.blocks.pop()).review(d, publish));
  await assert.rejects(view(v => v.blocks[0].bytes++).review(d, publish));
  await assert.rejects(view(v => (v.genesis = at(1))).review(d, publish));
  await assert.rejects(view(v => (v.blocks[0].state = 'unknown')).review(d, publish));
  const q = await hold(w, d);
  a.state.corrupt = true;
  await assert.rejects(w.next(d), /bytes differ/);
  assert.equal(a.state.actions.length, 1);
  a.state.corrupt = false;
  assert.equal((await w.next(d)).completed, 1);
  const first = parts(d)[0].cid;
  for (let i = 1; i < q.stores + q.prepayments; i++) assert.equal((await w.next(d)).status, 'confirmed');
  a.state.corrupt = true;
  await assert.rejects(w.next(d), /Cold storage/);
  a.state.corrupt = false;
  const saved = a.state.blocks.get(first).registration;
  a.state.blocks.get(first).registration = null;
  await assert.rejects(w.next(d), /coverage/);
  a.state.blocks.get(first).registration = saved;
  assert.equal((await w.next(d)).status, 'covered');
  assert.equal(a.state.actions.length, q.stores * 2);
  assert.equal(a.state.signed, q.stores * 2);
});

test('the archive adapter pins finalized identity, counters, positions, receipt location and runtime metadata', async t => {
  const dir = await directory(t),
    a = artistHost(dir);
  await a.init();
  const { draft } = await makeDraft(dir, a.who);
  const w = a.writer();
  await hold(w, draft);
  for (let i = 0; i < 2; i++) await w.next(draft);
  const { state, who } = a,
    { account } = who;
  const target = parts(draft)[0],
    cid = CID.parse(target.cid);
  const content_hash = bulletinHex(cid.multihash.digest);
  const [tx, proof] = [...state.receipts].at(-1);
  const { builder } = codecs;
  const values = new Map();
  function put(pallet, name, value, ...keys) {
    const storage = builder.buildStorage(pallet, name);
    values.set(storage.keys.enc(...keys), bulletinHex(storage.value.enc(value)));
  }
  put('TransactionStorage', 'RetentionPeriod', state.retention);
  put('DataRenewal', 'PermanentStorageUsed', BigInt(target.bytes));
  put('TransactionStorage', 'TransactionByContentHash', [state.head - 1, 0], content_hash);
  put(
    'TransactionStorage',
    'Transactions',
    [
      {
        chunk_root: at(745),
        content_hash,
        hashing: { type: 'Blake2b256' },
        cid_codec: BigInt(cid.code),
        size: target.bytes,
        extrinsic_index: 0,
        block_chunks: 1,
        meta: { type: 'Store' }
      }
    ],
    state.head - 1
  );
  put('DataRenewal', 'Renewals', { account, recurring: true, paid: true }, content_hash);
  values.set(builder.buildStorage('System', 'Events').keys.enc(), bulletinHex(proof.events));
  const grant = builder.buildRuntimeCall('BulletinTransactionStorageApi', 'account_authorization');
  const reading = grant.value.enc({
    expires_at: state.grant.expiresAt,
    bytes_allowance: BigInt(grantLimit.bytes),
    bytes_used: BigInt(target.bytes),
    bytes_permanent_used: BigInt(target.bytes),
    transactions_allowance: grantLimit.operations,
    transactions_used: 2
  });
  const number = '0x' + state.head.toString(16);
  const rpc = async (method, args) => {
    const [arg, param] = args;
    if (method === 'chain_getFinalizedHead') return proof.at;
    if (method === 'chain_getHeader') return { number };
    if (method === 'chain_getBlockHash') return at(arg);
    if (method === 'chain_getBlock') return { block: { header: { number, parentHash: at(state.head - 1) }, extrinsics: [bulletinHex(proof.encoded)] } };
    if (method === 'state_getStorage') {
      assert.equal(param, proof.at);
      return values.get(arg) ?? null;
    }
    assert.equal(method, 'state_call');
    if (arg === 'Metadata_metadata_at_version') {
      assert.equal(param, bulletinHex(u32.enc(16)));
      return bulletinHex(Option(Bytes()).enc(metadata));
    }
    assert.equal(args[2], proof.at);
    assert.equal(param, bulletinHex(grant.args.enc([account])));
    if (arg === 'AccountNonceApi_account_nonce') return bulletinHex(u32.enc(state.nonce));
    assert.equal(arg, 'BulletinTransactionStorageApi_account_authorization');
    return bulletinHex(reading);
  };
  const ops = archive(rpc, signal);
  assert.equal(await ops.finalizedHead(signal), proof.at);
  await assert.rejects(ops.finalizedHead(AbortSignal.abort()), { name: 'AbortError' });
  await assert.rejects(archive(async () => '0x1234', signal).finalizedHead(signal));
  const plan = inventory(configuration(dir, who, cap), draft.sources());
  const view = await ops.observe(plan);
  assert.equal(view.nonce, state.nonce);
  const missing = view.blocks.find(block => block.state === 'missing');
  assert.equal(missing.absenceConfirmed, true);
  put('DataRenewal', 'Renewals', { account, recurring: true, paid: false }, bulletinHex(CID.parse(missing.cid).multihash.digest));
  assert.equal((await ops.observe(plan)).blocks.find(block => block.cid === missing.cid).absenceConfirmed, false);
  assert.equal(view.blocks.length, parts(draft).length);
  assert.deepEqual(view.authorization, state.grant);
  const found = view.blocks.find(b => b.cid === target.cid);
  assert.ok(found.registration?.own && found.registration.paid && found.registration.recurring);
  assert.equal(found.expiresAt, state.head - 1 + state.retention);
  // The expiry boundary and the disappearance of a registration are separate observations.
  put('TransactionStorage', 'RetentionPeriod', 1);
  const expiring = async () => (await ops.observe(plan)).blocks.find(block => block.cid === target.cid);
  const stillRegistered = await expiring();
  assert.equal(stillRegistered.state, 'expired');
  assert.equal(stillRegistered.absenceConfirmed, false);
  values.delete(builder.buildStorage('DataRenewal', 'Renewals').keys.enc(content_hash));
  const retired = await expiring();
  assert.equal(retired.state, 'expired');
  assert.equal(retired.absenceConfirmed, true);
  const hint = { height: state.head, index: 0, at: proof.at };
  const included = await ops.included(hint);
  const point = { head: state.head - 1, blockHash: at(state.head - 1), nonce: state.nonce - 1 };
  const request = wire.request(account, point, { cid: target.cid, op: 'enable' }, draft.block(target.cid));
  wire.inclusion(request, tx, included);
  await assert.rejects(ops.included({ ...hint, at: at(145) }), /canonical/);
  await assert.rejects(ops.included({ ...hint, height: state.head + 1 }), /finality/);
  await assert.rejects(ops.included({ ...hint, index: 1 }));
  const failed = archive(
    (method, args) => (args[0] === 'Metadata_metadata_at_version' ? bulletinHex(Option(Bytes()).enc(Uint8Array.of(0))) : rpc(method, args)),
    signal
  );
  await assert.rejects(failed.observe(plan), /runtime/);
});

test('withdrawal after partial publication only retires accepted registrations after prepayment clears', async t => {
  const dir = await directory(t),
    a = artistHost(dir);
  await a.init();
  const { draft: d } = await makeDraft(dir, a.who);
  const w = a.writer();
  await hold(w, d);
  for (let i = 0; i < 3; i++) assert.equal((await w.next(d)).status, 'confirmed');
  await assert.rejects(w.portfolio(), /withdraw/);
  const preview = await w.withdraw(d);
  assert.equal(preview.stops, 1);
  assert.equal(preview.waiting, 1);
  await assert.rejects(w.withdraw(d, preview.consent), /prepaid/);
  a.cycle();
  a.state.grant = null;
  const now = await w.withdraw(d);
  assert.equal(now.waiting, 0);
  await w.withdraw(d, now.consent);
  await assert.rejects(w.release(d), /Reconcile/);
  assert.equal((await w.next(d)).status, 'confirmed');
  assert.equal((await w.next(d)).status, 'withdrawn');
  assert.equal(await w.portfolio(), null);
  assert.equal(a.state.actions.length, 4);
  assert.deepEqual(
    a.state.actions.map(x => x.op),
    ['store', 'enable', 'store', 'disable']
  );
});
