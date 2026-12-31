import { fetchBulletinPublicAsset } from './bulletinPublicAssets';
import { fetchThroughGateways } from './gatewayRace';
import { API_URL, PUBLIC_GATEWAYS } from './publicAssetGateways';

const CACHE = 'dotify-public-artwork-v1';
const MAX_ENTRIES = 48;
const MAX_DISK_IMAGE_BYTES = 1024 * 1024;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_MEMORY_BYTES = 16 * 1024 * 1024;
const DISK_READ_TIMEOUT_MS = 500;
type ArtworkEntry = { url: string; bytes: number; disk?: Cache };
const memory = new Map<string, ArtworkEntry>();
const pending = new Map<string, Promise<string>>();
const rejectedDiskKeys = new Set<string>();
let totalBytes = 0;
let activeReads = 0;
let diskWritePending = false;
const waiting: Array<() => void> = [];
async function readSlot() {
  if (activeReads >= 4) await new Promise<void>(resolve => waiting.push(resolve));
  else activeReads += 1;
  return () => {
    const next = waiting.shift();
    if (next) next();
    else activeReads -= 1;
  };
}

function configuredOrigin(base: string | undefined) {
  if (!base) return null;
  try {
    const url = new URL(base);
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

const gatewayOrigins = new Set(PUBLIC_GATEWAYS.map(configuredOrigin));
const apiOrigin = configuredOrigin(API_URL);

// A CID in an arbitrary HTTP path does not authenticate the bytes. Only the
// configured gateways and relay may share the same origin-independent key.
export function artworkCacheKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    // Refuse credentials, tokens, fragments and paths normalized through
    // traversal. Unknown legacy filenames still have native image delivery.
    const raw = url.match(/^https?:\/\/[^/?#@\\\s]+(\/[^?#]*)$/i);
    if (!raw || parsed.pathname !== raw[1] || parsed.username || parsed.password) return null;
    const path = parsed.pathname.match(/^(\/api\/assets)?\/ipfs\/(b[a-z2-7]{20,}|Qm[1-9A-HJ-NP-Za-km-z]{44})(\/.*)?$/);
    if (!path) return null;
    const [, relay, cid, file = ''] = path;
    if (relay && (parsed.origin !== apiOrigin || !file.startsWith('/cover/'))) return null;
    if (file && !/^\/(?:cover\/)?(?:(?:64|160|320|640|placeholder)\.webp|(?:original|cover)\.(?:jpg|jpeg|png|gif|webp|avif))$/.test(file)) return null;
    // v1 was shared with arbitrary gateways. Never read an old disk entry.
    const scope = relay || gatewayOrigins.has(parsed.origin) ? 'configured' : `origin/${encodeURIComponent(parsed.origin)}`;
    return `https://dotify.artwork.invalid/v2/${scope}/ipfs/${cid}${file}`;
  } catch {
    return null;
  }
}

// Keep native fallback options available to the caller, but never let a
// different origin or a historical flat path race for this cache entry.
export function matchingArtworkSources(sources: string[]): string[] {
  const key = artworkCacheKey(sources[0] ?? '');
  return key ? sources.filter(url => artworkCacheKey(url) === key) : [];
}

function forget(key: string, entry: ArtworkEntry) {
  memory.delete(key);
  totalBytes -= entry.bytes;
  URL.revokeObjectURL(entry.url);
}

function remember(key: string, blob: Blob, disk?: Cache) {
  const previous = memory.get(key);
  if (previous) return previous.url;
  const url = URL.createObjectURL(blob);
  memory.set(key, { url, bytes: blob.size, disk });
  totalBytes += blob.size;
  while (memory.size > MAX_ENTRIES || totalBytes > MAX_MEMORY_BYTES) {
    const oldest = memory.entries().next().value;
    if (!oldest) break;
    forget(oldest[0], oldest[1]);
  }
  return url;
}

// A late decode failure must never evict a newer object for the same path.
export function discardPublicArtwork(url: string) {
  for (const [key, entry] of memory) {
    if (entry.url !== url) continue;
    forget(key, entry);
    if (entry.disk) {
      if (rejectedDiskKeys.size >= MAX_ENTRIES) rejectedDiskKeys.delete(rejectedDiskKeys.values().next().value!);
      rejectedDiskKeys.add(key);
      void deleteRejectedArtwork(entry.disk);
    }
    return;
  }
}

// Keep deletion behind the same single writer, including a still-running put.
// Only bounded keys are retained while a browser storage call is stalled.
async function deleteRejectedArtwork(disk: Cache) {
  if (diskWritePending || !rejectedDiskKeys.size) return;
  diskWritePending = true;
  try {
    for (const key of rejectedDiskKeys) {
      await disk.delete(key);
      rejectedDiskKeys.delete(key);
    }
  } catch {
    // An unavailable store must not prevent a fresh public download.
  } finally {
    diskWritePending = false;
  }
}

async function boundedImage(response: Response, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted();
  const type = response.headers.get('content-type')?.split(';')[0] ?? '';
  // An error or partial relay response may still carry an image MIME type.
  if (
    response.status !== 200 ||
    !/^image\/(?:webp|png|jpeg|gif|avif)$/.test(type) ||
    Number(response.headers.get('content-length') ?? 0) > MAX_BYTES ||
    !response.body
  ) {
    void response.body?.cancel().catch(() => {});
    throw new Error('Artwork is not a bounded image.');
  }
  const reader = response.body.getReader();
  const abort = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener('abort', abort, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error('Artwork exceeds the cache budget.');
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    const cancelled = reader.cancel().catch(() => {});
    // Optional storage may also stall cancellation, including after a bad
    // body. Its lookup deadline owns the read; do not retain chunks awaiting it.
    if (!signal) await cancelled;
  }
  if (!size) throw new Error('Artwork is empty.');
  return new Blob(chunks as BlobPart[], { type });
}

// Browser storage is optional. Its API calls can stall without rejecting;
// give the complete lookup/body a small budget before using ordinary delivery.
async function readDiskArtwork(key: string): Promise<{ disk: Cache; blob?: Blob } | undefined> {
  if (rejectedDiskKeys.has(key)) return;
  let storage: CacheStorage;
  try {
    if (typeof caches === 'undefined') return;
    storage = caches;
  } catch {
    return undefined;
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const expired = new Promise<undefined>(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(undefined);
    }, DISK_READ_TIMEOUT_MS);
  });
  const read = (async () => {
    const disk = await storage.open(CACHE);
    controller.signal.throwIfAborted();
    const saved = await disk.match(key);
    controller.signal.throwIfAborted();
    return { disk, blob: saved ? await boundedImage(saved, controller.signal) : undefined };
  })();
  try {
    return await Promise.race([read, expired]);
  } catch {
    // Private mode, invalid entries and Host restrictions use network/memory.
    return undefined;
  } finally {
    clearTimeout(timer!);
  }
}

// One best-effort writer bounds retained blobs even if put/keys/delete never
// settles. A later cover may skip persistence; displaying it never waits here.
function persistArtwork(disk: Cache | undefined, key: string, blob: Blob) {
  if (!disk || blob.size > MAX_DISK_IMAGE_BYTES || diskWritePending) return;
  diskWritePending = true;
  void (async () => {
    try {
      await disk.put(key, new Response(blob, { headers: { 'content-type': blob.type } }));
      const keys = await disk.keys();
      for (const oldest of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await disk.delete(oldest);
    } catch {
      // Quota exhaustion leaves the useful in-memory cover available.
    } finally {
      diskWritePending = false;
      void deleteRejectedArtwork(disk);
    }
  })();
}

export async function loadPublicArtwork(candidates: string[]): Promise<string> {
  // Validate a snapshot before sharing even a hit. No alias may supply bytes
  // for another CID, variant or non-public path while the disk read is pending.
  const urls = [...candidates];
  const key = artworkCacheKey(urls[0] ?? '');
  if (!key || urls.some(url => artworkCacheKey(url) !== key)) throw new Error('Only the same public immutable artwork can be cached.');
  const hit = memory.get(key);
  if (hit) {
    memory.delete(key);
    memory.set(key, hit);
    return hit.url;
  }
  const inflight = pending.get(key);
  if (inflight) return inflight;
  if (pending.size >= 128) throw new Error('Artwork cache queue is full.');
  const task = (async () => {
    const saved = await readDiskArtwork(key);
    if (saved?.blob) return remember(key, saved.blob, saved.disk);
    const release = await readSlot();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = urls[0]?.includes('/api/assets/ipfs/')
        ? await fetchBulletinPublicAsset(urls[0], controller.signal)
        : await fetchThroughGateways(urls, {
            signal: controller.signal,
            hedgeDelayMs: 500,
            timeoutMs: 8000,
            init: { cache: 'force-cache', credentials: 'omit', redirect: 'error' },
            // Race complete image bodies: quick headers followed by a stalled body
            // must not prevent another gateway from winning.
            prepareResponse: async response => {
              const image = await boundedImage(response);
              return new Response(image, { headers: { 'content-type': image.type } });
            },
            label: 'cover'
          });
      const blob = await boundedImage(response);
      const url = remember(key, blob, saved?.disk);
      persistArtwork(saved?.disk, key, blob);
      return url;
    } finally {
      clearTimeout(timeout);
      release();
    }
  })().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}
