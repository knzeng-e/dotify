import type { AudioOutputObservation } from './audioOutputLifecycle';

// Record delivery of a system command. Neither its parameters nor the selected
// track are needed to distinguish a missed callback from a playback failure.
const actions = new Set<MediaSessionAction>(['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']);
export type MediaSessionObservation = { action: MediaSessionAction; timestamp: number };
const maxCommands = 32;
let commands: MediaSessionObservation[] = [];

export function observeMediaSessionAction(action: MediaSessionAction): void {
  if (actions.has(action)) commands = [...commands.slice(1 - maxCommands), { action, timestamp: Date.now() }];
}
export const clearMediaSessionObservations = () => {
  commands = [];
};

export function mediaSessionObservations(source = commands): MediaSessionObservation[] {
  return source.slice(-maxCommands).flatMap(({ action, timestamp }) => (actions.has(action) && sensible(timestamp) ? [{ action, timestamp }] : []));
}

const outputEvents = new Set([
  'attached',
  'context-state',
  'visibility',
  'pageshow',
  'loadedmetadata',
  'canplay',
  'playing',
  'pause',
  'waiting',
  'ended',
  'output-interrupted',
  'resume-requested',
  'resume-ready',
  'resume-failed',
  'retired'
]);
const contexts = new Set(['running', 'suspended', 'interrupted', 'closed']);
const types = new Set(['auto', 'playback', 'ambient', 'play-and-record', 'transient', 'transient-solo']);
const states = new Set(['inactive', 'active', 'interrupted']);
const sensible = (n: number) => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;

// Audio Session is optional. A Host can provide non-standard strings, and
// support snapshots can be modified. Only copy recognized values.
export function serializeAudioOutput(source: AudioOutputObservation[]): AudioOutputObservation[] {
  return source
    .slice(-96)
    .flatMap(({ generation, event, timestamp, contextState, contextSeconds, mediaSeconds, paused, readyState, visibility, sessionType, sessionState }) => {
      if (
        !Number.isSafeInteger(generation) ||
        generation < 1 ||
        !outputEvents.has(event) ||
        !sensible(timestamp) ||
        !sensible(contextSeconds) ||
        !sensible(mediaSeconds) ||
        typeof paused !== 'boolean' ||
        !Number.isInteger(readyState) ||
        readyState < 0 ||
        readyState > 4
      )
        return [];
      return [
        {
          generation,
          event,
          timestamp,
          contextSeconds,
          mediaSeconds,
          paused,
          readyState,
          contextState: contexts.has(contextState) ? contextState : 'unknown',
          visibility: visibility === 'visible' || visibility === 'hidden' ? visibility : 'unknown',
          sessionType: sessionType && types.has(sessionType) ? sessionType : undefined,
          sessionState: sessionState && states.has(sessionState) ? sessionState : undefined
        }
      ];
    });
}
