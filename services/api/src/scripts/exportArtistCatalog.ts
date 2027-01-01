// Explicit operator pass only. No API, publisher, RPC or signing authority.
import assert from 'node:assert/strict';
import { dirname, isAbsolute, resolve } from 'node:path';
import { monitorSchema } from '../services/artistAllowance.js';
import { CatalogExportError, exportArtistCatalog } from '../services/artistCatalogExport.js';
import { catalogSourceSchema, readArtistCatalog } from '../services/artistCatalogSource.js';
import { load, privateDirectory } from '../services/bulletinMediaState.js';

try {
  const [file, mode, ...rest] = process.argv.slice(2);
  assert.ok(file && isAbsolute(file) && !rest.length && (mode === '--check' || mode === '--export'), 'Expected an explicit export operation');
  const source = catalogSourceSchema.parse(process.env);
  await privateDirectory(dirname(file));
  const monitor = monitorSchema.parse(await load(file));
  const directory = dirname(monitor.catalogFile);
  assert.ok(
    directory !== resolve(dirname(file)) && directory !== dirname(resolve(process.env.CATALOG_SNAPSHOT_PATH || '.data/catalog.json')),
    'Use a dedicated destination'
  );
  const report = await exportArtistCatalog(
    monitor,
    mode,
    source.CATALOG_CONFIRMATIONS,
    () => readArtistCatalog(source, monitor),
    Date.now,
    source.CATALOG_POLL_INTERVAL_MS
  );
  console.log(JSON.stringify(report));
} catch (error) {
  console.error(JSON.stringify({ state: 'incomplete', phase: error instanceof CatalogExportError ? error.phase : 'configuration' }));
  process.exitCode = 1;
}
