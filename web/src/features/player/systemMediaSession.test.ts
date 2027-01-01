import { expect, it, vi } from 'vitest';
import { bindMediaSession } from './systemMediaSession';

function setup() {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const session = {
    setActionHandler: (key: MediaSessionAction, handler: MediaSessionActionHandler | null) => handlers.set(key, handler)
  } as unknown as MediaSession;
  return { handlers, session };
}

it('binds track navigation and absolute seeking without ten-second actions, and cleans every handler', () => {
  const { handlers, session } = setup();
  const play = vi.fn(),
    pause = vi.fn(),
    next = vi.fn(),
    seek = vi.fn();
  const clear = bindMediaSession(session, { play, pause, next, previous: next, seek });
  handlers.get('play')!({ action: 'play' });
  handlers.get('pause')!({ action: 'pause' });
  handlers.get('nexttrack')!({ action: 'nexttrack' });
  handlers.get('seekto')!({ action: 'seekto', seekTime: 12 });
  expect(handlers.get('previoustrack')).toBeTypeOf('function');
  expect(handlers.get('seekbackward')).toBeNull();
  expect(handlers.get('seekforward')).toBeNull();
  expect(play).toHaveBeenCalledOnce();
  expect(pause).toHaveBeenCalledOnce();
  expect(next).toHaveBeenCalledOnce();
  expect(seek.mock.calls).toEqual([[12]]);
  clear();
  expect([...handlers.values()].every(value => value === null)).toBe(true);
});

it('retired commands stay inert after the same controls are re-enabled', () => {
  const { handlers, session } = setup();
  const controls = { play: vi.fn(), pause: vi.fn(), next: vi.fn(), previous: vi.fn(), seek: vi.fn() };
  const observe = vi.fn();
  const clear = bindMediaSession(session, controls, observe);
  const retired = new Map(handlers);
  clear();
  const close = bindMediaSession(session, controls, observe);
  for (const [action, handler] of retired) handler?.({ action, seekTime: 9 });
  for (const handler of Object.values(controls)) expect(handler).not.toHaveBeenCalled();
  expect(observe).not.toHaveBeenCalled();
  clear();
  handlers.get('pause')!({ action: 'pause' });
  handlers.get('nexttrack')!({ action: 'nexttrack' });
  expect(controls.pause).toHaveBeenCalledOnce();
  expect(controls.next).toHaveBeenCalledOnce();
  expect(observe.mock.calls).toEqual([['pause'], ['nexttrack']]);
  close();
});

it('invalidates an old host immediately on replacement even if native cleanup fails', () => {
  const { handlers, session } = setup();
  const next = vi.fn(),
    observe = vi.fn();
  const clear = bindMediaSession(session, { play: vi.fn(), pause: vi.fn(), next }, observe);
  const oldPause = handlers.get('pause')!;
  const register = session.setActionHandler;
  session.setActionHandler = (action, handler) => {
    if (!handler) {
      handlers.get(action)?.({ action });
      throw new Error('cannot clear');
    }
    register(action, handler);
  };
  const pause = vi.fn();
  const close = bindMediaSession(session, { play: vi.fn(), pause }, observe);
  clear();
  oldPause({ action: 'pause' });
  handlers.get('nexttrack')!({ action: 'nexttrack' });
  expect(next).not.toHaveBeenCalled();
  expect(observe).not.toHaveBeenCalled();
  handlers.get('pause')!({ action: 'pause' });
  close();
  handlers.get('pause')!({ action: 'pause' });
  expect(pause).toHaveBeenCalledOnce();
  expect(observe.mock.calls).toEqual([['pause']]);
});

it('observes only the registered action for valid commands and preserves transport errors', () => {
  const { handlers, session } = setup();
  const seek = vi.fn();
  const observe = vi.fn(() => {
    throw new Error('observer unavailable');
  });
  const close = bindMediaSession(
    session,
    {
      play: () => {
        throw new Error('play failed');
      },
      pause: vi.fn(),
      seek
    },
    observe
  );
  handlers.get('seekto')!({ action: 'seekto', seekTime: NaN });
  handlers.get('seekto')!({ action: 'seekto' });
  handlers.get('seekto')!({ action: 'nexttrack', seekTime: 5 });
  expect(seek.mock.calls).toEqual([[5]]);
  expect(() => handlers.get('play')!({ action: 'play' })).toThrow('play failed');
  expect(observe.mock.calls).toEqual([['seekto'], ['play']]);
  close();
});

it('does not offer guest skip/seek and tolerates partially implemented Hosts', () => {
  const setActionHandler = vi.fn((action: string) => {
    if (action === 'seekto') throw new Error('unsupported');
  });
  const clear = bindMediaSession({ setActionHandler } as unknown as MediaSession, { play: vi.fn(), pause: vi.fn() });
  expect(setActionHandler).toHaveBeenCalledWith('nexttrack', null);
  expect(setActionHandler).toHaveBeenCalledWith('seekforward', null);
  expect(() => clear()).not.toThrow();
});
