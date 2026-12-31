// Local public artwork only. No uploading, publishing, audio or credentials.
import { strict as assert } from 'node:assert';
import sharp from 'sharp';
import { createResponsiveCover } from '../../src/services/coverVariants.ts';
import { measurePublicAssetGraph } from '../../src/services/bulletinPublicAssets.ts';
import { readBulletinDirectoryPath } from '../../src/services/bulletinGraph.ts';

const signal = new AbortController().signal;
const width = 900;
const height = 810;
const data = Buffer.alloc(width * height * 3);
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 3;
    const r = Math.hypot(x - 450, y - 405);
    data[i] = r < 130 ? 250 : (x ^ y) % 160;
    data[i + 1] = r < 130 ? 34 : 60 + Math.round(y / 5);
    data[i + 2] = r < 130 ? 111 : 170 + Math.round(45 * Math.sin(r / 8));
  }
const bytes = await sharp(data, { raw: { width, height, channels: 3 } })
  .png()
  .toBuffer();
const { files } = await createResponsiveCover(bytes, 'png');
const scope = { chainId: 420420417, runtimeAddress: '0x' + '31'.repeat(20), contentHash: '0x' + '22'.repeat(32), keyVersion: 'dotify-content-key-v3' };
const graph = await measurePublicAssetGraph(files, 'cover', scope, signal);
const parts = new Map(graph.blocks.map(b => [b.cid, b.bytes]));
const variants = {};
for (const file of files) {
  const recovered = await readBulletinDirectoryPath(async id => parts.get(id), graph.root, file.path, 5 * 1024 * 1024, signal);
  assert.deepEqual(recovered, Buffer.from(file.bytes));
  if (!file.path.endsWith('.webp')) continue;
  const info = await sharp(recovered).metadata();
  assert.equal(info.width, info.height);
  assert.equal(info.width, file.path === 'cover/placeholder.webp' ? 24 : Number(file.path.match(/(\d+)\.webp$/)[1]));
  variants[file.path.split('/')[1]] = recovered.toString('base64');
}
console.log(JSON.stringify({ root: graph.root, parts: parts.size, bytes: graph.bytes, variants }));
