// Hardhat runs on its in-process network only to load reviewed local
// artifacts. The only external port here is the public read client.
import hre from 'hardhat';
import { createPublicClient, http } from 'viem';
import { inspectArtistPage } from './artistInventory';
import { exportArtistPage } from './artistInventoryExport';
import { freshDeploymentAccount } from './freshDeployment';
import { POLKADOT_TESTNET_CHAIN, readDeployments } from './smartRuntime';

async function main() {
  const offset = process.env.DOTIFY_INVENTORY_OFFSET ?? '0';
  if (!/^(0|[1-9][0-9]{0,14})$/.test(offset)) throw new Error('Bad offset');
  const number = process.env.DOTIFY_INVENTORY_BLOCK;
  const hash = process.env.DOTIFY_INVENTORY_HASH;
  if ((hash === undefined) !== (number === undefined) || (hash !== undefined && !/^0x[0-9a-f]{64}$/i.test(hash))) throw new Error('Invalid anchor');
  const client = createPublicClient({ chain: POLKADOT_TESTNET_CHAIN, cacheTime: 0, transport: http(undefined, { timeout: 10000, retryCount: 0 }) });
  const result = await inspectArtistPage(hre, client, {
    deployer: freshDeploymentAccount(process.env.DOTIFY_DEPLOYER_ADDRESS),
    chainId: POLKADOT_TESTNET_CHAIN.id,
    deployment: readDeployments(),
    offset: Number(offset),
    limit: 5,
    anchor: number !== undefined ? { number, hash: hash as `0x${string}` } : undefined
  });
  if (process.env.ARTIST_INVENTORY_DIRECTORY) {
    await exportArtistPage(process.env.ARTIST_INVENTORY_DIRECTORY, result);
    console.log(
      JSON.stringify({ anchor: result.anchor, offset: result.offset, count: result.count, next: result.next, states: result.rows.map(row => row.state) })
    );
  } else console.log(JSON.stringify(result, null, 2));
  if (result.rows.some(row => row.state !== 'matched')) process.exitCode = 2;
}

main().catch(() => {
  console.error('Artist inventory failed. Check the reviewed deployment, deployer address, finalized RPC and page anchor.');
  process.exitCode = 1;
});
