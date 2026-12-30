import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtemp, rm, chmod, symlink, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { save } from '../services/bulletinMediaState.js';
import type { CatalogMetadata, CatalogSnapshot } from '../services/catalog/types.js';
import type { SessionVerification } from '../services/sessionTokens.js';
import { artistInventory } from './artistInventory.js';

const artist = '0x1111111111111111111111111111111111111111' as const;
const runtime = '0x2222222222222222222222222222222222222222';
const admin = '0x3333333333333333333333333333333333333333';
const directory = '0x4444444444444444444444444444444444444444';
const factory = '0x5555555555555555555555555555555555555555';
const other = '0x6666666666666666666666666666666666666666' as const;
const hash = '0x' + 'ab'.repeat(32);
const chainId = 31337;
const valid = { valid: true, address: artist, chainId, jti: 'session' } as const;

async function fixture(t: TestContext, verify: () => SessionVerification = () => valid) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-artist-view-'));
  const server = Fastify({ logger: false });
  t.after(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });
  const filename = `runtime-${runtime}.json`;
  const report = {
    version: 1,
    directory,
    chainId,
    factory,
    artist,
    runtime,
    state: 'matched',
    observedAt: Date.now() - 4000,
    anchor: { number: '8', hash },
    metadata: 'installed',
    contributions: 'installed',
    admin,
    offeredAdmin: null
  };
  const write = (changes: Record<string, unknown> = {}) => save(dir, filename, { ...report, ...changes });
  await write();
  const now = new Date().toISOString();
  const snapshot: CatalogSnapshot = {
    schemaVersion: 1,
    chainId,
    directoryAddress: directory,
    artists: [{ artistAddress: artist, runtimeAddress: runtime, name: 'Test', releaseCount: 0, activeReleaseCount: 0, latestReleaseBlock: 0 }],
    lastIndexedBlock: 8,
    lastIndexedBlockHash: hash,
    releases: [],
    chainHeadBlock: 8,
    indexedAt: now,
    reconciledAt: now
  };
  const meta = { state: 'empty' } as CatalogMetadata;
  await server.register(artistInventory({ refresh: async () => {}, getSnapshot: () => snapshot, getMetadata: () => meta }, dir, factory, async () => verify()));
  const get = (token = true) =>
    server.inject({ method: 'GET', url: `/api/artist/modules?runtime=${other}`, headers: token ? { authorization: 'Bearer test-token-on-this-device' } : {} });
  return { get, write, meta, snapshot, report, file: join(dir, filename) };
}

test('Studio module notice requires an artist session, never selects from query parameters or exposes a proposed admin', async t => {
  const f = await fixture(t);
  assert.equal((await f.get(false)).statusCode, 401);
  const response = await f.get();
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'private, no-store');
  assert.deepEqual(response.json(), {
    artist,
    runtime,
    chainId,
    observedAt: f.report.observedAt,
    expiresAt: f.report.observedAt + 3600000,
    block: 8,
    metadata: 'installed',
    contributions: 'installed',
    admin,
    transferPending: false
  });
  await f.write({ state: 'pending-admin', offeredAdmin: other, metadata: 'missing' });
  const pending = await f.get();
  assert.equal(pending.json().transferPending, true);
  assert.equal(pending.json().admin, admin);
  assert.equal(pending.body.includes(other), false);
  await f.write({ state: 'metadata-available', metadata: 'missing' });
  assert.equal((await f.get()).json().metadata, 'missing');
});

test('refuses another audience, stale or inconsistent report, unsupported generation, unknown capability and extra data', async t => {
  const f = await fixture(t);
  for (const entry of [
    { artist: other },
    { factory: other },
    { directory: other },
    { runtime: other },
    { chainId: 1 },
    { observedAt: 1 },
    { observedAt: Date.now() + 90000 },
    { admin: '0x' + '0'.repeat(40) },
    { state: 'review' },
    { state: 'pending-admin' },
    { state: 'metadata-available' },
    { metadata: 'missing' },
    { anchor: { number: '9', hash } },
    { anchor: { number: '8', hash: '0x' + 'ff'.repeat(32) } },
    { contributions: 'unknown' },
    { simulation: 'should not reach the app' }
  ]) {
    await f.write(entry);
    const response = await f.get();
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), {});
  }
});

test('an ambiguous or stale catalog, unsafe filesystem and account switch deny display', async t => {
  const f = await fixture(t);
  f.meta.state = 'stale-cache';
  assert.equal((await f.get()).statusCode, 503);
  f.meta.state = 'fresh';
  f.snapshot.artists.push({ ...f.snapshot.artists[0], artistAddress: other });
  assert.equal((await f.get()).statusCode, 503);
  f.snapshot.artists.pop();
  await chmod(f.file, 0o644);
  assert.equal((await f.get()).statusCode, 503);
  await chmod(f.file, 0o600);
  await rename(f.file, f.file + '.other');
  await symlink(f.file + '.other', f.file);
  assert.equal((await f.get()).statusCode, 503);
  let calls = 0;
  const switched = await fixture(t, () => (calls++ ? { ...valid, address: other } : valid));
  assert.equal((await switched.get()).statusCode, 401);
});
