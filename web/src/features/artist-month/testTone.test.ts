import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { readTestTone } from './testTone';

const sample = new Uint8Array(readFileSync(new URL('../../../e2e/fixtures/continuity-tone.mp3', import.meta.url)));
const headers = { 'content-type': 'audio/mpeg' };
afterEach(() => {
  vi.unstubAllGlobals();
});

it('accepts only the complete fixed rehearsal recording and refuses redirects', async () => {
  const fetch = vi.fn(async () => new Response(sample, { headers }));
  vi.stubGlobal('fetch', fetch);
  const { signal } = new AbortController();
  const file = await readTestTone(signal);
  expect(file.size).toBe(sample.byteLength);
  expect(file.type).toBe('audio/mpeg');
  expect(fetch).toHaveBeenCalledWith('/e2e/fixtures/continuity-tone.mp3', { signal, redirect: 'error' });
});

it('rejects partial, oversized, substituted and mislabeled responses, including chunked overrun', async () => {
  const changed = sample.slice();
  changed[100] ^= 1;
  for (const response of [
    new Response(sample, { status: 206, headers }),
    new Response(sample, { headers: { ...headers, 'content-length': String(sample.length + 1) } }),
    new Response(sample, { headers: { 'content-type': 'text/html' } }),
    new Response(sample.slice(0, -1), { headers }),
    new Response(changed, { headers }),
    new Response(new Uint8Array(sample.length + 1), { headers })
  ]) {
    vi.stubGlobal('fetch', async () => response);
    await expect(readTestTone(new AbortController().signal)).rejects.toThrow('Download unavailable');
  }
});

it('stops stalled streams on cancellation', async () => {
  const request = new AbortController();
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ cancel });
  vi.stubGlobal('fetch', async () => new Response(body, { headers }));
  const response = readTestTone(request.signal);
  await Promise.resolve();
  expect(body.locked).toBe(true);
  request.abort();
  await expect(response).rejects.toThrow();
  expect(cancel).toHaveBeenCalledOnce();
});

it('rejects a late response from a fetch that ignored cancellation', async () => {
  const request = new AbortController();
  vi.stubGlobal('fetch', async () => new Response(sample, { headers }));
  const response = readTestTone(request.signal);
  request.abort();
  await expect(response).rejects.toThrow();
});
