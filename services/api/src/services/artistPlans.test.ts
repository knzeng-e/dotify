import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { load, save } from './bulletinMediaState.js';
import { blankWatch, watchFile, watchHealth } from './artistWatch.js';
import { artistAvailability } from '../routes/artistAvailability.js';
import { deriveProductAccountH160 } from './signatures.js';
import { firstTermReview } from './artistTermReviews.js';
import { artistScope, monitorSchema } from './artistAllowance.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { initialJournal, enroll } from './artistRenewalPolicy.js';
import {
  applyPlans,
  artistBinding,
  choosePlan,
  commitObservedPlans,
  emptyPlans,
  initializePlans,
  makeOffer,
  ongoing,
  previewPlan,
  previewAvailability,
  pricePendingHolds,
  withPlans,
  poolOffers
} from './artistPlans.js';
import { statusSchema } from './artistRenewalStatus.js';
import { termEnd } from './artistConservation.js';
import type { ConservationPlan } from './bulletinConservation.js';
import type { CatalogReadModel } from './catalog/readModel.js';

const start = Date.UTC(2026, 7, 31),
  day = 86400000;
const readPlans = (path: string) => withPlans(path, async plans => plans, false);
async function observe(dir: string, planning: string, data: unknown) {
  const view = statusSchema.parse(data);
  const snapshot = await readPlans(planning);
  await commitObservedPlans(planning, snapshot, structuredClone(snapshot), view, async () => {});
  await save(dir, 'availability.json', view);
}
function setup(n = 1) {
  const account = AccountId(42).dec(new Uint8Array(32).fill(n));
  const owner = deriveProductAccountH160(AccountId(42).enc(account));
  const runtime = '0x' + String(n).repeat(40);
  const scope = artistScope(
    monitorSchema.parse({
      schema: 'dotify.artist-monitor.v1',
      genesis: BULLETIN_MEDIA_GENESIS,
      directory: '/private/state',
      publisherFile: '/private/profile',
      catalogFile: '/private/catalog',
      chainId: 42,
      directoryAddress: '0x' + '0'.repeat(40),
      artists: [{ runtime, owner, account, months: 6, maxBlocks: 12, maxTracks: 4, maxBytes: 130 }]
    }),
    runtime
  );
  const draft = { owner, runtime, operations: 18, storeBlocks: 3, bytes: 30, status: 'fits' as const, months: 6 as const, renewals: 12 };
  const offer = makeOffer(scope, draft, { retention: 201600, remainingChainRenewBytes: '500', authorization: { expiresAt: 99000 }, head: 1000 })!;
  const request = { action: 'reserve' as const, hash: '0x' + '01'.repeat(32), runtime, months: 6 as const, observedAt: start, previousUntil: null };
  return { owner, scope, draft, offer, request };
}
function graph(n = 1): ConservationPlan {
  const { request, scope } = setup(n);
  return {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: { genesis: scope.genesis, account: 'writer' },
    warningBlocks: 20000,
    criticalBlocks: 5000,
    retainedReserve: { transactions: 1, bytes: '1' },
    sources: (['audio', 'cover', 'metadata'] as const).map((kind, i) => {
      const root = CID.createV1(0x70, create(0xb220, new Uint8Array(32).fill(i + (n - 1) * 3))).toString();
      return { id: kind + ':' + request.runtime + ':' + request.hash, kind, root, blocks: [{ cid: root, bytes: 10 }] };
    })
  };
}
test('holds once per artist, protects the shared chain cap, separates owners and rejects stale or depleted requests', () => {
  const a = setup(),
    b = setup(2),
    p = emptyPlans();
  const hold = (o = a) => choosePlan(p, o.request, o.draft, o.offer, start, start);
  hold();
  hold();
  assert.throws(() => hold({ ...a, request: { ...a.request, hash: '0x' + '02'.repeat(32) } }));
  assert.throws(() => hold({ ...b, offer: { ...b.offer, chainFree: '319' } }));
  assert.throws(() => choosePlan(p, b.request, { ...b.draft, status: 'shortfall' }, b.offer, start, start));
  assert.throws(() => choosePlan(p, b.request, b.draft, b.offer, start, start + 600000));
  assert.throws(() => choosePlan(p, b.request, b.draft, b.offer, start + 1, start + 1));
  assert.throws(() => hold({ ...a, offer: b.offer }));
  hold(b);
  assert.equal(ongoing(p, start).length, 2);
  assert.equal(ongoing(p, start + day).length, 0);
  assert.equal(previewPlan(a.offer, start, null, 6).until, Date.UTC(2027, 1, 28));
  assert.equal(previewPlan(a.offer, start, null, 12).until, Date.UTC(2027, 7, 31));
});
test('a competing hold changes the preview only while active and a release cannot be replayed against a later hold', () => {
  const a = setup(),
    b = setup(2),
    plans = emptyPlans();
  const offer = { ...b.offer, chainFree: '319' };
  const view = (now: number) => previewAvailability(plans, b.draft, offer, now, now);
  const ok = { status: 'fits', reserve: true, extend: true };
  const full = { status: 'shortfall', reserve: false, extend: true };
  assert.deepEqual(view(start), ok);
  choosePlan(plans, a.request, a.draft, a.offer, start, start);
  assert.deepEqual(view(start), full);
  assert.deepEqual(view(start + day - 1), full);
  assert.deepEqual(view(start + day), ok);
  const released = structuredClone(plans);
  const release = { ...a.request, action: 'release' as const, holdUntil: start + day };
  choosePlan(released, release, a.draft, a.offer, start, start + 1);
  assert.deepEqual(previewAvailability(released, b.draft, offer, start, start + 1), ok);
  assert.deepEqual(previewAvailability(released, a.draft, a.offer, start, start + 1), { status: 'released', reserve: false, extend: false });
  assert.deepEqual(previewAvailability(released, a.draft, a.offer, start + 2, start + 2), ok);
  choosePlan(released, { ...a.request, observedAt: start + 2 }, a.draft, a.offer, start + 2, start + 2);
  assert.throws(() => choosePlan(released, release, a.draft, a.offer, start, start + 3));
  assert.deepEqual(previewAvailability(released, b.draft, offer, start + 2, start + 3), full);
});
test('a second artist cannot spend the reserved rolling window of the first', () => {
  const a = setup(),
    b = setup(2);
  const offers = { [a.draft.runtime]: a.offer, [b.draft.runtime]: b.offer };
  const windows = [
    { remaining: '1000', obligations: 140n },
    { remaining: '299', obligations: 0n }
  ];
  const check = () => poolOffers(windows, offers, [a.draft, b.draft], new Set([a.draft.runtime]));
  assert.ok(check());
  assert.equal(a.offer.chainFree, '159');
  assert.equal(a.offer.held, 30);
  assert.equal(b.draft.status, 'shortfall');
  assert.deepEqual(previewPlan(a.offer, start, null, 6, a.draft).forecast, { operations: 39, bytes: 390 });
  assert.equal(previewPlan(a.offer, start, termEnd(start, 6), 12, a.draft).forecast, undefined);
  windows[0].remaining = '139';
  assert.equal(check(), false);
  assert.equal(a.draft.status, 'shortfall');
});

async function monitor(t: TestContext, planning: boolean, emptySecond = false) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-monitor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = setup(),
    b = setup(2);
  const config = monitorSchema.parse({
    schema: 'dotify.artist-monitor.v1',
    genesis: BULLETIN_MEDIA_GENESIS,
    directory: join(dir, 'state'),
    statusDirectory: dir,
    planningDirectory: planning ? join(dir, 'plans') : undefined,
    publisherFile: join(dir, 'profile'),
    catalogFile: join(dir, 'catalog'),
    chainId: 420420417,
    directoryAddress: a.scope.directoryAddress,
    artists: [a.scope.artists[0], { ...b.scope.artists[0], trial: { id: 'ab'.repeat(16), admitUntil: start + day } }]
  });
  await save(dir, 'policy.json', config);
  await mkdir(config.directory, { mode: 0o700 });
  await save(config.directory, 'artist-terms.json', {});
  await save(config.directory, watchFile, blankWatch(config));
  if (config.planningDirectory) await initializePlans(config.planningDirectory);
  const part = { maxBytes: 10, maxTransactions: 1, minimumLifetimeBlocks: 100 };
  const profile = {
    account: 'writer',
    directory: join(dir, 'jobs'),
    seedFile: join(dir, 'unused', 'seed'),
    budget: part,
    releasePolicy: { registeredArtists: { chainId: config.chainId }, cover: part, metadata: part }
  };
  const catalog = {
    chainId: config.chainId,
    directoryAddress: config.directoryAddress,
    artists: config.artists.map(({ runtime, owner }, i) => ({ runtimeAddress: runtime, artistAddress: owner, releaseCount: i === 1 && emptySecond ? 0 : 1 })),
    releases: (emptySecond ? [a] : [a, b]).map(({ request, owner }) => ({
      runtimeAddress: request.runtime,
      artistAddress: owner,
      hash: request.hash,
      active: true
    }))
  };
  let now = start;
  const run = async (
    remaining: number,
    mode: 'registered' | 'pending' | 'disconnected' | 'unconfirmed' | 'first-grant-absent' | 'second-grant-absent' = 'registered',
    grant?: { expiresAt: number; remainingTransactions: number; remainingRenewBytes: string; remainingStoreBytes: string }
  ) => {
    now++;
    const entries = Object.fromEntries(
      config.artists.map(({ account }, i) => {
        const plan = i === 1 && emptySecond ? null : graph(i + 1);
        const head = 1000 + (now - start) * 2 + i;
        const grantAbsent = (mode === 'first-grant-absent' && i === 0) || (mode === 'second-grant-absent' && i === 1);
        const read = {
          genesis: config.genesis,
          inventoryAccount: profile.account,
          renewalAccount: account,
          remainingChainRenewBytes: String(i === 1 ? remaining : 1000),
          retention: 201600,
          head,
          blockHash: '0x' + head.toString(16).padStart(64, '0'),
          authorization:
            grantAbsent || (mode === 'unconfirmed' && i === 1)
              ? null
              : (grant ?? { expiresAt: 4_000_000, remainingTransactions: 60, remainingRenewBytes: '500', remainingStoreBytes: '500' }),
          grantAbsent,
          blocks: plan?.sources.map(({ root }, j) => {
            const pending = mode === 'pending' && i === 0 && j === 0;
            return {
              cid: root,
              state: 'retained',
              bytes: 10,
              expiresAt: 30000,
              registration: pending ? null : { own: true, recurring: true, paid: true },
              renewal: pending ? 'eligible' : 'registered'
            };
          })
        };
        return [account, { plan, read: mode === 'disconnected' && i === 1 ? null : read }];
      })
    );
    await save(dir, 'fixture.json', { now, profile, catalog, entries });
    const child = fileURLToPath(new URL('./artistMonitor.fixture.ts', import.meta.url));
    const args = ['--import', 'tsx', '--experimental-test-module-mocks', child, join(dir, 'policy.json'), '--observe', join(dir, 'fixture.json')];
    const code = await promisify(execFile)(process.execPath, args, { timeout: 30000, env: {} }).then(
      () => 0,
      (error: Error & { code: number; stderr: string }) => {
        assert.ok(
          [2, 3].includes(error.code) || (mode === 'disconnected' && error.code === 1 && error.stderr.includes('ARTIST_MONITOR_INCOMPLETE')),
          error.stderr
        );
        return error.code;
      }
    );
    const health = watchHealth(config, await load(join(config.directory, watchFile)), now);
    assert.equal(health.code, code);
    const view = statusSchema.parse(await load(join(dir, 'availability.json')));
    assert.equal(Object.hasOwn(view, 'offers'), planning);
    const report = (await load(join(config.directory, 'monitor.json'))) as { artists: { blockers: string[]; allowanceReminder?: string }[] };
    return { health, view, report };
  };
  return { run, a, b, catalog, dir, config };
}
for (const planning of [false, true]) {
  test(`monitor asks for a full-term grant review before a prepaid recording runs short (planning ${planning})`, async t => {
    const { run, a, b } = await monitor(t, planning);
    // Three 10-byte parts per artist, already prepaid at 30,000. Twelve
    // further windows plus the 12-operation / 130-byte rolling reserve.
    const exact = { expiresAt: 4_000_000, remainingTransactions: 48, remainingRenewBytes: '490', remainingStoreBytes: '500' };
    const short = { ...exact, expiresAt: 99_000 };
    for (const [grant, expected] of [
      [short, true],
      [{ ...exact, remainingTransactions: 47 }, true],
      [{ ...exact, remainingRenewBytes: '489' }, true],
      [exact, false]
    ] as const) {
      const { view, health, report } = await run(290, 'registered', grant);
      assert.equal(health.code, expected ? 2 : 0);
      assert.ok('scheduled' in health);
      assert.equal(health.scheduled, 6);
      assert.equal(health.reminders, expected ? 2 : 0);
      assert.equal(health.blocking, 0);
      assert.deepEqual(
        view.drafts?.map(d => d.status),
        ['fits', 'fits']
      );
      assert.deepEqual(
        view.tracks.map(t => t.status),
        ['scheduled', 'scheduled']
      );
      assert.deepEqual(
        report.artists.map(row => row.allowanceReminder),
        expected ? ['active-term', 'active-term'] : [undefined, undefined]
      );
      for (const { request, scope, owner } of [a, b]) {
        const budget = view.coverage![request.runtime].budget!;
        assert.equal(budget.reviewGrant, expected);
        assert.equal(budget.later.operations + budget.reserve.operations, exact.remainingTransactions);
        assert.equal(budget.later.bytes + budget.reserve.bytes, Number(exact.remainingRenewBytes));
        for (const value of [scope.payer, request.runtime, owner, 'reviewGrant', 'allowanceReminder', 'active-term'])
          assert.ok(!JSON.stringify(health).includes(value));
      }
    }
    // The second artist's finalized observation is one block later. On
    // the next read both heads advance by two blocks and time by 1 ms.
    const { view } = await run(290, 'registered', exact);
    const second = view.coverage![b.request.runtime];
    const expiresAt = second.head + 2 + Math.ceil((second.budget!.until - view.observedAt - 1) / 6000);
    const edge = await run(290, 'registered', { ...exact, expiresAt });
    assert.equal(edge.health.code, 2);
    assert.ok('reminders' in edge.health);
    assert.equal(edge.health.reminders, 1);
    assert.deepEqual(
      edge.report.artists.map(row => row.allowanceReminder),
      [undefined, 'active-term']
    );
    const combined = await run(289, 'registered', short);
    assert.deepEqual(
      combined.view.drafts?.map(d => d.status),
      ['shortfall', 'shortfall']
    );
    assert.ok('reminders' in combined.health);
    assert.equal(combined.health.reminders, 2);
    assert.equal(combined.health.code, 2);
    const blocked = await run(200, 'registered', short);
    assert.equal(blocked.health.code, 3);
    assert.ok('reminders' in blocked.health);
    assert.equal(blocked.health.reminders, 0);
    const interrupted = await run(290, 'disconnected', exact);
    assert.equal(interrupted.health.code, 1);
    assert.deepEqual(interrupted.report, blocked.report);
  });
  test(`monitor protects both active windows at the lowest chain reading (planning ${planning})`, async t => {
    const { run, a, b, catalog, dir, config } = await monitor(t, planning);
    for (const [cap, code, draft, status] of [
      [200, 3, 'shortfall', 'review'],
      [260, 2, 'shortfall', 'scheduled'],
      [289, 2, 'shortfall', 'scheduled'],
      [290, 0, 'fits', 'scheduled']
    ] as const) {
      const { view, health, report } = await run(cap);
      assert.equal(health.code, code);
      assert.ok('scheduled' in health);
      assert.equal(health.scheduled, 6);
      assert.equal(health.blocking, code === 3 ? 2 : 0);
      assert.equal(health.reminders, code === 2 ? 2 : 0);
      for (const artist of report.artists) assert.deepEqual(artist.blockers, code === 3 ? ['shared-renewal-reserve'] : []);
      assert.deepEqual(
        view.tracks.map(r => r.status),
        [status, status]
      );
      assert.deepEqual(
        view.drafts?.map(d => d.status),
        [draft, draft]
      );
      for (const { request, scope, owner } of [a, b]) {
        const detail = view.coverage![request.runtime];
        assert.equal(detail.tracks[request.hash].all.prepaid, 3);
        assert.equal(detail.budget?.reserve.bytes, 130);
        for (const privateValue of [scope.payer, request.runtime, owner]) assert.ok(!JSON.stringify(health).includes(privateValue));
        if (planning) assert.equal(view.offers![request.runtime].chainFree, String(Math.max(0, cap - 260)));
      }
      if (code === 3) {
        t.mock.method(Date, 'now', () => view.observedAt);
        const api = Fastify();
        t.after(() => api.close());
        const model = { getMetadata: () => ({ state: 'fresh' }), getSnapshot: () => catalog, refresh: async () => {} } as unknown as CatalogReadModel;
        const session = async () => ({ valid: true as const, chainId: config.chainId, address: a.owner, jti: '' });
        await api.register(artistAvailability(model, dir, session, config.planningDirectory));
        const response = await api.inject({ url: '/api/artist/availability', headers: { authorization: 'Bearer mine' } });
        assert.equal(response.statusCode, 200);
        assert.equal(response.json().tracks[0].status, 'review');
        assert.equal(response.json().drafts[0].status, 'shortfall');
        for (const secret of [b.request.runtime, b.owner, b.scope.payer, 'chainFree', 'shared-renewal-reserve']) assert.ok(!response.body.includes(secret));
      }
    }
  });
}
test('an empty account needs its own first window before a draft or trial can fit, including after an interrupted pass', async t => {
  const { run, b } = await monitor(t, false, true);
  const before = await run(289);
  assert.deepEqual(
    before.view.drafts?.map(d => d.status),
    ['fits', 'shortfall']
  );
  assert.equal(before.view.trials![b.request.runtime].available, false);
  const failed = await run(290, 'disconnected');
  assert.equal(failed.health.code, 1);
  assert.deepEqual(failed.view, before.view);
  assert.deepEqual(failed.report, before.report);
  const after = await run(290);
  assert.equal(after.health.code, 0);
  assert.equal(after.view.trials![b.request.runtime].available, true);
});
test('pending registrations take priority over new approvals and do not erase observed coverage', async t => {
  const { run } = await monitor(t, true);
  const { view, health, report } = await run(269, 'pending');
  assert.ok('scheduled' in health);
  assert.equal(health.scheduled, 5);
  for (const artist of report.artists) assert.ok(artist.blockers.includes('shared-renewal-reserve'));
  assert.deepEqual(
    view.tracks.map(r => r.status),
    ['review', 'review']
  );
  const restored = await run(290);
  assert.equal(restored.health.code, 0);
  assert.ok('scheduled' in restored.health);
  assert.equal(restored.health.scheduled, 6);
});
test('an unconfirmed grant keeps the active reserve even when its artist has no offer', async t => {
  const { run, b } = await monitor(t, true);
  const { view, health } = await run(289, 'unconfirmed');
  assert.equal(health.code, 3);
  assert.equal(view.offers![b.request.runtime], undefined);
  assert.deepEqual(
    view.tracks.map(t => t.status),
    ['scheduled', 'review']
  );
  assert.deepEqual(
    view.drafts?.map(d => d.status),
    ['shortfall', 'review']
  );
});
test('a delayed release after natural expiry cannot cancel the replacement on the same observation', () => {
  const { offer, request, draft } = setup();
  const plans = emptyPlans();
  choosePlan(plans, request, draft, offer, start, start);
  const holdUntil = start + day;
  const observedAt = holdUntil - 1000;
  const repeat = { ...request, observedAt };
  const cancel = { ...repeat, action: 'release' as const, holdUntil };
  choosePlan(plans, repeat, draft, offer, observedAt, holdUntil + 1000);
  const replacement = structuredClone(plans);
  assert.throws(() => choosePlan(plans, cancel, draft, offer, observedAt, holdUntil + 1001));
  assert.deepEqual(plans, replacement);
  choosePlan(plans, { ...cancel, holdUntil: holdUntil + day + 1000 }, draft, offer, observedAt, holdUntil + 1002);
  assert.equal(plans.agreements.length, 0);
});

test('a released draft cannot be replayed and an old request cannot cancel a later hold', () => {
  const { offer, request, draft } = setup(),
    p = emptyPlans();
  const cancel = { ...request, action: 'release' as const, holdUntil: start + day };
  choosePlan(p, request, draft, offer, start, start);
  choosePlan(p, cancel, draft, offer, start, start);
  assert.throws(() => choosePlan(p, request, draft, offer, start, start));
  choosePlan(p, { ...request, observedAt: start + 1 }, draft, offer, start + 1, start + 1);
  assert.throws(() => choosePlan(p, cancel, draft, offer, start, start + 1));
});
test('only a measured admitted graph can consume a hold. A single extension preserves all remaining days across restarts', () => {
  const { scope, offer, request, draft } = setup(),
    p = emptyPlans();
  choosePlan(p, request, draft, offer, start, start);
  const old = initialJournal(scope),
    g = graph(),
    key = request.runtime + ':' + request.hash;
  const declined = graph();
  declined.sources[0].blocks[0].bytes++;
  assert.ok(applyPlans(p, scope, declined, old, enroll(scope, old, declined, start + 1).state, start + 1).has(key));
  assert.equal(p.agreements[0].accepted, false);
  const current = enroll(scope, old, g, start + 10).state;
  applyPlans(p, scope, g, old, current, start + 10);
  assert.equal(p.agreements[0].accepted, true);
  const previousUntil = termEnd(start, 6);
  assert.equal(current.terms[key].until, previousUntil);
  const observedAt = previousUntil - day;
  const extend = { ...request, observedAt, action: 'extend' as const, previousUntil, months: 12 as const };
  const active = { status: 'scheduled', until: previousUntil, active: true };
  for (const item of [
    { ...active, active: false },
    { ...active, status: 'recover' },
    { ...active, until: previousUntil + 1 }
  ])
    assert.throws(() => choosePlan(p, extend, draft, offer, observedAt, observedAt, item));
  choosePlan(p, extend, draft, offer, observedAt, observedAt, active);
  choosePlan(p, extend, draft, offer, observedAt, observedAt, active);
  const next = enroll(scope, current, g, observedAt).state;
  applyPlans(p, scope, g, current, next, observedAt);
  assert.equal(next.terms[key].until, termEnd(previousUntil, 12));
  assert.equal(enroll(scope, next, g, previousUntil).held.size, 3);
  assert.throws(() => choosePlan(p, { ...extend, observedAt: observedAt + 1 }, draft, offer, observedAt + 1, observedAt + 1, active));
});
test('exclusive persistence refuses competing writers and resumes the same reservation after a restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-plan-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const plans = join(dir, 'terms');
  await initializePlans(plans);
  const { request, draft, offer } = setup();
  await withPlans(plans, async p => {
    choosePlan(p, request, draft, offer, start, start);
    await assert.rejects(withPlans(plans, async () => {}));
  });
  await assert.rejects(
    withPlans(plans, async p => {
      p.agreements = [];
      throw Error('interrupted');
    })
  );
  assert.equal(await withPlans(plans, async p => p.agreements.length, false), 1);
  await assert.rejects(initializePlans(plans));
});
test('only an enrolled owner can see their disposable DevNet graph and a held publication takes precedence', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-trial-')),
    api = Fastify();
  t.after(async () => {
    await api.close();
    await rm(dir, { recursive: true, force: true });
  });
  const planning = join(dir, 'planning');
  await initializePlans(planning);
  const { request, draft, offer, owner, scope } = setup();
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  const observedAt = clock - 50,
    chainId = 420420417;
  const model = {
    getMetadata: () => ({ state: 'empty' }),
    getSnapshot: () => ({
      chainId,
      directoryAddress: scope.directoryAddress,
      artists: [{ runtimeAddress: draft.runtime, artistAddress: owner, releaseCount: 0 }],
      releases: [],
      catchingUp: false
    }),
    refresh: async () => {}
  } as unknown as CatalogReadModel;
  await api.register(
    artistAvailability(model, dir, async token => ({ valid: true, chainId, address: token === 'mine' ? owner : setup(2).owner, jti: '' }), planning)
  );
  const trial = { id: 'ab'.repeat(16), floor: 1, admitUntil: observedAt + 90000, available: true, reserveBytes: 100, reserveOperations: 30 };
  const view = statusSchema.parse({
    chainId,
    directoryAddress: scope.directoryAddress,
    observedAt,
    tracks: [],
    drafts: [draft],
    offers: { [draft.runtime]: offer },
    trials: { [draft.runtime]: trial }
  });
  await observe(dir, planning, view);
  const url = '/api/artist/availability';
  const get = (token: string) => api.inject({ url, headers: { authorization: 'Bearer ' + token } });
  assert.equal((await get('other')).body.includes(trial.id), false);
  assert.deepEqual((await get('mine')).json().trials[draft.runtime], trial);
  const res = await api.inject({ method: 'POST', url: url + '/plan', payload: { ...request, observedAt }, headers: { authorization: 'Bearer mine' } });
  assert.equal(res.statusCode, 200);
  const held = (await get('mine')).json();
  assert.equal(held.trials[draft.runtime].available, false);
  assert.deepEqual(held.choices[0].options, []);
  assert.equal(held.choices[0].plans[0].hash, request.hash);
  assert.equal(
    (
      await api.inject({
        method: 'POST',
        url: url + '/plan',
        payload: { ...request, action: 'release', observedAt, holdUntil: held.choices[0].plans[0].holdUntil },
        headers: { authorization: 'Bearer mine' }
      })
    ).statusCode,
    200
  );
  const released = (await get('mine')).json();
  assert.equal(released.trials[draft.runtime].available, false);
  assert.equal(released.drafts[0].status, 'released');
  assert.deepEqual(released.choices[0].options, []);
  assert.deepEqual(released.choices[0].plans, []);
  assert.equal(
    (await api.inject({ method: 'POST', url: url + '/plan', payload: { ...request, observedAt }, headers: { authorization: 'Bearer mine' } })).statusCode,
    409
  );
  await observe(dir, planning, { ...view, observedAt: ++clock });
  const available = (await get('mine')).json();
  assert.equal(available.drafts[0].status, 'fits');
  assert.equal(available.trials[draft.runtime].available, true);
  assert.equal(available.choices[0].options.length, 2);
});
test('owner adjusts the exact draft through a fresh projection. No grant, private account or second artist leaks', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-plan-'));
  const api = Fastify();
  t.after(async () => {
    await api.close();
    await rm(dir, { recursive: true, force: true });
  });
  const plans = join(dir, 'terms');
  await initializePlans(plans);
  const { request, draft, offer, owner, scope } = setup(),
    observedAt = Date.now() - 50;
  const snapshot = {
    chainId: 42,
    directoryAddress: scope.directoryAddress,
    artists: [{ runtimeAddress: draft.runtime, artistAddress: owner, releaseCount: 0 }],
    releases: [],
    catchingUp: false
  };
  const model = { getMetadata: () => ({ state: 'empty' }), getSnapshot: () => snapshot, refresh: async () => {} } as unknown as CatalogReadModel;
  await api.register(
    artistAvailability(model, dir, async token => ({ valid: true, chainId: 42, address: token === 'mine' ? owner : setup(2).owner, jti: '' }), plans)
  );
  const base = '/api/artist/availability';
  await observe(dir, plans, {
    chainId: 42,
    directoryAddress: scope.directoryAddress,
    observedAt,
    tracks: [],
    drafts: [draft],
    offers: { [draft.runtime]: offer }
  });
  const get = (token: string) => api.inject({ url: base, headers: { authorization: 'Bearer ' + token } });
  const post = (token: string, payload: object) => api.inject({ method: 'POST', url: base + '/plan', payload, headers: { authorization: 'Bearer ' + token } });
  const input = { ...request, observedAt };
  assert.equal((await post('other', input)).statusCode, 409);
  assert.equal((await post('mine', { ...input, account: scope.payer })).statusCode, 400);
  assert.equal((await post('mine', input)).json().plans.length, 1);
  const response = await get('mine');
  assert.deepEqual(response.json().choices[0].options, []);
  assert.equal(response.json().choices[0].plans[0].hash, input.hash);
  assert.equal(response.headers['cache-control'], 'private, no-store');
  for (const secret of [scope.payer, owner, offer.binding, 'chainFree']) assert.ok(!response.body.includes(secret));
  assert.ok(!(await get('other')).body.includes(input.hash));
  snapshot.catchingUp = true;
  assert.equal((await post('mine', input)).statusCode, 409);
});

test('a legacy planning journal needs a new observation, while the independent read-only route still works', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-plan-upgrade-')),
    planning = join(dir, 'terms'),
    api = Fastify(),
    reader = Fastify();
  t.after(async () => {
    await api.close();
    await reader.close();
    await rm(dir, { recursive: true, force: true });
  });
  await initializePlans(planning);
  const { scope, draft, offer, request, owner } = setup();
  const observedAt = Date.now() - 5000;
  const input = { ...request, observedAt };
  const legacy = emptyPlans();
  choosePlan(legacy, input, draft, offer, observedAt, observedAt);
  legacy.cancelled[setup(2).draft.runtime] = observedAt;
  await save(planning, 'artist-plans.json', legacy);
  const view = statusSchema.parse({
    chainId: 42,
    directoryAddress: scope.directoryAddress,
    observedAt,
    drafts: [draft],
    offers: { [draft.runtime]: offer },
    tracks: []
  });
  await save(dir, 'availability.json', view);
  const model = {
    getMetadata: () => ({ state: 'empty' }),
    getSnapshot: () => ({
      chainId: 42,
      directoryAddress: scope.directoryAddress,
      releases: [],
      artists: [{ artistAddress: owner, runtimeAddress: draft.runtime, releaseCount: 0 }]
    }),
    refresh: async () => {}
  } as unknown as CatalogReadModel;
  const session = async () => ({ valid: true as const, chainId: 42, address: owner, jti: '' });
  await api.register(artistAvailability(model, dir, session, planning));
  await reader.register(artistAvailability(model, dir, session));
  const url = '/api/artist/availability';
  const headers = { authorization: 'Bearer mine' };
  const read = () => api.inject({ url, headers });
  const release = () => api.inject({ method: 'POST', url: url + '/plan', payload: { ...input, action: 'release', holdUntil: observedAt + day }, headers });
  assert.equal((await read()).statusCode, 409);
  assert.equal((await release()).statusCode, 409);
  const independent = await reader.inject({ url, headers });
  assert.equal(independent.statusCode, 200);
  assert.equal(independent.json().drafts[0].status, 'fits');
  assert.equal(independent.json().choices, undefined);
  assert.deepEqual(await readPlans(planning), legacy);
  // An invalid binding is corruption. Do not treat it as an uninitialized journal.
  await save(planning, 'artist-plans.json', { ...legacy, projection: 'invalid' });
  assert.equal((await read()).statusCode, 503);
  assert.equal((await release()).statusCode, 503);
  await assert.rejects(observe(dir, planning, { ...view, observedAt: observedAt + 1 }));
  await save(planning, 'artist-plans.json', legacy);
  await observe(dir, planning, { ...view, observedAt: observedAt + 1 });
  const { projection, ...preserved } = await readPlans(planning);
  assert.ok(projection);
  assert.deepEqual(preserved, { ...legacy, lastWrite: observedAt + 1 });
  const current = await read();
  assert.equal(current.json().choices[0].plans[0].hash, request.hash);
  assert.ok(!current.body.includes(projection));
  assert.equal((await release()).statusCode, 409);
  // An observation-only writer cannot silently reactivate the planner.
  const statusOnly = { ...view, observedAt: observedAt + 2, offers: undefined };
  await assert.rejects(observe(dir, planning, statusOnly));
  await save(dir, 'availability.json', statusOnly);
  assert.equal((await read()).statusCode, 503);
  assert.equal((await release()).statusCode, 409);
  assert.equal((await reader.inject({ url, headers })).statusCode, 200);
  assert.equal((await readPlans(planning)).projection, projection);
});

async function reservationPool(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-plan-publication-')),
    planning = join(dir, 'terms'),
    api = Fastify();
  t.after(async () => {
    await api.close();
    await rm(dir, { recursive: true, force: true });
  });
  await initializePlans(planning);
  const a = setup(),
    b = setup(2);
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  const observedAt = clock - 5000;
  const model = {
    getMetadata: () => ({ state: 'empty' }),
    getSnapshot: () => ({
      chainId: 42,
      directoryAddress: a.scope.directoryAddress,
      releases: [],
      artists: [a, b].map(({ owner, draft }) => ({ artistAddress: owner, runtimeAddress: draft.runtime, releaseCount: 0 }))
    }),
    refresh: async () => {}
  } as unknown as CatalogReadModel;
  await api.register(
    artistAvailability(model, dir, async token => ({ valid: true, chainId: 42, address: token === 'A' ? a.owner : b.owner, jti: '' }), planning)
  );
  const base = '/api/artist/availability';
  const get = (who: typeof a) => api.inject({ url: base, headers: { authorization: who === a ? 'Bearer A' : 'Bearer B' } });
  const update = (who: typeof a, time: number, holdUntil?: number) =>
    api.inject({
      method: 'POST',
      url: base + '/plan',
      payload: { ...who.request, ...(holdUntil ? { action: 'release', holdUntil } : {}), observedAt: time },
      headers: { authorization: who === a ? 'Bearer A' : 'Bearer B' }
    });
  // Each draft holds 160 bytes. Both cannot fit in a pool of 319 bytes.
  const project = (time: number, active: boolean, remaining = '319') => {
    const offers = { [a.draft.runtime]: { ...a.offer }, [b.draft.runtime]: { ...b.offer } };
    const drafts = [{ ...a.draft }, { ...b.draft }];
    poolOffers([{ remaining, obligations: active ? 160n : 0n }], offers, drafts, new Set(active ? [a.draft.runtime] : []));
    return statusSchema.parse({ chainId: 42, directoryAddress: a.scope.directoryAddress, observedAt: time, tracks: [], offers, drafts });
  };
  return { dir, planning, a, b, observedAt, get, update, project, next: () => ++clock };
}

test('two existing holds share a shrinking pool without double counting or losing release access', async t => {
  const { dir, planning, a, b, observedAt, get, update, project, next } = await reservationPool(t);
  await observe(dir, planning, project(observedAt, false, '320'));
  for (const artist of [a, b]) assert.equal((await update(artist, observedAt)).statusCode, 200);
  const check = async (artist: typeof a, status: string) => {
    const view = (await get(artist)).json();
    assert.equal(view.drafts[0].status, status);
    assert.equal(view.choices[0].plans.length, 1);
    assert.equal(view.choices[0].plans[0].accepted, false);
    assert.deepEqual(view.choices[0].options, []);
  };
  await check(a, 'fits');
  await check(b, 'fits');
  const later = next();
  await observe(dir, planning, project(later, false, '319'));
  await check(a, 'shortfall');
  await check(b, 'shortfall');
  const deadline = (await get(a)).json().choices[0].plans[0].holdUntil;
  assert.equal((await update(a, later, deadline)).statusCode, 200);
  await check(b, 'fits');
  assert.equal((await get(a)).json().drafts[0].status, 'released');
});

test('a hold becoming active cannot free an obsolete offer for another artist after an interrupted publication', async t => {
  const { dir, planning, a, b, observedAt, get, update: reserve, project, next: advance } = await reservationPool(t);
  const getB = () => get(b);
  const original = project(observedAt, false);
  await observe(dir, planning, original);
  const before = await readPlans(planning);
  const initial = (await getB()).json();
  assert.equal(initial.choices[0].options.length, 2);
  assert.equal((await reserve(a, observedAt)).statusCode, 200);
  const held = await readPlans(planning);
  // Only a generic shortfall. No identity, balance, reservation or
  // indication of which other party used the final byte.
  const depleted = structuredClone(initial);
  depleted.drafts[0].status = 'shortfall';
  depleted.choices[0].options = [];
  assert.deepEqual((await getB()).json(), depleted);
  assert.deepEqual(await readPlans(planning), held);
  assert.equal((await reserve(b, observedAt)).statusCode, 409);
  // A concurrent consent invalidates a monitor pass that started before the hold.
  await assert.rejects(
    commitObservedPlans(planning, before, before, original, async () => assert.fail('Overwrote terms')),
    /choices changed/
  );
  const snapshot = await readPlans(planning);
  const next = structuredClone(snapshot);
  const time = advance();
  const material = graph(),
    terms = initialJournal(a.scope);
  applyPlans(next, a.scope, material, terms, enroll(a.scope, terms, material, time).state, time);
  assert.ok(next.agreements[0].accepted);
  const reduced = project(time, true);
  await assert.rejects(
    commitObservedPlans(planning, snapshot, next, reduced, async () => {
      throw Error('terms write failed');
    }),
    /terms write failed/
  );
  assert.deepEqual(await readPlans(planning), snapshot);
  await commitObservedPlans(planning, snapshot, next, reduced, async () => {
    // The second artist arrives during the monitor's locked commit.
    assert.equal((await reserve(b, observedAt)).statusCode, 503);
  });
  // Simulate a stop before availability.json is replaced. Its old timestamp
  // is still fresh and there is no longer a pending hold to subtract.
  const committed = await readPlans(planning);
  assert.ok(committed.agreements[0].accepted);
  assert.equal((await getB()).statusCode, 409);
  assert.equal((await reserve(b, observedAt)).statusCode, 409);
  await save(dir, 'availability.json', project(time, false));
  assert.equal((await reserve(b, time)).statusCode, 409);
  assert.deepEqual(await readPlans(planning), committed);
  await save(dir, 'availability.json', reduced);
  assert.equal((await getB()).json().drafts[0].status, 'shortfall');
  assert.equal((await reserve(b, time)).statusCode, 409);
  await assert.rejects(observe(dir, planning, project(time, true, '320')), /did not advance/);
  const refreshed = advance();
  await observe(dir, planning, project(refreshed, true, '320'));
  assert.equal((await getB()).json().choices[0].options.length, 2);
  assert.equal((await reserve(b, refreshed)).statusCode, 200);
  const own = (await getB()).json();
  assert.deepEqual(own.choices[0].options, []);
  assert.equal(own.drafts[0].status, 'fits');
  assert.equal(own.choices[0].plans[0].hash, b.request.hash);
  assert.equal((await reserve(b, refreshed)).statusCode, 200);
  const final = await readPlans(planning);
  assert.deepEqual(final.agreements[0], committed.agreements[0]);
  assert.deepEqual(
    final.agreements.map(p => p.accepted),
    [true, false]
  );
});

test('only the artist sees a review for the chosen period, invalidated immediately by a hold or extension', async t => {
  const { run, a, b, catalog, dir, config } = await monitor(t, true, true);
  const scope = artistScope(config, a.draft.runtime);
  const terms = enroll(scope, initialJournal(scope), graph(), start - 171 * day);
  await save(config.directory, 'artist-terms.json', { [a.draft.runtime]: terms.state });
  const observe = (operations = 54, bytes = 520) =>
    run(500, 'registered', { expiresAt: 6000000, remainingTransactions: operations, remainingRenewBytes: String(bytes), remainingStoreBytes: '30' });
  const initial = await observe();
  let time = initial.view.observedAt;
  t.mock.method(Date, 'now', () => time);
  const api = Fastify();
  t.after(() => api.close());
  const model = { getMetadata: () => ({ state: 'fresh' }), getSnapshot: () => catalog, refresh: async () => {} } as unknown as CatalogReadModel;
  await api.register(
    artistAvailability(
      model,
      dir,
      async token => ({ valid: true, chainId: config.chainId, address: token === 'a' ? a.owner : b.owner, jti: '' }),
      config.planningDirectory
    )
  );
  const url = '/api/artist/availability';
  const headers = (token: string) => ({ authorization: 'Bearer ' + token });
  const get = async (token = 'a') => {
    const reply = await api.inject({ url, headers: headers(token) });
    assert.equal(reply.statusCode, 200);
    assert.equal(reply.headers['cache-control'], 'private, no-store');
    for (const hidden of [
      a.scope.payer,
      b.scope.payer,
      'chainFree',
      'remainingTransactions',
      'remainingRenewBytes',
      'reviews',
      token === 'a' ? b.draft.runtime : a.draft.runtime
    ])
      assert.ok(!reply.body.includes(hidden));
    return reply.json().choices[0];
  };
  const flags = (options: Array<{ reviewGrant?: boolean }>) => options.map(o => o.reviewGrant);
  const choice = await get();
  assert.deepEqual(flags(choice.options), [true, true]);
  assert.deepEqual(flags(choice.extensions[0].options), [false, true]);
  const second = await get('b');
  assert.deepEqual(flags(second.options), [false, true]);
  // The unchosen extension and draft must not trigger an active term review.
  assert.ok(initial.report.artists.every(artist => !artist.allowanceReminder));
  assert.doesNotMatch(JSON.stringify(initial.report), /"(?:six|year|reviewGrant|extensions)":/);
  const post = async (input: object) => {
    const reply = await api.inject({ url: url + '/plan', method: 'POST', headers: headers('a'), payload: input });
    assert.equal(reply.statusCode, 200);
    assert.ok(!reply.body.includes('reviewGrant'));
  };
  // Unlike the empty second account, this artist has three scheduled
  // blocks with twelve later cycles each through the six-month review.
  for (const [operations, bytes, short] of [
    [89, 880, true],
    [90, 879, true],
    [90, 880, false]
  ] as const) {
    time = (await observe(operations, bytes)).view.observedAt;
    assert.deepEqual(flags((await get()).options), [short, true]);
  }
  const next = { ...a.request, observedAt: time, hash: '0x' + 'ab'.repeat(32) };
  await post(next);
  assert.deepEqual(flags((await get()).extensions[0].options), [undefined, undefined]);
  await post({ ...next, action: 'release', holdUntil: time + day });
  time = (await observe()).view.observedAt;
  assert.deepEqual(flags((await get()).extensions[0].options), [false, true]);
  await post({ ...a.request, action: 'extend', observedAt: time, previousUntil: initial.view.tracks[0].until });
  // Even a write at the exact observation time makes the portfolio estimate stale.
  const changed = await get();
  assert.deepEqual(flags(changed.options), [undefined, undefined]);
  assert.deepEqual(flags(changed.extensions[0].options), [undefined, undefined]);
  assert.deepEqual(flags((await get('b')).options), [false, true]);
  const refreshed = await observe();
  time = refreshed.view.observedAt;
  assert.deepEqual(flags((await get()).options), [true, true]);
  const altered = structuredClone(refreshed.view);
  altered.offers![a.draft.runtime].reviews!.draft!.six = false;
  await save(dir, 'availability.json', altered);
  assert.equal((await api.inject({ url, headers: headers('a') })).statusCode, 409);
});

test('period reviews compare the whole draft to both counters and expiry, with one first prepayment', () => {
  const { scope, draft } = setup();
  const review = (remainingTransactions: number, remainingRenewBytes: number, expiresAt = 6000000) =>
    firstTermReview(
      scope,
      draft,
      {
        genesis: scope.genesis,
        renewalAccount: scope.payer,
        remainingChainRenewBytes: '160',
        grantAbsent: false,
        head: 1000,
        retention: 201600,
        authorization: { remainingTransactions, remainingRenewBytes: String(remainingRenewBytes), remainingStoreBytes: '30', expiresAt }
      },
      start
    )?.draft;
  // 3 stores, 13 or 27 renewals of each of those blocks (including
  // one spare window), plus the existing reserve of 12 ops and 130 bytes.
  assert.deepEqual(review(54, 520, 2607401), { six: false, year: true });
  assert.equal(review(53, 520)?.six, true);
  assert.equal(review(54, 519)?.six, true);
  assert.equal(review(54, 520, 2607400)?.six, true);
  assert.deepEqual(review(96, 940, 5257001), { six: false, year: false });
  assert.equal(review(95, 940)?.year, true);
  assert.equal(review(96, 939)?.year, true);
  assert.equal(review(96, 940, 5257000)?.year, true);
});

test('an active window covers the rolling reserve exactly once without rewriting a pending choice', () => {
  const { request, offer, draft, scope } = setup();
  const other = setup(2);
  const plans = emptyPlans();
  choosePlan(plans, request, draft, offer, start, start);
  choosePlan(plans, other.request, other.draft, other.offer, start, start);
  const before = structuredClone(plans);
  assert.equal(before.agreements[0].commitment, 160);
  for (const now of [start + 1, start + 2]) {
    pricePendingHolds(plans, scope, true, now);
    assert.deepEqual(plans.agreements[0], { ...before.agreements[0], commitment: 30 });
    assert.deepEqual(plans.agreements[1], before.agreements[1]);
  }
  pricePendingHolds(plans, scope, false, start + 3);
  assert.deepEqual(plans, before);
  pricePendingHolds(plans, scope, true, start + day);
  assert.deepEqual(plans, before);
  assert.deepEqual(ongoing(plans, start + day), []);
});

test('a pending second track keeps one rolling reserve when the first term ends', async t => {
  const { run, a, b, catalog, dir, config } = await monitor(t, true, true);
  const scope = artistScope(config, a.draft.runtime);
  const { state } = enroll(scope, initialJournal(scope), graph(), start - 171 * day);
  state.terms[a.request.runtime + ':' + a.request.hash].until = start + 2;
  await save(config.directory, 'artist-terms.json', { [a.draft.runtime]: state });
  let time = (await run(319)).view.observedAt;
  t.mock.method(Date, 'now', () => time);
  const api = Fastify();
  t.after(() => api.close());
  const model = { getMetadata: () => ({ state: 'fresh' }), getSnapshot: () => catalog, refresh: async () => {} } as unknown as CatalogReadModel;
  const session = async (token: string) => ({ valid: true as const, chainId: config.chainId, address: token === 'a' ? a.owner : b.owner, jti: '' });
  await api.register(artistAvailability(model, dir, session, config.planningDirectory));
  const url = '/api/artist/availability';
  const reserve = (artist: typeof a, hash: string) =>
    api.inject({
      method: 'POST',
      url: url + '/plan',
      headers: { authorization: artist === a ? 'Bearer a' : 'Bearer b' },
      payload: { ...artist.request, hash, observedAt: time }
    });
  const getB = async () => {
    const reply = await api.inject({ url, headers: { authorization: 'Bearer b' } });
    assert.equal(reply.statusCode, 200);
    return reply.json();
  };
  const held = await reserve(a, '0x' + '02'.repeat(32));
  assert.equal(held.statusCode, 200);
  assert.equal(held.json().plans[0].holdUntil, start + 1 + day);
  const planning = config.planningDirectory;
  assert.ok(planning);
  const [reservation] = (await readPlans(planning)).agreements;
  assert.equal(reservation.commitment, 30);
  const { view } = await run(319, 'first-grant-absent');
  assert.equal(view.offers?.[a.draft.runtime], undefined);
  time = view.observedAt;
  assert.equal(view.tracks[0].status, 'ended');
  assert.equal(view.holdReleases?.[a.draft.runtime], reservation.binding);
  assert.deepEqual((await readPlans(planning)).agreements, [{ ...reservation, commitment: 160 }]);
  // Both drafts need 30 bytes each, plus one 130-byte reserve per account.
  const blocked = await getB();
  assert.equal(blocked.drafts[0].status, 'shortfall');
  assert.deepEqual(blocked.choices[0].options, []);
  assert.equal(blocked.trials[b.draft.runtime].available, false);
  const hash = '0x' + '03'.repeat(32);
  assert.equal((await reserve(b, hash)).statusCode, 409);
  time = (await run(320)).view.observedAt;
  const available = await getB();
  assert.equal(available.choices[0].options.length, 2);
  assert.equal(available.trials[b.draft.runtime].available, true);
  assert.equal((await reserve(b, hash)).statusCode, 200);
});

test('only the artist can relinquish an unpublished hold after confirmed grant loss', async t => {
  const { run, a, b, catalog, dir, config } = await monitor(t, true, true);
  let time = (await run(319)).view.observedAt;
  t.mock.method(Date, 'now', () => time);
  const api = Fastify();
  t.after(() => api.close());
  const model = { getMetadata: () => ({ state: 'fresh' }), getSnapshot: () => catalog, refresh: async () => {} } as unknown as CatalogReadModel;
  let checks = 0;
  const session = async (token: string) => ({
    valid: true as const,
    chainId: config.chainId,
    address: token === 'a' ? a.owner : b.owner,
    jti: token === 'changing' ? String(++checks) : ''
  });
  await api.register(artistAvailability(model, dir, session, config.planningDirectory));
  const url = '/api/artist/availability';
  const get = async (who: string) => {
    const reply = await api.inject({ url, headers: { authorization: 'Bearer ' + who } });
    assert.equal(reply.statusCode, 200);
    return reply.json();
  };
  const submit = (body: Record<string, unknown>, who = 'b') =>
    api.inject({
      method: 'POST',
      url: url + '/plan',
      headers: { authorization: 'Bearer ' + who },
      payload: { ...b.request, observedAt: time, ...body }
    });
  const held = await submit({});
  assert.equal(held.statusCode, 200);
  const [reservation] = held.json().plans;
  const { holdUntil } = reservation;
  const release = { action: 'release', holdUntil };
  time = (await run(319, 'unconfirmed')).view.observedAt;
  assert.deepEqual((await get('b')).choices, []);
  assert.equal((await submit(release)).statusCode, 409);
  // At exactly the safety margin the hold is releasable, but no
  // replacement, new term or trial can be offered from that observation.
  const head = 1000 + (time - start + 1) * 2 + 1;
  const ending = await run(319, 'registered', {
    expiresAt: head + 20_000,
    remainingTransactions: 60,
    remainingRenewBytes: '500',
    remainingStoreBytes: '500'
  });
  time = ending.view.observedAt;
  const onlyMine = [{ runtime: b.draft.runtime, options: [], extensions: [], plans: [reservation] }];
  const atMargin = await get('b');
  assert.deepEqual(atMargin.choices, onlyMine);
  assert.equal(atMargin.trials[b.draft.runtime].available, false);
  assert.equal((await submit({})).statusCode, 409);
  const { view } = await run(319, 'second-grant-absent');
  time = view.observedAt;
  assert.equal(view.offers?.[b.draft.runtime], undefined);
  const mine = await get('b');
  assert.deepEqual(mine.choices, onlyMine);
  assert.equal((await submit({ ...release, observedAt: ending.view.observedAt })).statusCode, 409);
  assert.equal(mine.trials[b.draft.runtime].available, false);
  assert.equal((await get('a')).drafts[0].status, 'shortfall');
  assert.ok(!JSON.stringify(mine).includes(a.owner));
  assert.ok(!JSON.stringify(mine).includes('holdReleases'));
  assert.equal((await submit({ action: 'release' })).statusCode, 400);
  assert.equal((await submit({ holdUntil })).statusCode, 400);
  for (const payload of [
    {},
    { action: 'extend', previousUntil: time + day },
    { ...release, holdUntil: holdUntil - 1 },
    { ...release, months: 12 },
    { ...release, hash: '0x' + '99'.repeat(32) }
  ]) {
    assert.equal((await submit(payload)).statusCode, 409);
  }
  assert.equal((await submit(release, 'a')).statusCode, 409);
  const journal = config.planningDirectory;
  assert.ok(journal);
  const before = await readPlans(journal);
  assert.equal((await submit(release, 'changing')).statusCode, 401);
  assert.equal(checks, 2);
  assert.deepEqual(await readPlans(journal), before);
  const different = structuredClone(view);
  assert.ok(different.holdReleases);
  different.holdReleases[b.draft.runtime] = a.offer.binding;
  await save(dir, 'availability.json', different);
  assert.equal((await submit(release)).statusCode, 409);
  assert.deepEqual(await readPlans(journal), before);
  await save(dir, 'availability.json', view);
  assert.deepEqual((await get('b')).choices, mine.choices);
  const response = await submit(release);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { plans: [] });
  assert.deepEqual((await get('b')).choices, []);
  assert.equal((await submit(release)).statusCode, 409);
  assert.equal((await get('a')).drafts[0].status, 'fits');
});

test('an expiring grant permits releasing a second hold without exposing or changing the accepted plan', async t => {
  const { run, a, catalog, dir, config } = await monitor(t, true, true);
  const planning = config.planningDirectory;
  assert.ok(planning);
  const runtime = a.request.runtime;
  const scope = artistScope(config, runtime);
  // A reserved track registered before the monitor's first pass.
  await withPlans(planning, async plans => {
    choosePlan(plans, a.request, a.draft, { ...a.offer, binding: artistBinding(scope) }, start, start);
  });
  let time = (await run(500)).view.observedAt;
  const [accepted] = (await readPlans(planning)).agreements;
  assert.equal(accepted.accepted, true);
  t.mock.method(Date, 'now', () => time);
  const api = Fastify();
  t.after(() => api.close());
  const model = { getMetadata: () => ({ state: 'fresh' }), getSnapshot: () => catalog, refresh: async () => {} } as unknown as CatalogReadModel;
  await api.register(artistAvailability(model, dir, async () => ({ valid: true, chainId: config.chainId, address: a.owner, jti: 'artist' }), planning));
  const url = '/api/artist/availability';
  const headers = { authorization: 'Bearer owner' };
  const submit = (body: Record<string, unknown>) =>
    api.inject({
      method: 'POST',
      url: url + '/plan',
      headers,
      payload: { ...a.request, observedAt: time, hash: '0x' + '99'.repeat(32), ...body }
    });
  const held = await submit({});
  assert.equal(held.statusCode, 200);
  const pending = held.json().plans.find((p: { accepted: boolean }) => !p.accepted);
  assert.ok(pending);
  const nextGrant = (margin: number) => ({
    expiresAt: 1000 + (time - start + 1) * 2 + margin,
    remainingTransactions: 60,
    remainingRenewBytes: '500',
    remainingStoreBytes: '500'
  });
  time = (await run(500, 'registered', nextGrant(20_000))).view.observedAt;
  const mine = await api.inject({ url, headers });
  assert.deepEqual(mine.json().choices, [{ runtime, options: [], extensions: [], plans: [pending] }]);
  const release = { action: 'release', holdUntil: pending.holdUntil };
  assert.equal((await submit({ ...release, hash: a.request.hash })).statusCode, 409);
  const done = await submit(release);
  assert.equal(done.statusCode, 200);
  assert.deepEqual(done.json(), { plans: [] });
  assert.deepEqual((await readPlans(planning)).agreements, [accepted]);
  assert.deepEqual((await api.inject({ url, headers })).json().choices, []);
  time = (await run(500, 'registered', nextGrant(20_001))).view.observedAt;
  const refreshed = (await api.inject({ url, headers })).json();
  assert.equal(refreshed.choices[0].options.length, 2);
  assert.deepEqual(
    refreshed.choices[0].plans.map((p: { hash: string }) => p.hash),
    [a.request.hash]
  );
});

test('a review date inside the observation window retires only that artist’s estimate', async t => {
  const { run, a, b, catalog, dir, config } = await monitor(t, true, true);
  const scope = artistScope(config, a.draft.runtime);
  const terms = enroll(scope, initialJournal(scope), graph(), start - 171 * day);
  const deadline = start + 1000;
  Object.values(terms.state.terms)[0].until = deadline;
  await save(config.directory, 'artist-terms.json', { [a.draft.runtime]: terms.state });
  await run(500, 'registered', { expiresAt: 6000000, remainingTransactions: 90, remainingRenewBytes: '880', remainingStoreBytes: '30' });
  let time = deadline - 1;
  t.mock.method(Date, 'now', () => time);
  const api = Fastify();
  t.after(() => api.close());
  const model = { getMetadata: () => ({ state: 'fresh' }), getSnapshot: () => catalog, refresh: async () => {} } as unknown as CatalogReadModel;
  await api.register(
    artistAvailability(
      model,
      dir,
      async token => ({ valid: true, chainId: config.chainId, address: token === 'a' ? a.owner : b.owner, jti: '' }),
      config.planningDirectory
    )
  );
  const get = async (token: string) => {
    const reply = await api.inject({ url: '/api/artist/availability', headers: { authorization: 'Bearer ' + token } });
    assert.equal(reply.statusCode, 200);
    return reply.json();
  };
  const flags = (r: { choices: { options: { reviewGrant?: boolean }[] }[] }) => r.choices[0].options.map(o => o.reviewGrant);
  assert.deepEqual(flags(await get('a')), [false, true]);
  time = deadline;
  const after = await get('a');
  assert.equal(after.tracks[0].status, 'ended');
  assert.deepEqual(after.choices[0].extensions, []);
  assert.deepEqual(flags(after), [undefined, undefined]);
  assert.deepEqual(flags(await get('b')), [false, true]);
});
