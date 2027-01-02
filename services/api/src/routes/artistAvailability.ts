import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { catalogBinding } from '../services/recordingCoverage.js';
import { isStudioCoverFallback } from '../services/recordingSourceId.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  choosePlan,
  currentReviews,
  PlanConflict,
  plannedTerms,
  planAccess,
  planRequest,
  previewAvailability,
  previewPlan,
  withObservedPlans
} from '../services/artistPlans.js';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import { reviewWindow, statusSchema } from '../services/artistRenewalStatus.js';
import type { CatalogReadModel } from '../services/catalog/readModel.js';
import { verifySessionToken } from '../services/sessionTokens.js';

export function artistAvailability(catalog: CatalogReadModel, directory: string, verify = verifySessionToken, planning?: string) {
  return async (app: FastifyInstance) => {
    if (planning && resolve(planning) === resolve(directory)) throw new Error('Artist plans need a separate private volume');
    const handle = async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'private, no-store');
      const token = /^Bearer (\S{1,4096})$/.exec(request.headers.authorization ?? '')?.[1];
      if (!token) return reply.status(401).send({});
      try {
        const session = await verify(token);
        if (!session.valid) return reply.status(401).send({});
        await catalog.refresh();
        const snapshot = catalog.getSnapshot();
        const state = catalog.getMetadata().state;
        // A healthy directory can have registered owners before the first track.
        if (!snapshot || (state !== 'fresh' && !(state === 'empty' && snapshot.releases.length === 0)) || session.chainId !== snapshot.chainId)
          throw new Error();
        await privateDirectory(directory);
        const data = statusSchema.parse(await load(join(directory, 'availability.json')));
        const now = Date.now();
        const age = now - data.observedAt;
        if (age < 0 || age >= 600000 || data.chainId !== snapshot.chainId || data.directoryAddress !== snapshot.directoryAddress.toLowerCase())
          throw new Error();
        const owner = session.address.toLowerCase();
        // A date crossing changes the entire account estimate, including
        // drafts and other titles. Only a new observation can determine
        // which recurring registrations actually stopped.
        const crossed = new Set<string>();
        let nextReview = Infinity;
        for (const track of data.tracks) {
          if (track.owner !== owner || !track.until || track.until <= data.observedAt) continue;
          if (track.until <= now) crossed.add(track.runtime);
          else nextReview = Math.min(nextReview, track.until);
        }
        const stillCurrent = async () => {
          const current = await verify(token);
          if (!current.valid || current.chainId !== session.chainId || current.jti !== session.jti || current.address.toLowerCase() !== owner)
            throw new SessionChanged();
          const checkedAt = Date.now();
          if (checkedAt < now || checkedAt >= nextReview) throw new Error();
          const elapsed = checkedAt - data.observedAt;
          if (elapsed < 0 || elapsed >= 600000 || !isDeepStrictEqual(snapshot, catalog.getSnapshot()) || state !== catalog.getMetadata().state)
            throw new Error();
        };
        const details = (runtime: string, hash: string, status: string, until: number | null) => {
          const record = data.coverage?.[runtime];
          if (!record) return {};
          const track = record.tracks[hash];
          const release = snapshot.releases.find(r => r.runtimeAddress.toLowerCase() === runtime && r.hash.toLowerCase() === hash);
          if (
            !track ||
            !release ||
            snapshot.catchingUp ||
            snapshot.excludedReleases?.length ||
            snapshot.excludedRuntimes?.length ||
            !snapshot.artists.some(a => a.runtimeAddress.toLowerCase() === runtime && a.artistAddress.toLowerCase() === owner) ||
            catalogBinding(snapshot, runtime) !== record.stamp
          )
            throw new Error();
          if (
            track.files.cover.total === 0
              ? !isStudioCoverFallback(hash, release.imageRef, release.coverVariants)
              : release.imageRef?.startsWith('dotify:cover:')
          )
            throw new Error();
          if (status === 'scheduled' && track.all.scheduled !== track.all.total) throw new Error();
          const showBudget = !crossed.has(runtime) && until && until > now && record.budget && record.budget.until >= until;
          return { coverage: { ...track, head: record.head, grantEnd: record.grantEnd, budget: showBudget ? record.budget : null } };
        };
        const tracks = data.tracks
          .filter(
            t =>
              t.owner === owner &&
              snapshot.releases.some(
                r => r.runtimeAddress.toLowerCase() === t.runtime && r.hash.toLowerCase() === t.hash && r.artistAddress.toLowerCase() === owner
              )
          )
          .map(({ runtime, hash, status, until }) => ({
            runtime,
            hash,
            status: until && until <= now ? 'ended' : status,
            until,
            reviewWindow: reviewWindow(until, now),
            ...details(runtime, hash, status, until)
          }));
        const eligible = data.drafts?.filter(d => {
          if (d.owner !== owner || snapshot.catchingUp || snapshot.excludedReleases?.length || snapshot.excludedRuntimes?.length) return false;
          const artists = snapshot.artists.filter(a => a.runtimeAddress.toLowerCase() === d.runtime);
          if (artists.length !== 1 || artists[0].artistAddress.toLowerCase() !== owner) return false;
          const current = snapshot.releases.filter(r => r.runtimeAddress.toLowerCase() === d.runtime);
          return (
            current.length === artists[0].releaseCount &&
            current.length === tracks.filter(t => t.runtime === d.runtime).length &&
            current.every(r => tracks.some(t => t.runtime === d.runtime && t.hash === r.hash.toLowerCase()))
          );
        });
        const drafts = eligible?.map(({ runtime, months, bytes, operations, renewals, status }) => ({ runtime, months, bytes, operations, renewals, status }));
        const write = request.method === 'POST';
        const trials: NonNullable<typeof data.trials> = {};
        for (const entry of eligible ?? []) {
          const option = data.trials?.[entry.runtime];
          if (!option || snapshot.chainId !== 420420417) continue;
          trials[entry.runtime] = {
            ...option,
            available: option.available && option.admitUntil > now && entry.status === 'fits' && !tracks.some(t => t.runtime === entry.runtime)
          };
        }
        const trialData = Object.keys(trials).length ? { trials } : {};
        if (planning && write) {
          const parsed = planRequest.safeParse(request.body);
          if (!parsed.success) return reply.status(400).send({});
          const input = parsed.data;
          const draft = eligible?.find(d => d.runtime === input.runtime);
          const offer = planAccess(data, input.runtime);
          if (!draft || !offer) return reply.status(409).send({});
          const item = tracks.find(t => t.runtime === input.runtime && t.hash === input.hash);
          const active = !!snapshot.releases.find(r => r.runtimeAddress.toLowerCase() === input.runtime && r.hash.toLowerCase() === input.hash)?.active;
          return await withObservedPlans(planning, data, async plans => {
            await stillCurrent();
            choosePlan(plans, input, draft, offer, data.observedAt, Date.now(), item ? { ...item, active } : undefined);
            return { plans: 'releaseOnly' in offer ? [] : plannedTerms(plans, input.runtime, owner, Date.now()) };
          });
        }
        if (planning && eligible?.length) {
          const current = new Map<string, ReturnType<typeof previewAvailability>>();
          const choices = await withObservedPlans(
            planning,
            data,
            async plans =>
              eligible.flatMap(d => {
                const offer = planAccess(data, d.runtime);
                if (!offer) return [];
                const view = previewAvailability(plans, d, offer, data.observedAt, now);
                current.set(d.runtime, view);
                const terms = plannedTerms(plans, d.runtime, owner, now);
                if ('releaseOnly' in offer) {
                  const pending = terms.filter(p => !p.accepted && !tracks.some(t => t.runtime === d.runtime && t.hash === p.hash));
                  return pending.length === 1 ? [{ runtime: d.runtime, options: [], extensions: [], plans: pending }] : [];
                }
                const reviews = crossed.has(d.runtime) ? undefined : currentReviews(plans, offer, d.runtime, data.observedAt, now);
                const options = (previous: number | null, hash?: string) => {
                  const review = previous === null ? reviews?.draft : reviews?.extensions.find(t => t.hash === hash && t.previousUntil === previous);
                  return ([6, 12] as const).map(m => previewPlan(offer, data.observedAt, previous, m, d, review));
                };
                const extensions = tracks.flatMap(t =>
                  view.extend &&
                  t.runtime === d.runtime &&
                  t.status === 'scheduled' &&
                  t.reviewWindow &&
                  snapshot.releases.some(r => r.active && r.runtimeAddress.toLowerCase() === d.runtime && r.hash.toLowerCase() === t.hash)
                    ? [{ hash: t.hash, options: options(t.until, t.hash) }]
                    : []
                );
                return [{ runtime: d.runtime, options: view.reserve ? options(null) : [], extensions, plans: terms }];
              }),
            false
          );
          const liveDrafts = drafts?.map(d => {
            const view = current.get(d.runtime);
            if (!view) return d;
            if (trials[d.runtime] && !view.reserve) trials[d.runtime].available = false;
            return { ...d, status: view.status };
          });
          await stillCurrent();
          return { observedAt: data.observedAt, tracks, drafts: liveDrafts, choices, ...trialData };
        }
        await stillCurrent();
        return { observedAt: data.observedAt, tracks, ...(drafts ? { drafts } : {}), ...trialData };
      } catch (error) {
        if (error instanceof SessionChanged) return reply.status(401).send({});
        if (error instanceof PlanConflict) return reply.status(409).send({});
        return reply.status(503).send({});
      }
    };
    app.get('/api/artist/availability', handle);
    if (planning) app.post('/api/artist/availability/plan', { bodyLimit: 1024 }, handle);
  };
}
class SessionChanged extends Error {}
