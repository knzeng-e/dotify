import { Fetch as EngineFetch, WebSocket as EngineWebSocket } from 'engine.io-client';
import { io, type Socket } from 'socket.io-client';
import type { PlayerState } from '../../shared/types';
import { RoomRequestNotSent, type RoomOutgoingEvents, type RoomRealtimePort, type RoomRequests } from './roomRealtimePort';

export type SignalRuntime = {
  protocol: string;
  embedded: boolean;
  hostWebView: boolean;
  hostApiPort: boolean;
};

function detectSignalRuntime(): SignalRuntime {
  if (typeof window === 'undefined') {
    return { protocol: '', embedded: false, hostWebView: false, hostApiPort: false };
  }
  const hostWindow = window as Window & {
    __HOST_WEBVIEW_MARK__?: boolean;
    __HOST_API_PORT__?: MessagePort;
  };

  return {
    protocol: window.location.protocol,
    embedded: window.self !== window.top,
    hostWebView: hostWindow.__HOST_WEBVIEW_MARK__ === true,
    hostApiPort: hostWindow.__HOST_API_PORT__ != null
  };
}

export function shouldUseStableSignalTransport(runtime: SignalRuntime): boolean {
  return runtime.protocol === 'polkadot:' || runtime.embedded || runtime.hostWebView || runtime.hostApiPort;
}

/**
 * In the failing Product Mobile runtime, the fetch-based /health probe reached
 * signaling while Socket.IO's XMLHttpRequest polling did not. Engine.IO fetch
 * polling keeps both paths on the primitive observed to work. Product host
 * containers stay on that transport for the whole room because a WebSocket
 * upgrade can be accepted and then torn down by the native webview. Regular
 * browsers may still upgrade to WebSocket.
 */
export function createSignalClient(signalUrl: string, runtime: SignalRuntime = detectSignalRuntime()): Socket {
  if (shouldUseStableSignalTransport(runtime)) {
    return io(signalUrl, {
      autoConnect: false,
      transports: [EngineFetch],
      upgrade: false
    });
  }

  return io(signalUrl, {
    autoConnect: false,
    transports: [EngineFetch, EngineWebSocket],
    tryAllTransports: true
  });
}

// Socket.IO flushes queued packets before the connect handler can declare the
// current solo track or resume the room. Peer negotiation starts fresh after
// admission, so the old connection's SDP, ICE and readiness must stay behind.
const connectionScopedEvents = new Set<keyof RoomOutgoingEvents>([
  'presence:solo',
  'room:leave',
  'room:track',
  'room:lineup',
  'room:playback-mode',
  'player:state',
  'host:heartbeat',
  'listener:ready',
  'room:stream-ready',
  'webrtc:offer',
  'webrtc:answer',
  'webrtc:ice-candidate',
  'peer:connected',
  'webrtc:diagnostic'
]);

function emitRoomEvent<K extends keyof RoomOutgoingEvents>(socket: Socket, event: K, args: RoomOutgoingEvents[K], volatile = false) {
  const scoped = connectionScopedEvents.has(event);
  if (scoped && (!socket.connected || socket.io.engine?._hasPingExpired() !== false)) return;

  // Set the one-shot volatile flag only when actually emitting. A busy polling
  // write can still accept forced transitions on the current connection.
  const index = scoped ? socket.sendBuffer.length : null;
  (volatile ? socket.volatile : socket).emit(event, ...args);
  if (index === null) return;

  // The heartbeat can expire inside emit. Remove only this call's new packet.
  const packet = socket.sendBuffer[index];
  if (packet?.data?.[0] === event && packet.data[1] === args[0]) socket.sendBuffer.splice(index, 1);
}

/** Socket.IO is the sole authoritative adapter; Celerity observation cannot call this port. */
export function adaptSocketRealtime(socket: Socket): RoomRealtimePort {
  return {
    get id() {
      return socket.id;
    },
    get connected() {
      return socket.connected;
    },
    get transportName() {
      return socket.io.engine?.transport.name;
    },
    connect: () => {
      socket.connect();
    },
    disconnect: () => {
      socket.disconnect();
    },
    on: (event, handler) => {
      socket.on(event as string, handler as (...args: unknown[]) => void);
    },
    once: (event, handler) => {
      socket.once(event as string, handler as (...args: unknown[]) => void);
    },
    off: (event, handler) => {
      socket.off(event as string, handler as (...args: unknown[]) => void);
    },
    emit: (event, ...args) => emitRoomEvent(socket, event, args),
    emitVolatile: (event, ...args) => emitRoomEvent(socket, event, args, true),
    request: (event, input, options, reply) => {
      if (options.connectedOnly && (!socket.connected || socket.io.engine?._hasPingExpired() !== false)) {
        reply(new RoomRequestNotSent(), undefined);
        return;
      }
      let removed = false;
      const bufferIndex = socket.sendBuffer.length;
      const sender = socket.timeout(options.timeoutMs);
      (options.volatile ? sender.volatile : sender).emit(
        event,
        input,
        (error: Error | null, response: RoomRequests[typeof event]['output'] | null | undefined) => {
          if (removed) return;
          // Apply ack snapshots in packet order, before a subsequent live event.
          if (error || response == null) reply(error ?? new Error('Room acknowledgement missing'), undefined);
          else reply(null, response);
        }
      );
      // Socket.IO rechecks expiry inside emit. If that check crossed the
      // heartbeat deadline, remove just this packet before its deferred close.
      // Report refusal now. The deferred disconnect will also reject the
      // ack. Connected polling has a separate write buffer that must drain.
      const queued = socket.sendBuffer[bufferIndex];
      if (options.connectedOnly && queued?.data?.[0] === event && queued.data[1] === input) {
        socket.sendBuffer.splice(bufferIndex, 1);
        removed = true;
        reply(new RoomRequestNotSent(), undefined);
      }
    }
  };
}

export function createRoomRealtime(signalUrl: string): RoomRealtimePort {
  return adaptSocketRealtime(createSignalClient(signalUrl));
}

export function describeSignalConnectError(error: unknown): string {
  // WebViews may include a URL, response body or address in error text.
  if (error instanceof Error) {
    const status = (error as Error & { context?: { status?: unknown } }).context?.status;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599) return `HTTP ${status}`;
  }
  return 'Transport unavailable';
}

/** Periodic samples may be dropped; explicit host transitions must survive backpressure. */
export function publishPlayerState(socket: Pick<RoomRealtimePort, 'connected' | 'emit' | 'emitVolatile'> | null, state: PlayerState, force: boolean): void {
  if (!socket?.connected) return;
  // Keep disconnected commands out of Socket.IO's reconnect buffer, but let
  // connected forced transitions wait for an occupied transport to drain.
  if (force) socket.emit('player:state', state);
  else socket.emitVolatile('player:state', state);
}
