// W17 offline integration. Only the precompile, block finality and catalog
// observation are simulated. No listener credentials, network or audio input.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getPublicKey, secretFromSeed, sign } from '@scure/sr25519';
import Fastify from 'fastify';
import { bytesToHex, createPublicClient, custom, keccak256, stringToHex, zeroAddress, zeroHash } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const chainId = 31337;
const precompile = '0x000000000000000000000000000000000a010000';
const context = stringToHex('dotify', { size: 32 });
const alias = bytesToHex(randomBytes(32));
process.env.HARDHAT_CONFIG = fileURLToPath(new URL('../../../../contracts/evm/hardhat.config.ts', import.meta.url));
process.env.HARDHAT_NETWORK = 'hardhat';
process.env.DOTIFY_CHAIN_ID = String(chainId);
process.env.NODE_ENV = 'test';
process.env.STATE_STORE = 'local';
process.env.API_ROLE = 'combined';
delete process.env.SESSION_EPOCH;
delete process.env.DATABASE_URL;
const hre = createRequire(process.env.HARDHAT_CONFIG)('hardhat');
assert.equal(hre.network.name, 'hardhat');
const client = createPublicClient({ cacheTime: 0, transport: custom(hre.network.provider, { retryCount: 0 }) });
assert.equal(await client.getChainId(), chainId);

const { createChainAccessService } = await import('../../src/services/chainAccess.ts');
const { deriveContentKey, RELEASE_BOUND_CONTENT_KEY_VERSION } = await import('../../src/services/keyVault.ts');
const { createKeyRoutes } = await import('../../src/routes/keys.ts');
const { createSessionTokenService } = await import('../../src/services/sessionTokens.ts');
const { PRODUCT_SR25519_SIGNATURE_SCHEME, buildSignedRequestMessage, createWalletNonceChallenge, deriveProductAccountH160, verifySignedRequest } =
  await import('../../src/services/signatures.ts');

async function runtimeFixture() {
  const [artist, buyer] = await hre.viem.getWalletClients();
  const artistAddress = artist.account.address;
  const implementations = [];
  for (const name of [
    'DotifyRuntimeInitializer',
    'DiamondCutPallet',
    'DiamondLoupePallet',
    'OwnershipPallet',
    'MusicRegistryPallet',
    'MusicRoyaltiesPallet',
    'MusicAccessPallet',
    'MusicMetadataPallet'
  ]) {
    implementations.push((await hre.viem.deployContract(name)).address);
  }
  const directory = await hre.viem.deployContract('ArtistDirectory');
  const factory = await hre.viem.deployContract('ArtistRuntimeFactory', [directory.address, ...implementations, 18]);
  await directory.write.setFactory([factory.address]);
  await factory.write.createRuntime();
  for (let step = 0; step < 7; step++) await factory.write.installRuntimeStep();
  const runtimeAddress = await directory.read.runtimeOf([artistAddress]);
  assert.notEqual(runtimeAddress, zeroAddress);
  const registry = await hre.viem.getContractAt('MusicRegistryPallet', runtimeAddress);
  const releases = [];
  const tracks = {};
  for (const [title, accessMode, requiredPersonhood] of [
    ['lite', 0, 1],
    ['full', 0, 2],
    ['free', 2, 0],
    ['classic', 1, 0]
  ]) {
    const contentHash = keccak256(stringToHex(title));
    // Valid CID syntax. The test only reads the registered identity.
    const audioRef = 'dotify:enc:v3:key-v2:ipfs://QmJDpB1CnV64v3wDSPCzu5UxfXJSabDGG4S6grpvcyoXGy';
    const tx = await registry.write.musicRegRegister([
      {
        contentHash,
        title,
        artistName: 'Fixture',
        description: 'Local test',
        imageRef: 'ipfs://cover',
        audioRef,
        metadataRef: 'ipfs://metadata',
        artistContractRef: 'dotify:self-certified',
        accessMode,
        pricePlanck: 10000n,
        requiredPersonhood
      },
      [artistAddress],
      [10000]
    ]);
    const { blockNumber } = await client.getTransactionReceipt({ hash: tx });
    const releaseId = `${runtimeAddress}:${contentHash}`.toLowerCase();
    const release = { releaseId, runtimeAddress, artistAddress, audioRef, keyVersion: RELEASE_BOUND_CONTENT_KEY_VERSION };
    releases.push({ ...release, hash: contentHash, id: releaseId, active: true, sourceBlock: Number(blockNumber) });
    tracks[title] = { contentHash, release };
  }
  const mock = await hre.viem.deployContract('MockPersonhoodPrecompile');
  const code = await client.getCode({ address: mock.address });
  await hre.network.provider.request({ method: 'hardhat_setCode', params: [precompile, code] });
  const control = await hre.viem.getContractAt('MockPersonhoodPrecompile', precompile);
  function attest(address, tier, domain = context) {
    return control.write.setPersonhood([address, domain, tier, tier ? alias : zeroHash]);
  }
  const royalties = await hre.viem.getContractAt('MusicRoyaltiesPallet', runtimeAddress, { client: { wallet: buyer } });
  return { artist, buyer, royalties, registry, control, directoryAddress: directory.address, tracks, releases, attest };
}

function productAccount() {
  const secret = secretFromSeed(randomBytes(32));
  const publicKey = getPublicKey(secret);
  return {
    address: deriveProductAccountH160(publicKey),
    signatureScheme: PRODUCT_SR25519_SIGNATURE_SCHEME,
    productPublicKey: bytesToHex(publicKey),
    signMessage: ({ message }) => bytesToHex(sign(secret, new TextEncoder().encode(`<Bytes>${message}</Bytes>`)))
  };
}

async function signed(wallet, track, purpose = 'individual') {
  const requester = wallet.address;
  const { nonce, expiresAt } = await createWalletNonceChallenge({ address: requester, chainId });
  const payload = { purpose, requester, nonce, expiresAt, chainId };
  const message = buildSignedRequestMessage({ ...payload, ...track, action: 'REQUEST_CONTENT_KEY' });
  return {
    ...payload,
    ...track.release,
    signatureScheme: wallet.signatureScheme,
    productPublicKey: wallet.productPublicKey,
    signature: await wallet.signMessage({ message })
  };
}

async function journey(t) {
  const f = await runtimeFixture();
  const master = randomBytes(32).toString('hex');
  const sessionSecret = randomBytes(32).toString('hex');
  const sessions = createSessionTokenService({ masterSecret: () => sessionSecret });
  const snapshot = { chainId, directoryAddress: f.directoryAddress, releases: f.releases, artists: [{ artistAddress: f.artist.account.address }] };
  const state = { fresh: true, finalized: null, keys: 0 };
  const reader = {
    getBlock: args => (args.blockTag === 'finalized' && state.finalized ? state.finalized : client.getBlock({ blockTag: 'latest' })),
    readContract: args => client.readContract(args)
  };
  const access = createChainAccessService({
    getClient: () => reader,
    getDirectoryAddress: () => f.directoryAddress,
    getChainId: () => chainId,
    catalog: { getMetadata: () => ({ state: state.fresh ? 'fresh' : 'stale' }), getSnapshot: () => snapshot }
  });
  const server = Fastify({ logger: false });
  t.after(() => server.close());
  await server.register(
    createKeyRoutes({
      checkTrackAccess: access.checkTrackAccess,
      checkPublicAccess: access.checkPublicAccess,
      verifySignedRequest,
      verifySessionToken: sessions.verify,
      deriveContentKey: scope => {
        state.keys++;
        return deriveContentKey(scope, {
          chainId,
          contentKeyMasterSecret: master,
          contentKeyMasterSecrets: '',
          contentKeyActiveVersion: RELEASE_BOUND_CONTENT_KEY_VERSION
        });
      }
    }),
    { prefix: '/api/tracks' }
  );
  async function send(track, payload, expected, endpoint = 'key-request') {
    const before = state.keys;
    const url = `/api/tracks/${track.contentHash}/${endpoint}`;
    const res = await server.inject({ method: 'POST', url, payload });
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.includes(alias), false);
    assert.equal(res.statusCode, typeof expected === 'number' ? expected : 200);
    const body = res.json();
    if (expected === 'allowed') {
      assert.equal(body.access, 'allowed', body.reason);
      assert.ok(typeof body.contentKey === 'string' && body.contentKey.length >= 32);
      assert.equal(state.keys, before + 1);
    } else {
      assert.equal('contentKey' in body, false);
      assert.equal(state.keys, before);
      if (typeof expected === 'string') assert.equal(body.reason, expected);
    }
  }
  return { ...f, state, sessions, send };
}

test('simulated Individuality with the local Dotify runtime and signed API', async t => {
  const {
    artist,
    buyer,
    royalties,
    registry,
    tracks: { lite, full, free, classic },
    state,
    send,
    attest,
    sessions,
    control
  } = await journey(t);
  const localWallet = wallet => ({ address: wallet.account.address, signMessage: args => wallet.signMessage({ ...args, account: wallet.account }) });
  const product = productAccount();
  const second = productAccount();
  const web = privateKeyToAccount(generatePrivateKey());
  const denied = 'LISTENER_ACCESS_REQUIRED';
  await t.test('a connected account or a different context is insufficient', async () => {
    await send(full, await signed(product, full), denied);
    await attest(product.address, 2, stringToHex('elsewhere', { size: 32 }));
    await send(full, await signed(product, full), denied);
    await send(full, await signed(product, full, 'room_host'), 'HOST_ACCESS_REQUIRED');
    await send(full, { ...(await signed(product, full)), purpose: 'room_listener' }, 400);
    await send(free, free.release, 'allowed', 'free-key');
  });
  await t.test('Lite on both heads only opens the lower threshold', async () => {
    await attest(product.address, 1);
    await send(lite, await signed(product, lite), 'allowed');
    await send(full, await signed(product, full), denied);
    await send(full, await signed(web, full), denied);
  });
  await t.test('a new Full reading waits for finality, then binds signature, requester and purpose', async () => {
    state.finalized = await client.getBlock();
    await attest(product.address, 2);
    await send(full, await signed(product, full), 'ACCESS_PENDING_FINALITY');
    state.finalized = null;
    const payload = await signed(product, full);
    await send(full, { ...payload, purpose: 'room_host' }, 401);
    await send(lite, { ...payload, ...lite.release }, 401);
    await send(full, { ...payload, chainId: chainId + 1 }, 401);
    await send(full, { ...payload, expiresAt: new Date(0).toISOString() }, 401);
    await send(full, { ...payload, productPublicKey: second.productPublicKey }, 401);
    await send(full, payload, 'allowed');
    await send(full, payload, 401);
    await send(full, await signed(second, full), denied);
    await send(full, await signed(product, full, 'room_host'), 'allowed');
    await send(classic, await signed(product, classic), denied);
    state.fresh = false;
    await send(full, await signed(product, full), 'CATALOG_UNAVAILABLE');
    state.fresh = true;
  });
  await t.test('an active session still needs current evidence and revocation immediately wins', async () => {
    const session = sessions.issue(product.address, chainId);
    assert.equal(session.ok, true);
    const request = { sessionToken: session.token, purpose: 'individual', ...full.release };
    await send(full, request, 'allowed');
    state.finalized = await client.getBlock();
    await attest(product.address, 0);
    await send(full, request, denied);
    await send(full, await signed(product, full), denied);
    await sessions.revoke(session.token);
    await send(full, request, 401);
    state.finalized = null;
    await attest(web.address, 2);
    await send(full, await signed(web, full), 'allowed');
    await send(full, await signed(product, full), denied);
  });
  await t.test('a synthetic grant on the zero address is never public access', async () => {
    await attest(zeroAddress, 2);
    await send(full, full.release, 'NOT_FREE', 'free-key');
  });
  await t.test('an earlier Classic purchase survives a switch to Full for that listener only', async () => {
    await send(classic, await signed(localWallet(buyer), classic), denied);
    await royalties.write.musicRoyPayAccess([classic.contentHash], { value: 10000n });
    await registry.write.musicRegSetAccessMode([classic.contentHash, 0, 0n, 2]);
    await send(classic, await signed(localWallet(buyer), classic), 'allowed');
    await send(classic, await signed(product, classic), denied);
    await send(classic, classic.release, 'NOT_FREE', 'free-key');
  });
  await t.test('a precompile outage denies a new grant but preserves earlier purchases, authorship and Free', async () => {
    await control.write.setRawResponse(['0x', true]);
    await send(full, await signed(web, full), denied);
    await send(full, await signed(localWallet(artist), full), 'allowed');
    await send(classic, await signed(localWallet(buyer), classic), 'allowed');
    await send(free, free.release, 'allowed', 'free-key');
  });
});
