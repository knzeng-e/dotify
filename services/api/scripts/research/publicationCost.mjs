// Offline, empty inventory. The writer needs a fresh grant, portfolio and
// finalized read before an artist can make any real spending decision.
import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import { readPublicAsset } from '../../src/services/bulletinPublicAssets.ts';
import { dotifyManifestSchema } from '../../src/services/releaseManifest.ts';
import { formatStreamingReference } from '../../src/services/streamingReference.ts';
import { projectTerm } from '../../src/services/artistPublication/termBudget.ts';
import { BULLETIN_BLOCK_COUNT_MAX, verifyBulletinBlock } from '../../src/services/bulletinGraph.ts';
import { bulletinDependencies, scheduleBulletinGraph } from '../../src/services/bulletinPipeline.ts';
import { bulletinGraphLayout } from '../../src/services/bulletinStorageLayout.ts';

const four = { concurrency: 4, maxInFlightBytes: 1024 * 1024 };
const sixteen = { ...four, writeWindow: { concurrency: 16, maxInFlightBytes: 4 * 1024 * 1024 } };
const openedAt = Date.UTC(2026, 11, 30);
const retention = 1024; // Same compressed interval as recordingFixture, never a network default.

function priceTerms(blocks) {
  // Match admission.ts for a first recording with all positions confirmed
  // missing. Each store is followed immediately by its prepaid registration.
  const program = blocks.flatMap((_, index) => [
    { op: 'store', index },
    { op: 'enable', index }
  ]);
  const view = { retention, blocks: blocks.map(b => ({ ...b, expiresAt: null, registration: null })) };
  return [6, 12].map(months => {
    const later = projectTerm(view, [], blocks, months, openedAt, program);
    return {
      months,
      laterRenewals: later.operations,
      laterRenewBytes: later.bytes,
      operationsIncludingSetup: program.length + later.operations
    };
  });
}

// Count earlier receipts only within one alternative. An uploaded cover
// follows audio, then metadata. The two budgets (waves and single-call
// authorizations) model different writers, never a duration or throughput.
export function publicationCost({ layout, artwork, audio, cover, metadata }) {
  assert.equal(layout, bulletinGraphLayout(audio));
  assert.ok(artwork === 'generated' ? cover === null : artwork === 'uploaded' && !!cover);
  const known = new Map(),
    digests = new Map();
  const waves = { atFour: 0, atSixteen: 0 };
  function measure(graph) {
    assert.deepEqual(graph.scope, audio.scope, 'Different recording');
    assert.ok(graph.blocks.length > 0 && graph.blocks.length <= BULLETIN_BLOCK_COUNT_MAX);
    const dependencies = bulletinDependencies(graph);
    assert.equal(dependencies.size, graph.blocks.length, 'Duplicate block');
    assert.ok(dependencies.has(graph.root), 'Missing root');
    const receipts = {};
    let bytes = 0,
      newBytes = 0,
      newBlocks = 0;
    for (const block of graph.blocks) {
      const cid = verifyBulletinBlock(block.cid, block.bytes);
      assert.equal(cid.code, block.codec);
      assert.equal(cid.toString(), block.cid);
      const digest = Buffer.from(cid.multihash.digest).toString('hex');
      assert.ok(!digests.has(digest) || digests.get(digest) === block.cid, 'Ambiguous digest');
      digests.set(digest, block.cid);
      const size = block.bytes.byteLength;
      bytes += size;
      if (known.has(block.cid)) {
        assert.equal(known.get(block.cid).bytes, size);
        receipts[block.cid] = true;
      } else {
        known.set(block.cid, { cid: block.cid, bytes: size });
        newBlocks++;
        newBytes += size;
      }
    }
    assert.equal(graph.bytes, bytes, 'Inconsistent graph size');
    const stages = {};
    for (const [label, pipeline] of [
      ['atFour', four],
      ['atSixteen', sixteen]
    ]) {
      const staged = scheduleBulletinGraph(graph, receipts, dependencies, pipeline).waves;
      assert.equal(
        staged.reduce((sum, wave) => sum + wave.blocks, 0),
        newBlocks
      );
      assert.equal(
        staged.reduce((sum, wave) => sum + wave.bytes, 0),
        newBytes
      );
      waves[label] += staged.length;
      stages[label] = staged.length;
    }
    return { blocks: graph.blocks.length, bytes, newBlocks, newBytes, waves: stages };
  }
  const sources = { audio: measure(audio), cover: cover === null ? null : measure(cover), metadata: measure(metadata) };
  const blocks = [...known.values()];
  const bytes = blocks.reduce((sum, b) => sum + b.bytes, 0);
  return {
    layout,
    artwork,
    sources,
    waves,
    stores: blocks.length,
    storeBytes: bytes,
    prepaidRegistrations: blocks.length,
    prepaidRenewBytes: bytes,
    terms: priceTerms(blocks)
  };
}

export async function compareStudioCosts(inputs, signal) {
  assert.equal(inputs.length, 4);
  const names = new Set(),
    audio = new Map(),
    covers = new Set(),
    manifests = new Set();
  for (const item of inputs) {
    assert.deepEqual(item.audio.scope, inputs[0].audio.scope, 'Changed scope');
    assert.equal(item.audio.generation, inputs[0].audio.generation, 'Changed encoder generation');
    const key = item.layout + '/' + item.artwork;
    assert.ok(!names.has(key), 'Duplicate scenario');
    names.add(key);
    if (audio.has(item.layout)) assert.equal(audio.get(item.layout), item.audio.root, 'Changed audio within a layout');
    audio.set(item.layout, item.audio.root);
    if (item.cover) covers.add(item.cover.root);
    manifests.add(item.metadata.root);
  }
  assert.equal(new Set(audio.values()).size, 2, 'Expected two audio graphs');
  assert.equal(covers.size, 1, 'Expected the same uploaded artwork');
  assert.equal(manifests.size, 4, 'Rebuild the Studio manifest with its own references');
  // Read the stored metadata too. Four different roots alone cannot
  // distinguish a correctly paired comparison from transposed manifests.
  let common;
  for (const { audio: source, layout, cover, metadata } of inputs) {
    const data = new Map(metadata.blocks.map(block => [block.cid, block.bytes]));
    const { bytes } = await readPublicAsset(async cid => data.get(cid), metadata.root, 'release.json', signal);
    const { assets, ...release } = dotifyManifestSchema.parse(JSON.parse(bytes.toString()));
    const { keyVersion, contentHash } = source.scope;
    assert.equal(release.track.contentHash, contentHash);
    assert.deepEqual(
      assets,
      {
        audioCID: layout === 'unixfs-files-v1' ? source.root : formatStreamingReference(source.root, keyVersion, layout, value => CID.parse(value)),
        coverCID: cover ? cover.root + '/cover/640.webp' : '',
        encrypted: true,
        keyVersion
      },
      'Changed Studio references'
    );
    common ??= release;
    assert.deepEqual(release, common, 'Changed Studio details');
  }
  signal.throwIfAborted();
  return {
    model: 'offline-empty-inventory-v1',
    scope: 'Hypothetical consumption only. Excludes reserve, existing tracks, grant eligibility and writer approval.',
    scheduling: 'Equal-duration storage waves only. Compact and the wider window are unavailable for registered artists.',
    networkWrites: 0,
    nominalStart: new Date(openedAt).toISOString(),
    syntheticRetentionBlocks: retention,
    scenarios: inputs.map(publicationCost)
  };
}
