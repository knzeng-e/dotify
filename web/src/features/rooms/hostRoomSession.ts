import type { ResumeRoomResponse } from '../../shared/types';
import { NearbySession } from './nearbySession';
import { roomExperienceFlags } from './roomExperienceFlags';
import type { RoomRealtimePort } from './roomRealtimePort';

/** One successful creation owns its credential and discovery choice until the host leaves. */
export class HostRoomSession {
  readonly nearby: NearbySession | null;
  private attempt = 0;
  private closed = false;

  constructor(
    readonly port: RoomRealtimePort,
    readonly roomId: string,
    private token: string,
    environment?: ConstructorParameters<typeof NearbySession>[3]
  ) {
    this.nearby = roomExperienceFlags.nearby ? new NearbySession(port, true, true, environment) : null;
  }

  disconnected() {
    this.attempt++;
    this.nearby?.connectionLost();
  }

  close() {
    this.closed = true;
    this.token = '';
    this.nearby?.retire();
  }

  resume(timeoutMs: number, done: (response?: ResumeRoomResponse) => void) {
    const { port, roomId, token, nearby } = this;
    const connection = port.id;
    if (this.closed || !port.connected || !connection || !token) return;
    const send = (canRetry: boolean) => {
      const attempt = ++this.attempt;
      const resumeDiscovery = nearby?.resumeDiscovery();
      const requestedAt = performance.now();
      port.request(
        'room:resume',
        { roomId, hostResumeToken: token, ...(resumeDiscovery ? { resumeDiscovery } : {}) },
        { timeoutMs, connectedOnly: true },
        (error, response) => {
          if (this.closed || attempt !== this.attempt || !port.connected || port.id !== connection) return;
          this.attempt++;
          // A Socket.IO timeout may mean only the reply was lost. Resample
          // consent on the same connection once, never replay the old packet.
          if (canRetry && error?.message === 'operation has timed out' && response === undefined) return send(false);
          if (error || !response) return done();
          if (response.ok === false) return done(typeof response.error === 'string' ? response : undefined);
          if (
            response.ok !== true ||
            response.roomId !== roomId ||
            typeof response.hostName !== 'string' ||
            !Number.isSafeInteger(response.listenerCount) ||
            response.listenerCount < 0 ||
            !Array.isArray(response.listeners) ||
            response.listeners.length !== response.listenerCount ||
            response.listeners.some(listener => typeof listener?.id !== 'string' || typeof listener?.displayName !== 'string') ||
            (response.resumedDiscovery !== undefined && response.resumedDiscovery !== resumeDiscovery)
          )
            return done();
          void nearby?.hostResumed(resumeDiscovery, response.resumedDiscovery, requestedAt);
          done(response);
        }
      );
    };
    send(true);
  }
}
