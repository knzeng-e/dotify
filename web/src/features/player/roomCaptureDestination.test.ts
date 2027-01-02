import { afterEach, expect, it, vi } from 'vitest';
import { createRoomCaptureDestination } from './roomCaptureDestination';

afterEach(() => vi.unstubAllGlobals());

const apple = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.5 Safari/605.1.15';
const chromium = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36';

it.each([
  ['Linux x86_64', apple, 1],
  ['Linux aarch64', 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/605.1.15 Safari/605.1.15', 1],
  ['MacIntel', apple, 2],
  ['iPhone', apple, 2],
  ['Linux x86_64', chromium, 2],
  ['Linux armv8l', 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/133.0.0.0', 2],
  ['Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 2],
  ['', '', 2]
] as const)('maps only the outgoing Room leg to %s for %s (%i channels)', (platform, userAgent, expected) => {
  vi.stubGlobal('navigator', { platform, userAgent });
  const outgoing = { channelCount: 2 };
  const monitor = { channelCount: 2 };
  const context = { destination: monitor, createMediaStreamDestination: vi.fn(() => outgoing) };
  expect(createRoomCaptureDestination(context as unknown as AudioContext)).toBe(outgoing);
  expect(context.createMediaStreamDestination).toHaveBeenCalledOnce();
  expect(outgoing.channelCount).toBe(expected);
  expect(monitor.channelCount).toBe(2);
});
