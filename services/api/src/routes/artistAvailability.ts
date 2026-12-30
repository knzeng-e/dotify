import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import { statusSchema } from '../services/artistRenewalStatus.js';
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
        if (!snapshot || catalog.getMetadata().state !== 'fresh' || session.chainId !== snapshot.chainId) throw new Error();
        await privateDirectory(directory);
        const data = statusSchema.parse(await load(join(directory, 'availability.json')));
        const age = Date.now() - data.observedAt;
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
          .map(({ runtime, hash, status, until }) => ({ runtime, hash, status: until && until <= Date.now() ? 'ended' : status, until }));
        return { observedAt: data.observedAt, tracks };
      } catch {
        return reply.status(503).send({});
      }
    });
  };
}
