import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blake2b } from '@noble/hashes/blake2';
import { compareStudioCosts } from './research/publicationCost.mjs';
import { studioComparison } from './research/studioComparison.mjs';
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
  { maxBuffer: 8 * 1024 * 1024, timeout: 30_000, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' } }
);
const scope = {
  chainId: 420420417,
  runtimeAddress: '0x' + '11'.repeat(20),
  contentHash: '0x' + Buffer.from(blake2b(master, { dkLen: 32 })).toString('hex'),
  keyVersion: 'dotify-content-key-v2'
};
const directory = await mkdtemp(join(tmpdir(), 'dotify-publication-comparison-'));
const ledgerDirectory = join(directory, 'nonces');
// Compare the same encoding within a run. Repeating the measurement
// needs matching sizes and counts, never identical encrypted bytes.
const key = randomBytes(32);
try {
  await initializeStreamingNonceLedger(ledgerDirectory);
  const ledger = new StreamingNonceLedger(ledgerDirectory);
  const { manifest, files } = await encodeStreamingRelease({ master, key, scope, ledger, temporaryRoot: directory });
  verifyStreamingManifest(manifest, key, scope);
  const signal = AbortSignal.timeout(30_000);
  const recordings = await compareStudioCosts(await studioComparison(scope, files, signal), signal);
  // Keep the historical audio-only measurements for like-for-like comparison.
  const layouts = recordings.scenarios
    .filter(row => row.artwork === 'generated')
    .map(row => {
      const { blocks, bytes } = row.sources.audio;
      // The full wave count includes metadata. Get the audio schedule separately.
      return {
        layout: row.layout === 'unixfs-files-v1' ? 'standard' : row.layout,
        blocks,
        bytes,
        wavesAtFour: row.sources.audio.waves.atFour,
        wavesAtSixteen: row.sources.audio.waves.atSixteen
      };
    });

  console.log(JSON.stringify({ durationSeconds, sourceBytes: master.length, layouts, recordings }, null, 2));
} finally {
  key.fill(0);
  await rm(directory, { recursive: true, force: true });
}
