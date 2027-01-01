export type SystemMediaControls = {
  play: () => void;
  pause: () => void;
  next?: () => void;
  previous?: () => void;
  seek?: (seconds: number) => void;
};

// A Host can retain callbacks even after accepting a replacement or rejecting
// removal. Re-enabling the same controls must never revive an older binding.
const bindings = new WeakMap<MediaSession, object>();

/** Unsupported actions are individually optional; no global feature flag. */
export function bindMediaSession(session: MediaSession, controls: SystemMediaControls, observe?: (action: MediaSessionAction) => void): () => void {
  const owner = {};
  bindings.set(session, owner);
  const current = () => bindings.get(session) === owner;
  const { seek } = controls;
  const handlers: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
    play: controls.play,
    pause: controls.pause,
    nexttrack: controls.next,
    previoustrack: controls.previous,
    seekto: seek && (event => seek(event.seekTime!))
  };
  const guard =
    (action: MediaSessionAction, handler: MediaSessionActionHandler): MediaSessionActionHandler =>
    event => {
      if (!current() || (action === 'seekto' && !Number.isFinite(event?.seekTime))) return;
      try {
        observe?.(action);
      } catch {
        /* Optional diagnostics must never block transport. */
      }
      handler(event);
    };
  const actions: MediaSessionAction[] = ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto', 'seekbackward', 'seekforward'];
  // Music navigation uses track boundaries. Clear relative-seek handlers left
  // by an earlier source; foreground/absolute timeline seeking stays available.
  for (const action of actions) {
    if (!current()) break;
    const handler = handlers[action];
    try {
      session.setActionHandler(action, handler ? guard(action, handler) : null);
    } catch {
      /* Host does not expose this action. */
    }
  }
  return () => {
    if (!current()) return;
    bindings.delete(session);
    for (const action of actions) {
      if (bindings.has(session)) break;
      try {
        session.setActionHandler(action, null);
      } catch {
        /* Optional capability. */
      }
    }
  };
}
