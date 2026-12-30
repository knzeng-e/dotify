import type { FastifyInstance } from 'fastify';
import { join } from 'node:path';
import { z } from 'zod';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import type { CatalogReadModel } from '../services/catalog/readModel.js';
import { verifySessionToken } from '../services/sessionTokens.js';

const address = z
  .string()
  .regex(/^0x[0-9a-f]{40}$/i)
  .refine(a => BigInt(a) !== 0n)
  .transform(a => a.toLowerCase());
const notice = z
  .object({
    version: z.literal(1),
    chainId: z.number().int().positive(),
    anchor: z.object({ number: z.string().regex(/^(0|[1-9][0-9]{0,15})$/), hash: z.string().regex(/^0x[0-9a-f]{64}$/i) }).strict(),
    observedAt: z.number().int().positive(),
    directory: address,
    factory: address,
    artist: address,
    runtime: address,
    state: z.enum(['matched', 'pending-admin', 'metadata-available']),
    admin: address,
    offeredAdmin: address.nullable(),
    metadata: z.enum(['installed', 'missing']),
    contributions: z.literal('installed')
  })
  .strict();

type Catalog = Pick<CatalogReadModel, 'getSnapshot' | 'getMetadata' | 'refresh'>;

// Informational only. The operator owns the private report, and cannot
// authorize a write by replacing it. The caller never supplies a filename,
// artist or runtime. Return no other artists or transaction instructions.
export function artistInventory(catalog: Catalog, directory: string, configuredFactory: string | undefined, verify = verifySessionToken) {
  const factory = address.parse(configuredFactory);
  return async (app: FastifyInstance) => {
    app.get('/api/artist/modules', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const token = /^Bearer (\S{16,4096})$/.exec(request.headers.authorization ?? '')?.[1];
      if (!token) return reply.status(401).send({});
      try {
        const session = await verify(token);
        if (!session.valid) return reply.status(401).send({});
        await catalog.refresh();
        const snapshot = catalog.getSnapshot();
        const state = catalog.getMetadata().state;
        if (
          !snapshot ||
          snapshot.catchingUp ||
          snapshot.chainId !== session.chainId ||
          (state !== 'fresh' && !(state === 'empty' && !snapshot.releases.length))
        )
          throw new Error();
        const artist = address.parse(session.address);
        const entries = snapshot.artists.filter(a => a.artistAddress.toLowerCase() === artist);
        if (entries.length !== 1) throw new Error();
        const runtime = address.parse(entries[0].runtimeAddress);
        if (
          snapshot.artists.filter(a => a.runtimeAddress.toLowerCase() === runtime).length !== 1 ||
          snapshot.excludedRuntimes?.some(r => r.runtimeAddress.toLowerCase() === runtime)
        )
          throw new Error();
        await privateDirectory(directory);
        const record = notice.parse(await load(join(directory, `runtime-${runtime}.json`)));
        const block = Number(record.anchor.number);
        if (
          record.artist !== artist ||
          record.runtime !== runtime ||
          record.factory !== factory ||
          record.directory !== snapshot.directoryAddress.toLowerCase() ||
          record.chainId !== session.chainId ||
          !Number.isSafeInteger(block) ||
          block > snapshot.lastIndexedBlock ||
          (block === snapshot.lastIndexedBlock && record.anchor.hash.toLowerCase() !== snapshot.lastIndexedBlockHash.toLowerCase())
        )
          throw new Error();
        const expectedState = record.offeredAdmin ? 'pending-admin' : record.metadata === 'installed' ? 'matched' : 'metadata-available';
        if (expectedState !== record.state || record.offeredAdmin === record.admin) throw new Error();
        const current = await verify(token);
        if (!current.valid || current.jti !== session.jti || current.chainId !== session.chainId || current.address.toLowerCase() !== artist)
          return reply.status(401).send({});
        const now = Date.now();
        const expiresAt = record.observedAt + 3600000;
        if (record.observedAt > now + 60000 || expiresAt <= now || snapshot !== catalog.getSnapshot() || state !== catalog.getMetadata().state)
          throw new Error();
        return {
          artist,
          runtime,
          chainId: record.chainId,
          observedAt: record.observedAt,
          expiresAt,
          block,
          metadata: record.metadata,
          contributions: record.contributions,
          admin: record.admin,
          transferPending: record.offeredAdmin !== null
        };
      } catch {
        return reply.status(503).send({});
      }
    });
  };
}
