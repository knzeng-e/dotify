import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { artistHost, cap, makeDraft } from './recordingFixture.mjs';
import { prepareRecording, prepareStudioRecording } from '../../src/services/artistPublication/recording.ts';
import { configuration, recoverRecordingVersions } from '../../src/services/artistPublication/ledger.ts';
import { parts } from '../../src/services/artistPublication/admission.ts';
import { estimateRecording } from '../../src/services/artistPublication/estimate.ts';
import { watchRecordings } from '../../src/services/artistPublication/watch.ts';

const six = { kind: 'publish', months: 6 };
async function setup(t, sharedRoot, runtime = '11') {
  const root = sharedRoot ?? (await mkdtemp(join(tmpdir(), 'dotify-studio-rate-')));
  if (!sharedRoot) t.after(() => rm(root, { force: true, recursive: true }));
  const a = artistHost(root, runtime);
  await a.init();
  const { directory } = configuration(root, a.who, cap);
  const path = join(directory, 'recordings.json');
  const draft = async (seed, cover, layout) => {
    const { scope, files, key, master, release } = await makeDraft(root, a.who, seed);
    try {
      return await prepareStudioRecording(
        scope,
        { audio: files.audio, cover: cover ? files.cover : [] },
        key,
        a.port.session,
        assets => ({ ...release, assets }),
        layout
      );
    } finally {
      master.fill(0);
      key.fill(0);
    }
  };
  return { ...a, root, path, draft, clock: () => a.state.clock };
}
async function finish(a, draft, choice) {
  const review = await a.writer().review(draft, choice);
  assert.deepEqual(review.reasons, []);
  assert.equal((await a.writer().review(draft, choice, review.consent)).held, true);
  for (let i = 0; i < 500; i++) {
    const result = await a.writer().next(draft);
    if (result.status !== 'confirmed') return result;
  }
  assert.fail('Unexpected step count');
}
test('a generated cover has no separate store or renewal, survives reopen and never hides a lost uploaded cover', async t => {
  const a = await setup(t);
  const bare = await a.draft(1, false, 'rendition-pack-v1');
  const standard = await a.draft(2, true);
  const bareCount = parts(bare).length;
  const receipt = await finish(a, bare, six);
  assert.equal(receipt.status, 'covered');
  assert.equal(receipt.actions, bareCount * 2);
  assert.deepEqual(
    (await a.writer().portfolio()).plan.sources.map(s => s.kind),
    ['audio', 'metadata']
  );
  assert.equal((await finish(a, standard, six)).status, 'covered');
  const originals = await readFile(a.path, 'utf8');
  const snapshot = JSON.parse(originals);
  const [first, second] = snapshot.tracks;
  assert.equal(first.sources.length, 2);
  assert.equal(second.sources.length, 3);
  assert.equal((await watchRecordings(a.root, a.who, cap, a.port, a.clock)).coverage, 'complete');
  const count = a.state.signed;
  for (const damage of [
    ([x]) => {
      x.sources[1].id = x.sources[1].id.replace('metadata-no-cover:', 'metadata:');
    },
    ([, x]) => {
      x.sources.splice(1, 1);
    },
    ([, x]) => {
      x.sources.splice(1, 1);
      x.sources[1].id = x.sources[1].id.replace('metadata:', 'metadata-no-cover:');
    },
    ([x, y]) => {
      x.sources[1].root = y.sources[2].root;
      x.sources[1].blocks = y.sources[2].blocks;
    },
    ([x, y]) => {
      x.sources.push(y.sources[1]);
    }
  ]) {
    const changed = structuredClone(snapshot);
    damage(changed.tracks);
    await writeFile(a.path, JSON.stringify(changed));
    await assert.rejects(a.writer().portfolio());
    assert.equal(a.state.signed, count);
  }
  await writeFile(a.path, originals);
  const beforeRenewals = first.until - 29 * 24 * 60 * 60 * 1000;
  while (a.state.clock + 6000 * (a.state.retention + 1) <= beforeRenewals) {
    a.cycle();
    a.state.clock += 6000 * (a.state.retention + 1);
  }
  a.state.clock = beforeRenewals;
  const term = await a.writer().extend(first.content, 6);
  assert.deepEqual(term.reasons, []);
  const extension = await a.writer().extend(first.content, 6, term);
  assert.equal(extension.updated, true);
  const reopened = (await a.writer().portfolio()).tracks[0];
  assert.equal(reopened.receipts, first.receipts);
  assert.equal(reopened.until, term.until);
  assert.equal((await watchRecordings(a.root, a.who, cap, a.port, a.clock)).coverage, 'complete');
  assert.equal(a.state.signed, count);
  assert.equal((await finish(a, bare, { kind: 'stop' })).status, 'stopped');
  assert.deepEqual((await a.writer().portfolio()).plan.sources, second.sources);
});

const unavailable = error => error.message === 'Recording estimate unavailable' && !error.cause;
const estimate = (a, d, options = {}, clock = a.clock) => estimateRecording(a.root, a.who, cap, d, { ...a.port, ...options }, clock);
test('two artists budgeting the same master keep grants, readers and journals separate', async t => {
  const a = await setup(t);
  const b = await setup(t, a.root, '22');
  const first = await a.draft(1, false);
  const second = await b.draft(1, false);
  assert.equal(first.scope.contentHash, second.scope.contentHash);
  assert.notEqual(first.id, second.id);
  const original = await Promise.all([readFile(a.path), readFile(b.path)]);
  b.state.grant = null;
  const [funded, withoutGrant] = await Promise.all([estimate(a, first), estimate(b, second)]);
  for (const period of ['six', 'year']) {
    assert.deepEqual(funded[period].reasons, []);
    const denied = withoutGrant[period];
    assert.ok(denied.reasons.includes('no-grant'));
    assert.equal(denied.shortfall.operations, denied.forecast.operations);
    assert.equal(denied.shortfall.storeBytes, denied.opening.storeBytes);
    assert.equal(denied.shortfall.renewBytes, denied.forecast.renewBytes);
  }
  let reads = 0;
  const observe = async () => {
    reads++;
    assert.fail('wrong artist');
  };
  await assert.rejects(estimate(a, second, { observe }), unavailable);
  await assert.rejects(estimate(b, first, { observe }), unavailable);
  await assert.rejects(estimate(a, first, { ...b.port, observe }), unavailable);
  await assert.rejects(estimate(b, second, { ...a.port, observe }), unavailable);
  assert.equal(reads, 0);
  assert.equal(a.state.signed + b.state.signed, 0);
  assert.deepEqual(await Promise.all([readFile(a.path), readFile(b.path)]), original);
});

test('a contradictory grant after a recording quote blocks signing and dispatch independently', async t => {
  const a = await setup(t);
  const draft = await a.draft(1, true);
  const review = await a.writer().review(draft, six);
  assert.ok((await a.writer().review(draft, six, review.consent)).held);
  let submissions = 0;
  for (const phase of ['before', 'after']) {
    const writer = a.writer({
      ...a.port,
      async observe(plan, signal) {
        const view = await a.port.observe(plan, signal);
        if (phase === 'before' || a.state.signed) view.grantAbsent = true;
        return view;
      },
      async broadcast() {
        submissions++;
      }
    });
    await assert.rejects(writer.next(draft), { code: 'ERR_ASSERTION' });
    assert.equal(a.state.signed, phase === 'before' ? 0 : 1);
    assert.equal(submissions, 0);
    const held = await a.writer().resume(draft);
    assert.equal(held.completed, 0);
    assert.equal(held.reconciling, false);
  }
});

test('legacy enrollment needs exact authenticated artwork and audio before costs or renewals can rely on it', async t => {
  const a = await setup(t);
  const { scope, files, release, key, master } = await makeDraft(a.root, a.who, 1);
  t.after(() => {
    key.fill(0);
    master.fill(0);
  });
  // Older stored manifests could carry uppercase hex digits and an empty
  // preview field alongside two explicit registration references.
  release.track.contentHash = '0x' + scope.contentHash.slice(2).toUpperCase();
  release.assets.previewCID = '';
  files.metadata[0].bytes = Buffer.from(JSON.stringify(release));
  const old = await prepareRecording(scope, files, key, a.port.session);
  await assert.rejects(
    prepareRecording(
      scope,
      {
        ...files,
        metadata: [
          { path: 'release.json', bytes: Buffer.from(JSON.stringify({ ...release, assets: { ...release.assets, previewCID: release.assets.audioCID } })) }
        ]
      },
      key,
      a.port.session
    ),
    /references/
  );
  const other = await a.draft(2, false);
  await finish(a, old, six);
  const original = JSON.parse(await readFile(a.path, 'utf8'));
  const paid = a.state.signed;
  const legacy = structuredClone(original);
  delete legacy.tracks[0].keyVersion;
  const recover = (...drafts) => recoverRecordingVersions(a.root, a.who, cap, drafts, a.clock);
  for (const damaged of [true, false]) {
    const copy = structuredClone(legacy);
    const audio = copy.tracks[0].sources[0];
    const child = audio.blocks.findIndex(b => b.cid !== audio.root);
    assert.ok(child >= 0);
    if (damaged) audio.blocks.splice(child, 1);
    const before = JSON.stringify(copy);
    await writeFile(a.path, before);
    let observations = 0;
    await assert.rejects(
      estimate(a, other, {
        observe() {
          observations++;
          assert.fail();
        }
      }),
      unavailable
    );
    assert.equal(observations, 0);
    await assert.rejects(a.writer().portfolio(), /Verify the original files/);
    await assert.rejects(recover(other), /original files/);
    await assert.rejects(recover(old, other));
    await assert.rejects(recover(old, old), /Duplicate/);
    if (damaged) await assert.rejects(recover(old), /inventory changed/);
    assert.equal(await readFile(a.path, 'utf8'), before);
  }
  await recover(old);
  assert.deepEqual(JSON.parse(await readFile(a.path, 'utf8')), original);
  assert.equal((await estimate(a, other)).existingTracks, 1);
  assert.equal((await a.writer().review(old, six)).alreadyEnrolled, true);
  assert.equal(a.state.signed, paid);
});

test('one current observation compares two artist terms and exactly matches independent reviews without a hold', async t => {
  const a = await setup(t);
  const draft = await a.draft(1, true);
  const original = await readFile(a.path);
  let observations = 0,
    authorities = 0,
    heads = 0;
  const report = await estimate(a, draft, {
    registered: async () => {
      authorities++;
      return a.who;
    },
    observe: async (plan, signal) => {
      observations++;
      signal.throwIfAborted();
      return a.port.observe(plan);
    },
    finalizedHead: async () => {
      heads++;
      return a.port.finalizedHead();
    },
    wallet() {
      assert.fail('No wallet in a quote');
    },
    broadcast() {
      assert.fail('No transaction in a quote');
    }
  });
  assert.deepEqual([observations, authorities, heads], [1, 3, 1]);
  assert.equal(report.head, a.state.head);
  assert.equal(report.checkedAt, a.state.clock);
  assert.equal(report.uploadedCover, true);
  assert.equal(report.blocks, parts(draft).length);
  assert.equal(report.existingTracks, 0);
  assert.deepEqual(report.reserve, { operations: cap.maxBlocks, renewBytes: String(cap.maxBytes) });
  for (const term of [report.six, report.year]) {
    const approval = await a.writer().review(draft, { kind: 'publish', months: term.months });
    for (const key of Object.keys(term.opening)) assert.equal(term.opening[key], approval[key]);
    assert.deepEqual(term.forecast, approval.term);
    assert.deepEqual(term.reasons, []);
    assert.deepEqual(term.shortfall, { operations: 0, storeBytes: '0', renewBytes: '0', needsLongerGrant: false });
  }
  assert.ok(report.year.forecast.operations > report.six.forecast.operations);
  const encoded = JSON.stringify(report);
  for (const value of [
    draft.id,
    draft.scope.contentHash,
    a.who.account,
    a.who.owner,
    a.who.runtime,
    ...parts(draft).map(p => p.cid),
    'consent',
    'receipt',
    'private',
    'nonce',
    'blockHash'
  ])
    assert.ok(!encoded.includes(value));
  assert.deepEqual(await readFile(a.path), original);
  assert.deepEqual(a.state.actions, []);
  assert.equal(a.state.signed, 0);

  const full = a.state.grant;
  const budget = report.six.forecast;
  a.state.grant = {
    ...full,
    remainingTransactions: budget.operations,
    remainingStoreBytes: report.six.opening.storeBytes,
    remainingRenewBytes: budget.renewBytes,
    expiresAt: budget.throughBlock + 1
  };
  const limited = await estimate(a, draft);
  assert.deepEqual(limited.six.reasons, []);
  assert.deepEqual(limited.year.reasons, ['term-operations', 'term-renew-bytes', 'term-grant-ending']);
  assert.deepEqual(limited.year.shortfall, {
    operations: report.year.forecast.operations - budget.operations,
    storeBytes: '0',
    renewBytes: String(BigInt(report.year.forecast.renewBytes) - BigInt(budget.renewBytes)),
    needsLongerGrant: true
  });
  for (const denied of [null, { ...full, expiresAt: a.state.head }]) {
    a.state.grant = denied;
    const { six } = await estimate(a, draft);
    assert.ok(six.reasons.length);
    assert.deepEqual(six.shortfall, {
      operations: budget.operations,
      storeBytes: report.six.opening.storeBytes,
      renewBytes: budget.renewBytes,
      needsLongerGrant: true
    });
  }
  a.state.grant = full;
  a.state.chain = 0n;
  const blocked = await estimate(a, draft);
  assert.deepEqual(blocked.six.reasons, ['chain-renew-bytes']);
  assert.deepEqual(blocked.six.shortfall, report.six.shortfall);
  assert.deepEqual(await readFile(a.path), original);
});

test('one artist can compare a later recording without double-counting shared blocks or reserving a second publication', async t => {
  const a = await setup(t);
  const first = await a.draft(1, true);
  const next = await a.draft(2, true);
  const different = await a.draft(3, false);
  assert.equal((await finish(a, first, six)).status, 'covered');
  a.cycle();
  const paid = a.state.signed;
  const report = await estimate(a, next);
  const shared = new Set(parts(first).map(b => b.cid));
  const distinct = parts(next).filter(b => !shared.has(b.cid));
  assert.equal(report.existingTracks, 1);
  assert.ok(report.six.shared > 0);
  assert.equal(report.six.opening.stores, distinct.length);
  assert.equal(report.six.opening.prepayments, distinct.length);
  assert.equal(report.six.shared + distinct.length, report.blocks);
  const restart = await estimate(a, different);
  assert.equal(restart.uploadedCover, false);
  const expected = await a.writer().review(next, six);
  assert.deepEqual(report.six.forecast, expected.term);
  await assert.rejects(estimate(a, first), unavailable);
  assert.equal((await a.writer().review(next, six, expected.consent)).held, true);
  const held = await readFile(a.path);
  await assert.rejects(estimate(a, different), unavailable);
  await assert.rejects(estimate(a, next), unavailable);
  assert.deepEqual(await readFile(a.path), held);
  assert.equal(a.state.signed, paid);
});

test('estimation and review require the authenticated files even when a caller copies an approved identity', async t => {
  const a = await setup(t);
  const d = await a.draft(1, false);
  const original = await readFile(a.path);
  let observations = 0;
  const observe = async plan => {
    observations++;
    return a.port.observe(plan);
  };
  const forged = Object.freeze({
    ...d,
    block() {
      assert.fail('Unverified files must never be opened');
    }
  });
  await assert.rejects(estimate(a, forged, { observe }), unavailable);
  await assert.rejects(a.writer().review(forged, six), /prepared recording/i);
  assert.equal(observations, 0);
  assert.deepEqual(await readFile(a.path), original);
  assert.equal(a.state.signed, 0);
});

test('identity change, stale or partial archive responses and expired sessions cannot yield a price or a second call', async t => {
  const a = await setup(t);
  const d = await a.draft(1, false);
  const original = await readFile(a.path);
  const denied = async fn =>
    assert.rejects(
      estimate(a, d, {
        observe: async plan => {
          const view = await a.port.observe(plan);
          fn(view);
          return view;
        }
      }),
      unavailable
    );
  for (const change of [
    v => v.blocks.pop(),
    v => v.blocks.push(v.blocks[0]),
    v => {
      v.renewalAccount = 'changed';
    },
    v => {
      v.inventoryAccount = 'changed';
    },
    v => {
      v.grantAbsent = true;
    },
    v => {
      delete v.authorization.remainingStoreBytes;
    },
    v => {
      v.authorization.remainingTransactions = -1;
    },
    v => {
      v.authorization.remainingRenewBytes = '-1';
    },
    v => {
      v.remainingChainRenewBytes = 'NaN';
    },
    v => {
      v.retention = 0;
    },
    v => {
      v.retention = 2 ** 32;
    },
    v => {
      v.head = 0xffffffff - 128;
    },
    v => {
      v.blocks[0].absenceConfirmed = 'no';
    },
    v => {
      delete v.blocks[0].absenceConfirmed;
    },
    v => {
      v.blocks[0].absenceConfirmed = false;
    },
    v => {
      Object.assign(v.blocks[0], { state: 'retained', expiresAt: v.head + v.retention, renewal: 'eligible', registration: null, absenceConfirmed: false });
    },
    v => {
      v.blockHash = '0x' + 'ff'.repeat(32);
    }
  ])
    await denied(change);
  let now = a.state.clock;
  await assert.rejects(
    estimate(
      a,
      d,
      {
        finalizedHead: async () => {
          now += 60_000;
          return a.port.finalizedHead();
        }
      },
      () => now
    ),
    unavailable
  );
  // A slow lock release can finish after the read window even when
  // observing the archive and computing the projection were quick.
  let samples = 0;
  await assert.rejects(
    estimate(a, d, {}, () => a.state.clock + (++samples > 2 ? 60_000 : 0)),
    unavailable
  );
  let observe = 0;
  await assert.rejects(
    estimate(a, d, {
      registered: async () => ({ ...a.who, runtime: '0x' + 'ee'.repeat(20) }),
      observe: async plan => {
        observe++;
        return a.port.observe(plan);
      }
    }),
    unavailable
  );
  assert.equal(observe, 0);
  let calls = 0;
  await assert.rejects(estimate(a, d, { registered: async () => (++calls === 1 ? a.who : { ...a.who, runtime: '0x' + 'ef'.repeat(20) }) }), unavailable);
  assert.equal(calls, 2);
  let attached = true;
  await assert.rejects(
    estimate(a, d, {
      registered: async () => (attached ? a.who : null),
      finalizedHead: async signal => {
        const head = await a.port.finalizedHead(signal);
        attached = false;
        return head;
      }
    }),
    unavailable
  );
  assert.equal(attached, false);
  const cancel = new AbortController();
  await assert.rejects(
    estimate(a, d, {
      session: cancel.signal,
      observe: async () => {
        cancel.abort(new Error(a.who.account));
        return new Promise(() => {});
      }
    }),
    unavailable
  );
  assert.deepEqual(await readFile(a.path), original);
  assert.equal((await estimate(a, d)).uploadedCover, false);
});
