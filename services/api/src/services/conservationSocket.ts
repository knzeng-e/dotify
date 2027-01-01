// One explicitly selected observation. No subscriptions, reconnects or signer.
import type { EventEmitter } from 'node:events';
import { WebSocket, type ClientOptions, type RawData } from 'ws';
import { z } from 'zod';
import type { BulletinRpc } from './bulletinTransport.js';

const methods = new Set(['chain_getBlockHash', 'chain_getFinalizedHead', 'chain_getHeader', 'state_call', 'state_getStorage']);
const handshakeTimeout = 10_000;
const maxPayload = 5 * 1024 * 1024;
const envelope = { jsonrpc: z.literal('2.0'), id: z.number().int().positive() };
const reply = z.union([
  z.strictObject({ ...envelope, result: z.unknown() }),
  z.strictObject({ ...envelope, error: z.strictObject({ code: z.number().int(), message: z.string(), data: z.unknown().optional() }) })
]);

type Socket = Pick<EventEmitter, 'on' | 'once' | 'off'> & {
  send(data: string, callback: (error?: Error) => void): void;
  terminate(): void;
};
type Session = { request: BulletinRpc; signal: AbortSignal; close: () => void };
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; detach: () => void };
const unavailable = () => new Error('Conservation RPC session unavailable');

export async function openConservationSocket(
  endpoint: string,
  signal: AbortSignal,
  connect: (address: string, options: ClientOptions) => Socket = (address, options) => new WebSocket(address, options)
): Promise<Session> {
  if (signal.aborted) throw unavailable();
  let socket: Socket;
  try {
    // URL normalizes even empty user info, queries and fragments. Refuse them before parsing.
    if (!/^wss:\/\/[^/@?#\\\s]+(?:\/[^?#\\\s]*)?$/i.test(endpoint)) throw unavailable();
    socket = connect(new URL(endpoint).href, { handshakeTimeout, maxPayload, perMessageDeflate: false, followRedirects: false, rejectUnauthorized: true });
  } catch {
    throw unavailable();
  }

  return new Promise<Session>((resolveOpen, rejectOpen) => {
    const lifetime = new AbortController();
    const pending = new Map<number, Pending>();
    let nextId = 0;
    let opened = false;
    const timer = setTimeout(close, handshakeTimeout);

    function stop(terminate: boolean) {
      if (lifetime.signal.aborted) return;
      const error = unavailable();
      lifetime.abort(error);
      clearTimeout(timer);
      signal.removeEventListener('abort', close);
      socket.off('open', open);
      socket.off('message', receive);
      if (!opened) rejectOpen(error);
      for (const item of pending.values()) {
        item.detach();
        item.reject(error);
      }
      pending.clear();
      if (terminate) {
        // ws emits an asynchronous error before close when terminated during the handshake.
        try {
          socket.terminate();
        } catch {
          socket.off('error', close);
          socket.off('close', disconnected);
        }
      }
    }

    function close() {
      stop(true);
    }

    function disconnected() {
      socket.off('error', close);
      stop(false);
    }

    function receive(data: RawData, binary: boolean) {
      try {
        if (binary || !Buffer.isBuffer(data) || data.length > maxPayload) return close();
        const response = reply.parse(JSON.parse(data.toString('utf8')));
        const item = pending.get(response.id);
        if (!item) return close();
        pending.delete(response.id);
        item.detach();
        if ('error' in response) item.reject(new Error('Conservation RPC read failed'));
        else item.resolve(response.result);
      } catch {
        close();
      }
    }

    const request: BulletinRpc = (method, params, deadline) =>
      new Promise((resolve, reject) => {
        if (lifetime.signal.aborted || deadline.aborted || !methods.has(method) || pending.size >= 4) return reject(unavailable());
        const id = ++nextId;
        // An abandoned request cannot be removed from the wire. Retire this
        // session so a timeout cannot free a fifth slot or accept a late reply.
        const cancel = () => close();
        deadline.addEventListener('abort', cancel, { once: true });
        pending.set(id, { resolve, reject, detach: () => deadline.removeEventListener('abort', cancel) });
        try {
          socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }), error => {
            if (error) close();
          });
        } catch {
          close();
        }
      });

    function open() {
      clearTimeout(timer);
      opened = true;
      resolveOpen({ request, signal: lifetime.signal, close });
    }

    socket.on('error', close);
    socket.once('close', disconnected);
    socket.on('message', receive);
    socket.once('open', open);
    signal.addEventListener('abort', close, { once: true });
    if (signal.aborted) close();
  });
}
