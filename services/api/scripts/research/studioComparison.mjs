import { createHash } from 'node:crypto';
import { CID } from 'multiformats/cid';
import sharp from 'sharp';
import { buildBulletinCompactMediaGraph } from '../../src/services/bulletinCompactGraph.ts';
import { buildBulletinMediaGraph, validateBulletinMediaFiles } from '../../src/services/bulletinGraph.ts';
import { measurePublicAssetGraph, publicAssetPolicySchema } from '../../src/services/bulletinPublicAssets.ts';
import { bulletinGraphLayout, STANDARD_BULLETIN_LAYOUT } from '../../src/services/bulletinStorageLayout.ts';
import { createResponsiveCover } from '../../src/services/coverVariants.ts';
import { dotifyManifestSchema } from '../../src/services/releaseManifest.ts';
import { formatStreamingReference } from '../../src/services/streamingReference.ts';

async function syntheticCover(scope, signal) {
  // Fixed RGB noise makes the original span multiple UnixFS chunks.
  const raw = { width: 720, height: 720, channels: 3 };
  const pixels = createHash('shake256', { outputLength: raw.width * raw.height * raw.channels })
    .update('dotify-studio-cover-v1')
    .digest();
  const png = await sharp(pixels, { raw }).png().toBuffer();
  signal.throwIfAborted();
  const { files, primaryPath } = await createResponsiveCover(png, 'png');
  signal.throwIfAborted();
  return { graph: await measurePublicAssetGraph(files, 'cover', scope, signal), primaryPath };
}

// Match useArtistConsole.createRightsManifest before wallet approval, then
// serialize the parsed schema exactly as the API metadata route does.
function releaseFiles(scope, durationSeconds, audioCID, coverCID) {
  const manifest = dotifyManifestSchema.parse({
    schema: 'dotify.track.v2',
    createdAt: '2026-12-30T00:00:00.000Z',
    assets: { audioCID, coverCID, encrypted: true, keyVersion: scope.keyVersion },
    track: {
      contentHash: scope.contentHash,
      title: 'Test noise',
      artistName: 'Synthetic',
      description: 'Generated for the offline Studio comparison.',
      durationSeconds,
      accessMode: 'free',
      priceDot: '0',
      requiredPersonhood: 'None',
      zone: 'Studio'
    },
    editorial: {
      releaseKind: 'single',
      projectTitle: '',
      version: '',
      releaseDate: '',
      genres: [],
      languages: [],
      credits: [],
      label: '',
      productionLocation: '',
      explicitContent: false,
      isrc: '',
      copyrightNotice: '',
      masterNotice: ''
    },
    royalties: [{ recipient: '0x' + '22'.repeat(20), bps: 10000 }],
    settlement: { target: 'evm', royaltyBps: 10000, pricePlanck: '0' }
  });
  return [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(manifest)) }];
}

/** Offline only. The caller supplies one verified synthetic encoder output.
 * No content key, publication admission or storage operation is needed here. */
export async function studioComparison(scope, files, signal) {
  signal.throwIfAborted();
  const expected = publicAssetPolicySchema.shape.scope.parse(scope);
  const objects = files.map(({ name, bytes }) => ({ path: name, bytes }));
  const manifest = validateBulletinMediaFiles(objects);
  if (Object.entries(expected).some(([field, value]) => manifest[field] !== value)) throw new Error('Comparison audio identity mismatch');

  // Hold one bounded snapshot across both asynchronous graph builds.
  const snapshot = objects.map(({ path, bytes }) => ({ path, bytes: Buffer.from(bytes) }));
  const standard = await buildBulletinMediaGraph(snapshot, signal);
  const compact = await buildBulletinCompactMediaGraph(snapshot, signal);
  const { graph: uploaded, primaryPath } = await syntheticCover(expected, signal);
  const scenarios = [];
  for (const audio of [standard, compact]) {
    const layout = bulletinGraphLayout(audio);
    const audioRef = formatStreamingReference(audio.root, expected.keyVersion, layout, value => CID.parse(value));
    const audioCID = layout === STANDARD_BULLETIN_LAYOUT ? audio.root : audioRef;
    for (const cover of [uploaded, null]) {
      const coverCID = cover ? `${cover.root}/${primaryPath}` : '';
      const details = releaseFiles(expected, manifest.durationSeconds, audioCID, coverCID);
      const metadata = await measurePublicAssetGraph(details, 'metadata', expected, signal);
      scenarios.push({ layout, artwork: cover ? 'uploaded' : 'generated', audio, cover, metadata });
    }
  }
  signal.throwIfAborted();
  return scenarios;
}
