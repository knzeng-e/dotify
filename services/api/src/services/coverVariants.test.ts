import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { AnimatedCoverError, COVER_MAX_BYTES, CoverSizeError, createResponsiveCover } from './coverVariants.js';

const marker = 'synthetic-private-device';

function pngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function animatedPng(): Buffer {
  const size = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1]);
  const frame = (sequence: number) =>
    pngChunk('fcTL', Buffer.concat([Buffer.from([0, 0, 0, sequence]), size, Buffer.alloc(8), Buffer.from([0, 1, 0, 10, 0, 0])]));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', Buffer.concat([size, Buffer.from([8, 2, 0, 0, 0])])),
    pngChunk('acTL', Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])),
    frame(0),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0]))),
    frame(1),
    pngChunk('fdAT', Buffer.concat([Buffer.from([0, 0, 0, 2]), deflateSync(Buffer.from([0, 0, 0, 255]))])),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

describe('responsive cover variants', () => {
  it('creates bounded square WebP assets and reproduces a clean, canonical PNG', async () => {
    const original = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: { r: 210, g: 40, b: 90 } }
    })
      .png()
      .toBuffer();

    const cover = await createResponsiveCover(original, 'png');

    assert.equal(cover.primaryPath, 'cover/640.webp');
    assert.equal(cover.placeholderPath, 'cover/placeholder.webp');
    assert.deepEqual(
      cover.files.map(file => file.path),
      ['cover/placeholder.webp', 'cover/64.webp', 'cover/160.webp', 'cover/320.webp', 'cover/640.webp', 'cover/original.png']
    );

    for (const width of [64, 160, 320, 640]) {
      const file = cover.files.find(candidate => candidate.path === `cover/${width}.webp`);
      assert.ok(file);
      const metadata = await sharp(file.bytes).metadata();
      assert.equal(metadata.width, width);
      assert.equal(metadata.height, width);
      assert.equal(metadata.format, 'webp');
    }

    const placeholder = cover.files.find(file => file.path === cover.placeholderPath);
    assert.ok(placeholder);
    const placeholderMetadata = await sharp(placeholder.bytes).metadata();
    assert.equal(placeholderMetadata.width, 24);
    assert.equal(placeholderMetadata.height, 24);
    assert.deepEqual(Buffer.from(cover.files.at(-1)?.bytes ?? []), original);
  });

  it('keeps the entire panorama in the archive and enlarges only the square crop', async () => {
    const source = await sharp({ create: { width: 2000, height: 16, channels: 3, background: '#552288' } }).png().toBuffer();
    const { files, primaryPath } = await createResponsiveCover(source, 'png');
    const fullSize = await sharp(files.at(-1)!.bytes).metadata();
    const preview = await sharp(files.find(file => file.path === primaryPath)!.bytes).metadata();
    assert.deepEqual([fullSize.width, fullSize.height], [2000, 16]);
    assert.deepEqual([preview.width, preview.height], [640, 640]);
  });

  for (const format of ['jpeg', 'png', 'webp'] as const) {
    it(`removes private tags from every file and applies orientation to the full ${format} artwork`, async () => {
      const pixels = Buffer.alloc(96 * 48 * 3);
      for (let i = 0; i < pixels.length; i += 3) pixels[i + ((i / 3) % 96 < 48 ? 0 : 2)] = 255;
      const input = await sharp(pixels, { raw: { width: 96, height: 48, channels: 3 } })
        .withMetadata({ orientation: 6 })
        .withExifMerge({ IFD0: { Make: marker }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '12/1 34/1 56/1' } })
        .withXmp(`<x:xmpmeta>${marker}</x:xmpmeta>`)
        .toFormat(format)
        .toBuffer();
      const before = await sharp(input).metadata();
      assert.ok(before.exif?.includes(marker) && before.xmp?.includes(marker) && before.icc);
      const extension = format === 'jpeg' ? 'jpg' : format;
      const { files } = await createResponsiveCover(input, extension);
      for (const file of files) {
        assert.ok(!Buffer.from(file.bytes).includes(marker), file.path);
        const meta = await sharp(file.bytes).metadata();
        assert.ok(!meta.exif && !meta.xmp && !meta.iptc && !meta.icc && !meta.orientation, file.path);
        assert.equal(file.mime, `image/${meta.format}`);
      }
      const archive = files.at(-1)!;
      assert.equal(archive.path, `cover/original.${extension}`);
      assert.equal(archive.mime, `image/${format}`);
      const { data, info } = await sharp(archive.bytes).raw().toBuffer({ resolveWithObject: true });
      assert.deepEqual([info.width, info.height], [48, 96]);
      // The red left edge becomes the top edge, with the blue edge at bottom.
      assert.ok(data[0] > 230 && data[data.length - 1] > 230);
    });
  }

  it('removes GIF comments and PNG text and trailing bytes, even without EXIF', async () => {
    const source = () => sharp({ create: { width: 48, height: 32, channels: 4, background: '#44112288' } });
    const gif = await source().gif({ delay: 320 }).toBuffer();
    const png = await source().toColourspace('rgb16').png().toBuffer();
    const comment = Buffer.concat([Buffer.from([0x21, 0xfe, marker.length]), Buffer.from(marker), Buffer.from([0])]);
    const inputs = {
      gif: Buffer.concat([gif.subarray(0, -1), comment, gif.subarray(-1)]),
      png: Buffer.concat([png.subarray(0, 33), pngChunk('tEXt', Buffer.from(`Comment\0acTL ${marker}`)), png.subarray(33), Buffer.from(marker)])
    };
    for (const [extension, input] of Object.entries(inputs)) {
      const { files } = await createResponsiveCover(input, extension);
      assert.ok(files.every(file => !Buffer.from(file.bytes).includes(marker)));
      const archive = files.at(-1)!;
      const meta = await sharp(archive.bytes).metadata();
      assert.equal(archive.path, `cover/original.${extension}`);
      assert.equal(archive.mime, `image/${extension}`);
      assert.deepEqual([meta.width, meta.height, meta.format], [48, 32, extension]);
      if (extension === 'png') {
        assert.equal(meta.bitsPerSample, 16);
        assert.equal(meta.hasAlpha, true);
        assert.equal(meta.comments, undefined);
      } else {
        assert.deepEqual(meta.delay, [0]);
      }
    }
  });

  it('refuses animated GIF, WebP and PNG instead of picking a frame', async () => {
    const frames = () => sharp(Buffer.from([255, 0, 0, 0, 0, 255]), { raw: { width: 1, height: 2, channels: 3, pageHeight: 1 } });
    for (const format of ['gif', 'webp'] as const) {
      const animated = await frames().toFormat(format, { delay: [100, 100] }).toBuffer();
      assert.equal((await sharp(animated).metadata()).pages, 2);
      await assert.rejects(createResponsiveCover(animated, format), AnimatedCoverError);
      if (format === 'webp') {
        const oneFrame = animated.subarray(0, animated.indexOf('ANMF', animated.indexOf('ANMF') + 1));
        oneFrame.writeUInt32LE(oneFrame.length - 8, 4);
        assert.equal((await sharp(oneFrame).metadata()).pages, 1);
        await assert.rejects(createResponsiveCover(oneFrame, format), AnimatedCoverError);
      }
    }
    await assert.rejects(createResponsiveCover(animatedPng(), 'png'), AnimatedCoverError);
  });

  it('rejects unsupported and mislabeled sources and oversized input before publication', async () => {
    const source = () => sharp({ create: { width: 16, height: 10, channels: 3, background: 'blue' } });
    await assert.rejects(createResponsiveCover(await source().tiff().toBuffer(), 'tiff'), /mismatched/);
    await assert.rejects(createResponsiveCover(await source().png().toBuffer(), 'jpg'), /mismatched/);
    await assert.rejects(createResponsiveCover(Buffer.alloc(COVER_MAX_BYTES + 1), 'png'), CoverSizeError);

    // Test header limits without allocating or decoding enormous rasters.
    const png = await source().toColourspace('rgb16').png().toBuffer();
    png.writeUInt32BE(4001, 16);
    png.writeUInt32BE(4000, 20);
    png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
    await assert.rejects(createResponsiveCover(png, 'png'), /16 megapixels/);
    png.writeUInt32BE(10001, 16);
    png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
    await assert.rejects(createResponsiveCover(png, 'png'), /pixel limit/);

    const jpeg = await source().jpeg({ progressive: true }).toBuffer();
    const frame = jpeg.indexOf(Buffer.from([0xff, 0xc2]));
    jpeg.writeUInt16BE(4001, frame + 5);
    jpeg.writeUInt16BE(4000, frame + 7);
    await assert.rejects(createResponsiveCover(jpeg, 'jpg'), /16 megapixels/);
    const webp = await source().webp().toBuffer();
    const dimensions = webp.indexOf(Buffer.from([0x9d, 0x01, 0x2a])) + 3;
    webp.writeUInt16LE(3001, dimensions);
    webp.writeUInt16LE(2000, dimensions + 2);
    await assert.rejects(createResponsiveCover(webp, 'webp'), /6 megapixels/);
  });

  it('rejects bytes that only resemble an image signature', async () => {
    await assert.rejects(() => createResponsiveCover(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'png'));
  });

  it('releases the process-wide image slot after a failed decode', async () => {
    const valid = await sharp({
      create: { width: 80, height: 120, channels: 3, background: { r: 20, g: 120, b: 180 } }
    })
      .png()
      .toBuffer();

    const [invalidResult, validResult] = await Promise.allSettled([
      createResponsiveCover(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'png'),
      createResponsiveCover(valid, 'png')
    ]);

    assert.equal(invalidResult.status, 'rejected');
    assert.equal(validResult.status, 'fulfilled');
    if (validResult.status === 'fulfilled') {
      const primary = validResult.value.files.find(file => file.path === 'cover/640.webp');
      assert.ok(primary);
      assert.ok(primary.bytes.length > 0);
    }
  });
});
