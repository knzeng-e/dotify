import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { exportFixture, invokeExport } from './artistCatalogExport.fixture.js';
import { catalogSourceSchema, readArtistCatalog } from './artistCatalogSource.js';
import { JsonCatalogSnapshotStore } from './catalog/snapshotStore.js';
import { PostgresCatalogSnapshotStore } from './sharedState/catalog.js';
import { initializeSharedNamespace } from './sharedState/migration.js';
import { PostgresState } from './sharedState/postgres.js';

test('W36 export reads the committed checkpoint without participating in writer election or accepting a partial join', async t => {
  const namespace = 'export_' + randomUUID().replaceAll('-', '');
  const env = { STATE_NAMESPACE: namespace, CATALOG_DATABASE_URL: process.env.TEST_DATABASE_URL };
  const operator = catalogSourceSchema.parse(env);
  const url = new URL(operator.CATALOG_DATABASE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !/^\/dotify_w36_test[a-z0-9_]*$/.test(url.pathname))
    throw new Error('Use an isolated loopback TEST_DATABASE_URL named dotify_w36_test.');

  const { directory, monitor, policy, row, current } = await exportFixture(t, Date.now());
  const identity = { version: 1 as const, chainId: monitor.chainId, directory: monitor.directoryAddress, sessionEpoch: 'synthetic-epoch-w36' };
  const role = 'reader_' + namespace;
  const bystander = 'other_' + namespace;
  url.username = role;
  url.password = randomUUID();
  env.CATALOG_DATABASE_URL = url.href;
  const source = catalogSourceSchema.parse(env);
  const store = new PostgresState(namespace, operator.CATALOG_DATABASE_URL);
  const writer = new PostgresCatalogSnapshotStore(store);
  const reader = new JsonCatalogSnapshotStore(monitor.catalogFile);
  const read = () => readArtistCatalog(source, monitor);
  let provisioned = false;
  let rolesReady = false;
  try {
    await store.pool.query(await readFile(new URL('../../migrations/001-shared-state.sql', import.meta.url), 'utf8'));
    await store.transaction(client => initializeSharedNamespace(client, namespace, identity));
    t.after(async () => {
      try {
        if (provisioned) await store.pool.query('DROP VIEW public.dotify_artist_catalog_v1');
        if (rolesReady) await store.pool.query(`DROP ROLE ${role}, ${bystander}`);
        await store.pool.query('DELETE FROM dotify_state_documents WHERE namespace=$1', [namespace]);
        await store.pool.query('DELETE FROM dotify_state_identity WHERE namespace=$1', [namespace]);
      } finally {
        await store.close();
      }
    });
  } catch (error) {
    await store.close();
    throw error;
  }
  // Random alphanumeric names in the disposable loopback database only.
  // Run the production query via a dedicated login, never as the owner.
  await store.pool.query(`CREATE ROLE ${role} LOGIN PASSWORD '${url.password}'; CREATE ROLE ${bystander} NOLOGIN;`);
  rolesReady = true;
  const sql = await readFile(new URL('../../scripts/provision-artist-catalog-view.sql', import.meta.url), 'utf8');
  const view = sql.replace(":'namespace'", `'${namespace}'`).replace(":'reader'", `'${role}'`).replace(':"reader"', `"${role}"`);
  const operatorClient = await store.pool.connect();
  try {
    for (const [unsafe, expected] of [
      [`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${bystander}`, /Unexpected default privileges/],
      [`GRANT SELECT (identity) ON public.dotify_state_identity TO ${role}`, /restricted catalog reader/]
    ] as const) {
      try {
        await assert.rejects(() => operatorClient.query(view.replace('BEGIN;', `BEGIN; ${unsafe};`)), expected);
      } finally {
        await operatorClient.query('ROLLBACK');
      }
      assert.equal((await operatorClient.query("SELECT to_regclass('public.dotify_artist_catalog_v1') AS view")).rows[0].view, null);
    }
    await operatorClient.query(view);
    provisioned = true;
    const limits = await operatorClient.query(
      `SELECT has_table_privilege($1, 'public.dotify_artist_catalog_v1','SELECT') AS read,
              has_table_privilege($1, 'public.dotify_artist_catalog_v1','UPDATE') AS write,
              has_table_privilege($2, 'public.dotify_artist_catalog_v1','SELECT') AS other`,
      [role, bystander]
    );
    assert.deepEqual(limits.rows, [{ read: true, write: false, other: false }]);
  } finally {
    operatorClient.release(true);
  }

  const restrictedStore = new PostgresState(namespace, source.CATALOG_DATABASE_URL);
  t.after(() => restrictedStore.close());
  for (const name of ['identity', 'documents', 'nonces', 'revocations']) {
    await assert.rejects(() => restrictedStore.pool.query(`SELECT * FROM public.dotify_state_${name} LIMIT 0`), { code: '42501' });
  }
  await assert.rejects(read);
  await writer.asWriter(async () => {
    await writer.save(row.content);
    await writer.saveProgress(current);
  });
  const check = await invokeExport([policy, '--check'], env);
  assert.equal(check.code, 0, check.stderr);
  assert.equal(JSON.parse(check.stdout).state, 'checked');
  assert.deepEqual(await readdir(directory), []);
  const result = await writer.asWriter(() => invokeExport([policy, '--export'], env));
  assert.ok(result.elected);
  assert.equal(result.value.code, 0, result.value.stderr);
  assert.equal(result.value.stderr, '');
  assert.match(result.value.stdout, /^\{"state":"exported","artists":2,"releases":1,"ageMs":\d+\}\n$/);
  assert.deepEqual(await reader.load(), current);

  const client = await store.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("DELETE FROM dotify_state_documents WHERE namespace=$1 AND name='catalog-checkpoint-v1'", [namespace]);
    // Keep subprocess startup outside the short idle transaction timeout.
    // A concurrent uncommitted change must leave the entire prior pair visible.
    const observed = await read();
    assert.deepEqual(observed.content, row.content);
    assert.deepEqual(observed.progress, row.progress);
    await client.query('COMMIT');
  } finally {
    client.release(true);
  }
  // Even a fresh base alone must fail. No fallback to a local app export.
  await store.pool.query("UPDATE dotify_state_documents SET value=$2 WHERE namespace=$1 AND name='catalog-v1'", [namespace, JSON.stringify(current)]);
  const incomplete = await invokeExport([policy, '--export'], env);
  assert.deepEqual(incomplete, { code: 1, stdout: '', stderr: '{"state":"incomplete","phase":"database"}\n' });
  assert.deepEqual(await reader.load(), current);
  await writer.asWriter(() => writer.save(current));
  assert.deepEqual((await read()).content, current);
  const restricted = await restrictedStore.pool.query('SELECT * FROM public.dotify_artist_catalog_v1');
  assert.deepEqual(restricted.rows, [
    { namespace, version: 1, chain_id: monitor.chainId, directory: monitor.directoryAddress, content: current, progress: (await read()).progress }
  ]);
  // A new compact checkpoint can bind a different, internally consistent
  // catalog to the very same block. Neither command may permit enrollment.
  const before = await readFile(monitor.catalogFile);
  const changed = structuredClone(current);
  changed.indexedAt = new Date().toISOString();
  changed.releases[0].active = true;
  changed.artists[0].activeReleaseCount = 1;
  await writer.asWriter(() => writer.save(changed));
  assert.deepEqual((await read()).content, changed);
  for (const mode of ['--check', '--export']) {
    const conflict = await invokeExport([policy, mode], env);
    assert.deepEqual(conflict, { code: 1, stdout: '', stderr: '{"state":"incomplete","phase":"catalog"}\n' });
    assert.deepEqual(await readFile(monitor.catalogFile), before);
  }
  const advanced = {
    ...changed,
    lastIndexedBlock: changed.lastIndexedBlock + 1,
    chainHeadBlock: changed.chainHeadBlock + 1,
    lastIndexedBlockHash: '0x' + '88'.repeat(32),
    indexedAt: new Date().toISOString()
  };
  await writer.asWriter(() => writer.save(advanced));
  const recovered = await invokeExport([policy, '--export'], env);
  assert.equal(recovered.code, 0, recovered.stderr);
  assert.equal(JSON.parse(recovered.stdout).state, 'exported');
  assert.deepEqual(await reader.load(), advanced);
  await assert.rejects(() => readArtistCatalog({ ...source, STATE_NAMESPACE: namespace + '_other' }, monitor));
  await store.pool.query('UPDATE dotify_state_identity SET identity=$2 WHERE namespace=$1', [namespace, JSON.stringify({ ...identity, extra: true })]);
  await assert.rejects(read);
  await store.pool.query('UPDATE dotify_state_identity SET identity=$2 WHERE namespace=$1', [namespace, JSON.stringify({ ...identity, chainId: 99 })]);
  await assert.rejects(read);
  await store.pool.query('UPDATE dotify_state_identity SET identity=$2 WHERE namespace=$1', [
    namespace,
    JSON.stringify({ ...identity, directory: '0x' + '99'.repeat(20) })
  ]);
  await assert.rejects(read);
});
