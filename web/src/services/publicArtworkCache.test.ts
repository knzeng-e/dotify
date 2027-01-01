import { resolveObjectURL } from 'node:buffer';
import { PNG } from 'pngjs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as bulletin from './bulletinPublicAssets';
import { getGatewayUrlsForAssetRef } from './pinata';
import { artworkCacheKey, discardPublicArtwork, loadPublicArtwork, matchingArtworkSources } from './publicArtworkCache';

vi.hoisted(() => {
  vi.stubEnv('VITE_PINATA_GATEWAY', 'https://one.example/');
  vi.stubEnv('VITE_IPFS_READ_GATEWAYS', 'https://two.example,https://slow.example,https://fast.example,https://native.example');
  vi.stubEnv('VITE_DOTIFY_API_URL', 'https://api.example/');
});
afterAll(() => vi.unstubAllEnvs());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
describe('public artwork cache', () => {
  it('shares one immutable path across configured gateways and excludes keys/audio/non-IPFS refs', () => {
    const cid = `bafy${'a'.repeat(50)}`;
    expect(artworkCacheKey(`https://one.example/ipfs/${cid}/cover/160.webp`)).toBe(artworkCacheKey(`https://two.example/ipfs/${cid}/cover/160.webp`));
    for (const ref of ['blob:secret', 'https://api.example/keys', `https://one.example/ipfs/${cid}/audio.bin`, `https://one.example/ipfs/${cid}/metadata.json`])
      expect(artworkCacheKey(ref)).toBeNull();
  });
  it('isolates same-path colors during competing reads and ignores old disk entries from arbitrary origins', async () => {
    const path = '/ipfs/QmQEkYGFqbS7AV58HrTgqfwPpSeQJMh4MeeSY1RwWRtVhu/cover/640.webp';
    const custom = `https://artist.example${path}`;
    const supplied = matchingArtworkSources(getGatewayUrlsForAssetRef(custom));
    const registered = matchingArtworkSources(getGatewayUrlsForAssetRef(`ipfs://${path.slice('/ipfs/'.length)}`));
    expect(supplied).toEqual([custom]);
    expect(registered[0]).toBe(`https://one.example${path}`);
    expect(registered).toContain(`https://two.example${path}`);
    const red = [255, 0, 0, 255];
    const blue = [0, 0, 255, 255];
    const cover = (color: number[]) => {
      const png = new PNG({ width: 1, height: 1 });
      png.data.set(color);
      return new Response(new Uint8Array(PNG.sync.write(png)), { headers: { 'content-type': 'image/png' } });
    };
    const pixel = async (url: string) => [...PNG.sync.read(Buffer.from(await resolveObjectURL(url)!.arrayBuffer())).data];
    const oldKey = `https://dotify.artwork.invalid${path}`;
    const match = vi.fn(async (key: string) => (key === oldKey ? cover(red) : undefined));
    vi.stubGlobal('caches', { open: vi.fn(async () => ({ match, put: vi.fn(), keys: async () => [] })) });
    const fetch = vi.fn(async (url: string) => cover(url === custom ? red : blue));
    vi.stubGlobal('fetch', fetch);
    const [external, canonical] = await Promise.all([loadPublicArtwork(supplied), loadPublicArtwork(registered)]);
    expect(await pixel(external)).toEqual(red);
    expect(await pixel(canonical)).toEqual(blue);
    expect(await loadPublicArtwork([`https://two.example${path}`])).toBe(canonical);
    expect(await loadPublicArtwork([`https://ARTIST.example:443${path}`])).toBe(external);
    expect(artworkCacheKey(`https://other.example${path}`)).not.toBe(artworkCacheKey(custom));
    expect(artworkCacheKey(`http://artist.example${path}`)).not.toBe(artworkCacheKey(custom));
    await expect(loadPublicArtwork([custom, ...registered])).rejects.toThrow('public immutable artwork');
    await expect(loadPublicArtwork([...registered, custom])).rejects.toThrow('public immutable artwork');
    expect(match).not.toHaveBeenCalledWith(oldKey);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('only admits canonical public artwork paths without credentials, tokens or encoded private paths', () => {
    const root = `https://gateway.example/ipfs/bafy${'p'.repeat(50)}`;
    const cover = `${root}/cover/160.webp`;
    for (const ref of [root, cover, `${root}/640.webp`, `${root}/cover/original.png`]) expect(artworkCacheKey(ref)).not.toBeNull();
    for (const ref of [
      cover.replace('https://', 'https://reader:password@'),
      cover.replace('https:', 'file:'),
      cover + '?token=read',
      cover + '#session',
      `${root}/audio/160.webp`,
      `${root}/%61udio/160.webp`,
      `${root}/cover/%252e%252e%252faudio.bin`,
      `${root}/private/../cover/160.webp`,
      `${root}/cover/token.png`,
      `${root}/keys/cover/160.webp`,
      `${root.replace('/ipfs/', '/api/assets/ipfs/')}/160.webp`
    ])
      expect(artworkCacheKey(ref)).toBeNull();
  });
  it('checks every alias before cache sharing and keeps the validated request independent of caller mutations', async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/webp' } }));
    vi.stubGlobal('fetch', fetch);
    const first = `https://one.example/ipfs/bafy${'q'.repeat(50)}/cover/160.webp`;
    const privateUrl = 'https://two.example/api/keys';
    const differentCID = first.replace('bafyq', 'bafyr');
    await expect(loadPublicArtwork([first, privateUrl])).rejects.toThrow('public immutable artwork');
    expect(fetch).not.toHaveBeenCalled();
    const urls = [first];
    const request = loadPublicArtwork(urls);
    urls[0] = privateUrl;
    await expect(loadPublicArtwork([first, differentCID])).rejects.toThrow('public immutable artwork');
    const result = await request;
    expect(fetch).toHaveBeenCalledWith(first, expect.objectContaining({ credentials: 'omit', redirect: 'error' }));
    await expect(loadPublicArtwork([first, first.replace('160.webp', '640.webp')])).rejects.toThrow('public immutable artwork');
    expect(await loadPublicArtwork([first.replace('one.example', 'two.example')])).toBe(result);
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('deduplicates concurrent reads and reuses an image without downloading it again', async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/webp' } }));
    vi.stubGlobal('fetch', fetch);
    const urls = [`https://one.example/ipfs/bafy${'b'.repeat(50)}/cover/160.webp`];
    const [first, second] = await Promise.all([loadPublicArtwork(urls), loadPublicArtwork(urls)]);
    expect(first).toBe(second);
    expect(await loadPublicArtwork(urls)).toBe(first);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('refuses a key-like response and oversized streaming bodies', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('secret', { headers: { 'content-type': 'application/json' } }))
    );
    await expect(loadPublicArtwork([`https://one.example/ipfs/bafy${'c'.repeat(50)}`])).rejects.toThrow('bounded image');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array(8 * 1024 * 1024 + 1), { headers: { 'content-type': 'image/webp' } }))
    );
    await expect(loadPublicArtwork([`https://one.example/ipfs/bafy${'d'.repeat(50)}/cover/640.webp`])).rejects.toThrow('budget');
  });
  it('discards partial disk entries and never caches failed or empty relay images', async () => {
    const url = `https://api.example/api/assets/ipfs/bafy${'o'.repeat(50)}/cover/160.webp`;
    const headers = { 'content-type': 'image/webp' };
    const match = vi.fn().mockResolvedValueOnce(new Response('partial', { status: 206, headers }));
    const put = vi.fn();
    vi.stubGlobal('caches', { open: vi.fn(async () => ({ match, put, keys: async () => [] })) });
    const read = vi
      .spyOn(bulletin, 'fetchBulletinPublicAsset')
      .mockResolvedValueOnce(new Response('busy', { status: 503, headers }))
      .mockResolvedValueOnce(new Response('', { headers }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1]), { headers }));
    await expect(loadPublicArtwork([url])).rejects.toThrow('bounded image');
    await expect(loadPublicArtwork([url])).rejects.toThrow('empty');
    expect(put).not.toHaveBeenCalled();
    const cover = await loadPublicArtwork([url]);
    expect(await loadPublicArtwork([url])).toBe(cover);
    expect(read).toHaveBeenCalledTimes(3);
    expect(put).toHaveBeenCalledOnce();
  });
  it('switches gateways even when the first returns headers but stalls its body', async () => {
    vi.useFakeTimers();
    let aborted = false;
    const fetch = vi.fn(async (_url, init?: RequestInit) => {
      if (fetch.mock.calls.length > 1) return new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/webp' } });
      const body = new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => {
            aborted = true;
            controller.error(new DOMException('Cancelled', 'AbortError'));
          });
        }
      });
      return new Response(body, { headers: { 'content-type': 'image/webp' } });
    });
    vi.stubGlobal('fetch', fetch);
    const path = `/ipfs/bafy${'e'.repeat(50)}/cover/320.webp`;
    const result = loadPublicArtwork([`https://slow.example${path}`, `https://fast.example${path}`]);
    await vi.advanceTimersByTimeAsync(501);
    await expect(result).resolves.toMatch(/^blob:/);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(aborted).toBe(true);
  });
  it('evicts old in-memory artwork rather than growing without a bound', async () => {
    const fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/webp' } }));
    vi.stubGlobal('fetch', fetch);
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const first = [`https://one.example/ipfs/bafy${'f'.repeat(50)}/cover/160.webp`];
    await loadPublicArtwork(first);
    for (let index = 0; index < 49; index++) {
      const cid = `bafy${'x'.repeat(index)}${'y'.repeat(50 - index)}`;
      await loadPublicArtwork([`https://one.example/ipfs/${cid}/cover/160.webp`]);
    }
    const count = fetch.mock.calls.length;
    await loadPublicArtwork(first);
    expect(fetch).toHaveBeenCalledTimes(count + 1);
    expect(revoke).toHaveBeenCalled();
  });
  it('drops only the exact undecodable blob and disk entry, preserving a replacement and another size', async () => {
    const source = `https://one.example/ipfs/bafy${'s'.repeat(50)}/cover/160.webp`;
    const other = source.replace('160.webp', '320.webp');
    const headers = { 'content-type': 'image/webp' };
    const match = vi.fn().mockResolvedValueOnce(new Response('bad', { headers }));
    const remove = vi.fn(async () => true);
    vi.stubGlobal('caches', { open: vi.fn(async () => ({ match, delete: remove, put: vi.fn(), keys: async () => [] })) });
    const fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers }));
    vi.stubGlobal('fetch', fetch);
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const broken = await loadPublicArtwork([source]);
    discardPublicArtwork(broken);
    expect(remove).toHaveBeenCalledWith(artworkCacheKey(source));
    const replacement = await loadPublicArtwork([source]);
    const sibling = await loadPublicArtwork([other]);
    discardPublicArtwork(broken);
    expect(await loadPublicArtwork([source])).toBe(replacement);
    expect(await loadPublicArtwork([other])).toBe(sibling);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith(broken);
    expect(revoke).not.toHaveBeenCalledWith(replacement);
    expect(revoke).not.toHaveBeenCalledWith(sibling);
  });
  it('skips a rejected disk entry during a stalled put and removes it when the single writer finishes', async () => {
    const source = `https://one.example/ipfs/bafy${'t'.repeat(50)}/cover/640.webp`;
    let finish!: () => void;
    const put = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    const match = vi.fn(async () => undefined);
    const remove = vi.fn(async () => true);
    vi.stubGlobal('caches', { open: vi.fn(async () => ({ match, delete: remove, put, keys: async () => [] })) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('body', { headers: { 'content-type': 'image/webp' } }))
    );
    try {
      const first = await loadPublicArtwork([source]);
      discardPublicArtwork(first);
      expect(await loadPublicArtwork([source])).not.toBe(first);
      expect(match).toHaveBeenCalledOnce();
      expect(put).toHaveBeenCalledOnce();
      expect(remove).not.toHaveBeenCalled();
    } finally {
      finish?.();
    }
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith(artworkCacheKey(source)));
  });
});

it('accepts a progressing original cover above 1 MiB without the headers timer cancelling it', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(1024 * 1024));
            setTimeout(() => {
              c.enqueue(new Uint8Array(1024 * 1024));
              c.close();
            }, 9000);
          }
        }),
        { headers: { 'content-type': 'image/png' } }
      )
  );
  vi.stubGlobal('fetch', fetch);
  const result = loadPublicArtwork([`https://one.example/ipfs/bafy${'g'.repeat(50)}`]);
  await vi.advanceTimersByTimeAsync(9001);
  await expect(result).resolves.toMatch(/^blob:/);
});

it('shares only the configured Bulletin relay with approved aliases and excludes metadata and relay impersonators', () => {
  const root = `bafy${'e'.repeat(50)}`;
  expect(artworkCacheKey(`https://api.example/api/assets/ipfs/${root}/cover/160.webp`)).toBe(
    artworkCacheKey(`https://native.example/ipfs/${root}/cover/160.webp`)
  );
  expect(artworkCacheKey(`https://api.example/api/assets/ipfs/${root}/release.json`)).toBeNull();
  for (const host of ['one.example', 'api.example.untrusted', 'api.example:444']) {
    expect(artworkCacheKey(`https://${host}/api/assets/ipfs/${root}/cover/160.webp`)).toBeNull();
  }
});

it('returns downloaded covers while one optional disk write is stalled, without accumulating writers', async () => {
  let finishWrite!: () => void;
  const put = vi.fn(
    () =>
      new Promise<void>(resolve => {
        finishWrite = resolve;
      })
  );
  const keys = vi.fn(async () => []);
  vi.stubGlobal('caches', { open: vi.fn(async () => ({ match: async () => undefined, put, keys })) });
  const fetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }));
  vi.stubGlobal('fetch', fetch);
  const urls = [`https://one.example/ipfs/bafy${'h'.repeat(50)}/cover/640.webp`];
  try {
    const first = await loadPublicArtwork(urls);
    expect(first).toMatch(/^blob:/);
    expect(await loadPublicArtwork(urls)).toBe(first);
    expect(await loadPublicArtwork([`https://one.example/ipfs/bafy${'i'.repeat(50)}/cover/640.webp`])).toMatch(/^blob:/);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenCalledTimes(1);
  } finally {
    finishWrite?.();
  }
  await vi.waitFor(() => expect(keys).toHaveBeenCalledOnce());
});

it('uses the network when opening the optional disk cache stalls and ignores its late completion', async () => {
  vi.useFakeTimers();
  let finishOpen!: (cache: unknown) => void;
  const match = vi.fn(async () => undefined);
  vi.stubGlobal('caches', {
    open: vi.fn(
      () =>
        new Promise(resolve => {
          finishOpen = resolve;
        })
    )
  });
  const fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }));
  vi.stubGlobal('fetch', fetch);
  const result = loadPublicArtwork([`https://one.example/ipfs/bafy${'j'.repeat(50)}/cover/640.webp`]);
  expect(fetch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(500);
  await expect(result).resolves.toMatch(/^blob:/);
  finishOpen({ match });
  await vi.advanceTimersByTimeAsync(0);
  expect(match).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledOnce();
});

it('cancels a stalled cached body before downloading the cover instead of waiting indefinitely', async () => {
  vi.useFakeTimers();
  let cancelled = false;
  const cached = new Response(
    new ReadableStream({
      cancel() {
        cancelled = true;
        return new Promise<void>(() => {});
      }
    }),
    { headers: { 'content-type': 'image/png' } }
  );
  vi.stubGlobal('caches', { open: vi.fn(async () => ({ match: async () => cached })) });
  const fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }));
  vi.stubGlobal('fetch', fetch);
  const result = loadPublicArtwork([`https://one.example/ipfs/bafy${'k'.repeat(50)}/cover/640.webp`]);
  await vi.advanceTimersByTimeAsync(500);
  await expect(result).resolves.toMatch(/^blob:/);
  expect(cancelled).toBe(true);
  expect(fetch).toHaveBeenCalledOnce();
});

it('keeps a healthy disk hit useful without downloading or rewriting it', async () => {
  const put = vi.fn();
  vi.stubGlobal('caches', {
    open: vi.fn(async () => ({
      match: async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }),
      put
    }))
  });
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(loadPublicArtwork([`https://one.example/ipfs/bafy${'l'.repeat(50)}/cover/640.webp`])).resolves.toMatch(/^blob:/);
  expect(fetch).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});

it('retains the memory cover when background persistence rejects for quota', async () => {
  const put = vi.fn(async () => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  vi.stubGlobal('caches', { open: vi.fn(async () => ({ match: async () => undefined, put })) });
  const fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }));
  vi.stubGlobal('fetch', fetch);
  const urls = [`https://one.example/ipfs/bafy${'m'.repeat(50)}/cover/640.webp`];
  const first = await loadPublicArtwork(urls);
  expect(first).toMatch(/^blob:/);
  expect(await loadPublicArtwork(urls)).toBe(first);
  expect(fetch).toHaveBeenCalledOnce();
  expect(put).toHaveBeenCalledOnce();
});

it('loads public artwork when the Host refuses access to Cache Storage itself', async () => {
  vi.stubGlobal('caches', undefined);
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    get() {
      throw new DOMException('Unavailable', 'SecurityError');
    }
  });
  const fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }));
  vi.stubGlobal('fetch', fetch);
  await expect(loadPublicArtwork([`https://one.example/ipfs/bafy${'n'.repeat(50)}/cover/640.webp`])).resolves.toMatch(/^blob:/);
  expect(fetch).toHaveBeenCalledOnce();
});
