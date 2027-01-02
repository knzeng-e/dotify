import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBulletinDirectoryGraph } from '../../src/services/bulletinGraph.ts';
import { compactFixture } from './compactLayoutFixture.mjs';
import { compareStudioCosts, publicationCost } from './publicationCost.mjs';
import { studioComparison } from './studioComparison.mjs';

const signal = new AbortController().signal;
const scope = { chainId: 1, runtimeAddress: '0x' + '11'.repeat(20), contentHash: '0x' + '22'.repeat(32), keyVersion: 'dotify-content-key-v2' };
const directory = async (path, text) => ({ ...(await buildBulletinDirectoryGraph([{ path, bytes: Buffer.from(text) }], signal)), scope });

test('same data in two roles is stored and renewed once, with parents after earlier receipts', async () => {
  const audio = await directory('sample', 'shared');
  const cover = await directory('art', 'shared');
  const metadata = await directory('release.json', 'details');
  const cost = publicationCost({ layout: 'unixfs-files-v1', artwork: 'uploaded', audio, cover, metadata });
  const all = [...audio.blocks, ...cover.blocks, ...metadata.blocks];
  const unique = new Map(all.map(b => [b.cid, b.bytes.length]));
  const bytes = [...unique.values()].reduce((a, b) => a + b, 0);
  assert.equal(unique.size, all.length - 1);
  assert.equal(cost.sources.cover.newBlocks, cover.blocks.length - 1);
  assert.equal(cost.sources.cover.newBytes, cover.bytes - Buffer.byteLength('shared'));
  assert.equal(cost.stores, unique.size);
  assert.equal(cost.prepaidRegistrations, cost.stores);
  assert.equal(cost.storeBytes, bytes);
  assert.equal(cost.prepaidRenewBytes, bytes);
  assert.equal(cost.sources.cover.waves.atFour, 1);
  assert.deepEqual(cost.waves, { atFour: 5, atSixteen: 5 });
  // Independent calculation from the UTC day count and the order in
  // which a new writer completes each store and prepays its first renewal.
  for (const [i, days] of [182, 365].entries()) {
    const term = cost.terms[i];
    assert.equal(term.months, (i + 1) * 6);
    let later = 0,
      laterBytes = 0n;
    for (const [index, size] of [...unique.values()].entries()) {
      const nominalBlocks = days * 14400 + 2 * unique.size;
      for (let due = index * 2 + 1 + 2 * 1024; due < nominalBlocks; due += 1024) {
        later++;
        laterBytes += BigInt(size);
      }
    }
    assert.equal(term.laterRenewals, later);
    assert.equal(term.laterRenewBytes, laterBytes.toString());
    assert.equal(term.operationsIncludingSetup, 2 * unique.size + later);
  }
});

test('prices all four alternatives independently, without exposing content identifiers or synthetic bytes', async () => {
  const { scope, files } = compactFixture({ masterBytes: 1200, segments: 3, segmentBytes: [480, 840, 1560] });
  const input = await studioComparison(
    scope,
    files.map(({ path, bytes }) => ({ name: path, bytes })),
    signal
  );
  const study = await compareStudioCosts(input, signal);
  assert.equal(study.networkWrites, 0);
  assert.match(study.scope, /Hypothetical consumption only.*Excludes reserve/);
  assert.match(study.scheduling, /unavailable for registered artists/);
  assert.doesNotMatch(JSON.stringify(study), /"[^"]*(?:grant|consent|signature|account|token|keyVersion)[^"]*":/i);
  assert.equal(study.scenarios.length, 4);
  const report = JSON.stringify(study);
  for (const [i, row] of study.scenarios.entries()) {
    const { audio, cover, metadata } = input[i];
    const blocks = new Map([audio, cover, metadata].filter(Boolean).flatMap(graph => graph.blocks.map(b => [b.cid, b.bytes.length])));
    assert.equal(row.stores, blocks.size);
    assert.equal(
      row.storeBytes,
      [...blocks.values()].reduce((a, b) => a + b, 0)
    );
    assert.ok(row.stores > audio.blocks.length);
    assert.equal(row.sources.cover === null, row.artwork === 'generated');
    assert.equal(row.sources.metadata.bytes, metadata.bytes);
    assert.ok(row.terms[1].laterRenewals > row.terms[0].laterRenewals);
    assert.ok(row.waves.atFour > row.sources.audio.waves.atFour);
    for (const value of [...blocks.keys(), scope.runtimeAddress, scope.contentHash, audio.generation]) assert.ok(!report.includes(value));
  }
  for (const artwork of ['generated', 'uploaded']) {
    const [regular, packed] = study.scenarios.filter(row => row.artwork === artwork);
    assert.ok(regular.stores > packed.stores);
    assert.ok(regular.sources.metadata.bytes < packed.sources.metadata.bytes);
    assert.deepEqual(regular.sources.cover, packed.sources.cover);
  }
  await assert.rejects(() => compareStudioCosts(input.slice(1), signal));
  await assert.rejects(() => compareStudioCosts([input[0], ...input.slice(0, 3)], signal), /Duplicate/);
  const [first, second, ...rest] = input;
  await assert.rejects(() => compareStudioCosts([{ ...first, metadata: second.metadata }, second, ...rest], signal), /manifest/);
  await assert.rejects(compareStudioCosts([{ ...first, metadata: second.metadata }, { ...second, metadata: first.metadata }, ...rest], signal), /references/);
  await assert.rejects(compareStudioCosts([{ ...first, audio: { ...first.audio, generation: 'other' } }, second, ...rest], signal), /generation/);
  assert.throws(() => publicationCost({ ...first, cover: null }));
  assert.throws(() => publicationCost({ ...first, artwork: 'generated' }));
  assert.throws(() => publicationCost({ ...first, layout: 'unknown' }));
  for (const change of [{ root: 'missing' }, { scope: {} }, { bytes: 1 }, { blocks: [...first.metadata.blocks, first.metadata.blocks[0]] }]) {
    assert.throws(() => publicationCost({ ...first, metadata: { ...first.metadata, ...change } }));
  }
  first.metadata.blocks[0].bytes[0] ^= 1;
  assert.throws(() => publicationCost(first));
});

test('the first store ages during setup even when all approvals are immediate', async () => {
  // At this UTC date a 365-day term ends 192 blocks before a new cycle.
  // 194 setup calls put just the first (not the second) store over the edge.
  const inputs = Array.from({ length: 94 }, (_, i) => ({ path: 'audio-' + String(i).padStart(2, '0'), bytes: Buffer.alloc(10 + i, i + 1) }));
  const graph = await buildBulletinDirectoryGraph(inputs, signal);
  const metadata = await directory('release.json', 'final details');
  const budget = publicationCost({ layout: 'unixfs-files-v1', artwork: 'generated', audio: { ...graph, scope }, cover: null, metadata });
  assert.equal(budget.stores, 97);
  const year = budget.terms[1];
  assert.equal(year.laterRenewals, 5131 * 97 + 1);
  assert.equal(year.operationsIncludingSetup, 5131 * 97 + 1 + 194);
  assert.notEqual(graph.blocks[0].bytes.length, metadata.blocks.at(-1).bytes.length);
  assert.equal(year.laterRenewBytes, String(5131 * budget.storeBytes + graph.blocks[0].bytes.length));
});
