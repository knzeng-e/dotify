import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blake2b } from '@noble/hashes/blake2';
import { buildBulletinCompactMediaGraph } from '../src/services/bulletinCompactGraph.ts';
import { buildBulletinMediaGraph } from '../src/services/bulletinGraph.ts';
import { planBulletinWaves } from '../src/services/bulletinPipeline.ts';
import { encodeStreamingRelease } from '../src/services/streamingEncoder.ts';
import { verifyStreamingManifest } from '../src/services/streamingFormat.ts';
import { initializeStreamingNonceLedger, StreamingNonceLedger } from '../src/services/streamingNonces.ts';

assert.equal(process.argv.length, 2, 'The comparison uses a fixed synthetic source');
const durationSeconds = 283;
const master = execFileSync(
  'ffmpeg',
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-f',
    'lavfi',
    '-i',
    'anoisesrc=color=pink:amplitude=0.25:seed=407:sample_rate=44100',
    '-t',
    String(durationSeconds),
    '-ac',
    '2',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    '-f',
    'mp3',
    'pipe:1'
  ],
  { maxBuffer: 8 * 1024 * 1024, timeout: 30_000 }
);
const scope = {
  chainId: 420420417,
  runtimeAddress: '0x' + '11'.repeat(20),
  contentHash: '0x' + Buffer.from(blake2b(master, { dkLen: 32 })).toString('hex'),
  keyVersion: 'dotify-content-key-v2'
};
const directory = await mkdtemp(join(tmpdir(), 'dotify-publication-comparison-'));
const ledgerDirectory = join(directory, 'nonces');
try {
  await initializeStreamingNonceLedger(ledgerDirectory);
  const key = Buffer.alloc(32, 71);
  const ledger = new StreamingNonceLedger(ledgerDirectory, () => Buffer.alloc(8, 41));
  const { manifest, files } = await encodeStreamingRelease({ master, key, scope, ledger, temporaryRoot: directory });
  verifyStreamingManifest(manifest, key, scope);
  const objects = files.map(file => ({ path: file.name, bytes: file.bytes }));
  const signal = AbortSignal.timeout(30_000);

  const pipeline = { concurrency: 4, maxInFlightBytes: 1024 * 1024 };
  const reviewedExample = { ...pipeline, writeWindow: { concurrency: 16, maxInFlightBytes: 4 * 1024 * 1024 } };
  const standard = await buildBulletinMediaGraph(objects, signal);
  const compact = await buildBulletinCompactMediaGraph(objects, signal);
  const layouts = [
    { layout: 'standard', graph: standard },
    { layout: compact.layout, graph: compact }
  ].map(({ layout, graph }) => ({
    layout,
    blocks: graph.blocks.length,
    bytes: graph.bytes,
    wavesAtFour: planBulletinWaves(graph, pipeline).waveCount,
    wavesAtSixteen: planBulletinWaves(graph, reviewedExample).waveCount
  }));

  console.log(JSON.stringify({ durationSeconds, sourceBytes: master.length, layouts }, null, 2));
} finally {
  await rm(directory, { recursive: true, force: true });
}
