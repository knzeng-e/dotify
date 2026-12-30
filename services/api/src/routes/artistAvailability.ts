import { join, resolve } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { choosePlan, PlanConflict, plannedTerms, planRequest, previewPlan, withPlans } from '../services/artistPlans.js';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import { reviewWindow, statusSchema } from '../services/artistRenewalStatus.js';
import type { CatalogReadModel } from '../services/catalog/readModel.js';
import { verifySessionToken } from '../services/sessionTokens.js';

export function artistAvailability(catalog: CatalogReadModel, directory: string, verify = verifySessionToken, planning?: string) {
  return async (app: FastifyInstance) => {
    if (planning && resolve(planning) === resolve(directory)) throw new Error('Artist plans need a separate private volume');
    const handle = async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'private, no-store');
      const token = /^Bearer ([^\s]+)$/.exec(request.headers.authorization ?? '')?.[1];
      if (!token) return reply.status(401).send({});
      const session = await verify(token);
      if (!session.valid) return reply.status(401).send({});
      try {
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
            reviewWindow: reviewWindow(until, now)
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
          const offer = data.offers?.[input.runtime];
          if (!draft || !offer) return reply.status(409).send({});
          const item = tracks.find(t => t.runtime === input.runtime && t.hash === input.hash);
          const active = !!snapshot.releases.find(r => r.runtimeAddress.toLowerCase() === input.runtime && r.hash.toLowerCase() === input.hash)?.active;
          return await withPlans(planning, async plans => {
            choosePlan(plans, input, draft, offer, data.observedAt, Date.now(), item ? { ...item, active } : undefined);
            return { plans: plannedTerms(plans, input.runtime, owner, Date.now()) };
          });
        }
        if (planning && eligible?.length && data.offers) {
          const choices = await withPlans(
            planning,
            async plans =>
              eligible.flatMap(d => {
                const offer = data.offers?.[d.runtime];
                if (!offer) return [];
                const options = (previous: number | null) => ([6, 12] as const).map(m => previewPlan(offer, data.observedAt, previous, m, d));
                const extensions = tracks.flatMap(t =>
                  t.runtime === d.runtime &&
                  t.status === 'scheduled' &&
                  t.reviewWindow &&
                  snapshot.releases.some(r => r.active && r.runtimeAddress.toLowerCase() === d.runtime && r.hash.toLowerCase() === t.hash)
                    ? [{ hash: t.hash, options: options(t.until) }]
                    : []
                );
                return [
                  { runtime: d.runtime, options: d.status === 'fits' ? options(null) : [], extensions, plans: plannedTerms(plans, d.runtime, owner, now) }
                ];
              }),
            false
          );
          for (const choice of choices) if (trials[choice.runtime] && choice.plans.some(p => !p.accepted)) trials[choice.runtime].available = false;
          return { observedAt: data.observedAt, tracks, drafts, choices, ...trialData };
        }
        return { observedAt: data.observedAt, tracks, ...(drafts ? { drafts } : {}), ...trialData };
      } catch (error) {
        if (error instanceof PlanConflict) return reply.status(409).send({});
        return reply.status(503).send({});
      }
    };
    app.get('/api/artist/availability', handle);
    if (planning) app.post('/api/artist/availability/plan', { bodyLimit: 1024 }, handle);
  };
}
