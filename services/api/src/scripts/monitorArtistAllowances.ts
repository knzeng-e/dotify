// Private, operator-selected read endpoint. This command has no signing path.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { createClient } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';
import { WebSocket } from 'ws';
import { JsonCatalogSnapshotStore } from '../services/catalog/snapshotStore.js';
import { load, save, privateDirectory, sync } from '../services/bulletinMediaState.js';
import { acquireBulletinPublisherLock } from '../services/bulletinPublisherLock.js';
import { readBulletinPublisherProfile } from '../services/bulletinPublisherProfile.js';
import { checkBulletinRenewal, readArtistGrant } from '../services/bulletinConservationRpc.js';
import { statusSchema } from '../services/artistRenewalStatus.js';
import { enrolledPlan } from '../services/artistRenewalInventory.js';
import { enroll, initialJournal, journalSchema } from '../services/artistRenewalPolicy.js';
import { artistScope, draftStorage, inspectArtist, monitorSchema } from '../services/artistAllowance.js';

const [file, mode = '--check', ...rest] = process.argv.slice(2);
const history = z.record(z.string().regex(/^0x[0-9a-f]{40}$/), journalSchema);
const filename = 'artist-terms.json';
class BoundedSocket extends WebSocket {
  constructor(address: string) {
    super(address, { maxPayload: 5 * 1024 * 1024, perMessageDeflate: false, followRedirects: false, handshakeTimeout: 10000 });
  }
}
async function run() {
  assert.ok(file && isAbsolute(file) && !rest.length && ['--check', '--init', '--observe'].includes(mode));
  await privateDirectory(dirname(file));
  const config = monitorSchema.parse(await load(file));
  if (mode === '--init') {
    await mkdir(config.directory, { mode: 0o700 });
    await save(config.directory, filename, {});
    await sync(dirname(config.directory));
    return;
  }
  const profile = await readBulletinPublisherProfile(config.publisherFile);
  const paths = [profile.directory, dirname(profile.seedFile), config.directory, ...(config.statusDirectory ? [config.statusDirectory] : [])];
  assert.equal(new Set(paths.map(p => resolve(p))).size, paths.length);
  assert.ok(!config.artists.some(a => a.account === profile.account));
  const unlock = await acquireBulletinPublisherLock(config);
  try {
    const prior = history.parse(await load(join(config.directory, filename)));
    assert.ok(Object.keys(prior).every(runtime => config.artists.some(a => a.runtime === runtime)));
    await privateDirectory(dirname(config.catalogFile));
    const catalog = await new JsonCatalogSnapshotStore(config.catalogFile).load();
    assert.ok(catalog);
    const now = Date.now();
    const tracks: z.infer<typeof statusSchema>['tracks'] = [];
    const drafts: ReturnType<typeof draftStorage>[] = [];
    const reports = [];
    const client = createClient(getWsProvider(profile.endpoint, { websocketClass: BoundedSocket as unknown as typeof globalThis.WebSocket }));
    try {
      const signal = AbortSignal.timeout(240000);
      for (const { runtime } of config.artists) {
        signal.throwIfAborted();
        const scope = artistScope(config, runtime);
        const [artist] = scope.artists;
        const matches: typeof catalog.artists = catalog.artists.filter(a => a.runtimeAddress.toLowerCase() === runtime);
        assert.ok(matches.length === 1 && matches[0].artistAddress.toLowerCase() === artist.owner);
        assert.equal(matches[0].releaseCount, catalog.releases.filter(r => r.runtimeAddress.toLowerCase() === runtime).length);
        const old = prior[runtime] ?? initialJournal(scope);
        const { plan, inactive, unmatched } = await enrolledPlan(scope, profile, catalog, now);
        if (!plan) {
          assert.ok(!Object.keys(old.terms).length);
          const grant = await readArtistGrant(scope.payer, (method, params) => client._request(method, params), signal);
          const draft = draftStorage(scope, profile, grant, now);
          if (unmatched.length) draft.status = 'review';
          drafts.push(draft);
          reports.push({
            runtime,
            unmatched: unmatched.length,
            blockers: draft.status === 'fits' ? [] : [draft.status],
            draft,
            head: grant.head,
            at: grant.blockHash
          });
          continue;
        }
        const terms = enroll(scope, old, plan, now, inactive);
        const read = await checkBulletinRenewal(plan, scope.payer, (method, params) => client._request(method, params), signal);
        const report = inspectArtist(scope, terms, plan, read);
        if (unmatched.length) report.summary.blockers.push('unmatched-release');
        const draft = draftStorage(scope, profile, read, now, { terms, read, blockers: report.summary.blockers });
        drafts.push(draft);
        prior[runtime] = terms.state;
        tracks.push(...report.status);
        reports.push({ runtime, unmatched: unmatched.length, ...report.summary, draft });
      }
      signal.throwIfAborted();
    } finally {
      client.destroy();
    }
    const view = statusSchema.parse({ chainId: config.chainId, directoryAddress: config.directoryAddress, observedAt: now, tracks, drafts });
    const result = { observedAt: now, writesOnBulletin: 0, artists: reports };
    if (mode === '--observe') {
      await save(config.directory, filename, history.parse(prior));
      await save(config.directory, 'monitor.json', result);
      if (config.statusDirectory) {
        await privateDirectory(config.statusDirectory);
        await save(config.statusDirectory, 'availability.json', view);
      }
    }
    console.log(JSON.stringify(result));
    if (reports.some(r => r.blockers.length)) process.exitCode = 3;
  } finally {
    await unlock();
  }
}
try {
  await run();
} catch {
  console.error('ARTIST_MONITOR_INCOMPLETE: verify the approved inventory, account binding and finalized reads.');
  process.exitCode = 1;
}
