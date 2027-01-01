import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { promisify } from 'node:util';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { monitorSchema } from './artistAllowance.js';
import { save } from './bulletinMediaState.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { progressFor } from './catalog/progress.js';
import type { CatalogSnapshot } from './catalog/types.js';
import { deriveProductAccountH160 } from './productAccountAddress.js';

export async function exportFixture(t: TestContext, now = Date.UTC(2026, 11, 30)) {
  const root = await mkdtemp(join(tmpdir(), 'dotify-catalog-export-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const directory = join(root, 'catalog');
  await mkdir(directory, { mode: 0o700 });
  const publicKey = new Uint8Array(32).fill(8);
  const runtime = '0x' + '11'.repeat(20),
    owner = deriveProductAccountH160(publicKey),
    hash = '0x' + '22'.repeat(32);
  const monitor = monitorSchema.parse({
    schema: 'dotify.artist-monitor.v1',
    genesis: BULLETIN_MEDIA_GENESIS,
    directory: join(root, 'state'),
    publisherFile: join(root, 'publisher', 'profile.json'),
    catalogFile: join(directory, 'snapshot.json'),
    chainId: 420420417,
    directoryAddress: '0x' + '33'.repeat(20),
    artists: [{ runtime, owner, account: AccountId(42).dec(publicKey), months: 6, maxTracks: 3, maxBlocks: 64, maxBytes: 1024 }]
  });
  await save(root, 'monitor.json', monitor);
  const indexedAt = new Date(now - 600_000).toISOString();
  const content: CatalogSnapshot = {
    schemaVersion: 1,
    chainId: monitor.chainId,
    directoryAddress: monitor.directoryAddress,
    lastIndexedBlock: 10,
    lastIndexedBlockHash: '0x' + '44'.repeat(32),
    chainHeadBlock: 12,
    indexedAt,
    reconciledAt: indexedAt,
    artists: [
      { artistAddress: owner, runtimeAddress: runtime, name: 'Test artist', releaseCount: 1, activeReleaseCount: 0, latestReleaseBlock: 8 },
      {
        artistAddress: '0x' + '55'.repeat(20),
        runtimeAddress: '0x' + '66'.repeat(20),
        name: 'Other',
        releaseCount: 0,
        activeReleaseCount: 0,
        latestReleaseBlock: 0
      }
    ],
    excludedReleases: [],
    excludedRuntimes: [],
    releases: [
      {
        id: runtime + ':' + hash,
        hash,
        runtimeAddress: runtime,
        artistAddress: owner,
        title: 'Private fixture',
        artist: 'Test artist',
        description: '',
        imageRef: 'ipfs://cover',
        coverVariants: [],
        audioRef: 'dotify:enc:synthetic',
        metadataRef: 'ipfs://metadata',
        bulletinRef: '',
        artistContractRef: '',
        accessMode: 'free',
        priceWei: '0',
        priceDot: '0',
        personhoodLevel: 'DIM1',
        active: false,
        encrypted: true,
        royaltyBps: 10_000,
        royaltySplits: [],
        registeredAtBlock: 8,
        sourceBlock: 9
      }
    ]
  };
  const current = {
    ...content,
    lastIndexedBlock: 20,
    chainHeadBlock: 22,
    lastIndexedBlockHash: '0x' + '77'.repeat(32),
    indexedAt: new Date(now - 1_000).toISOString(),
    reconciledAt: new Date(now - 5_000).toISOString(),
    catchingUp: false
  };
  const row = { content, progress: progressFor(content, current), serverNow: now };
  return { root, directory, policy: join(root, 'monitor.json'), monitor, now, row, current };
}

export async function invokeExport(args: string[], env: NodeJS.ProcessEnv) {
  try {
    const script = new URL('../scripts/exportArtistCatalog.ts', import.meta.url).pathname;
    const result = await promisify(execFile)(process.execPath, ['--import', 'tsx', script, ...args], {
      timeout: 15_000,
      env: { PATH: process.env.PATH, ...env }
    });
    return { ...result, code: 0 };
  } catch (error) {
    const { stdout, stderr, code } = error as { stdout: string; stderr: string; code: number };
    return { stdout, stderr, code };
  }
}
