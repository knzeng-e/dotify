import { expect } from 'chai';
import { chmod, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { exportArtistPage } from '../scripts/artistInventoryExport';
import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import hre from 'hardhat';
import { getAddress, toFunctionSelector, zeroAddress, zeroHash, type PublicClient } from 'viem';
import { inspectArtistPage, type InventoryInput } from '../scripts/artistInventory';
import { deploySmartRuntimeSystem } from '../scripts/deploySystem';
import { inspectFreshSystem } from '../scripts/freshDeployment';

async function system() {
  const [artist, second, admin] = await hre.viem.getWalletClients();
  const client = await hre.viem.getPublicClient({ cacheTime: 0 });
  const deployment = await deploySmartRuntimeSystem(hre, 10, {});
  const input: InventoryInput = { deployment, chainId: 31337, deployer: artist.account.address, offset: 0, limit: 5 };
  const directory = await hre.viem.getContractAt('ArtistDirectory', deployment.directory);
  async function create(wallet: typeof artist) {
    const factory = await hre.viem.getContractAt('ArtistRuntimeFactory', deployment.factory, { client: { wallet } });
    await factory.write.createRuntime();
    for (let i = 0; i < 7; i++) await factory.write.installRuntimeStep();
    return getAddress(String(await directory.read.runtimeOf([wallet.account.address])));
  }
  const runtime = await create(artist);
  const other = await create(second);
  const cut = await hre.viem.getContractAt('DiamondCutPallet', runtime);
  const ownership = await hre.viem.getContractAt('OwnershipPallet', runtime);
  const functionSelectors = [toFunctionSelector('musicRegUpdateMetadata(bytes32,string,string,string,string)')];
  const remove = () => cut.write.diamondCut([[{ facetAddress: zeroAddress, action: 2, functionSelectors }], zeroAddress, '0x']);
  const add = (wallet: typeof artist = artist) =>
    cut.write.diamondCut([[{ facetAddress: deployment.pallets.metadataPallet, action: 0, functionSelectors }], zeroAddress, '0x'], { account: wallet.account });
  const scan = (overrides: Partial<InventoryInput> = {}, reader: PublicClient = client) => inspectArtistPage(hre, reader, { ...input, ...overrides });
  return { artist, second, admin, client, input, deployment, runtime, other, cut, ownership, remove, add, scan };
}

async function rejects(promise: Promise<unknown>, message: string) {
  try {
    await promise;
  } catch (error) {
    expect(String(error)).to.include(message);
    return;
  }
  throw new Error('Expected refusal');
}

describe('Artist-controlled installed runtime inventory', () => {
  it('exports private per-artist notices and refuses unsafe locations and expired readings', async () => {
    const f = await loadFixture(system);
    const dir = await mkdtemp(join(tmpdir(), 'dotify-notices-'));
    try {
      const report = await f.scan();
      await exportArtistPage(dir, report);
      const file = join(dir, `runtime-${f.runtime.toLowerCase()}.json`);
      const saved = JSON.parse(await readFile(file, 'utf8'));
      expect(saved).to.include({ state: 'matched', runtime: f.runtime, metadata: 'installed' });
      expect((await stat(file)).mode & 0o077).to.equal(0);
      expect(JSON.stringify(saved).toLowerCase()).not.to.include(f.other.toLowerCase());
      await rejects(exportArtistPage(dir, { ...report, observedAt: 1 }), 'too old');
      await chmod(dir, 0o755);
      await rejects(exportArtistPage(dir, report), 'private');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('uses the seven compiled module versions and paginates at one immutable finalized generation', async () => {
    const f = await loadFixture(system);
    const first = await f.scan({ limit: 1 });
    expect(first.count).to.equal(2);
    expect(first.next).to.equal(1);
    expect(first.modules.length).to.equal(7);
    expect(first.rows[0]).to.include({
      artist: getAddress(f.artist.account.address),
      admin: getAddress(f.artist.account.address),
      runtime: f.runtime,
      state: 'matched',
      metadata: 'installed',
      contributions: 'installed',
      simulation: null
    });
    expect(first.rows[0].installed).to.have.length(7);
    await f.ownership.write.transferOwnership([f.admin.account.address]);
    const second = await f.scan({ offset: 1, limit: 1, anchor: first.anchor });
    expect(second.rows[0].runtime).to.equal(f.other);
    expect(second.next).to.equal(null);
    expect(second.anchor).to.deep.equal(first.anchor);
    expect((await f.scan({ anchor: first.anchor })).rows[0].state).to.equal('matched');
    expect((await f.scan()).rows[0].state).to.equal('pending-admin');
    await rejects(inspectFreshSystem(hre, f.client, f.deployment, (await f.client.getBlock()).number, f.input.deployer), 'must be empty');
  });
  it('simulates one missing metadata selector, follows the accepted admin and reconciles by finalized read-back', async () => {
    const f = await loadFixture(system);
    await f.remove();
    const before = await f.client.getBlockNumber();
    const first = (await f.scan()).rows[0];
    expect(first.state).to.equal('metadata-available');
    expect(first.simulation?.initializer).to.equal('none');
    expect(first.simulation?.authority).to.equal(getAddress(f.artist.account.address));
    expect((await f.scan()).rows[0].simulation).to.deep.equal(first.simulation);
    expect(await f.client.getBlockNumber()).to.equal(before);
    await f.ownership.write.transferOwnership([f.admin.account.address]);
    expect((await f.scan()).rows[0]).to.include({ state: 'pending-admin', simulation: null });
    const delegatedOwnership = await hre.viem.getContractAt('OwnershipPallet', f.runtime, { client: { wallet: f.admin } });
    await delegatedOwnership.write.acceptOwnership();
    const delegated = (await f.scan()).rows[0];
    expect(delegated.artist).to.equal(getAddress(f.artist.account.address));
    expect(delegated.simulation?.authority).to.equal(getAddress(f.admin.account.address));
    expect(delegated.simulation?.fingerprint).not.to.equal(first.simulation?.fingerprint);
    await rejects(f.add(), 'owner');
    await f.add(f.admin);
    expect((await f.scan()).rows[0]).to.include({ state: 'matched', metadata: 'installed', simulation: null });
    await rejects(f.add(f.admin), 'exists');
  });
  it('isolates an unknown replacement even when it exposes the same selectors and code', async () => {
    const f = await loadFixture(system);
    const identical = await hre.viem.deployContract('MusicMetadataPallet');
    await f.cut.write.diamondCut([
      [{ facetAddress: identical.address, action: 1, functionSelectors: [toFunctionSelector('musicRegUpdateMetadata(bytes32,string,string,string,string)')] }],
      zeroAddress,
      '0x'
    ]);
    const { rows } = await f.scan();
    expect(rows[0]).to.include({ state: 'review', admin: null, simulation: null });
    expect(rows[1].state).to.equal('matched');
  });
  it('refuses another network, an unbound or invalid continuation and a changed implementation', async () => {
    const f = await loadFixture(system);
    await rejects(f.scan({ chainId: 420420417 }), 'network');
    await rejects(f.scan({ offset: 1 }), 'anchor');
    await rejects(f.scan({ limit: 21 }), 'page');
    await rejects(f.scan({ anchor: { number: '0', hash: zeroHash } }), 'no longer matches');
    await hre.network.provider.request({ method: 'hardhat_setCode', params: [f.deployment.pallets.metadataPallet, '0x1234'] });
    await hre.network.provider.request({ method: 'evm_mine' });
    await rejects(f.scan(), 'MusicMetadataPallet bytecode');
  });
  it('fails closed on a changed anchor and reports unavailable storage separately per runtime', async () => {
    const f = await loadFixture(system);
    const bad = {
      ...f.client,
      getBlock: async (args: { blockNumber?: bigint }) => {
        const block = await f.client.getBlock(args);
        return args.blockNumber !== undefined ? { ...block, hash: zeroHash } : block;
      }
    };
    await rejects(f.scan({}, bad as PublicClient), 'changed during inventory');
    const failing = {
      ...f.client,
      getStorageAt: async (args: Parameters<typeof f.client.getStorageAt>[0]) => {
        if (args.address === f.runtime) throw new Error('No storage');
        return f.client.getStorageAt(args);
      }
    };
    const { rows } = await f.scan({}, failing);
    expect(rows[0]).to.include({ state: 'unavailable', simulation: null, admin: null });
    expect(rows[1].state).to.equal('matched');
  });
});
