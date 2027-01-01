import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

type Fixture = { root: string; parts: number; bytes: number; variants: Record<string, string> };
let fixture: Fixture;
test.beforeAll(() => {
  fixture = JSON.parse(
    execFileSync(process.execPath, ['--import', 'tsx', 'scripts/research/artworkFixture.mjs'], { cwd: resolve('../services/api'), encoding: 'utf8' })
  );
});
const legacy = 'Qm' + 'C'.repeat(44);
const html = '/e2e/fixtures/artwork-delivery.html';
async function open(page: Page, mode: 'normal' | 'native' | 'unavailable' | 'broken' | 'delayed' | 'late' | 'legacy' = 'normal') {
  const calls: { origin: string; file: string; type: string; status: number; bytes: number }[] = [];
  let release!: () => void;
  const wait = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:5328') return route.continue();
    const alternate =
      mode === 'legacy' && ['https://first.invalid', 'https://second.invalid'].includes(url.origin) && url.pathname.startsWith('/ipfs/' + legacy + '/cover/');
    if (!alternate && (url.origin !== 'http://127.0.0.1:5329' || !url.pathname.startsWith('/api/assets/ipfs/' + fixture.root + '/cover/')))
      return route.abort();
    const file = url.pathname.split('/').pop()!;
    const type = route.request().resourceType();
    const body = Buffer.from(fixture.variants[file] ?? '', 'base64');
    const status = mode === 'unavailable' || (mode === 'late' && type === 'image') ? 503 : body.length ? 200 : 404;
    calls.push({ origin: url.origin, file, type, status, bytes: status === 200 ? body.length : 0 });
    if ((mode === 'delayed' && file === '160.webp') || (mode === 'late' && type === 'fetch') || (alternate && url.hostname === 'first.invalid')) await wait;
    await route
      .fulfill({
        status,
        body: mode === 'broken' && type === 'fetch' ? Buffer.from('bad') : status === 200 ? body : Buffer.alloc(0),
        headers: {
          'content-type': 'image/webp',
          'cache-control': 'public, max-age=31536000, immutable',
          'access-control-allow-origin': mode === 'native' ? 'https://another.invalid' : '*'
        }
      })
      .catch(() => {});
  });
  await page.goto(html);
  await expect(page.locator('[data-ready]')).toBeVisible();
  return { calls, release };
}
const show = async (page: Page, width: number, copies = 1, lazy = false, ref = 'ipfs://' + fixture.root + '/cover/640.webp') =>
  page.evaluate(([url, size, count, offscreen]) => Reflect.get(window, 'showCover')(url, size, count, offscreen), [ref, width, copies, lazy] as const);
const first = (page: Page) => page.getByRole('img', { name: 'Artist cover' }).first();
async function paint(page: Page) {
  const area = page.locator('[data-ready]');
  await expect(area).toHaveAttribute('data-painted', /^\d+$/);
  return Number(await area.getAttribute('data-painted'));
}

for (const [width, variant] of [
  [44, 160],
  [148, 320],
  [310, 640]
]) {
  test('cold and warm ' + width + 'px at 2x', async ({ page }) => {
    const { calls } = await open(page);
    await show(page, width, 2);
    const elapsedMs = await paint(page);
    await expect.poll(() => first(page).evaluate(img => (img as HTMLImageElement).currentSrc.startsWith('blob:'))).toBe(true);
    const expected = variant + '.webp';
    const record = { width, elapsedMs, transfers: calls.length, bytes: calls.reduce((n, r) => n + r.bytes, 0), selected: expected };
    console.log('COVER', JSON.stringify(record));
    await test.info().attach('cover', { body: JSON.stringify(record), contentType: 'application/json' });
    expect(calls.map(r => r.file)).toEqual([expected]);
    await expect(page.locator('img')).toHaveCount(2);
    await expect(page.locator('[data-ready]')).toHaveAttribute('data-loads', '2');
    await expect(page.locator('[data-ready]')).toHaveAttribute('data-errors', '0');
    await expect.poll(() => page.evaluate(async () => (await (await caches.open('dotify-public-artwork-v1')).keys()).length)).toBe(1);
    // A second document has an independent memory cache. In private WebKit a
    // reload of the only document may discard all Cache Storage for the origin.
    const warm = await page.context().newPage();
    if (width === 310) await warm.setViewportSize({ width: 1280, height: 800 });
    await warm.goto(html);
    await expect(warm.locator('[data-ready]')).toBeVisible();
    await show(warm, width);
    await paint(warm);
    expect(calls).toHaveLength(1);
    await expect(first(warm)).toHaveAttribute('src', /^blob:/);
    if (width === 310) {
      await warm.getByRole('button', { name: 'Compose artwork' }).click();
      await expect(warm.locator('[data-native]')).toHaveAttribute('data-native', 'png');
      expect(calls).toHaveLength(1);
    }
    await warm.close();
  });
}
test('CORS refusal still permits public native image delivery', async ({ page }) => {
  const { calls } = await open(page, 'native');
  await show(page, 148);
  await paint(page);
  await expect(first(page)).toHaveAttribute('src', /^http:/);
  expect(calls.map(c => [c.file, c.type])).toEqual([
    ['320.webp', 'fetch'],
    ['320.webp', 'image']
  ]);
});
test('undecodable cached response never strands the visible cover', async ({ page }) => {
  const { calls } = await open(page, 'broken');
  await show(page, 148);
  await paint(page);
  await expect(first(page)).toHaveAttribute('src', /^http:/);
  expect(calls.map(c => [c.file, c.type])).toEqual([
    ['320.webp', 'fetch'],
    ['320.webp', 'image']
  ]);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('dotify-public-artwork-v1')).keys()).length)).toBe(0);
});
test('a reload after storage eviction fetches the same bounded size exactly once', async ({ page }) => {
  const { calls } = await open(page);
  await show(page, 44);
  await paint(page);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('dotify-public-artwork-v1')).keys()).length)).toBe(1);
  expect(await page.evaluate(() => caches.delete('dotify-public-artwork-v1'))).toBe(true);
  await page.reload();
  await expect(page.locator('[data-ready]')).toBeVisible();
  await show(page, 44, 2);
  await paint(page);
  await expect(first(page)).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('[data-ready]')).toHaveAttribute('data-loads', '2');
  expect(calls.map(c => c.file)).toEqual(['160.webp', '160.webp']);
});
test('a late response cannot replace a different selection or change artist attribution', async ({ page }) => {
  const { calls, release } = await open(page, 'delayed');
  const next =
    'data:image/svg+xml,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="70" height="70"><rect width="70" height="70" fill="tomato"/></svg>');
  const second = page.getByRole('img', { name: 'Naya cover' });
  const exact = async () => {
    await expect(second).toHaveAttribute('src', next);
    await expect(second).toHaveJSProperty('naturalWidth', 70);
    await expect(first(page)).toHaveCount(0);
  };
  try {
    await show(page, 44);
    await expect.poll(() => calls.length).toBeGreaterThan(0);
    await page.evaluate(url => Reflect.get(window, 'showCover')(url, 44, 1, false, 'Naya'), next);
    await exact();
  } finally {
    release();
  }
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('dotify-public-artwork-v1')).keys()).length)).toBe(1);
  await exact();
});
test('a slower ordinary IPFS gateway yields to the same file at the next gateway', async ({ page }) => {
  const { calls, release } = await open(page, 'legacy');
  try {
    await show(page, 148, 1, false, 'https://first.invalid/ipfs/' + legacy + '/cover/640.webp');
    await paint(page);
    await expect(first(page)).toHaveAttribute('src', /^blob:/);
    expect(calls.map(c => [c.origin, c.file, c.type])).toEqual([
      ['https://first.invalid', '320.webp', 'fetch'],
      ['https://second.invalid', '320.webp', 'fetch']
    ]);
  } finally {
    release();
  }
  await expect(first(page)).toHaveAttribute('src', /^blob:/);
});
test('denied browser storage still shares a cold image in memory', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'caches', {
      get: () => {
        throw new DOMException('Denied', 'SecurityError');
      }
    })
  );
  const { calls } = await open(page);
  await show(page, 148, 2);
  await paint(page);
  await expect(page.locator('[data-ready]')).toHaveAttribute('data-loads', '2');
  expect(calls.map(c => c.file)).toEqual(['320.webp']);
});
test('a stalled cache read leaves the local cover visible while native loading takes over', async ({ page }) => {
  const { calls, release } = await open(page, 'delayed');
  try {
    await show(page, 44);
    await expect(first(page)).toBeVisible();
    await expect.poll(() => calls.some(c => c.type === 'image')).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(2);
  } finally {
    release();
  }
  await paint(page);
});
test('a long public read can recover when the native image fails first', async ({ page }) => {
  const { calls, release } = await open(page, 'late');
  try {
    await show(page, 44);
    await expect(page.locator('[data-ready]')).toHaveAttribute('data-errors', '1');
    await expect(first(page)).toHaveAttribute('src', /^data:image\/svg/);
  } finally {
    release();
  }
  await paint(page);
  await expect(first(page)).toHaveAttribute('src', /^blob:/);
  // A slow cache lookup may start the native recovery before the fetch.
  expect(calls.map(c => [c.file, c.type, c.status]).sort()).toEqual([
    ['160.webp', 'fetch', 200],
    ['160.webp', 'image', 503]
  ]);
});
test('unavailable relay keeps the same local fallback without a request loop', async ({ page }) => {
  const { calls } = await open(page, 'unavailable');
  await show(page, 148);
  await expect(first(page)).toHaveAttribute('src', /^data:/);
  await expect.poll(() => calls.some(c => c.status === 503 && c.type === 'image')).toBe(true);
  await expect(page.locator('[data-ready]')).toHaveAttribute('data-errors', '1');
  await expect(first(page)).toHaveAttribute('src', /^data:image\/svg/);
  await expect(first(page)).toHaveJSProperty('complete', true);
  expect(calls.length).toBeLessThanOrEqual(2);
  const previous = calls.length;
  const interlude = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="91" height="91"/>');
  await show(page, 44, 1, false, interlude);
  await expect(first(page)).toHaveAttribute('src', interlude);
  await expect(first(page)).toHaveJSProperty('complete', true);
  expect(await first(page).evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await show(page, 44);
  await expect.poll(() => calls.length).toBeGreaterThan(previous);
  expect(calls[previous].type).toBe('fetch');
});
test('off-screen artwork waits until it enters view', async ({ page }) => {
  const { calls } = await open(page);
  await show(page, 148, 1, true);
  await expect(first(page)).toBeAttached();
  expect(calls).toEqual([]);
  await first(page).scrollIntoViewIfNeeded();
  await paint(page);
  expect(calls.map(r => r.file)).toEqual(['320.webp']);
});
