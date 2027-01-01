import { renderToStaticMarkup } from 'react-dom/server';
import { useState, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { NearbyControls } from './NearbyControls';
import { NearbySession } from '../features/rooms/nearbySession';
import type { RoomRealtimePort } from '../features/rooms/roomRealtimePort';

// Render the opened sheet inline without a browser portal.
vi.mock('./Dialog', () => ({ Dialog: ({ children }: { children: ReactNode }) => children }));
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>();
  return { ...react, useState: vi.fn(react.useState) };
});

afterEach(() => vi.useRealTimers());

it('keeps the compact host control unconfirmed until the server removes its invitation', async () => {
  vi.useFakeTimers();
  let acknowledgeRemoval!: (ok: boolean) => void;
  const port = {
    connected: true,
    request: (event: string, _input: unknown, _options: unknown, done: (error: null, reply: unknown) => void) => {
      if (event === 'nearby:off') acknowledgeRemoval = ok => done(null, ok ? { ok: true } : { ok: false, code: 'HOST_REQUIRED' });
      else done(null, { ok: true, expiresInMs: 90_000 });
    }
  } as unknown as RoomRealtimePort;
  const session = new NearbySession(port, true, true, {
    visible: () => true,
    supported: () => true,
    locate: async () => {
      throw new Error('Worldwide must not read location');
    },
    permission: async () => null
  });
  await session.start({ kind: 'worldwide' }, 5);
  session.stop();
  const render = () => renderToStaticMarkup(<NearbyControls nearby={{ session, state: session.snapshot() }} />);
  const sheet = (mode = 'link') => {
    vi.mocked(useState).mockReturnValueOnce([true, vi.fn()]).mockReturnValueOnce([mode, vi.fn()]);
    return render();
  };
  const pending = render();
  expect(pending).toContain('Updating visibility…');
  expect(pending).toContain('90 seconds');
  expect(pending).not.toContain('>Link only<');
  expect(sheet()).not.toContain('Retry removal');
  acknowledgeRemoval(false);
  await Promise.resolve();
  expect(render()).toContain('Removal unconfirmed');
  expect(sheet()).toContain('>Retry removal</button>');
  expect(sheet()).toContain('90 seconds');
  expect(sheet('everyone')).not.toContain('Retry removal');
  session.retryRemoval();
  expect(sheet()).not.toContain('Retry removal');
  expect(render()).toContain('90 seconds');
  acknowledgeRemoval(true);
  await Promise.resolve();
  expect(sheet()).toContain('>Done</button>');
  const confirmed = render();
  expect(confirmed).toContain('>Link only<');
  expect(confirmed).toContain('no longer visible worldwide');
  expect(confirmed).not.toContain('90 seconds');
  expect(vi.getTimerCount()).toBe(0);
});

it('shows the chosen Nearby mode as unavailable after a denied fix instead of silently switching to Link only', async () => {
  const session = new NearbySession(
    {
      connected: true,
      request: (_e: unknown, _i: unknown, _o: unknown, done: (error: null, reply: unknown) => void) => done(null, { ok: true })
    } as unknown as RoomRealtimePort,
    true,
    true,
    {
      visible: () => true,
      supported: () => true,
      locate: async () => {
        throw new Error('DENIED');
      },
      permission: async () => null
    }
  );
  await session.start({ kind: 'device' }, 17);
  await Promise.resolve();
  const html = renderToStaticMarkup(<NearbyControls nearby={{ session, state: session.snapshot() }} />);
  expect(html).toContain('Nearby · 17 km · unavailable');
  expect(html).toContain('Retry visibility');
  expect(html).not.toContain('>Link only<');
  session.stop();
});

it.each(['nearby', 'everyone'])('names the public %s visibility change when retrying a saved replacement', async mode => {
  vi.useFakeTimers();
  const port = {
    connected: true,
    request: (event: string, _input: unknown, _options: unknown, done: (error: null, reply: unknown) => void) =>
      done(null, event === 'nearby:off' ? { ok: false, code: 'HOST_REQUIRED' } : { ok: true, expiresInMs: 90_000 })
  } as unknown as RoomRealtimePort;
  const session = new NearbySession(port, true, true, {
    visible: () => true,
    supported: () => true,
    locate: async () => {
      throw new Error('Pending removal must not trigger location');
    },
    permission: async () => null
  });
  await session.start({ kind: 'worldwide' }, 5);
  session.connectionLost();
  await session.start({ kind: mode === 'nearby' ? 'device' : 'worldwide' }, 6);
  await session.hostResumed(undefined, undefined, performance.now());
  const sheet = (mode: string) => {
    vi.mocked(useState).mockReturnValueOnce([true, vi.fn()]).mockReturnValueOnce([mode, vi.fn()]).mockReturnValueOnce([6, vi.fn()]);
    return renderToStaticMarkup(<NearbyControls nearby={{ session, state: session.snapshot() }} />);
  };
  const replacement = sheet(mode);
  expect(replacement).toContain('Removal unconfirmed');
  expect(replacement).toContain('>Retry visibility change</button>');
  expect(replacement).not.toContain('>Retry removal</button>');
  expect(replacement).toContain('Once the previous invitation is removed, Dotify will apply your visibility choice.');
  expect(replacement).toContain('90 seconds');
  if (mode === 'nearby') expect(replacement).toContain('About 6 km');
  else expect(replacement).toContain('Anyone can see your room and join.');
  expect(sheet('link')).toContain('>Done</button>');
  expect(sheet('link')).not.toContain('Once the previous invitation is removed');
  session.retire();
});
