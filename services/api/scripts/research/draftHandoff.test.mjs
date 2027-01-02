// The same private working copy crosses preparation, authorization and
// reconciliation. All archive, wallet and transaction effects stay in the
// disposable artistHost fixture. Only the encoder runs outside the process.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { artistHost, cap, grantLimit, makeDraft, recordingInput } from './recordingFixture.mjs';
import { artistPreparation } from '../../src/services/artistPublication/draftPreparation.ts';
import { archiveStagedRecording } from '../../src/services/artistPublication/localBackup.ts';
import { recoverArchivedRecording } from '../../src/services/artistPublication/recordingArchive.ts';
import { checkpointHash } from '../../src/services/bulletinCheckpointFiles.ts';
import { configuration } from '../../src/services/artistPublication/ledger.ts';
import { readPublicAsset } from '../../src/services/bulletinPublicAssets.ts';
import { readBulletinMediaPath } from '../../src/services/bulletinGraph.ts';
import { decryptStreamingObject, parseStreamingManifest, verifyStreamingManifest } from '../../src/services/streamingFormat.ts';
import { initializeStreamingNonceLedger } from '../../src/services/streamingNonces.ts';
import { transcodeStreamingAudio } from '../../src/services/streamingTranscoder.ts';

async function space(t, root, id, { generated = false } = {}) {
  const host = artistHost(root, id);
  const { port, who, state } = host;
  await host.init();
  const nonceDirectory = join(root, 'nonces-' + id);
  await initializeStreamingNonceLedger(nonceDirectory);
  const key = randomBytes(32);
  t.after(() => key.fill(0));
  const transcode = t.mock.fn((master, signal) => transcodeStreamingAudio({ master, signal, ffmpegPath: process.env.DOTIFY_TEST_FFMPEG }));
  const custody = { nonceDirectory, deriveKey: () => Buffer.from(key) };
  const prepare = () =>
    artistPreparation(
      root,
      who,
      cap,
      {
        ...custody,
        transcode,
        session: port.session,
        registered: port.registered,
        observe: port.observe,
        finalizedHead: port.finalizedHead
      },
      () => state.clock
    );
  const reopen = (adapter = port) => host.writer(adapter).reopenPreparation(custody);
  const input = await recordingInput(who, Number(id));
  if (generated) {
    input.cover = [];
    Object.assign(input.details.track, { description: 'Recorded together', zone: 'Studio', requiredPersonhood: 'None' });
    input.details.editorial.credits = [{ name: 'Sira', role: 'composer' }];
    input.details.royalties = [{ recipient: who.owner, bps: 10000 }];
    input.details.settlement = { target: 'evm', royaltyBps: 10000, pricePlanck: '1000000000000000000' };
  }
  const draft = await prepare().stage(input);
  const journal = () => readFile(join(configuration(root, who, cap).directory, 'recordings.json'), 'utf8');
  return { ...host, root, custody, input, key, draft, prepare, reopen, transcode, journal };
}

async function complete(artist, months, selected, other) {
  // The protected headroom is a grant requirement, never a set of
  // extra wallet prompts or debits against this recording.
  const total = selected.stores + selected.prepayments;
  assert.equal(selected.operations, total + cap.maxBlocks);
  const held = await artist.reopen();
  assert.equal(held.months, months);
  assert.equal(held.total, total);
  for (let i = held.completed; i < total; i++) {
    assert.deepEqual(await held.next(), { status: 'confirmed', completed: i + 1, total });
  }
  const done = await held.next();
  assert.equal(done.status, 'covered');
  assert.equal(done.actions, total);
  assert.equal(artist.state.grant.remainingTransactions, grantLimit.operations - total);
  assert.equal(await artist.reopen(), null);
  const stats = await artist.writer().portfolio();
  assert.equal(stats.uncovered, 0);
  assert.equal(stats.prepaid * 2, total);
  assert.equal(stats.tracks[0].receipts, done.receipts);
  assert.equal(stats.tracks[0].content, artist.input.scope.contentHash);
  assert.equal(new Set(artist.state.actions.map(a => a.op + a.cid)).size, total);
  assert.equal(artist.state.signed, total);
  assert.equal(artist.transcode.mock.callCount(), 1);
  // A coverage receipt or a key from the original working files alone
  // cannot retire the artist's only copy. A different artist's recovery
  // cannot release this one either.
  const ticket = artist.draft.ticket;
  const retire = proof => artist.prepare().discard(ticket, proof);
  const intact = async () => {
    assert.equal((await artist.prepare().pending()).ticket, ticket);
    assert.deepEqual(await artist.writer().portfolio(), stats);
    assert.equal(artist.state.signed, total);
    assert.equal(artist.transcode.mock.callCount(), 1);
  };
  await assert.rejects(retire(), /preparation unavailable/);
  if (other) await assert.rejects(retire(other), /preparation unavailable/);
  await intact();
  const destination = artist.destination;
  const recorded = await archiveStagedRecording(
    {
      root: artist.root,
      artist: artist.who,
      bounds: cap,
      ticket,
      destination,
      port: artist.port,
      custody: artist.custody
    },
    () => artist.state.clock
  );
  await assert.rejects(retire(recorded), /preparation unavailable/);
  const descriptorFile = join(destination, 'recovery.json');
  const restore = (releaseKey, path = descriptorFile, descriptorSha256 = recorded.descriptorSha256) =>
    recoverArchivedRecording({
      descriptorFile: path,
      descriptorSha256,
      artist: artist.who,
      bounds: cap,
      approved: structuredClone(recorded.approved),
      keyVersion: recorded.keyVersion,
      releaseKey,
      signal: artist.port.session
    });
  const working = join(configuration(artist.root, artist.who, cap).directory, 'recording-draft');
  const hidden = working + '.offline';
  const independentKey = Buffer.from(artist.key);
  let rebuilt;
  await rename(working, hidden);
  try {
    await assert.rejects(restore(Buffer.alloc(32)), /Could not verify/);
    rebuilt = await restore(independentKey);
  } finally {
    independentKey.fill(0);
    await rename(hidden, working);
  }
  assert.equal(rebuilt.id, recorded.approved.id);
  assert.deepEqual(rebuilt.sources(), stats.plan.sources);
  await assert.rejects(retire({ ...rebuilt }), /preparation unavailable/);
  if (!other) {
    // All these copies can rebuild the right song. None qualifies for
    // disposal while uncommitted or dependent on working storage.
    const pending = join(destination, 'recovery.pending');
    const alternate = pending + '.bak';
    await rename(descriptorFile, pending);
    try {
      await copyFile(pending, alternate);
      const abandoned = await restore(artist.key, alternate);
      await assert.rejects(retire(abandoned), /preparation unavailable/);
      await intact();
    } finally {
      await rename(pending, descriptorFile);
      await rm(alternate, { force: true });
    }
    const onNonceDisk = join(artist.custody.nonceDirectory, 'backup.json');
    for (const path of [pending, onNonceDisk]) {
      await copyFile(descriptorFile, path);
      try {
        if (path === pending) await assert.rejects(retire(rebuilt), /preparation unavailable/);
        const transient = await restore(artist.key, path);
        await assert.rejects(retire(transient), /preparation unavailable/);
      } finally {
        await rm(path);
      }
    }
    const change = JSON.parse(await readFile(descriptorFile, 'utf8'));
    const provisionalPlan = join(artist.root, 'working-plan.json');
    await copyFile(change.planFile, provisionalPlan);
    const misleading = join(destination, 'moved-copy.json');
    await writeFile(misleading, JSON.stringify({ ...change, planFile: provisionalPlan }), { flag: 'wx', mode: 0o600 });
    const relocated = await restore(artist.key, misleading, checkpointHash(await readFile(misleading)));
    await assert.rejects(retire(relocated), /preparation unavailable/);
    await intact();
  }
  const audio = join(destination, 'audio', 'objects');
  await rename(audio, audio + '.missing');
  try {
    await assert.rejects(retire(rebuilt), /preparation unavailable/);
    await intact();
  } finally {
    await rename(audio + '.missing', audio);
  }
  await retire(rebuilt);
  assert.equal(await artist.prepare().pending(), null);
  assert.equal(artist.transcode.mock.callCount(), 1);
  assert.equal(artist.state.signed, total);
  // Read a fresh AAC segment from the simulated gateway after retirement.
  const { root } = stats.plan.sources.find(source => source.kind === 'audio');
  const uploaded = artist.input.cover.length > 0;
  assert.deepEqual(
    stats.plan.sources.map(source => source.kind),
    uploaded ? ['audio', 'cover', 'metadata'] : ['audio', 'metadata']
  );
  const release = await readPublicAsset(artist.port.read, stats.plan.sources.at(-1).root, 'release.json', artist.port.session);
  const { assets, ...details } = JSON.parse(release.bytes.toString());
  assert.deepEqual(details, artist.input.details);
  assert.deepEqual(assets, {
    audioCID: uploaded ? 'dotify:enc:v3:key-v3:ipfs://' + root : root,
    coverCID: uploaded ? 'ipfs://' + stats.plan.sources[1].root + '/cover/640.webp' : '',
    encrypted: true,
    keyVersion: artist.input.scope.keyVersion
  });
  const get = path => readBulletinMediaPath(artist.port.read, root, path, 1024 * 1024, artist.port.session);
  const manifest = parseStreamingManifest(await get('manifest.json'));
  verifyStreamingManifest(manifest, artist.key, artist.input.scope);
  const fragment = manifest.renditions[0].segments[0];
  const bytes = decryptStreamingObject(await get(fragment.path), artist.key, manifest, fragment);
  try {
    assert.ok(bytes.length > 8000 && bytes.includes(Buffer.from('moof')));
  } finally {
    bytes.fill(0);
  }
  assert.deepEqual(await artist.writer().portfolio(), stats);
  return rebuilt;
}

test('two returning artists, different terms, a lost reply and cold playback from the approved working copies', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-draft-bridge-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const a = await space(t, root, '11', { generated: true });
  const b = await space(t, root, '22');
  const separate = await realpath(await mkdtemp(join(tmpdir(), 'dotify-independent-backup-')));
  t.after(() => rm(separate, { force: true, recursive: true }));
  a.destination = join(separate, 'first');
  b.destination = join(separate, 'second');
  const grant = a.state.grant;
  a.state.grant = null;
  const [short, ready] = await Promise.all([a.prepare().select(a.draft.ticket, 6), b.prepare().select(b.draft.ticket, 12)]);
  assert.equal(short.status, 'blocked');
  assert.ok(short.review.six.shortfall.operations > 0);
  await ready.decide('hold');
  assert.equal(b.state.signed, 0);
  const recoveredB = await complete(b, 12, ready.review.year);
  assert.equal(a.state.signed, 0);
  assert.equal(a.state.actions.length, 0);
  a.state.grant = grant;
  a.state.head++;
  const saved = await a.prepare().pending();
  assert.deepEqual(saved, a.draft);
  const selected = await a.prepare().select(saved.ticket, 6);
  await selected.decide('hold');
  assert.equal(a.state.signed, 0);
  const first = await a.reopen();
  a.state.refuse = 'declined';
  assert.equal((await first.next()).status, 'declined');
  assert.equal(a.state.signed, 0);
  a.state.refuse = null;
  a.state.disconnect = true;
  assert.equal((await first.next()).status, 'reconcile');
  a.state.disconnect = false;
  assert.equal(a.state.signed, 1);
  await assert.rejects(first.release(), /Reconcile/);
  const before = await a.journal();
  await assert.rejects(a.writer().reopenPreparation({ nonceDirectory: join(root, 'nonces-22'), deriveKey: () => Buffer.from(b.key) }), /handoff unavailable/);
  await assert.rejects(a.reopen({ ...a.port, registered: async () => b.who }), /handoff unavailable/);
  await assert.rejects(a.prepare().discard(saved.ticket), /preparation unavailable/);
  assert.equal(await a.journal(), before);
  assert.equal(first.pending, true);
  const other = await a.reopen();
  // A separate activity advances the account after the lost store.
  // Recovery must retain the newer account floor, beyond the paid nonce.
  a.state.head++;
  a.state.nonce++;
  assert.equal((await first.next()).completed, 1);
  assert.equal(first.pending, false);
  assert.equal(first.completed, 1);
  await assert.rejects(other.next(), /Resume the exact held recording/);
  assert.equal(a.state.signed, 1);
  a.state.head++;
  a.state.nonce--;
  const rolledBack = await a.reopen();
  await assert.rejects(rolledBack.next(), /handoff unavailable/);
  assert.equal(a.state.signed, 1);
  a.state.nonce++;
  a.state.registered = b.who;
  await assert.rejects(first.next(), error => {
    assert.equal(error.message, 'Recording handoff unavailable');
    assert.equal(JSON.stringify(error), '{}');
    return true;
  });
  a.state.registered = a.who;
  a.state.disconnect = true;
  assert.equal((await first.next()).status, 'reconcile');
  a.state.disconnect = false;
  assert.equal(a.state.signed, 2);
  // A test clock jump expires both reviews without moving the test chain.
  // Recovery is read-only until the old transaction has been reconciled.
  a.state.clock = saved.expiresAt;
  const recovery = await a.reopen({
    ...a.port,
    wallet: () => assert.fail('Signed again'),
    broadcast: () => assert.fail('Submitted again')
  });
  assert.equal(recovery.pending, true);
  assert.equal((await recovery.resume()).reconciling, true);
  assert.equal((await recovery.next()).completed, 2);
  assert.equal((await recovery.next()).status, 'review-expired');
  assert.equal(a.state.signed, 2);
  const update = await recovery.resume();
  assert.deepEqual(update.reasons, []);
  await recovery.resume(update.consent);
  await complete(a, 6, selected.review.six, recoveredB);
});

test('withdrawal keeps confirmed storage, waits for prepayment, and cancels just the approved registration', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-draft-withdrawal-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const artist = await space(t, root, '11');
  const { draft, prepare, reopen, state, cycle } = artist;
  const offer = await prepare().select(draft.ticket, 6);
  await offer.decide('hold');
  const held = await reopen();
  assert.equal((await held.next()).completed, 1);
  const stored = await held.withdraw();
  assert.equal(stored.stops, 0);
  assert.ok(stored.consent);
  assert.equal((await held.next()).completed, 2);
  await assert.rejects(held.withdraw(stored.consent));
  const pending = await held.withdraw();
  assert.equal(pending.waiting, 1);
  assert.equal(pending.consent, undefined);
  const other = await reopen();
  cycle();
  state.nonce++;
  const ready = await held.withdraw();
  assert.equal(ready.waiting, 0);
  assert.equal(ready.stops, 1);
  await held.withdraw(ready.consent);
  assert.equal(held.kind, 'withdraw');
  await assert.rejects(other.next(), /Resume the exact held recording/);
  state.nonce--;
  await assert.rejects(held.next(), /handoff unavailable/);
  assert.equal(state.signed, 2);
  state.nonce++;
  assert.equal((await held.next()).completed, 1);
  assert.equal((await held.next()).status, 'withdrawn');
  assert.equal((await prepare().pending()).ticket, draft.ticket);
  assert.deepEqual(
    state.actions.map(action => action.op),
    ['store', 'enable', 'disable']
  );
  assert.equal(state.grant.remainingTransactions, grantLimit.operations - 2);
  assert.equal(state.blocks.size, 1);
  assert.equal(await reopen(), null);
  await prepare().discard(draft.ticket);
  assert.equal(await prepare().pending(), null);
});

test('a publication hold refuses incomplete or conflicting grants before a review, signature or submission', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-draft-grant-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const { draft, port, state, prepare, reopen } = await space(t, root, '11');
  const offer = await prepare().select(draft.ticket, 12);
  assert.equal(offer.retention, state.retention);
  assert.equal(offer.shared, 0);
  await offer.decide('hold');
  const prompts = t.mock.fn(port.wallet);
  const sends = t.mock.fn(port.broadcast);
  for (const change of [
    { grantAbsent: true },
    { authorization: { ...state.grant, remainingTransactions: undefined } },
    { authorization: { ...state.grant, remainingStoreBytes: undefined } },
    { authorization: { ...state.grant, remainingRenewBytes: undefined } }
  ]) {
    const held = await reopen({
      ...port,
      observe: async plan => ({ ...(await port.observe(plan)), ...change }),
      wallet: prompts,
      broadcast: sends
    });
    await assert.rejects(held.resume(), /handoff unavailable/);
    await assert.rejects(held.next(), /handoff unavailable/);
    assert.equal(prompts.mock.callCount(), 0);
    assert.equal(sends.mock.callCount(), 0);
  }
  let reads = 0;
  const changedAtSignature = await reopen({
    ...port,
    observe: async plan => ({ ...(await port.observe(plan)), grantAbsent: ++reads > 1 }),
    wallet: prompts,
    broadcast: sends
  });
  await assert.rejects(changedAtSignature.next(), /handoff unavailable/);
  assert.equal(prompts.mock.callCount(), 1);
  assert.equal(sends.mock.callCount(), 0);
  assert.equal(state.grant.remainingTransactions, grantLimit.operations);
  assert.equal((await reopen()).pending, false);
});

test('a stalled receipt or byte read releases the lock on disconnect without replacing the transaction', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-draft-pending-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const { draft, port, state, prepare, reopen } = await space(t, root, '11');
  await (await prepare().select(draft.ticket, 6)).decide('hold');
  state.disconnect = true;
  assert.equal((await (await reopen()).next()).status, 'reconcile');
  state.disconnect = false;
  async function interrupt(method) {
    const owner = new AbortController();
    const frozen = t.mock.fn(() => {
      owner.abort();
      return new Promise(() => {});
    });
    const attempt = await reopen({ ...port, session: owner.signal, [method]: frozen });
    assert.equal(attempt.pending, true);
    await assert.rejects(attempt.next(), /handoff unavailable/);
    assert.equal(frozen.mock.callCount(), 1);
  }
  await interrupt('finalized');
  await interrupt('read');
  assert.equal((await (await reopen()).next()).completed, 1);
  assert.equal(state.signed, 1);
  assert.equal(state.grant.remainingTransactions, grantLimit.operations - 1);
  state.disconnect = true;
  assert.equal((await (await reopen()).next()).status, 'reconcile');
  state.disconnect = false;
  state.head++;
  await interrupt('observeAt');
  assert.equal((await (await reopen()).next()).completed, 2);
  assert.equal(state.signed, 2);
  assert.equal(state.grant.remainingTransactions, grantLimit.operations - 2);
});

test('the account observation survives a released hold and disposal across both publication paths', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-draft-observation-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const { draft, state, prepare, reopen, who, writer } = await space(t, root, '11');
  const choice = await prepare().select(draft.ticket, 6);
  await choice.decide('hold');
  await (await reopen()).release();
  const other = await makeDraft(root, who, 3);
  t.after(() => {
    other.master.fill(0);
    other.key.fill(0);
  });
  const publish = { kind: 'publish', months: 6 };
  const review = consent => writer().review(other.draft, publish, consent);
  state.nonce--;
  await assert.rejects(review(), /observation|nonce/i);
  await prepare().discard(draft.ticket);
  await assert.rejects(review(), /observation|nonce/i);
  state.nonce++;
  state.head++;
  state.nonce++;
  const price = await review();
  assert.ok((await review(price.consent)).held);
  state.nonce--;
  await assert.rejects(writer().next(other.draft), /observation|nonce/i);
  assert.equal(state.signed, 0);
  await writer().release(other.draft);
  const next = await prepare().stage(await recordingInput(who, 4));
  await assert.rejects(prepare().select(next.ticket, 6), /preparation unavailable/);
  state.nonce++;
  assert.equal((await prepare().select(next.ticket, 6)).status, 'offered');
  assert.equal(state.signed, 0);
});

test('disconnect releases a stalled review and a new session can reopen the same step', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-draft-disconnect-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const { draft, port, state, prepare, reopen } = await space(t, root, '11');
  const choice = await prepare().select(draft.ticket, 6);
  await choice.decide('hold');
  const owner = new AbortController();
  const stalled = await reopen({
    ...port,
    session: owner.signal,
    observe: () => {
      owner.abort();
      return new Promise(() => {});
    }
  });
  await assert.rejects(stalled.resume(), /handoff unavailable/);
  const fresh = await reopen();
  assert.equal(fresh.completed, 0);
  assert.ok((await fresh.resume()).consent);
  assert.equal(state.signed, 0);
  await fresh.release();
});

test('a Host review adapter cannot reserve a direct draft outside preparation', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected transport'));
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-direct-choice-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const host = artistHost(root);
  await host.init();
  const { draft, key } = await makeDraft(root, host.who);
  t.after(() => key.fill(0));
  const choice = { kind: 'publish', months: 12 };
  const proposal = await host.writer().review(draft, choice);
  assert.deepEqual(proposal.reasons, []);
  const { wallet, ...connection } = host.port;
  const adapter = { ...connection, forReview: () => assert.fail() };
  assert.throws(() => host.writer({ ...adapter, wallet }), /Choose one artist wallet/);
  await assert.rejects(host.writer(adapter).review(draft, choice, proposal.consent), /held preparation/);
  assert.equal((await host.writer().review(draft, choice, proposal.consent)).held, true);
  assert.equal(host.state.signed, 0);
});

test('one Host review belongs to the exact held choice and one affordable attempt', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-held-choice-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const artist = await space(t, root, '68');
  const { state, draft, reopen, port } = artist;
  const { wallet: _device, ...connections } = port;
  const forReview = t.mock.fn(() => async () => 'declined');
  const returning = () => reopen({ ...connections, forReview });
  const hold = async months => {
    const offer = await artist.prepare().select(draft.ticket, months);
    assert.equal(offer.status, 'offered');
    const reference = offer.reference();
    assert.match(reference, /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(offer).includes(reference));
    await offer.decide('hold');
    return reference;
  };
  const old = await hold(6);
  const former = await returning();
  const prior = await former.reviewNext(old);
  await (await returning()).release();
  const other = await hold(12);
  await assert.rejects(prior.approve(), /Resume the exact held recording/);
  const revised = await returning();
  assert.equal(revised.months, 12);
  await assert.rejects(revised.reviewNext(old), /handoff unavailable/);
  const change = await revised.reviewNext(other);
  assert.equal(change.months, 12);
  await revised.release();
  const pinned = await hold(6);
  const current = await returning();
  await assert.rejects(current.reviewNext(old), /handoff unavailable/);
  await assert.rejects(current.reviewNext(other), /handoff unavailable/);
  const next = () => current.reviewNext(pinned);
  const before = await artist.journal();
  const one = await next(),
    two = await next();
  assert.ok(Object.isFrozen(one));
  assert.deepEqual(Object.keys(JSON.parse(JSON.stringify(one))).sort(), ['asset', 'bytes', 'completed', 'expiresAt', 'months', 'op', 'status', 'total']);
  assert.ok(!before.includes(pinned));
  assert.equal(await artist.journal(), before);
  await assert.rejects(one.approve(), /handoff unavailable/);
  // Even an obsolete answer consumes the outstanding invitation.
  await assert.rejects(two.approve(), /handoff unavailable/);
  const late = await next();
  state.clock = late.expiresAt;
  assert.equal((await late.approve()).status, 'review-expired');
  const moved = await next();
  state.head += 10;
  await assert.rejects(moved.approve(), /handoff unavailable/);
  const short = await next();
  state.head++;
  const grant = state.grant;
  state.grant = null;
  assert.equal((await short.approve()).status, 'blocked');
  assert.equal((await next()).status, 'blocked');
  state.head++;
  state.grant = grant;
  await assert.rejects(short.approve(), /handoff unavailable/);
  assert.equal(forReview.mock.callCount(), 0);
  assert.equal((await current.next()).status, 'review-required');
  const fresh = await next();
  const [left, right] = await Promise.allSettled([fresh.approve(), fresh.approve()]);
  assert.equal(left.status, 'fulfilled');
  assert.equal(left.value.status, 'declined');
  assert.equal(right.status, 'rejected');
  assert.equal(forReview.mock.callCount(), 1);
  assert.equal(state.signed, 0);
  assert.equal(state.actions.length, 0);
  assert.equal(artist.transcode.mock.callCount(), 1);
  assert.equal(current.completed, 0);
});
