import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { RoomRealtimePort } from './roomRealtimePort';
import { NearbySession, type NearbyState } from './nearbySession';
import { roomExperienceFlags } from './roomExperienceFlags';

const off: NearbyState = { phase: 'off', message: '', results: [] };
const noopSubscribe = () => () => {};
const offSnapshot = () => off;

export function useNearby(port: RoomRealtimePort | null, owner: NearbySession | null | 'radar' | 'worldwide') {
  const host = typeof owner !== 'string';
  const session = useMemo(() => (host ? owner : port && roomExperienceFlags.nearby ? new NearbySession(port, false, true) : null), [port, host, owner]);
  const state = useSyncExternalStore(session?.subscribe ?? noopSubscribe, session?.snapshot ?? offSnapshot);
  useEffect(() => {
    if (!session || !port) return;
    const disconnect = () => {
      if (session.snapshot().phase !== 'denied') session.stop('Nearby stopped. Start again when you are ready.', 'disconnected');
    };
    const close = () => session.stop();
    const resume = () => {
      if (host) void session.resume();
    };
    const visibility = () => {
      if (document.visibilityState === 'visible') resume();
      else if (host) session.background();
      else if (session.snapshot().phase !== 'denied') session.stop('Nearby paused while you were away. Start again to continue.');
    };
    const pagehide = () => (host ? session.background() : session.stop());
    // The host's Room owns disconnect, closure and authenticated resumption.
    if (!host) {
      port.on('disconnect', disconnect);
      port.on('room:closed', close);
    }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('pageshow', resume);
    return () => {
      session.stop();
      if (!host) {
        port.off('disconnect', disconnect);
        port.off('room:closed', close);
      }
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pagehide);
      window.removeEventListener('pageshow', resume);
    };
  }, [session, port, host]);
  return { session, state };
}
