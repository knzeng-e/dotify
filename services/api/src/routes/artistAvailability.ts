import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import { reviewWindow, statusSchema } from '../services/artistRenewalStatus.js';
import type { CatalogReadModel } from '../services/catalog/readModel.js';
import { verifySessionToken } from '../services/sessionTokens.js';

export function artistAvailability(catalog: CatalogReadModel, directory: string, verify = verifySessionToken) {
  return async (app: FastifyInstance) => {
    app.get('/api/artist/availability', async (request, reply) => {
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
        if (age < 0 || age > 600000 || data.chainId !== snapshot.chainId || data.directoryAddress !== snapshot.directoryAddress.toLowerCase())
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
        const drafts = data.drafts
          ?.filter(d => {
            if (d.owner !== owner || snapshot.catchingUp || snapshot.excludedReleases?.length || snapshot.excludedRuntimes?.length) return false;
            const artists = snapshot.artists.filter(a => a.runtimeAddress.toLowerCase() === d.runtime);
            if (artists.length !== 1 || artists[0].artistAddress.toLowerCase() !== owner) return false;
            const current = snapshot.releases.filter(r => r.runtimeAddress.toLowerCase() === d.runtime);
            return (
              current.length === artists[0].releaseCount &&
              current.length === tracks.filter(t => t.runtime === d.runtime).length &&
              current.every(r => tracks.some(t => t.runtime === d.runtime && t.hash === r.hash.toLowerCase()))
            );
          })
          .map(({ runtime, months, bytes, operations, renewals, status }) => ({ runtime, months, bytes, operations, renewals, status }));
        return { observedAt: data.observedAt, tracks, ...(drafts ? { drafts } : {}) };
      } catch {
        return reply.status(503).send({});
      }
    });
  };
}
