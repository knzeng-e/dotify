import { test } from 'node:test';
import assert from 'node:assert/strict';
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
