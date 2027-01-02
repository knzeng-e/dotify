// Loopback-only Playwright fixture. No application startup, live RPC or signer.
// It uses the real catalogue media route, HTTP reader and compact range engine.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { BULLETIN_MEDIA_GENESIS } from '../services/bulletinHttpReader.js';
import type { CatalogSnapshot } from '../services/catalog/types.js';
import type { BulletinCodecFixture, Store, Fault } from './bulletinCodecTypes.test.js';
import { prepareStandardReadback } from './standardReadback.fixture.js';
import { createMediaRoutes, createMediaDeliveryReader, retainedFree, retainedFreeRoutes } from './retainedFree.fixture.js';
import { rehearse } from './storageComparison.fixture.js';

const file = process.argv[2];
assert.ok(file, 'Explicit synthetic fixture required');
const loadFixture = async (): Promise<BulletinCodecFixture> => JSON.parse(await readFile(file, 'utf8'));
const comparison = process.argv[3] === '--compare-storage';
// The archive exercise consumes its source before a separate fixture for
// other comparisons is even loaded. /reset only selects a prepared reader.
const bindReadback = comparison ? await prepareStandardReadback(await loadFixture()) : undefined;
const fixture = await loadFixture();
assert.equal(fixture.schema, 'dotify.synthetic-bulletin-codec.v1');
assert.equal(fixture.keyHex, Buffer.alloc(32, 71).toString('hex'), 'Public synthetic key only');
const readback = bindReadback?.(fixture);
const app = Fastify();
await app.register(cors, { origin: ['http://127.0.0.1:5293', 'http://127.0.0.1:5295'] });
let reader: ReturnType<typeof createMediaDeliveryReader>;
const calls: string[] = [];
const objects: string[] = [];
let blockBytes = 0;
let candidate: ReturnType<typeof rehearse> | ReturnType<typeof retainedFree> | undefined;
const read = (cid: string) => {
  // No fallback to the in-memory source during a provider comparison.
  if (comparison) {
    assert.ok(candidate);
    return candidate.read(cid);
  }
  const raw = fixture.blocks[cid];
  return raw ? Buffer.from(raw, 'base64') : null;
};
const makeReader = () =>
  createMediaDeliveryReader({
    bulletinRpcUrl: 'https://fixture.invalid',
    deriveKey: scope => {
      assert.deepEqual(scope, fixture.scope, 'Catalogue scope changed');
      return Buffer.from(fixture.keyHex, 'hex');
    },
    fetchImpl: async (url, init) => {
      assert.equal(String(url), 'https://fixture.invalid', 'External traffic forbidden');
      const rpc = JSON.parse(String(init?.body));
      if (rpc.method === 'chain_getBlockHash') return Response.json({ jsonrpc: '2.0', id: rpc.id, result: BULLETIN_MEDIA_GENESIS });
      assert.equal(rpc.method, 'bitswap_v1_get');
      const cid = rpc.params[0];
      calls.push(cid);
      const value = read(cid);
      if (value) blockBytes += value.length;
      return Response.json({ jsonrpc: '2.0', id: rpc.id, result: value ? '0x' + value.toString('hex') : null });
    }
  });
reader = makeReader();
const media = {
  read: (...args: Parameters<typeof reader.read>) => reader.read(...args),
  readCompact: (...args: Parameters<typeof reader.readCompact>) => reader.readCompact(...args),
  clear: () => reader.clear()
};
await app.register(
  createMediaRoutes({
    catalog: {
      getSnapshot: () =>
        ({
          chainId: fixture.scope.chainId,
          releases: Object.values(fixture.graphs).map(graph => ({
            active: true,
            encrypted: true,
            audioRef: graph.ref,
            runtimeAddress: fixture.scope.runtimeAddress,
            hash: fixture.scope.contentHash
          }))
        }) as CatalogSnapshot
    },
    reader: media
  })
);
app.addHook('onRequest', async request => {
  if (request.url.startsWith('/api/media/')) objects.push(request.url);
});
app.get('/health', async () => ({ fixture: fixture.schema }));
app.get('/stats', async () => ({ calls, objects, blockBytes, comparison: candidate?.info }));
if (comparison) {
  await app.register(
    retainedFreeRoutes(() => (candidate && 'checkPublicAccess' in candidate ? candidate : undefined)),
    { prefix: '/api/tracks' }
  );
  app.get<{ Params: { cid: string } }>('/test-host/:cid', async (request, reply) => {
    const { cid } = request.params;
    const source = candidate?.info.layout === 'standard' ? fixture.graphs.standard : fixture.graphs.compact;
    if (!source.playbackBlockCids.includes(cid)) return reply.code(404).send();
    try {
      return reply.header('Cache-Control', 'no-store').type('application/octet-stream').send(read(cid));
    } catch {
      return reply.code(503).send();
    }
  });
}
// Recreate the in-memory transport/cache to exercise a cold restart, never a
// reset of real publication state. Tests run serially and wait for prior I/O.
app.post<{ Body: { layout: Store; fault: Fault } }>('/reset', async request => {
  reader.clear();
  candidate = undefined;
  if (comparison) {
    const { layout, fault } = request.body;
    if (layout === 'standard' && fault === 'recovered') {
      assert.ok(readback);
      candidate = readback();
    } else if (layout === 'standard' && fault === 'retained') candidate = retainedFree(fixture);
    else candidate = rehearse(fixture, layout, fault);
  }
  reader = makeReader();
  calls.length = 0;
  objects.length = 0;
  blockBytes = 0;
  return { reset: true };
});
await app.listen({ host: '127.0.0.1', port: 5294 });
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void app.close().then(() => process.exit(0)));
