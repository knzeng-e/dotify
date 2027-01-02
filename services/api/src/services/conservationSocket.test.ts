import assert from 'node:assert/strict';
import { EventEmitter, getEventListeners } from 'node:events';
import test from 'node:test';
import { openConservationSocket } from './conservationSocket.js';

const endpoint = 'wss://rpc.example.test:8443/public';
const detail = 'PRIVATE_PROVIDER_DETAIL';
const unavailable = { message: 'Conservation RPC session unavailable' };
const read = 'chain_getFinalizedHead';
const error = { code: -32001, message: detail, data: { endpoint } };

class FakeSocket extends EventEmitter {
  sent: unknown[] = [];
  terminations = 0;
  send(data: string, callback: (error?: Error) => void) {
    this.sent.push(JSON.parse(data));
    callback();
  }
  reply(id: number, result: unknown) {
    this.emit('message', Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, result })), false);
  }
  terminate() {
    this.terminations++;
    this.emit('close');
  }
}

function start() {
  const socket = new FakeSocket();
  const owner = new AbortController();
  const deadline = new AbortController();
  const opening = openConservationSocket(endpoint, owner.signal, () => socket);
  function cleaned() {
    assert.deepEqual(socket.eventNames(), []);
    for (const { signal } of [owner, deadline]) assert.equal(getEventListeners(signal, 'abort').length, 0);
  }
  return { socket, owner, deadline, opening, cleaned };
}

async function connected() {
  const run = start();
  run.socket.emit('open');
  return { ...run, ...(await run.opening) };
}

test('only an explicit credential-free WSS address can open one bounded socket', async t => {
  const socket = new FakeSocket();
  const owner = new AbortController();
  const connect = t.mock.fn(() => socket);
  const invalid = [
    '',
    'ws://rpc.test',
    'https://rpc.test',
    'wss:rpc.test',
    'wss:///rpc.test',
    'wss://bad:port',
    'wss://@rpc.test',
    'wss://user:password@rpc.test',
    endpoint + '?',
    endpoint + '?key=private',
    endpoint + '#',
    endpoint + '#fragment'
  ];
  for (const url of invalid) await assert.rejects(openConservationSocket(url, owner.signal, connect), unavailable);
  await assert.rejects(openConservationSocket(endpoint, AbortSignal.abort(detail), connect), unavailable);
  assert.equal(connect.mock.callCount(), 0);
  const opening = openConservationSocket(endpoint, owner.signal, connect);
  socket.emit('open');
  const session = await opening;
  assert.deepEqual(
    connect.mock.calls.map(call => call.arguments),
    [[endpoint, { handshakeTimeout: 10_000, maxPayload: 5 * 1024 * 1024, perMessageDeflate: false, followRedirects: false, rejectUnauthorized: true }]]
  );
  assert.deepEqual(socket.sent, []);
  session.close();
  session.close();
  assert.equal(socket.terminations, 1);
  assert.deepEqual(socket.eventNames(), []);
});

test('four concurrent reads match by ID, including null and out-of-order results, without subscriptions or writes', async () => {
  const { request, close, signal, socket, deadline, cleaned } = await connected();
  for (const method of ['author_submitExtrinsic', 'chain_subscribeFinalizedHeads', 'chain_getBlock', 'bitswap_v1_get'])
    await assert.rejects(request(method, [], deadline.signal), unavailable);
  await assert.rejects(request(read, [], AbortSignal.abort(detail)), unavailable);
  const methods = ['chain_getBlockHash', read, 'chain_getHeader', 'state_getStorage'];
  const reads = methods.map((method, index) => request(method, [index], deadline.signal));
  await assert.rejects(request(read, [], deadline.signal), unavailable);
  assert.deepEqual(
    socket.sent,
    methods.map((method, index) => ({ jsonrpc: '2.0', id: index + 1, method, params: [index] }))
  );
  socket.reply(4, null);
  socket.reply(3, { number: '0x1' });
  socket.reply(1, 'genesis');
  socket.reply(2, 'head');
  assert.deepEqual(await Promise.all(reads), ['genesis', 'head', { number: '0x1' }, null]);
  assert.equal(getEventListeners(deadline.signal, 'abort').length, 0);
  deadline.abort(detail);
  const metadata = request('state_call', ['Metadata_metadata_at_version', '0x0f000000', 'head'], signal);
  socket.reply(5, 'metadata');
  assert.equal(await metadata, 'metadata');
  assert.equal(signal.aborted, false);
  close();
  cleaned();
});

test('a provider refusal rejects only its own read and never forwards or logs the provider details', async t => {
  const stdout = t.mock.method(process.stdout, 'write', () => true);
  const stderr = t.mock.method(process.stderr, 'write', () => true);
  const { request, signal, socket, close, cleaned } = await connected();
  const one = request(read, [], signal);
  const two = request(read, [], signal);
  socket.emit('message', Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 2, error })), false);
  await assert.rejects(two, { message: 'Conservation RPC read failed' });
  socket.reply(1, 'still available');
  assert.equal(await one, 'still available');
  assert.equal(signal.aborted, false);
  close();
  cleaned();
  assert.equal(stdout.mock.callCount(), 0);
  assert.equal(stderr.mock.callCount(), 0);
});

test('a malformed, binary, oversized, unexpected or duplicate response invalidates the session', async () => {
  const valid = { jsonrpc: '2.0', id: 1, result: detail };
  for (const frame of [
    null,
    [valid],
    { ...valid, id: '1' },
    { ...valid, id: 3 },
    { ...valid, jsonrpc: '1.0' },
    { ...valid, error },
    { jsonrpc: '2.0', id: 1 },
    { jsonrpc: '2.0', id: 1, error: { message: detail } },
    { ...valid, method: 'notification' },
    'malformed',
    'binary',
    'oversized',
    'duplicate'
  ]) {
    const { request, socket, deadline, signal, cleaned } = await connected();
    const first = request(read, [], deadline.signal);
    const second = request(read, [], deadline.signal);
    if (frame === 'duplicate') socket.reply(1, 'first');
    const payload = typeof frame === 'string' ? JSON.stringify(valid) : JSON.stringify(frame);
    const data = frame === 'malformed' ? detail : frame === 'oversized' ? payload.padEnd(5 * 1024 * 1024 + 1) : payload;
    socket.emit('message', Buffer.from(data), frame === 'binary');
    if (frame === 'duplicate') assert.equal(await first, 'first');
    else await assert.rejects(first, unavailable);
    await assert.rejects(second, unavailable);
    await assert.rejects(request(read, [], deadline.signal), unavailable);
    assert.equal(signal.aborted, true);
    assert.equal(signal.reason.message, unavailable.message);
    assert.equal(socket.terminations, 1);
    cleaned();
  }
});

test('handshake cancellation handles the late ws error, retires listeners and never retries', async () => {
  const { socket, owner, opening, cleaned } = start();
  socket.terminate = () =>
    queueMicrotask(() => {
      socket.emit('error', new Error(detail));
      socket.emit('close');
    });
  owner.abort(detail);
  socket.emit('open');
  await assert.rejects(opening, unavailable);
  assert.deepEqual(socket.sent, []);
  cleaned();
});

test('the ten-second handshake timer is cleared on open or timeout', async t => {
  const scheduled = t.mock.method(globalThis, 'setTimeout');
  const cleared = t.mock.method(globalThis, 'clearTimeout');
  const live = await connected();
  assert.equal(cleared.mock.calls[0].arguments[0], scheduled.mock.calls[0].result);
  const stalled = start();
  const timer = scheduled.mock.calls[1];
  const [expire, after] = timer.arguments;
  assert.equal(after, 10_000);
  assert.ok(typeof expire === 'function');
  expire();
  await assert.rejects(stalled.opening, unavailable);
  assert.equal(cleared.mock.calls[1].arguments[0], timer.result);
  assert.equal(stalled.socket.terminations, 1);
  stalled.cleaned();
  assert.equal(live.signal.aborted, false);
  live.close();
  live.cleaned();
});

test('disconnect, explicit close and either deadline reject every in-flight read and ignore late data', async () => {
  for (const mode of ['owner', 'deadline', 'close', 'disconnect', 'error']) {
    const { request, socket, signal, deadline, owner, close, cleaned } = await connected();
    const one = request(read, [], deadline.signal);
    const two = request(read, [], signal);
    if (mode === 'owner') owner.abort(detail);
    if (mode === 'deadline') deadline.abort(detail);
    if (mode === 'close') close();
    if (mode === 'disconnect') socket.emit('close', 1006, Buffer.from(detail));
    if (mode === 'error') socket.emit('error', new Error(detail));
    socket.reply(1, 'late');
    await assert.rejects(one, unavailable);
    await assert.rejects(two, unavailable);
    assert.equal(signal.reason.message, unavailable.message);
    assert.equal(socket.sent.length, 2);
    close();
    cleaned();
  }
});

test('construction, send, callback and teardown exceptions never escape the transport', async () => {
  const fail = () => {
    throw new Error(detail);
  };
  await assert.rejects(openConservationSocket(endpoint, new AbortController().signal, fail), unavailable);
  for (const mode of ['send', 'callback', 'serialize']) {
    const { request, socket, deadline, cleaned } = await connected();
    socket.terminate = fail;
    if (mode === 'send') socket.send = fail;
    if (mode === 'callback') socket.send = (_, callback) => callback(new Error(detail));
    await assert.rejects(request(read, mode === 'serialize' ? [1n] : [], deadline.signal), unavailable);
    cleaned();
  }
});
