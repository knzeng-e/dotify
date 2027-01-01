import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function enabled(href: string, flag: string | undefined, dev = true) {
  vi.stubEnv('DEV', dev);
  vi.stubEnv('VITE_DOTIFY_ARTIST_FUNDING_REHEARSAL', flag);
  vi.stubGlobal('window', { location: { href } });
  return Boolean((await import('./gate')).StudioFunding);
}

it.each(['127.0.0.1', 'localhost', '[::1]'])('allows the explicit Vite dev fixture on %s', async host => {
  expect(await enabled('http://' + host + ':5354/artist', 'true')).toBe(true);
});

it.each([
  ['http://127.0.0.1', undefined, true],
  ['http://127.0.0.1', 'false', true],
  ['http://localhost', '1', true],
  ['http://localhost', 'true', false],
  ['http://0.0.0.0', 'true', true],
  ['https://localhost.example/', 'true', true],
  ['https://127.0.0.1@host.example/', 'true', true]
] as const)('keeps ordinary Studio on %s with flag %s and dev %s', async (href, flag, dev) => {
  expect(await enabled(href, flag, dev)).toBe(false);
});
