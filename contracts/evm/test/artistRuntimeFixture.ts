import hre from 'hardhat';
import { getAddress, toFunctionSelector, zeroAddress, type PublicClient } from 'viem';
import { inspectArtistPage, type InventoryInput } from '../scripts/artistInventory';
import { reviewMetadataAdd } from '../scripts/artistModuleReview';
import { deploySmartRuntimeSystem } from '../scripts/deploySystem';

export async function artistRuntimeFixture() {
  const { config, name } = hre.network;
  if (name !== 'hardhat' || config.chainId !== 31337 || !('mining' in config) || config.forking?.enabled) throw new Error('Local, unforked Hardhat only');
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

type Fixture = Awaited<ReturnType<typeof artistRuntimeFixture>>;

export function metadataTarget(f: Fixture) {
  return { chainId: 31337, deployment: f.deployment, deployer: f.artist.account.address, artist: f.artist.account.address, runtime: f.runtime };
}

export async function rehearseMetadataAdd(f: Fixture, wallet = f.artist) {
  const { proposal, decide } = await reviewMetadataAdd(hre, metadataTarget(f));
  const pending = await decide('approve-metadata-add', wallet.account.address, proposal);
  if (pending.state !== 'pending') throw new Error('Review rejected');
  const hash = await wallet.sendTransaction({ to: proposal.runtime, data: proposal.data, value: proposal.value, nonce: proposal.nonce });
  return pending.readBack(hash);
}
