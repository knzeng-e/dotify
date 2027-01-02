// Private, operator-selected read endpoint. This command has no signing path.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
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
import { firstTermReview, portfolioReview } from '../services/artistTermReviews.js';
import type { Coverage } from '../services/recordingCoverage.js';
import { enrolledPlan } from '../services/artistRenewalInventory.js';
import { enroll, initialJournal, journalSchema } from '../services/artistRenewalPolicy.js';
import { artistScope, draftStorage, inspectArtist, monitorSchema, type Grant } from '../services/artistAllowance.js';
import {
  applyPlans,
  artistBinding,
  commitObservedPlans,
  initializePlans,
  makeOffer,
  minimumGrantWindow,
  poolOffers,
  pricePendingHolds,
  withPlans,
  type Offer
} from '../services/artistPlans.js';
import { blankWatch, collectWatch, compareObservations, watchFile, watchHealth, watchSchema, type WatchPass } from '../services/artistWatch.js';

const [file, mode = '--check', ...rest] = process.argv.slice(2);
// Only a confirmed lapse or a grant inside the renewal margin
// permits a release-only projection. Missing evidence is ambiguous.
function releaseWindow(read: Grant) {
  return read.authorization === null ? read.grantAbsent === true : read.grantAbsent === false && read.authorization.expiresAt <= read.head + minimumGrantWindow;
}

const history = z.record(z.string().regex(/^0x[0-9a-f]{40}$/), journalSchema);
const filename = 'artist-terms.json';
class BoundedSocket extends WebSocket {
  constructor(address: string) {
    super(address, { maxPayload: 5 * 1024 * 1024, perMessageDeflate: false, followRedirects: false, handshakeTimeout: 10000 });
  }
}
async function run() {
  assert.ok(file && isAbsolute(file) && !rest.length && ['--check', '--init', '--init-plans', '--init-watch', '--health', '--observe'].includes(mode));
  await privateDirectory(dirname(file));
  const config = monitorSchema.parse(await load(file));
  const planning = config.planningDirectory;
  const watchPath = join(config.directory, watchFile);
  if (mode === '--health') {
    await privateDirectory(config.directory);
    const report = watchHealth(config, await load(watchPath), Date.now());
    console.log(JSON.stringify(report));
    process.exitCode = report.code;
    return;
  }
  if (planning) assert.ok(config.statusDirectory && new Set([config.statusDirectory, config.directory, planning].map(p => resolve(p))).size === 3);
  if (mode === '--init') {
    await mkdir(config.directory, { mode: 0o700 });
    await save(config.directory, filename, {});
    await save(config.directory, watchFile, blankWatch(config));
    await sync(dirname(config.directory));
    if (planning) await initializePlans(planning);
    return;
  }
  const profile = await readBulletinPublisherProfile(config.publisherFile);
  const paths = [
    profile.directory,
    dirname(profile.seedFile),
    config.directory,
    ...(config.statusDirectory ? [config.statusDirectory] : []),
    ...(planning ? [planning] : [])
  ];
  assert.equal(new Set(paths.map(p => resolve(p))).size, paths.length);
  assert.ok(!config.artists.some(a => a.account === profile.account));
  const unlock = await acquireBulletinPublisherLock(config);
  let interrupted: ReturnType<typeof blankWatch> | undefined;
  try {
    const prior = history.parse(await load(join(config.directory, filename)));
    if (mode === '--init-watch') {
      await writeFile(watchPath, JSON.stringify(blankWatch(config)), { flag: 'wx', mode: 0o600, flush: true });
      await sync(config.directory);
      return;
    }
    if (mode === '--init-plans') {
      assert.ok(planning);
      await initializePlans(planning);
      return;
    }
    const previous = watchSchema.parse(await load(watchPath));
    const passes: WatchPass[] = [];
    if (mode === '--observe') {
      await save(config.directory, watchFile, { ...previous, attempt: Date.now() });
      interrupted = previous;
    }
    const snapshot = planning ? await withPlans(planning, async p => p, false) : null;
    const plans = structuredClone(snapshot);
    const offers: Record<string, Offer> = {};
    const holdReleases: Record<string, string> = {};
    const coverage: Record<string, Coverage> = {};
    const windows: Array<{ remaining: string; obligations: bigint }> = [];
    const active = new Set<string>();
    assert.ok(Object.keys(prior).every(runtime => config.artists.some(a => a.runtime === runtime)));
    await privateDirectory(dirname(config.catalogFile));
    const catalog = await new JsonCatalogSnapshotStore(config.catalogFile).load();
    assert.ok(catalog);
    const now = Date.now();
    assert.ok(!plans || plans.agreements.every(a => config.artists.some(r => r.runtime === a.runtime && r.owner === a.owner)));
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
          passes.push(compareObservations(scope, previous, grant, new Map(), now));
          windows.push({ remaining: grant.remainingChainRenewBytes, obligations: 0n });
          if (unmatched.length) draft.status = 'review';
          const pending = plans && pricePendingHolds(plans, scope, false, now);
          const offer = makeOffer(scope, draft, grant);
          if (offer && !unmatched.length) {
            if (planning) offer.reviews = firstTermReview(scope, draft, grant, now);
            offers[runtime] = offer;
          } else if (!unmatched.length && pending && draft.storeBlocks && releaseWindow(grant)) {
            holdReleases[runtime] = artistBinding(scope);
          }
          drafts.push(draft);
          reports.push({
            runtime,
            unmatched: unmatched.length,
            blockers: draft.status === 'fits' ? [] : [String(draft.status)],
            draft,
            head: grant.head,
            at: grant.blockHash
          });
          continue;
        }
        let terms = enroll(scope, old, plan, now, inactive);
        const conflicts = plans ? applyPlans(plans, scope, plan, old, terms.state, now) : new Set<string>();
        if (plans) terms = enroll(scope, terms.state, plan, now, inactive);
        const read = await checkBulletinRenewal(plan, scope.payer, (method, params) => client._request(method, params), signal, { activeTerms: terms.held });
        const report = inspectArtist(scope, terms, plan, read);
        const portfolio = portfolioReview(scope, terms, plan, read, catalog);
        const detail = portfolio.detail;
        if (unmatched.length || conflicts.size) detail.budget = null;
        coverage[runtime] = detail;
        passes.push(compareObservations(scope, previous, read, terms.held, now, plan.warningBlocks, plan.criticalBlocks));
        if (conflicts.size) {
          report.summary.blockers.push('plan-mismatch');
          for (const track of report.status) if (conflicts.has(runtime + ':' + track.hash)) track.status = 'review';
        }
        if (unmatched.length) report.summary.blockers.push('unmatched-release');
        const draft = draftStorage(scope, profile, read, now, { terms, read, blockers: report.summary.blockers });
        const pendingBytes = read.blocks.filter(b => terms.held.has(b.cid) && !b.registration).reduce((sum, b) => sum + b.bytes, 0);
        const offer = makeOffer(scope, draft, read, pendingBytes);
        const hasWindow = terms.held.size > 0;
        const pending = plans && pricePendingHolds(plans, scope, hasWindow, now);
        if (hasWindow) active.add(runtime);
        windows.push({
          remaining: read.remainingChainRenewBytes,
          obligations: hasWindow ? BigInt(scope.maxBytes) + BigInt(pendingBytes) : 0n
        });
        if (!unmatched.length && !conflicts.size) {
          if (offer) {
            if (planning) offer.reviews = portfolio.forDraft(draft);
            offers[runtime] = offer;
          } else if (pending && draft.storeBlocks && releaseWindow(read)) {
            holdReleases[runtime] = artistBinding(scope);
          }
        }
        drafts.push(draft);
        prior[runtime] = terms.state;
        tracks.push(...report.status);
        reports.push({ runtime, unmatched: unmatched.length, ...report.summary, draft });
      }
      signal.throwIfAborted();
    } finally {
      client.destroy();
    }
    // Accounts share a chain limit even when observed at different heads.
    // Pool in memory on every pass. Only the optional planner saves offers.
    if (!poolOffers(windows, offers, drafts, active)) {
      for (const report of reports) report.blockers.push('shared-renewal-reserve');
      for (const track of tracks) if (track.status === 'scheduled' || track.status === 'approval') track.status = 'review';
    }
    const watch = collectWatch(config, previous, passes, now);
    const comparisons = reports.map((report, i) => {
      const { runtime, blockers, metrics, delta } = passes[i];
      assert.equal(runtime, report.runtime);
      if (blockers.size) {
        report.blockers.push(...blockers);
        if (coverage[runtime]) coverage[runtime].budget = null;
        report.draft.status = 'review';
        delete offers[runtime];
        delete holdReleases[runtime];
        for (const t of tracks) if (t.runtime === runtime && t.status !== 'recover' && t.status !== 'ended') t.status = 'review';
      }
      return { runtime, observedExpiryMoves: metrics.moved, lostRegistrations: metrics.lost, renewAllowanceDecrease: delta };
    });
    watch.counts.blocking = reports.filter(r => r.blockers.length).length;
    // Use only the current portfolio after the observation checks. An offer
    // for a longer term is not a commitment. Report one budget reminder per
    // artist even when the next draft is also short.
    const artists = reports.map(r => ({
      ...r,
      allowanceReminder: coverage[r.runtime]?.budget?.reviewGrant ? 'active-term' : undefined
    }));
    watch.counts.reminders = artists.reduce((count, artist) => {
      const reviews = 'reviews' in artist ? artist.reviews.length : 0;
      const budget = !artist.blockers.length && (artist.allowanceReminder === 'active-term' || artist.draft.status !== 'fits');
      return count + reviews + Number(budget);
    }, 0);
    const trials: NonNullable<z.infer<typeof statusSchema>['trials']> = {};
    for (const { runtime, trial, maxBytes } of config.artists) {
      if (!trial) continue;
      const report = reports.find(r => r.runtime === runtime);
      assert.ok(report);
      // Permit new test stores only on an empty, explicitly enrolled account.
      // Preserve inspection and cancellation after the admission window ends.
      trials[runtime] = {
        ...trial,
        reserveBytes: maxBytes + report.draft.bytes,
        reserveOperations: report.draft.operations,
        floor: report.head,
        available:
          !holdReleases[runtime] &&
          trial.admitUntil > now &&
          report.draft.status === 'fits' &&
          !report.blockers.length &&
          !tracks.some(t => t.runtime === runtime)
      };
    }
    const view = statusSchema.parse({
      chainId: config.chainId,
      directoryAddress: config.directoryAddress,
      observedAt: now,
      tracks,
      drafts,
      ...(Object.keys(coverage).length ? { coverage } : {}),
      ...(Object.keys(trials).length ? { trials } : {}),
      ...(Object.keys(holdReleases).length ? { holdReleases } : {}),
      ...(planning ? { offers } : {})
    });
    const result = { observedAt: now, writesOnBulletin: 0, artists, comparisons };
    if (mode === '--observe') {
      const saveTerms = () => save(config.directory, filename, history.parse(prior));
      if (planning) {
        assert.ok(snapshot && plans);
        await commitObservedPlans(planning, snapshot, plans, view, saveTerms);
      } else await saveTerms();
      await save(config.directory, 'monitor.json', result);
      if (config.statusDirectory) {
        await privateDirectory(config.statusDirectory);
        await save(config.statusDirectory, 'availability.json', view);
      }
      await save(config.directory, watchFile, watch);
      interrupted = undefined;
    }
    console.log(JSON.stringify(result));
    process.exitCode = watchHealth(config, watch, Date.now()).code;
  } catch (error) {
    if (interrupted) await save(config.directory, watchFile, { ...interrupted, attempt: 0 });
    throw error;
  } finally {
    await unlock();
  }
}
try {
  await run();
} catch {
  if (mode === '--health') console.log(JSON.stringify({ code: 1, state: 'incomplete' }));
  else console.error('ARTIST_MONITOR_INCOMPLETE: verify the approved inventory, account binding and finalized reads.');
  process.exitCode = 1;
}
