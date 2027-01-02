// One private monitor consumes a complete catalog, including other artists,
// inactive releases and artists who have yet to publish their first title.
import { basename, dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Monitor } from './artistAllowance.js';
import { withCatalogDestination } from './artistCatalogDestination.js';
import { catalogContent } from './catalog/content.js';
import { progressMatches, progressSchema, withProgress } from './catalog/progress.js';
import { catalogSnapshotSchema, type CatalogSnapshot } from './catalog/types.js';

export type CatalogObservation = { content: unknown; progress: unknown; serverNow: number };
export type ExportMode = '--check' | '--export';
export class CatalogExportError extends Error {
  constructor(readonly phase: 'destination' | 'database' | 'catalog') {
    super('Incomplete artist catalog export');
  }
}

function requireValid(condition: boolean) {
  if (!condition) throw new Error('Invalid private catalog or destination');
}

function assertInventory(snapshot: CatalogSnapshot) {
  requireValid(!snapshot.excludedReleases?.length && !snapshot.excludedRuntimes?.length);
  const { byArtist, byRuntime, byId } = catalogContent(snapshot);
  requireValid(byArtist.size === snapshot.artists.length && byId.size === snapshot.releases.length);

  const runtimes = new Set<string>();
  let total = 0;
  for (const artist of snapshot.artists) {
    const runtime = artist.runtimeAddress.toLowerCase();
    requireValid(!runtimes.has(runtime));
    runtimes.add(runtime);
    const releases = byRuntime.get(runtime) ?? [];
    let active = 0,
      latest = 0;
    for (const release of releases) {
      requireValid(release.id.toLowerCase() === runtime + ':' + release.hash.toLowerCase());
      requireValid(release.artistAddress.toLowerCase() === artist.artistAddress.toLowerCase());
      requireValid(release.registeredAtBlock <= release.sourceBlock && release.sourceBlock <= snapshot.lastIndexedBlock);
      if (release.active) active++;
      latest = Math.max(latest, release.registeredAtBlock);
    }
    requireValid(artist.releaseCount === releases.length && artist.activeReleaseCount === active && artist.latestReleaseBlock === latest);
    total += releases.length;
  }
  requireValid(total === snapshot.releases.length);
}

function observationAge(snapshot: CatalogSnapshot, now: number, pollMs: number) {
  const age = now - Date.parse(snapshot.indexedAt);
  const reconciliationAge = now - Date.parse(snapshot.reconciledAt);
  // The W37 indexer checks its full five-minute reconciliation deadline
  // on a poll. Allow one bounded poll of grace independently of heartbeat age.
  requireValid(Number.isSafeInteger(now) && age >= 0 && age <= 300_000);
  requireValid(reconciliationAge >= age && reconciliationAge <= 300_000 + pollMs);
  return age;
}

type CatalogScope = Pick<Monitor, 'chainId' | 'directoryAddress'> & {
  artists: ReadonlyArray<Pick<Monitor['artists'][number], 'owner' | 'runtime'>>;
};

export function observedCatalog(monitor: CatalogScope, row: CatalogObservation, confirmations: number, pollMs = 10_000) {
  const base = catalogSnapshotSchema.parse(row.content);
  const progress = progressSchema.parse(row.progress);
  // Reject unknown fields too, especially exclusions or arrays in progress.
  // The browsing store can fall back to base on a stale sidecar. Here both
  // documents and their exact content binding are required on every pass.
  requireValid(isDeepStrictEqual(base, row.content) && isDeepStrictEqual(progress, row.progress) && progressMatches(base, progress));
  requireValid(base.chainId === monitor.chainId && base.directoryAddress.toLowerCase() === monitor.directoryAddress);
  const current = withProgress(base, progress);
  requireValid(!current.catchingUp && current.lastIndexedBlock === Math.max(0, current.chainHeadBlock - confirmations));
  requireValid(base.lastIndexedBlock <= base.chainHeadBlock && base.lastIndexedBlock <= current.lastIndexedBlock);
  if (base.lastIndexedBlock === current.lastIndexedBlock) requireValid(base.lastIndexedBlockHash.toLowerCase() === current.lastIndexedBlockHash.toLowerCase());
  requireValid(Date.parse(base.reconciledAt) <= Date.parse(base.indexedAt) && Date.parse(base.indexedAt) <= Date.parse(current.indexedAt));
  requireValid(Date.parse(base.reconciledAt) <= Date.parse(current.reconciledAt) && Date.parse(current.reconciledAt) <= Date.parse(current.indexedAt));
  assertInventory(base);
  const { byArtist } = catalogContent(base);
  for (const artist of monitor.artists) requireValid(byArtist.get(artist.owner)?.runtimeAddress.toLowerCase() === artist.runtime);
  observationAge(current, row.serverNow, pollMs);
  return current;
}

function unchanged(previous: CatalogSnapshot, current: CatalogSnapshot) {
  requireValid(!previous.catchingUp && previous.lastIndexedBlock <= previous.chainHeadBlock);
  requireValid(previous.chainId === current.chainId && previous.directoryAddress.toLowerCase() === current.directoryAddress.toLowerCase());
  requireValid(previous.lastIndexedBlock <= current.lastIndexedBlock && Date.parse(previous.indexedAt) <= Date.parse(current.indexedAt));
  requireValid(Date.parse(previous.reconciledAt) <= Date.parse(current.reconciledAt));
  // The directory and registry enumerate every registration, including
  // deactivated tracks. Policy, activity and sourceBlock can legitimately change.
  assertInventory(previous);
  const { byArtist, byId, revision } = catalogContent(current);
  for (const artist of previous.artists)
    requireValid(byArtist.get(artist.artistAddress.toLowerCase())?.runtimeAddress.toLowerCase() === artist.runtimeAddress.toLowerCase());
  for (const release of previous.releases) requireValid(byId.get(release.id.toLowerCase())?.registeredAtBlock === release.registeredAtBlock);

  if (Date.parse(previous.indexedAt) === Date.parse(current.indexedAt)) requireValid(isDeepStrictEqual(previous, current));
  if (previous.lastIndexedBlock !== current.lastIndexedBlock) return false;
  requireValid(previous.lastIndexedBlockHash.toLowerCase() === current.lastIndexedBlockHash.toLowerCase());
  // A checkpoint can update its clocks at the same block. Compare all
  // ordered content using the same revision that binds W36 progress.
  requireValid(catalogContent(previous).revision === revision);
  // An indexer heartbeat can refresh indexedAt while its RPC head is stuck.
  // Keep the first observation on disk as the cross-process age limit.
  return true;
}

export async function exportArtistCatalog(
  monitor: Monitor,
  mode: ExportMode,
  confirmations: number,
  read: () => Promise<CatalogObservation>,
  now = Date.now,
  pollMs = 10_000
) {
  let phase: CatalogExportError['phase'] = 'destination';
  try {
    const file = monitor.catalogFile;
    const directory = dirname(file);
    requireValid(file === resolve(file) && basename(file) !== 'publisher.lock');
    for (const other of [monitor.directory, monitor.planningDirectory, monitor.statusDirectory, dirname(monitor.publisherFile)]) {
      if (other) requireValid(directory !== resolve(other));
    }
    return await withCatalogDestination(file, async previous => {
      phase = 'database';
      const row = await read();
      phase = 'catalog';
      const current = observedCatalog(monitor, row, confirmations, pollMs);
      const retained = previous && unchanged(previous, current) ? previous : null;
      const selected = retained ?? current;
      phase = 'destination';
      return {
        replacement: mode === '--export' && !retained ? current : null,
        report() {
          phase = 'catalog';
          const localNow = now();
          observationAge(current, localNow, pollMs);
          observationAge(selected, row.serverNow, pollMs);
          const ageMs = observationAge(selected, localNow, pollMs);
          phase = 'destination';
          return {
            state: mode === '--check' ? 'checked' : retained ? 'unchanged' : 'exported',
            artists: selected.artists.length,
            releases: selected.releases.length,
            ageMs
          };
        }
      };
    });
  } catch {
    throw new CatalogExportError(phase);
  }
}
