import assert from 'node:assert/strict';
import { chmod, link, mkdir, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { exportFixture, invokeExport } from './artistCatalogExport.fixture.js';
import { exportArtistCatalog, observedCatalog, type CatalogObservation, type ExportMode } from './artistCatalogExport.js';
import { catalogSourceSchema } from './artistCatalogSource.js';
import { artistScope } from './artistAllowance.js';
import { collectArtistTracks } from './artistRenewalInventory.js';
import { progressFor } from './catalog/progress.js';
import { JsonCatalogSnapshotStore } from './catalog/snapshotStore.js';
import type { ReleaseAdmissionLedger } from './bulletinReleaseAdmission.js';

type Fixture = Awaited<ReturnType<typeof exportFixture>>;
const run = ({ monitor, row, now }: Fixture, source: CatalogObservation = row, mode: ExportMode = '--export') =>
  exportArtistCatalog(
    monitor,
    mode,
    2,
    async () => source,
    () => now
  );

function observation(content: Fixture['current'], serverNow: number) {
  return { content, progress: progressFor(content, content), serverNow };
}

function nextBlock(f: Fixture) {
  return {
    ...structuredClone(f.current),
    lastIndexedBlock: f.current.lastIndexedBlock + 1,
    chainHeadBlock: f.current.chainHeadBlock + 1,
    lastIndexedBlockHash: '0x' + '88'.repeat(32),
    indexedAt: new Date(f.now).toISOString()
  };
}

test('exports a complete monitor-readable snapshot from newer compact progress without refreshing repeated reads', async t => {
  const f = await exportFixture(t);
  const { directory, monitor, current, now } = f;
  const file = monitor.catalogFile;
  const summary = { artists: 2, releases: 1, ageMs: 1000 };
  assert.deepEqual(await run(f, f.row, '--check'), { ...summary, state: 'checked' });
  assert.deepEqual(await readdir(directory), []);
  assert.deepEqual(await run(f), { ...summary, state: 'exported' });
  assert.deepEqual(await readdir(directory), ['snapshot.json']);
  const info = await stat(file);
  assert.equal(info.mode & 0o777, 0o600);
  const loaded = await new JsonCatalogSnapshotStore(file).load();
  assert.deepEqual(loaded, current);
  const accepted = await collectArtistTracks(
    artistScope(monitor, monitor.artists[0].runtime),
    loaded,
    now,
    'synthetic',
    { releases: [] } as unknown as ReleaseAdmissionLedger,
    async () => assert.fail('No admitted jobs')
  );
  assert.deepEqual(accepted.unmatched, [current.releases[0].id]);
  assert.deepEqual(await run(f), { ...summary, state: 'unchanged' });
  assert.equal((await stat(file)).ino, info.ino);
  const newer = observation(nextBlock(f), now);
  assert.equal((await run(f, newer)).state, 'exported');
  assert.notEqual((await stat(file)).ino, info.ino);
  await assert.rejects(run(f), { phase: 'catalog' });
  assert.equal((await new JsonCatalogSnapshotStore(file).load())?.indexedAt, newer.progress.checkpoint.indexedAt);
});

test('requires a verified owner for a pre-publication empty catalog and accepts the five-minute boundary', async t => {
  const f = await exportFixture(t);
  const { content } = f.row;
  content.releases = [];
  Object.assign(content.artists[0], { releaseCount: 0, latestReleaseBlock: 0 });
  const at = new Date(f.now - 300_000).toISOString();
  f.row.progress = progressFor(content, { ...content, indexedAt: at, reconciledAt: at });
  assert.deepEqual(await run(f), { state: 'exported', artists: 2, releases: 0, ageMs: 300_000 });
  content.artists.shift();
  f.row.progress = progressFor(content, { ...content, indexedAt: new Date(f.now).toISOString(), reconciledAt: at });
  await assert.rejects(run(f), { phase: 'catalog' });
});

test('rejects future, stale, incomplete and inconsistent observations without publishing', async t => {
  const f = await exportFixture(t);
  const invalid = (change: (row: Fixture['row']) => void) => {
    const row = structuredClone(f.row);
    change(row);
    assert.throws(() => observedCatalog(f.monitor, row, 2));
  };
  await assert.rejects(run(f, { ...f.row, progress: null }), { phase: 'catalog' });
  await assert.rejects(run(f, { ...f.row, content: null }), { phase: 'catalog' });
  invalid(r => {
    r.progress.revision = 'f'.repeat(64);
  });
  invalid(r => {
    r.progress.base.lastIndexedBlock++;
  });
  invalid(r => {
    r.content.releases[0].title += '!';
  });
  invalid(r => {
    r.progress.checkpoint.chainId++;
  });
  invalid(r => {
    r.progress.checkpoint.directoryAddress = f.monitor.artists[0].owner;
  });
  invalid(r => {
    r.progress.checkpoint.catchingUp = true;
  });
  invalid(r => {
    r.progress.checkpoint.chainHeadBlock++;
  });
  invalid(r => {
    r.progress.checkpoint.lastIndexedBlock = 9;
    r.progress.checkpoint.chainHeadBlock = 11;
  });
  invalid(r => {
    r.progress.checkpoint.indexedAt = new Date(f.now + 1).toISOString();
  });
  invalid(r => {
    r.progress.checkpoint.reconciledAt = new Date(f.now + 1).toISOString();
  });
  invalid(r => {
    r.serverNow += 300_000;
  });
  invalid(r => {
    r.serverNow -= 2_000;
  });
  invalid(r => {
    Object.assign(r.progress.checkpoint, { excludedRuntimes: [] });
  });
  // Recompute the binding to exercise inventory checks even on matching revisions.
  const invalidContent = (change: (content: Fixture['row']['content']) => void) =>
    invalid(r => {
      change(r.content);
      r.progress = progressFor(r.content, { ...r.content, indexedAt: new Date(f.now).toISOString(), reconciledAt: new Date(f.now).toISOString() });
    });
  invalidContent(c => {
    c.chainId++;
  });
  invalidContent(c => {
    c.directoryAddress = f.monitor.artists[0].owner;
  });
  invalidContent(c => {
    c.excludedReleases = [{ id: 'excluded', reason: 'outside limits' }];
  });
  invalidContent(c => {
    c.excludedRuntimes = [{ runtimeAddress: c.artists[0].runtimeAddress, code: 'execution-failed', reason: 'quarantined' }];
  });
  invalidContent(c => {
    c.artists[1].releaseCount++;
  });
  invalidContent(c => {
    c.artists[0].activeReleaseCount++;
  });
  invalidContent(c => {
    c.artists[0].latestReleaseBlock++;
  });
  invalidContent(c => {
    c.artists[0].artistAddress = c.artists[1].artistAddress;
  });
  invalidContent(c => {
    c.artists[1].runtimeAddress = c.artists[0].runtimeAddress;
  });
  invalidContent(c => {
    c.releases[0].artistAddress = c.artists[1].artistAddress;
  });
  invalidContent(c => {
    c.releases[0].id = 'wrong-id';
  });
  invalidContent(c => {
    c.releases[0].sourceBlock = 11;
  });
  invalidContent(c => {
    c.releases.push({ ...c.releases[0] });
    c.artists[0].releaseCount++;
  });
  assert.deepEqual(await readdir(f.directory), []);
  await run(f);
  const raw = await readFile(f.monitor.catalogFile);
  f.row.progress.checkpoint.catchingUp = true;
  await assert.rejects(run(f), { phase: 'catalog' });
  assert.deepEqual(await readFile(f.monitor.catalogFile), raw);
  assert.deepEqual(await readdir(f.directory), ['snapshot.json']);
});

test('a disconnect, concurrent attempt or locally stale read cannot publish or leave a stale lock', async t => {
  const f = await exportFixture(t);
  const { monitor, row, now } = f;
  let proceed!: () => void, ready!: () => void;
  const gate = new Promise<void>(resolve => {
    proceed = resolve;
  });
  const admitted = new Promise<void>(resolve => {
    ready = resolve;
  });
  const first = exportArtistCatalog(
    monitor,
    '--export',
    2,
    async () => {
      ready();
      await gate;
      throw new Error('synthetic sensitive driver detail');
    },
    () => now
  );
  await admitted;
  try {
    await assert.rejects(run(f), { phase: 'destination' });
  } finally {
    proceed();
  }
  await assert.rejects(first, { phase: 'database', message: 'Incomplete artist catalog export' });
  await assert.rejects(
    exportArtistCatalog(
      monitor,
      '--export',
      2,
      async () => row,
      () => now + 300_000
    ),
    { phase: 'catalog' }
  );
  await assert.rejects(
    exportArtistCatalog(
      monitor,
      '--export',
      2,
      async () => row,
      () => now - 2_000
    ),
    { phase: 'catalog' }
  );
  assert.deepEqual(await readdir(f.directory), []);
  assert.equal((await run(f)).state, 'exported');
});

test('refuses sidecars, linked files, unrelated data and directories or files with public permissions', async t => {
  const f = await exportFixture(t);
  const file = f.monitor.catalogFile;
  const denied = () => assert.rejects(run(f), { phase: 'destination' });
  await chmod(f.directory, 0o755);
  await denied();
  await chmod(f.directory, 0o700);
  await writeFile(file + '.checkpoint', JSON.stringify(f.row.progress));
  await denied();
  await rm(file + '.checkpoint');
  const interrupted = async () => {
    await writeFile(file + '.checkpoint', JSON.stringify(f.row.progress), { mode: 0o600 });
    return f.row;
  };
  await assert.rejects(
    exportArtistCatalog(f.monitor, '--export', 2, interrupted, () => f.now),
    { phase: 'destination' }
  );
  assert.deepEqual(await readdir(f.directory), ['snapshot.json.checkpoint']);
  await rm(file + '.checkpoint');
  await symlink(f.policy, file);
  await denied();
  await rm(file);
  await link(f.policy, file);
  await denied();
  await rm(file);
  await writeFile(file, 'unrelated', { mode: 0o600 });
  await denied();
  assert.equal(await readFile(file, 'utf8'), 'unrelated');
  await rm(file);
  await run(f);
  await chmod(file, 0o644);
  await denied();
  const alias = join(f.root, 'alias');
  await symlink(f.directory, alias);
  f.monitor.catalogFile = join(alias, 'snapshot.json');
  await denied();
});

test('CLI requires explicit mode, private policy and a dedicated reader URL, with no fallback or private diagnostics', async t => {
  const f = await exportFixture(t);
  const url = 'postgresql://test:private-canary@127.0.0.1:1/dotify_w36_test';
  // Deliberately invalid app-only settings. API startup/config validation
  // would fail noisily if it became reachable from the monitor schema again.
  const env = { STATE_NAMESPACE: 'synthetic', CATALOG_DATABASE_URL: url, API_PORT: 'invalid', SESSION_SECRET: 'private-canary' };
  const failure = { code: 1, stdout: '', stderr: '{"state":"incomplete","phase":"configuration"}\n' };
  assert.deepEqual(await invokeExport([f.policy], env), failure);
  assert.deepEqual(await invokeExport([f.policy, '--export', '--check'], env), failure);
  assert.deepEqual(await invokeExport([f.policy, '--export'], { STATE_NAMESPACE: 'synthetic', DATABASE_URL: url }), failure);
  assert.deepEqual(await invokeExport([f.policy, '--check'], { ...env, CATALOG_SNAPSHOT_PATH: f.monitor.catalogFile }), failure);
  await chmod(f.policy, 0o644);
  assert.deepEqual(await invokeExport([f.policy, '--export'], env), failure);
  assert.deepEqual(await readdir(f.directory), []);
  assert.equal(catalogSourceSchema.safeParse({ ...env, CATALOG_DATABASE_URL: url + '?host=override' }).success, false);
  assert.equal(catalogSourceSchema.safeParse({ ...env, CATALOG_CONFIRMATIONS: '' }).success, false);
});

test('a later timestamp cannot erase a registered release, artist mapping or the last reconciliation', async t => {
  const f = await exportFixture(t);
  await run(f);
  const bytes = await readFile(f.monitor.catalogFile);
  const empty = { ...structuredClone(f.current), indexedAt: new Date(f.now).toISOString(), releases: [] };
  Object.assign(empty.artists[0], { releaseCount: 0, latestReleaseBlock: 0 });
  const consistent = observation(empty, f.now);
  assert.deepEqual(observedCatalog(f.monitor, consistent, 2), empty);
  await assert.rejects(run(f, consistent), { phase: 'catalog' });
  const added = { ...structuredClone(f.current), indexedAt: new Date(f.now).toISOString() };
  const release = added.releases[0];
  const hash = '0x' + '99'.repeat(32);
  added.releases.push({ ...release, hash, id: release.runtimeAddress + ':' + hash });
  added.artists[0].releaseCount++;
  await assert.rejects(run(f, observation(added, f.now)), { phase: 'catalog' });
  await assert.rejects(run(f, observation({ ...nextBlock(f), artists: empty.artists, releases: [] }, f.now)), { phase: 'catalog' });
  const shortened = nextBlock(f);
  shortened.artists.pop();
  await assert.rejects(run(f, observation(shortened, f.now)), { phase: 'catalog' });
  const rollback = nextBlock(f);
  rollback.reconciledAt = new Date(Date.parse(f.current.reconciledAt) - 1).toISOString();
  await assert.rejects(run(f, observation(rollback, f.now)), { phase: 'catalog' });
  assert.deepEqual(await readFile(f.monitor.catalogFile), bytes);
  const changed = nextBlock(f);
  changed.artists[0].activeReleaseCount = 1;
  changed.releases[0].active = true;
  changed.releases[0].sourceBlock = changed.releases[0].registeredAtBlock;
  assert.equal((await run(f, observation(changed, f.now))).state, 'exported');
  assert.deepEqual(await new JsonCatalogSnapshotStore(f.monitor.catalogFile).load(), changed);
});

test('a later heartbeat cannot change catalog contents at the same block in either mode', async t => {
  const f = await exportFixture(t);
  await run(f);
  const bytes = await readFile(f.monitor.catalogFile);
  const mutations: ((s: Fixture['current']) => void)[] = [
    snapshot => {
      snapshot.releases[0].active = true;
      snapshot.artists[0].activeReleaseCount = 1;
    },
    snapshot => {
      snapshot.releases[0].audioRef = 'dotify:enc:other-source';
    },
    snapshot => {
      snapshot.releases[0].sourceBlock++;
    },
    snapshot => {
      snapshot.releases[0].accessMode = 'subscription';
    },
    snapshot => {
      snapshot.artists[1].name = 'Different artist name';
    }
  ];
  for (const change of mutations) {
    const current = { ...structuredClone(f.current), indexedAt: new Date(f.now).toISOString() };
    change(current);
    // Each pair is internally valid. The conflicting fact only appears
    // when compared with the last acknowledged observation on disk.
    const committed = observation(current, f.now);
    assert.deepEqual(observedCatalog(f.monitor, committed, 2), current);
    for (const mode of ['--check', '--export'] as const) {
      await assert.rejects(run(f, committed, mode), { phase: 'catalog' });
      assert.deepEqual(await readFile(f.monitor.catalogFile), bytes);
    }
  }
  assert.equal((await run(f)).state, 'unchanged');
});

test('a constant head keeps its first observation across runs, expires after five minutes and recovers at a later block', async t => {
  const f = await exportFixture(t);
  await run(f);
  const previous = await readFile(f.monitor.catalogFile);
  const heartbeat = async (ageMs: number) => {
    const now = Date.parse(f.current.indexedAt) + ageMs;
    const at = new Date(now).toISOString();
    return run({ ...f, now }, observation({ ...f.current, indexedAt: at, reconciledAt: at }, now));
  };
  assert.deepEqual(await heartbeat(300_000), { state: 'unchanged', ageMs: 300_000, artists: 2, releases: 1 });
  await assert.rejects(heartbeat(300_001), { phase: 'catalog' });
  assert.deepEqual(await readFile(f.monitor.catalogFile), previous);
  const now = f.now + 300_000;
  const fresh = { ...nextBlock(f), indexedAt: new Date(now).toISOString(), reconciledAt: new Date(now).toISOString() };
  assert.equal((await run({ ...f, now }, observation(fresh, now))).state, 'exported');
});

test('a recent heartbeat cannot conceal an overdue full reconciliation beyond one bounded poll', async t => {
  const f = await exportFixture(t);
  const row = structuredClone(f.row);
  row.progress.checkpoint.reconciledAt = new Date(f.now - 310_000).toISOString();
  assert.equal((await run(f, row, '--check')).state, 'checked');
  row.progress.checkpoint.reconciledAt = new Date(f.now - 310_001).toISOString();
  await assert.rejects(run(f, row), { phase: 'catalog' });
  assert.equal(observedCatalog(f.monitor, row, 2, 15_000).lastIndexedBlock, 20);
  assert.deepEqual(await readdir(f.directory), []);
});

test('an atomic replacement under the same name wins over a delayed export, even for an unchanged read', async t => {
  const f = await exportFixture(t);
  await run(f);
  const replacement = join(f.root, 'replacement.json');
  const later = { ...nextBlock(f), lastIndexedBlock: 22, chainHeadBlock: 24, lastIndexedBlockHash: '0x' + '99'.repeat(32) };
  const newerBytes = JSON.stringify(later);
  await writeFile(replacement, newerBytes, { mode: 0o600 });
  const delayed = async () => {
    await rename(replacement, f.monitor.catalogFile);
    return observation(nextBlock(f), f.now);
  };
  await assert.rejects(
    exportArtistCatalog(f.monitor, '--export', 2, delayed, () => f.now),
    { phase: 'destination' }
  );
  assert.equal(await readFile(f.monitor.catalogFile, 'utf8'), newerBytes);
  const swap = async () => {
    await rename(f.monitor.catalogFile, replacement);
    await symlink(replacement, f.monitor.catalogFile);
    return observation(later, f.now);
  };
  await assert.rejects(
    exportArtistCatalog(f.monitor, '--export', 2, swap, () => f.now),
    { phase: 'destination' }
  );
  assert.equal(await readFile(replacement, 'utf8'), newerBytes);
  assert.deepEqual(await readdir(f.directory), ['snapshot.json']);
});

test('a swapped directory cannot claim the prior writer lock or lose its replacement lock', async t => {
  const f = await exportFixture(t);
  await run(f);
  const lock = join(f.directory, 'publisher.lock');
  const swap = async () => {
    await rename(f.directory, join(f.root, 'moved'));
    await mkdir(f.directory, { mode: 0o700 });
    await writeFile(lock, 'other-writer', { mode: 0o600 });
    await writeFile(f.monitor.catalogFile, JSON.stringify(f.current), { mode: 0o600 });
    return observation(nextBlock(f), f.now);
  };
  await assert.rejects(
    exportArtistCatalog(f.monitor, '--export', 2, swap, () => f.now),
    { phase: 'destination' }
  );
  assert.equal(await readFile(lock, 'utf8'), 'other-writer');
  assert.deepEqual(await new JsonCatalogSnapshotStore(f.monitor.catalogFile).load(), f.current);
});

test('external catalog connections require a password and verified TLS without host or credential overrides', () => {
  const parse = (url: string, poll?: string) =>
    catalogSourceSchema.safeParse({ STATE_NAMESPACE: 'synthetic', CATALOG_DATABASE_URL: url, CATALOG_POLL_INTERVAL_MS: poll }).success;
  const remote = 'postgresql://test:synthetic@db.example.invalid/catalog';
  const secure = remote + '?sslmode=verify-full';
  assert.equal(parse(remote), false);
  assert.equal(parse(remote + '?sslmode=require'), false);
  assert.equal(parse(secure.replace(':synthetic', '')), false);
  assert.equal(parse(secure + '&host=localhost'), false);
  assert.equal(parse('postgresql://test@localhost/catalog'), false);
  assert.equal(parse('postgresql://test:synthetic@localhost/catalog'), true);
  assert.equal(parse(secure), true);
  assert.equal(parse(secure, '1000'), true);
  assert.equal(parse(secure, '60000'), true);
  assert.equal(parse(secure, '999'), false);
  assert.equal(parse(secure, '60001'), false);
});
