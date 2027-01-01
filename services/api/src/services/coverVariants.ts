import sharp from 'sharp';

export const COVER_VARIANT_WIDTHS = [64, 160, 320, 640] as const;
export const COVER_PLACEHOLDER_WIDTH = 24;
export const COVER_DIRECTORY = 'cover';
export const COVER_MAX_BYTES = 5 * 1024 * 1024;
const VARIANT_MAX_BYTES = 1024 * 1024;
const INPUT_OPTIONS = { failOn: 'warning', limitInputPixels: 40_000_000 } as const;

export class CoverSizeError extends Error {}
export class AnimatedCoverError extends Error {}

export type CoverVariantFile = {
  path: string;
  bytes: Uint8Array;
  mime: string;
};

export type ResponsiveCover = {
  files: CoverVariantFile[];
  primaryPath: string;
  placeholderPath: string;
  width: number;
  height: number;
};

// Both full-size encoding and attention cropping can require a full decode.
// Keep them serial across artists and leave room for listener key requests.
let coverProcessingTail: Promise<void> = Promise.resolve();

async function withCoverProcessingSlot<T>(task: () => Promise<T>): Promise<T> {
  const previous = coverProcessingTail;
  let release: () => void = () => {};
  coverProcessingTail = new Promise<void>(resolve => {
    release = resolve;
  });

  await previous;
  try {
    return await task();
  } finally {
    release();
  }
}

function variantPath(width: number): string {
  return `${COVER_DIRECTORY}/${width}.webp`;
}

// Sharp reads the default PNG image even for APNG. Inspect chunk boundaries
// so a frame control chunk is never silently discarded or matched in pixels.
function isAnimatedPng(input: Buffer): boolean {
  for (let offset = 8; offset + 12 <= input.length; offset += input.readUInt32BE(offset) + 12) {
    const type = input.toString('latin1', offset + 4, offset + 8);
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return true;
    if (type === 'IEND') return false;
  }
  throw new Error('Invalid PNG chunks');
}

async function prepareOriginal(input: Buffer, extension: string): Promise<{ original: CoverVariantFile; cropSize: number }> {
  const image = sharp(input, INPUT_OPTIONS);
  const { format, width, height, pages, autoOrient, depth, isProgressive, chromaSubsampling } = await image.metadata();
  if (!['jpg', 'png', 'webp', 'gif'].includes(extension) || format !== (extension === 'jpg' ? 'jpeg' : extension)) {
    throw new Error('Unsupported or mismatched cover format');
  }
  // An animated WebP container can have just one frame.
  const animatedWebp = format === 'webp' && input.toString('latin1', 12, 16) === 'VP8X' && (input[20] & 2) !== 0;
  if ((pages ?? 1) !== 1 || animatedWebp || (format === 'png' && isAnimatedPng(input))) throw new AnimatedCoverError();

  // Full-resolution GIF/WebP encoders, progressive JPEG decoders and 16-bit
  // PNG rotation use more working memory per pixel than ordinary JPEG/PNG.
  const pixels = width * height;
  if ((format === 'gif' || format === 'webp') && pixels > 6_000_000) {
    throw new CoverSizeError('Choose a still WebP or GIF up to 6 megapixels, or export the cover as a JPEG or PNG.');
  }
  if (((format === 'jpeg' && isProgressive) || (format === 'png' && depth === 'ushort')) && pixels > 16_000_000) {
    throw new CoverSizeError('Choose a cover up to 16 megapixels, or export it as a standard JPEG or 8-bit PNG.');
  }

  // This file is public too. Bake orientation into the full canvas and always
  // encode fresh pixels. Never copy input bytes, palettes or metadata through.
  image.autoOrient();
  if (format === 'jpeg') {
    // Optimized Huffman coding would buffer the full coefficient image.
    image.jpeg({ quality: 90, chromaSubsampling: chromaSubsampling === '4:2:0' ? '4:2:0' : '4:4:4', optimiseCoding: false });
  } else if (format === 'webp') {
    image.webp({ quality: 90 });
  } else if (format === 'gif') {
    image.gif({ reuse: false, delay: 0, loop: 1 });
  } else {
    if (depth === 'ushort') image.toColourspace('rgb16');
    image.png();
  }
  const { data, info } = await image.toBuffer({ resolveWithObject: true });
  if (info.format !== format || info.width !== autoOrient.width || info.height !== autoOrient.height) {
    throw new Error('Unexpected full-size cover format or dimensions');
  }
  if (data.length > COVER_MAX_BYTES) {
    throw new CoverSizeError('The prepared cover exceeds 5 MiB. Choose a smaller image and try again.');
  }
  return {
    original: { path: `${COVER_DIRECTORY}/original.${extension}`, bytes: data, mime: `image/${format}` },
    cropSize: Math.min(640, width, height)
  };
}

/**
 * Normalize one artist-supplied cover into a small immutable responsive set.
 *
 * Album artwork is presented in square surfaces throughout Dotify. We crop
 * around Sharp's attention point once, server-side, so every client gets the
 * same composition and the browser never has to download the multi-megabyte
 * archival original for a thumbnail.
 */
export async function createResponsiveCover(source: Uint8Array, originalExtension: string): Promise<ResponsiveCover> {
  return withCoverProcessingSlot(async () => {
    if (source.length > COVER_MAX_BYTES) throw new CoverSizeError('Choose a cover up to 5 MiB.');
    const { original, cropSize } = await prepareOriginal(Buffer.from(source.buffer, source.byteOffset, source.byteLength), originalExtension);

    // Crop before enlarging. Scaling a thin image to 640 on its short edge
    // first can create a raster far beyond the source pixel budget.
    const crop = sharp(original.bytes, INPUT_OPTIONS).resize(cropSize, cropSize, { fit: 'cover', position: sharp.strategy.attention });
    const square = cropSize === 640 ? crop : sharp(await crop.png().toBuffer()).resize(640, 640);
    const canonical = await square.webp({ quality: 78, effort: 5, smartSubsample: true }).toBuffer();

    const variants: CoverVariantFile[] = [];
    for (const width of COVER_VARIANT_WIDTHS) {
      const bytes =
        width === 640
          ? canonical
          : await sharp(canonical)
              .resize(width, width)
              .webp({ quality: width <= 160 ? 72 : 78, effort: 5, smartSubsample: true })
              .toBuffer();
      variants.push({ path: variantPath(width), bytes: new Uint8Array(bytes), mime: 'image/webp' });
    }

    const placeholder = await sharp(canonical)
      .resize(COVER_PLACEHOLDER_WIDTH, COVER_PLACEHOLDER_WIDTH)
      .blur(1.2)
      .webp({ quality: 36, effort: 4 })
      .toBuffer();

    variants.unshift({ path: `${COVER_DIRECTORY}/placeholder.webp`, bytes: new Uint8Array(placeholder), mime: 'image/webp' });
    if (variants.some(file => file.bytes.length > VARIANT_MAX_BYTES)) {
      throw new CoverSizeError('A cover preview exceeds 1 MiB. Choose a smaller image and try again.');
    }

    return {
      files: [...variants, original],
      primaryPath: variantPath(640),
      placeholderPath: `${COVER_DIRECTORY}/placeholder.webp`,
      width: 640,
      height: 640
    };
  });
}
