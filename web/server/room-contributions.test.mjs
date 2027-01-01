import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import { startSignalingServer } from './signaling.mjs';
import { createRoomContributions } from './room-contributions.mjs';
import { zeroAddress, zeroHash, encodeAbiParameters, encodeEventTopics, parseAbi, keccak256, recoverMessageAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);
const address = account.address;
const hash = `0x${'22'.repeat(32)}`;
const config = { chainId: 42, directory: address, api: 'https://api.example/api' };
function setup() {
  const client = {
    getChainId: async () => 42,
    getBlock: async () => ({ timestamp: 1700000000n }),
    readContract: async ({ functionName }) =>
      functionName === 'musicGiftPolicy'
        ? { hostBps: 1000, startsAt: 0n, endsAt: 0n, roomAttestor: address }
        : functionName === 'runtimeOf'
          ? address
          : { artist: address, active: true, title: 'Work' }
  };
  const service = createRoomContributions(config, { client, signer: account, fetch: async () => ({ ok: true, json: async () => ({ address, chainId: 42 }) }) });
  const room = { hostId: 'host', track: { hash, runtimeAddress: address } };
  const input = { runtime: address, contentHash: hash, sender: address, intentId: hash, amount: '10' };
  return { service, room, input, client };
}
test('a room proof binds chain, runtime, payer, work, host, unique room, amount and expiry', async () => {
  const { service, room, input } = setup();
  const unbound = await service.quote(room, input);
  assert.equal(unbound.host, zeroAddress);
  assert.equal(unbound.room, zeroHash);
  assert.equal(unbound.proof, '0x');
  await service.bind(room, 'valid-token');
  const proof = await service.quote(room, input);
  const context = { contentHash: hash, intentId: hash, host: address, room: proof.room, expiresAt: BigInt(proof.expiresAt) };
  const contextType = {
    type: 'tuple',
    components: [
      { name: 'contentHash', type: 'bytes32' },
      { name: 'intentId', type: 'bytes32' },
      { name: 'host', type: 'address' },
      { name: 'room', type: 'bytes32' },
      { name: 'expiresAt', type: 'uint64' }
    ]
  };
  const digest = keccak256(
    encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'address' }, contextType, { type: 'uint256' }],
      [42n, address, address, context, 10n]
    )
  );
  assert.equal(await recoverMessageAddress({ message: { raw: digest }, signature: proof.proof }), address);
  assert.notEqual(proof.room, zeroHash);
  await assert.rejects(() => service.quote(room, { ...input, contentHash: zeroHash }), /track changed/);
  await assert.rejects(() => service.quote(room, { ...input, runtime: zeroAddress }), /release could not/);
});
test('a track-only review validates the live track without receiving a payment account or creating an announcement', async () => {
  const { service, room, input } = setup();
  const request = { runtime: input.runtime, contentHash: input.contentHash, trackOnly: true };
  const quote = await service.quote(room, request);
  assert.equal(quote.host, zeroAddress);
  assert.equal(quote.room, zeroHash);
  assert.equal(room.tipIntents, undefined);
  assert.equal(room.tipScope, undefined);
  await assert.rejects(() => service.quote(room, { ...request, contentHash: zeroHash }), /track changed/);
  room.tipHost = address;
  await assert.rejects(() => service.quote(room, request), /now shares tips/);
});

test('a claimed host identity requires a valid API session on the configured chain', async () => {
  const service = createRoomContributions(config, { fetch: async () => ({ ok: false, status: 401 }), signer: account });
  await assert.rejects(
    () => service.bind({}, 'bad-token'),
    error => error.code === 'SESSION_INVALID'
  );
  await assert.rejects(
    () => service.bind({}, 'bad-token', () => false),
    error => !error.code && /hosting session changed/.test(error.message)
  );
});
test('an unavailable attestor cannot silently remove a connected host allocation', async () => {
  const { client, room, input } = setup();
  room.tipHost = address;
  const service = createRoomContributions(config, { client });
  await assert.rejects(() => service.quote(room, input), /cannot verify/);
});
test('a connected host without an active allocation never blocks a direct tip or needs a signer', async () => {
  for (const policy of [
    { hostBps: 0, startsAt: 0n, endsAt: 0n },
    { hostBps: 1000, startsAt: 0n, endsAt: 1n },
    { hostBps: 1000, startsAt: 1800000000n, endsAt: 0n }
  ]) {
    const { client, room, input } = setup();
    room.tipHost = address;
    const read = client.readContract;
    client.readContract = args => (args.functionName === 'musicGiftPolicy' ? { ...policy, roomAttestor: zeroAddress } : read(args));
    const service = createRoomContributions(config, { client });
    const quote = await service.quote(room, input);
    assert.equal(quote.host, zeroAddress);
    assert.equal(quote.room, zeroHash);
    assert.equal(quote.proof, '0x');
    assert.equal(room.tipIntents, undefined);
  }
});
test('active host sharing fails closed for missing or mismatched authority and supports profile inheritance', async () => {
  for (const authority of [zeroAddress, '0x0000000000000000000000000000000000000001', address]) {
    const { client, service, room, input } = setup();
    room.tipHost = address;
    const read = client.readContract;
    client.readContract = args =>
      args.functionName === 'musicGiftPolicy'
        ? { hostBps: 1000, startsAt: 0n, endsAt: 0n, roomAttestor: args.args[0] === zeroHash ? authority : zeroAddress }
        : read(args);
    if (authority === address) assert.notEqual((await service.quote(room, input)).room, zeroHash);
    else {
      await assert.rejects(() => service.quote(room, input), /room verification/);
      assert.equal(room.tipIntents, undefined);
    }
  }
});
test('an absent, malformed or zero Room release cannot authorize a quote, visit or public metadata lookup', async () => {
  const { client, input } = setup();
  const calls = [];
  const service = createRoomContributions(config, {
    client: {
      ...client,
      getChainId: async () => {
        calls.push('chain');
        return 42;
      },
      readContract: async request => {
        calls.push(request.functionName);
        return client.readContract(request);
      }
    },
    fetch: async url => {
      calls.push(url);
      return { ok: true, json: async () => ({ release: { hash, runtimeAddress: address, active: true }, meta: { state: 'fresh' } }) };
    }
  });
  for (const track of [
    null,
    { hash },
    { runtimeAddress: address },
    { hash, runtimeAddress: zeroAddress },
    { hash: zeroHash, runtimeAddress: address },
    { hash, runtimeAddress: address.slice(0, -1) },
    { hash: hash.slice(0, -1), runtimeAddress: address },
    { hash: hash + ' ', runtimeAddress: address },
    { hash: [hash], runtimeAddress: address },
    { hash, runtimeAddress: [address] }
  ]) {
    const room = { hostId: 'host', track };
    const pair = { runtime: track?.runtimeAddress ?? address, contentHash: track?.hash ?? hash };
    await assert.rejects(() => service.quote(room, { ...input, ...pair, shareInChat: true }), /track changed|release could not/);
    await assert.rejects(() => service.quote(room, { ...pair, trackOnly: true }), /track changed|release could not/);
    await assert.rejects(() => service.verifyArtist(room, 'valid'), /no release/);
    assert.deepEqual(await service.publicTrackStatus(track), { status: 'invalid' });
    assert.equal(room.track, track);
    assert.equal(room.tipIntents, undefined);
    assert.equal(room.tipScope, undefined);
  }
  assert.deepEqual(calls, []);
});

test('same-hash runtime changes and host disconnects invalidate verification and pending signatures', { timeout: 5000 }, async () => {
  for (const change of [
    room => {
      room.track = { hash, runtimeAddress: `0x${'33'.repeat(20)}` };
    },
    room => {
      room.track = { hash };
    },
    room => {
      room.hostId = null;
    }
  ]) {
    const { client, room, input } = setup();
    const registry = Promise.withResolvers();
    const started = Promise.withResolvers();
    let reads = 0;
    const service = createRoomContributions(config, {
      client: {
        ...client,
        readContract: async request => {
          if (request.functionName === 'runtimeOf') {
            if (++reads === 2) started.resolve();
            await registry.promise;
          }
          return client.readContract(request);
        }
      },
      fetch: async () => ({ ok: true, json: async () => ({ address, chainId: 42 }) })
    });
    const visit = service.verifyArtist(room, 'valid');
    const quote = service.quote(room, { ...input, shareInChat: true });
    await started.promise;
    change(room);
    registry.resolve();
    await assert.rejects(visit, /changed tracks/);
    await assert.rejects(quote, /room changed/);
    assert.equal(room.tipIntents, undefined);
    assert.equal(room.tipScope, undefined);

    const bound = setup().room;
    bound.tipHost = address;
    const signing = createRoomContributions(config, {
      client,
      signer: {
        address,
        signMessage: async () => {
          change(bound);
          return '0x1234';
        }
      }
    });
    await assert.rejects(() => signing.quote(bound, input), /room changed/);
  }
});

test('an explicit Room release still requires an active recording registered to the runtime', async () => {
  for (const [active, runtime] of [
    [false, address],
    [true, `0x${'33'.repeat(20)}`]
  ]) {
    const { client, room, input } = setup();
    client.readContract = async ({ functionName }) => (functionName === 'runtimeOf' ? runtime : { artist: address, active });
    const service = createRoomContributions(config, { client });
    await assert.rejects(() => service.quote(room, input), /could not be verified/);
    assert.deepEqual(await service.publicTrackStatus(room.track), { status: 'invalid' });
    assert.equal(room.tipScope, undefined);
  }
});
test('a host account change invalidates an in-flight quote and a stale identity binding', async () => {
  const { service, room, input, client } = setup();
  await assert.rejects(() => service.bind(room, 'valid-token', () => false), /hosting session changed/);
  assert.equal(room.tipHost, undefined);
  await service.bind(room, 'valid-token');
  const read = client.readContract;
  client.readContract = async args => {
    delete room.tipHost;
    return read(args);
  };
  await assert.rejects(() => service.quote(room, input), /room changed/);
});
const announcementKey = `0x${'66'.repeat(32)}`;
const shareIntent = keccak256(announcementKey);
const shareId = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [address, shareIntent]));
test('chat announces only a finalized canonical contribution in this room, once', async () => {
  const { service, room, client } = setup();
  await service.bind(room, 'valid-token');
  const abi = parseAbi([
    'event ContributionReceived(bytes32 indexed id,bytes32 indexed contentHash,address indexed sender,uint256 amount,address host,bytes32 room,bytes32 campaign,bytes32 policy,uint64 timestamp)'
  ]);
  const receipt = {
    status: 'success',
    transactionHash: hash,
    blockNumber: 10n,
    blockHash: hash,
    logs: [
      {
        address,
        logIndex: 1,
        transactionHash: hash,
        topics: encodeEventTopics({ abi, eventName: 'ContributionReceived', args: { id: shareId, contentHash: hash, sender: address } }),
        data: encodeAbiParameters(
          [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint64' }],
          [100n, address, room.tipScope, zeroHash, hash, 1700000000n]
        )
      }
    ]
  };
  client.getTransactionReceipt = async () => receipt;
  client.getBlock = async () => ({ number: 9n, hash });
  await assert.rejects(() => service.notification(room, { runtime: address, hash, announcementKey }), /not finalized/);
  client.getBlock = async ({ blockTag }) => ({ number: 10n, hash: blockTag ? hash : zeroHash });
  await assert.rejects(() => service.notification(room, { runtime: address, hash, announcementKey }), /receipt changed/);
  client.getBlock = async () => ({ number: 10n, hash });
  await assert.rejects(() => service.notification({ ...room, tipScope: zeroHash }, { runtime: address, hash, announcementKey }), /does not belong/);
  await assert.rejects(() => service.notification(room, { runtime: address, hash }), /Sharing permission/);
  await assert.rejects(() => service.notification(room, { runtime: address, hash, announcementKey: hash }), /does not belong/);
  const message = await service.notification(room, { runtime: address, hash, announcementKey });
  assert.equal(message.senderId, 'dotify-confirmed-tip');
  assert.ok(message.ts > 0);
  assert.ok(!JSON.stringify(message).includes(hash));
  assert.ok(!JSON.stringify(message).includes(address.slice(0, 6)));
  assert.match(message.text, /Work/);
  assert.equal(await service.notification(room, { runtime: address, hash, announcementKey }), null);
  assert.equal(await service.notification(room, { runtime: address, announcementKey, hash: hash.toUpperCase().replace('0X', '0x') }), null);
});

function tipLog(room, host = address, id = shareId) {
  const abi = parseAbi([
    'event ContributionReceived(bytes32 indexed id,bytes32 indexed contentHash,address indexed sender,uint256 amount,address host,bytes32 room,bytes32 campaign,bytes32 policy,uint64 timestamp)'
  ]);
  return {
    address,
    logIndex: 1,
    transactionHash: hash,
    topics: encodeEventTopics({ abi, eventName: 'ContributionReceived', args: { id, contentHash: hash, sender: address } }),
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint64' }],
      [10n, host, room, zeroHash, hash, 1700000000n]
    )
  };
}

test('an unbound host still permits a full artist tip and its exact room intent announcement', async () => {
  const { service, room, input, client } = setup();
  await service.quote(room, input);
  assert.equal(room.tipIntents, undefined);
  const quoted = await service.quote(room, { ...input, intentId: shareIntent, shareInChat: true });
  const saved = room.tipIntents.get(shareId);
  const refreshed = await service.quote(room, { ...input, intentId: shareIntent, shareInChat: false });
  assert.equal(refreshed.host, zeroAddress);
  assert.equal(room.tipIntents.get(shareId), saved);
  assert.equal(quoted.host, zeroAddress);
  assert.equal(quoted.room, zeroHash);
  assert.equal(quoted.proof, '0x');
  // The host can move on while a valid payment is finalizing. Reconcile
  // the original intent and receipt without inferring the current release.
  room.track = { hash };
  const id = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [address, shareIntent]));
  client.getTransactionReceipt = async () => ({
    status: 'success',
    transactionHash: hash,
    blockNumber: 10n,
    blockHash: hash,
    logs: [tipLog(zeroHash, zeroAddress, id)]
  });
  client.getBlock = async () => ({ number: 10n, hash });
  await assert.rejects(() => service.notification({ hostId: 'other-room' }, { runtime: address, hash, announcementKey }), /does not belong/);
  assert.match((await service.notification(room, { runtime: address, hash, announcementKey })).text, /Work/);
  assert.equal(await service.notification(room, { runtime: address, hash, announcementKey }), null);
});

test('native room announcements use the verified API extrinsic receipt and reject mismatches', async () => {
  const { room, client } = setup();
  client.getChainId = async () => 420420417;
  let body;
  const requests = [];
  const service = createRoomContributions(
    { ...config, chainId: 420420417, receiptToken: 'test-receipt-service-token-32-characters' },
    {
      client,
      signer: account,
      fetch: async (url, init) => {
        requests.push({ url, init });
        return { ok: true, json: async () => (url.endsWith('/auth/identity') ? { address, chainId: 420420417 } : body) };
      }
    }
  );
  await service.bind(room, 'token');
  body = {
    status: 'success',
    genesisHash: '0xd6eec26135305a8ad257a20d003357284c8aa03d0bdb2b357ab0a22371e11ef2',
    hash,
    block: { number: 10, hash, index: 3 },
    logs: [tipLog(room.tipScope)]
  };
  const input = { runtime: address, hash, announcementKey, nativeBlock: { number: 10, hash, index: 3 } };
  const correct = globalThis.structuredClone(body);
  for (const mutation of [
    { hash: zeroHash },
    { status: 'failed' },
    { genesisHash: zeroHash },
    { block: { number: 11, hash, index: 3 } },
    { logs: [tipLog(zeroHash)] }
  ]) {
    body = { ...correct, ...mutation };
    await assert.rejects(() => service.notification(room, input), /could not be verified|does not belong/);
  }
  body = correct;
  assert.equal((await service.notification(room, input)).senderId, 'dotify-confirmed-tip');
  assert.equal(await service.notification(room, input), null);
  assert.equal(requests.at(-1).url, 'https://api.example/api/contributions/native-receipt');
  assert.equal(requests.at(-1).init.headers.Authorization, 'Bearer test-receipt-service-token-32-characters');
  assert.deepEqual(JSON.parse(requests.at(-1).init.body), { hash, block: input.nativeBlock });
  // The EVM transaction and native extrinsic can identify one payment with
  // different hashes and log indexes. The contribution remains the same.
  const evmHash = `0x${'77'.repeat(32)}`;
  client.getTransactionReceipt = async () => ({
    status: 'success',
    transactionHash: evmHash,
    blockNumber: 10n,
    blockHash: hash,
    logs: [{ ...tipLog(room.tipScope), transactionHash: evmHash, logIndex: 5 }]
  });
  client.getBlock = async () => ({ number: 10n, hash });
  assert.equal(await service.notification(room, { runtime: address, hash: evmHash, announcementKey }), null);
  assert.equal(room.tipNotified.size, 1);
});
test('native announcements require the configured service credential before calling the API', async () => {
  const { client } = setup();
  client.getChainId = async () => 420420417;
  let called = false;
  const service = createRoomContributions(
    { ...config, chainId: 420420417 },
    {
      client,
      fetch: async () => {
        called = true;
      }
    }
  );
  await assert.rejects(() => service.notification({}, { runtime: address, hash, announcementKey, nativeBlock: { number: 10 } }), /service credential/);
  assert.equal(called, false);
});

const request = (socket, event, payload) => socket.timeout(3000).emitWithAck(event, payload);
const identity = { ok: true, json: async () => ({ address, chainId: 42 }) };

async function openRoom(t, { limit = 5, verify = async () => identity } = {}) {
  const { client, input } = setup();
  const server = startSignalingServer(
    { port: 0, host: '127.0.0.1', contributions: config, requestRateLimit: { limit, windowMs: 10000 }, logger: () => {} },
    { contributions: { client, signer: account, fetch: verify } }
  );
  const port = await server.listen();
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await server.close();
  });
  async function connect() {
    const socket = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    await once(socket, 'connect');
    return socket;
  }
  const host = await connect();
  const { roomId } = await request(host, 'room:create', { track: { hash, runtimeAddress: address, title: 'Submitted title' } });
  async function join() {
    const guest = await connect();
    assert.equal((await request(guest, 'room:join', { roomId })).ok, true);
    return guest;
  }
  return { host, join, server, roomId, room: server.rooms.get(roomId), client, input };
}

test('only the current host can unlink immediately after spending the request budget', { timeout: 5000 }, async t => {
  const { host, join, room, input } = await openRoom(t, { limit: 1 });
  const guest = await join();
  assert.deepEqual(await request(host, 'room:tip-bind', { token: 'valid' }), { ok: true });
  assert.match((await request(guest, 'room:tip-bind', { token: '' })).error, /Only the room host/);
  assert.match((await request(guest, 'room:tip-bind', { token: '' })).error, /wait/);
  assert.equal((await request(host, 'room:tip-bind', { token: '', extra: true })).ok, false);
  assert.equal(room.tipHost, address);
  assert.deepEqual(await request(host, 'room:tip-bind', { token: '' }), { ok: true });
  assert.deepEqual(await request(host, 'room:tip-bind', { token: '' }), { ok: true });
  assert.equal((await request(host, 'room:tip-bind', { token: 'valid' })).ok, false);
  const quote = await request(await join(), 'room:tip-quote', input);
  assert.equal(quote.host, zeroAddress);
  assert.equal(quote.room, zeroHash);
  assert.equal(quote.proof, '0x');
});

test('unlinking invalidates an older pending identity check even at the bind limit', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers();
  const delayed = Promise.withResolvers();
  const { host, join, room, input } = await openRoom(t, {
    limit: 1,
    verify: () => {
      started.resolve();
      return delayed.promise;
    }
  });
  const binding = request(host, 'room:tip-bind', { token: 'delayed' });
  await started.promise;
  assert.deepEqual(await request(host, 'room:tip-bind', { token: '' }), { ok: true });
  delayed.resolve(identity);
  assert.equal((await binding).ok, false);
  assert.equal(room.tipHost, undefined);
  assert.equal((await request(await join(), 'room:tip-quote', input)).host, zeroAddress);
});

test('an identical review reuses the bounded intent and cannot change what its receipt proves', async () => {
  const { service, room, input } = setup();
  const review = { ...input, intentId: shareIntent, shareInChat: true };
  await service.quote(room, review);
  const intent = room.tipIntents.get(shareId);
  for (let i = 1; i < 1000; i++) room.tipIntents.set(i, { expiresAt: intent.expiresAt });
  assert.equal((await service.quote(room, review)).ok, true);
  await assert.rejects(() => service.quote(room, { ...review, amount: '11' }), /contribution settings changed/);
  await assert.rejects(() => service.quote(room, { ...review, intentId: hash }), /limit reached/);
  assert.equal(room.tipIntents.get(shareId), intent);
  assert.equal(intent.amount, '10');
});

test('an unlink and rebind to the same account invalidate a quote while signing', async () => {
  const { client, room, input } = setup();
  room.tipHost = address;
  room.tipBindRevision = 1;
  const service = createRoomContributions(config, {
    client,
    signer: {
      address,
      signMessage: async () => {
        room.tipBindRevision += 2;
        return '0x1234';
      }
    }
  });
  await assert.rejects(() => service.quote(room, input), /room changed/);
});

test('a guest leaving and rejoining during a quote cannot register a stale announcement', { timeout: 5000 }, async t => {
  const { client, join, roomId, room, input } = await openRoom(t);
  const guest = await join();
  const started = Promise.withResolvers();
  const delayed = Promise.withResolvers();
  const read = client.readContract;
  client.readContract = async args => {
    started.resolve();
    await delayed.promise;
    return read(args);
  };
  const quote = request(guest, 'room:tip-quote', { ...input, intentId: shareIntent, shareInChat: true });
  await started.promise;
  guest.emit('room:leave');
  assert.equal((await request(guest, 'room:join', { roomId })).ok, true);
  delayed.resolve();
  assert.equal((await quote).ok, false);
  assert.equal(room.tipIntents, undefined);
  assert.equal(room.tipScope, undefined);
});

for (const stage of ['receipt', 'title']) {
  test(`departure during the ${stage} check preserves one later announcement of the paid work`, { timeout: 5000 }, async t => {
    const { host, join, server, room, roomId, input, client } = await openRoom(t);
    let guest = await join();
    assert.equal((await request(guest, 'room:tip-quote', { ...input, intentId: shareIntent, shareInChat: true })).ok, true);
    const started = Promise.withResolvers();
    const delayed = Promise.withResolvers();
    const pause = async () => {
      started.resolve();
      await delayed.promise;
    };
    const read = client.readContract;
    client.readContract = async args => {
      if (args.functionName === 'musicRegGetTrack') {
        assert.deepEqual(args.args, [hash]);
        if (stage === 'title') await pause();
      }
      return read(args);
    };
    const receipt = { status: 'success', blockNumber: 10n, blockHash: hash, transactionHash: hash, logs: [tipLog(zeroHash, zeroAddress)] };
    client.getTransactionReceipt = async () => {
      if (stage === 'receipt') await pause();
      return receipt;
    };
    client.getBlock = async () => ({ number: 10n, hash });
    const notify = () => request(guest, 'room:tip-notify', { runtime: address, hash, announcementKey });
    const pending = notify();
    await started.promise;
    if (stage === 'receipt') {
      guest.emit('room:leave');
      assert.equal((await request(guest, 'room:join', { roomId })).ok, true);
      delayed.resolve();
      assert.deepEqual(await pending, { ok: false, error: 'The tip could not be shared in this room.' });
    } else {
      const disconnected = once(server.io.sockets.sockets.get(guest.id), 'disconnect');
      const rejected = assert.rejects(pending, /disconnected/);
      guest.disconnect();
      await Promise.all([disconnected, rejected]);
      delayed.resolve();
      guest = await join();
    }
    assert.equal(room.tipNotified, undefined);
    assert.deepEqual(room.chat, []);

    host.emit('room:track', { hash: `0x${'44'.repeat(32)}`, runtimeAddress: address, title: 'A new song' });
    await request(host, 'room:pin', { id: null });
    const messages = [];
    guest.on('room:chat', message => messages.push(message));
    const both = Promise.withResolvers();
    let calls = 0;
    client.getTransactionReceipt = async () => {
      if (++calls === 2) both.resolve();
      await both.promise;
      return receipt;
    };
    assert.deepEqual(await Promise.all([notify(), notify()]), [{ ok: true }, { ok: true }]);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].text, 'Someone supported “Work”.');
    assert.equal(room.tipNotified.size, 1);
    assert.deepEqual(room.chat, messages);
    for (const value of [address, hash, announcementKey, shareId]) assert.ok(!JSON.stringify(messages).includes(value));
  });
}

test('a verification failure keeps receipt and service details out of the socket response', { timeout: 5000 }, async t => {
  const { join, client, room } = await openRoom(t);
  client.getTransactionReceipt = async () => {
    throw new Error(`RPC failure for ${hash} by ${address}`);
  };
  const result = await request(await join(), 'room:tip-notify', { runtime: address, hash, announcementKey });
  assert.deepEqual(result, { ok: false, error: 'The tip could not be shared in this room.' });
  assert.deepEqual(room.chat, []);
  assert.equal(room.tipNotified, undefined);
});

test('only an identity rejection asks for a new sign-in, and service errors never echo request details', { timeout: 5000 }, async t => {
  const { host, join, input, client } = await openRoom(t, {
    verify: async (_url, init) => {
      if (init.headers.Authorization === 'Bearer expired') return { ok: false, status: 401 };
      throw Object.assign(new Error(`Unexpected HTTP response for ${init.headers.Authorization}`), { code: 'SESSION_INVALID' });
    }
  });
  assert.deepEqual(await request(host, 'room:tip-bind', { token: 'private' }), {
    ok: false,
    error: 'Account verification is temporarily unavailable. Try again shortly.'
  });
  assert.equal((await request(host, 'room:tip-bind', { token: 'expired' })).code, 'SESSION_INVALID');
  const guest = await join();
  assert.match((await request(guest, 'room:tip-quote', { ...input, contentHash: zeroHash })).error, /Review the current track/);
  client.readContract = async () => {
    throw new Error(`RPC failure for ${hash} by ${address}`);
  };
  assert.deepEqual(await request(guest, 'room:tip-quote', input), {
    ok: false,
    error: 'The track playing in this room could not be verified. Try again in a moment.'
  });
});
