import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { save } from './bulletinMediaState.js';
import { artistAvailability } from '../routes/artistAvailability.js';
import { deriveProductAccountH160 } from './signatures.js';
import { artistScope, monitorSchema } from './artistAllowance.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { initialJournal, enroll } from './artistRenewalPolicy.js';
import {
  applyPlans,
  choosePlan,
  commitObservedPlans,
  emptyPlans,
  initializePlans,
  makeOffer,
  ongoing,
  previewPlan,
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
function graph(): ConservationPlan {
  const { request, scope } = setup();
  return {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: { genesis: scope.genesis, account: 'writer' },
    warningBlocks: 20000,
    criticalBlocks: 5000,
    retainedReserve: { transactions: 1, bytes: '1' },
    sources: (['audio', 'cover', 'metadata'] as const).map((kind, i) => {
      const root = CID.createV1(0x70, create(0xb220, new Uint8Array(32).fill(i))).toString();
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
test('a released draft cannot be replayed and an old request cannot cancel a later hold', () => {
  const { offer, request, draft } = setup(),
    p = emptyPlans();
  const cancel = { ...request, action: 'release' as const };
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
  const observedAt = Date.now() - 50,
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
  await observe(dir, planning, {
    chainId,
    directoryAddress: scope.directoryAddress,
    observedAt,
    tracks: [],
    drafts: [draft],
    offers: { [draft.runtime]: offer },
    trials: { [draft.runtime]: trial }
  });
  const url = '/api/artist/availability';
  const get = (token: string) => api.inject({ url, headers: { authorization: 'Bearer ' + token } });
  assert.equal((await get('other')).body.includes(trial.id), false);
  assert.deepEqual((await get('mine')).json().trials[draft.runtime], trial);
  const res = await api.inject({ method: 'POST', url: url + '/plan', payload: { ...request, observedAt }, headers: { authorization: 'Bearer mine' } });
  assert.equal(res.statusCode, 200);
  assert.equal((await get('mine')).json().trials[draft.runtime].available, false);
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
  assert.equal(response.json().choices[0].options.length, 2);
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
  const release = () => api.inject({ method: 'POST', url: url + '/plan', payload: { ...input, action: 'release' }, headers });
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

test('a hold becoming active cannot free an obsolete offer for another artist after an interrupted publication', async t => {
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
  const getB = () => api.inject({ url: base, headers: { authorization: 'Bearer B' } });
  const reserve = (who: typeof a, time: number) =>
    api.inject({
      method: 'POST',
      url: base + '/plan',
      payload: { ...who.request, observedAt: time },
      headers: { authorization: who === a ? 'Bearer A' : 'Bearer B' }
    });
  // Each draft holds 160 bytes. Both cannot fit in a pool of 319 bytes.
  const project = (time: number, active: boolean, remaining = '319') => {
    const offers = { [a.draft.runtime]: { ...a.offer }, [b.draft.runtime]: { ...b.offer } };
    const drafts = [{ ...a.draft }, { ...b.draft }];
    poolOffers([{ remaining, obligations: active ? 160n : 0n }], offers, drafts, new Set(active ? [a.draft.runtime] : []));
    return statusSchema.parse({ chainId: 42, directoryAddress: a.scope.directoryAddress, observedAt: time, tracks: [], offers, drafts });
  };
  const original = project(observedAt, false);
  await observe(dir, planning, original);
  const before = await readPlans(planning);
  assert.equal((await reserve(a, observedAt)).statusCode, 200);
  assert.equal((await reserve(b, observedAt)).statusCode, 409);
  // A concurrent consent invalidates a monitor pass that started before the hold.
  await assert.rejects(
    commitObservedPlans(planning, before, before, original, async () => assert.fail('Overwrote terms')),
    /choices changed/
  );
  const snapshot = await readPlans(planning);
  const next = structuredClone(snapshot);
  const time = ++clock;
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
  const refreshed = ++clock;
  await observe(dir, planning, project(refreshed, true, '320'));
  assert.equal((await reserve(b, refreshed)).statusCode, 200);
  assert.equal((await reserve(b, refreshed)).statusCode, 200);
  const final = await readPlans(planning);
  assert.deepEqual(final.agreements[0], committed.agreements[0]);
  assert.deepEqual(
    final.agreements.map(p => p.accepted),
    [true, false]
  );
});
