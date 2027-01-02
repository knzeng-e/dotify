// Turn a reviewed, complete catalog export into a conservation plan. Input
// authority (which registrations to include) stays with the operator. This
// checks storage topology only, without retrieving or authenticating files.
import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { conservationPlanSchema, conservationTemplateSchema, includeConservationSource, MAX_SOURCES, type ConservationPlan } from './bulletinConservation.js';
import { directoryCid, inventoryBulletinDirectory, type IndexReader } from './bulletinDirectoryInventory.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { publicAssetPath, type PublicAssetKind } from './bulletinPublicAssets.js';
import { isStudioCoverFallback, recordingSourceId } from './recordingSourceId.js';
import { parseStreamingReference, type StreamingLayout } from './streamingReference.js';

const ref = z.string().min(1).max(256);
const track = z.object({
  runtimeAddress: z.string().regex(/^0x[0-9a-f]{40}$/i),
  hash: z.string().regex(/^0x[0-9a-f]{64}$/i),
  encrypted: z.literal(true),
  audioRef: ref,
  imageRef: ref,
  coverVariants: z.array(ref).max(8),
  metadataRef: ref,
  bulletinRef: z.literal('')
});
const catalogSchema = z
  .object({
    items: z
      .array(track)
      .min(1)
      .max(Math.floor(MAX_SOURCES / 3)),
    pagination: z.object({ total: z.number().int(), nextCursor: z.null() })
  })
  .refine(c => c.pagination.total === c.items.length, 'Incomplete catalog export');

function asset(value: string, kind: PublicAssetKind) {
  const match = /^ipfs:\/\/([^/]+)\/(.+)$/.exec(value);
  assert.ok(match && publicAssetPath(match[2])?.kind === kind, 'Unexpected public asset path');
  return { root: directoryCid(match[1]).toString(), path: match[2] };
}

function checkAudio(files: Map<string, number>, layout: StreamingLayout) {
  const expected = new Set(['manifest.json', 'archive/master.bin']);
  const packed = layout === 'rendition-pack-v1';
  if (packed) expected.add('layout.json');
  for (const rate of ['96', '160', '320']) {
    expected.add(rate + '/init.bin');
    expected.add(rate + '/segment-000.bin');
    if (packed) {
      if (files.has(rate + '/pack.bin')) expected.add(rate + '/pack.bin');
    } else {
      for (let i = 1; i < 256; i++) {
        const path = rate + '/segment-' + String(i).padStart(3, '0') + '.bin';
        if (!files.has(path)) break;
        expected.add(path);
      }
    }
  }
  assert.deepEqual(new Set(files.keys()), expected, 'Audio directory differs from registered layout');
}

export async function buildBulletinCatalogPlan(input: unknown, catalog: unknown, readIndex: IndexReader, signal: AbortSignal): Promise<ConservationPlan> {
  const plan = conservationTemplateSchema.parse(input);
  assert.equal(plan.identity.genesis, BULLETIN_MEDIA_GENESIS, 'Expected Bulletin media network');
  const { items } = catalogSchema.parse(catalog);
  const registrations = new Set<string>();
  const requests = new Map<string, { kind: 'audio' | PublicAssetKind; root: string; check: (files: Map<string, number>) => void }>();
  for (const item of items) {
    const runtime = item.runtimeAddress.toLowerCase(),
      hash = item.hash.toLowerCase();
    const key = runtime + ':' + hash;
    assert.ok(!registrations.has(key), 'Duplicate catalog registration');
    registrations.add(key);
    const hasCover = !isStudioCoverFallback(hash, item.imageRef, item.coverVariants);
    const id = (kind: 'audio' | PublicAssetKind) => recordingSourceId(kind, runtime, hash, hasCover);
    const audio = parseStreamingReference(item.audioRef, v => CID.parse(v));
    assert.ok(audio, 'Unsupported audio reference');
    requests.set(id('audio'), { kind: 'audio', root: directoryCid(audio.root).toString(), check: files => checkAudio(files, audio.layout) });
    if (hasCover) {
      const cover = asset(item.imageRef, 'cover');
      const variants = item.coverVariants.map(value => asset(value, 'cover'));
      assert.ok(
        variants.every(v => v.root === cover.root),
        'Unexpected additional artwork root'
      );
      requests.set(id('cover'), {
        kind: 'cover',
        root: cover.root,
        check(files) {
          assert.ok(
            [cover, ...variants].every(v => files.has(v.path)),
            'Missing registered cover'
          );
          assert.ok(files.size === 6 && [...files.keys()].filter(p => p.startsWith('cover/original.')).length === 1, 'Incomplete cover');
          for (const [path, bytes] of files) {
            const spec = publicAssetPath(path);
            assert.ok(spec?.kind === 'cover' && bytes <= spec.maxBytes, 'Invalid cover layout');
          }
        }
      });
    }
    const metadata = asset(item.metadataRef, 'metadata');
    requests.set(id('metadata'), {
      kind: 'metadata',
      root: metadata.root,
      check(files) {
        const length = files.get(metadata.path);
        assert.ok(files.size === 1 && length && length <= publicAssetPath(metadata.path)!.maxBytes, 'Invalid metadata layout');
      }
    });
  }

  // Check every previous commitment before any index read. A changed cover
  // status also changes the metadata ID, so matching only new IDs misses it.
  for (const { id, kind, root } of plan.sources) {
    // The backup verifier selects the trailing runtime and recording hash,
    // even when an older source has more than one prefix segment.
    const key = id.split(':').slice(-2).join(':').toLowerCase();
    if (!registrations.has(key)) continue;
    const request = requests.get(id);
    assert.ok(request && request.kind === kind && request.root === root, 'Preserve the previous source under a historical ID first');
  }
  assert.ok(new Set([...requests.keys(), ...plan.sources.map(s => s.id)]).size <= MAX_SOURCES, 'Conservation plan too large');

  const cache = new Map<string, Awaited<ReturnType<typeof inventoryBulletinDirectory>>>();
  for (const [id, request] of [...requests].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    signal.throwIfAborted();
    const { kind, root, check } = request;
    const graph = cache.get(root) ?? (await inventoryBulletinDirectory(root, readIndex, signal));
    cache.set(root, graph);
    check(graph.files);
    includeConservationSource(plan, { id, kind, root, blocks: graph.blocks });
  }
  signal.throwIfAborted();
  return conservationPlanSchema.parse(plan);
}
