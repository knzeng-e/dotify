import { isDeepStrictEqual } from 'node:util';
import type { HardhatRuntimeEnvironment } from 'hardhat/types';
import {
  encodeFunctionData,
  getAddress,
  keccak256,
  sliceHex,
  toEventSelector,
  toFunctionSelector,
  zeroAddress,
  zeroHash,
  type Abi,
  type Address,
  type Hex,
  type PublicClient
} from 'viem';
import { inspectArtistAt } from './artistInventory';
import { freshArtifactInventory } from './freshDeployment';
import { hashCanonical } from './registryUpgrade';
import type { SmartRuntimeDeployments } from './smartRuntime';

// Review the storage layouts and delegatecall privileges again before changing
// this pin. It covers creation code for SmartRuntime and the ten factory,
// directory, initializer and pallet artifacts in freshArtifactInventory order.
const generation = '0x066b98d567f483bfc59e173985d2d3961272b2beb3f06ebf3a91df5d385e4b55';
const selector = toFunctionSelector('musicRegUpdateMetadata(bytes32,string,string,string,string)');
const cutEvent = toEventSelector('DiamondCut((address,uint8,bytes4[])[],address,bytes)');

export type MetadataTarget = {
  chainId: number;
  deployer: Address;
  deployment: SmartRuntimeDeployments;
  artist: Address;
  runtime: Address;
};

function requireLocal(hre: HardhatRuntimeEnvironment, target: MetadataTarget) {
  const { name, config } = hre.network;
  if (name !== 'hardhat' || !('mining' in config) || config.forking?.enabled || config.chainId !== 31337 || target.chainId !== 31337)
    throw new Error('Only the unforked in-process Hardhat network is supported');
}

type Anchor = Readonly<{ number: bigint; hash: Hex }>;
const validHash = (hash: Hex) => typeof hash === 'string' && /^0x[0-9a-f]{64}$/i.test(hash) && hash !== zeroHash;

async function canonical(client: PublicClient, anchor: Anchor) {
  const block = await client.getBlock({ blockNumber: anchor.number });
  if (block.number !== anchor.number || block.hash !== anchor.hash) throw new Error('Block is no longer canonical');
}

async function heads(hre: HardhatRuntimeEnvironment, client: PublicClient, target: MetadataTarget) {
  requireLocal(hre, target);
  const local = (await hre.network.provider.request({ method: 'hardhat_metadata' })) as {
    instanceId: Hex;
    chainId: number;
    forkedNetwork?: unknown;
    latestBlockHash: Hex;
    latestBlockNumber: number;
  };
  if (
    local.forkedNetwork ||
    !validHash(local.instanceId) ||
    local.chainId !== target.chainId ||
    (await client.getChainId()) !== target.chainId ||
    (await hre.network.provider.request({ method: 'hardhat_getAutomine' })) !== true
  )
    throw new Error('Hardhat network or automining changed');
  const read = async (blockTag: 'finalized' | 'latest') => {
    const { number, hash } = await client.getBlock({ blockTag });
    if (typeof number !== 'bigint' || number < 0n || !validHash(hash)) throw new Error('Unavailable block');
    const anchor = Object.freeze({ number, hash });
    await canonical(client, anchor);
    return anchor;
  };
  const finalized = await read('finalized');
  const latest = await read('latest');
  if (finalized.number > latest.number || latest.hash !== local.latestBlockHash || latest.number !== BigInt(local.latestBlockNumber))
    throw new Error('Inconsistent finalized and current blocks');
  return { instance: local.instanceId, finalized, latest };
}

type Context = { hre: HardhatRuntimeEnvironment; client: PublicClient; target: MetadataTarget; data: Hex };

async function inspect(ctx: Context, blockNumber: bigint, expected: 'metadata-available' | 'matched') {
  const { hre, client, target, data } = ctx;
  const { deployment, chainId } = target;
  const { row, modules } = await inspectArtistAt(hre, client, target, blockNumber);
  const { artist, runtime, admin } = row;
  if (row.state !== expected || !admin || row.offeredAdmin) throw new Error(`Expected ${expected}, found ${row.state}`);
  const metadata = modules.find(module => module.key === 'metadataPallet');
  if (!metadata || metadata.selectors.length !== 1 || metadata.selectors[0] !== selector) throw new Error('Unknown metadata selector');
  const { codeHash, address: implementation } = metadata;
  if (
    expected === 'metadata-available' &&
    row.simulation?.fingerprint !==
      hashCanonical({
        chainId,
        directory: deployment.directory,
        artist,
        runtime,
        admin,
        codeHash,
        data,
        value: '0'
      })
  )
    throw new Error('Simulation did not cover this exact Add');
  const abi = (await hre.artifacts.readArtifact('ArtistRuntimeFactory')).abi as Abi;
  const read = (functionName: string) => client.readContract({ address: deployment.factory, abi, functionName, args: [artist], blockNumber });
  if ((await read('pendingRuntimeOf')) !== zeroAddress || (await read('pendingRuntimeStageOf')) !== 0) throw new Error('Unresolved factory bootstrap');
  const code = await client.getCode({ address: admin, blockNumber });
  if (code && code !== '0x') throw new Error('Contract administration requires separate review');
  return { artist, runtime, admin, implementation, codeHash, catalog: hashCanonical(modules) };
}

async function observe(ctx: Context, expected: 'metadata-available' | 'matched', receipt?: Anchor) {
  const { hre, client, target } = ctx;
  const before = await heads(hre, client, target);
  const runtime = keccak256((await hre.artifacts.readArtifact('SmartRuntime')).bytecode as Hex);
  const hashes = await freshArtifactInventory(hre);
  if (hashCanonical({ runtime, hashes }) !== generation) throw new Error('Unreviewed code or storage generation');
  const evidence = await inspect(ctx, before.latest.number, expected);
  for (const height of new Set([before.finalized.number, receipt?.number])) {
    if (height !== undefined && height !== before.latest.number && !isDeepStrictEqual(await inspect(ctx, height, expected), evidence))
      throw new Error('Inconsistent installed modules or administrator');
  }
  if (receipt) await canonical(client, receipt);
  const nonce = await client.getTransactionCount({ address: evidence.admin, blockNumber: before.latest.number });
  if (!Number.isSafeInteger(nonce) || nonce < 0 || (await client.getTransactionCount({ address: evidence.admin, blockTag: 'pending' })) !== nonce)
    throw new Error('Unresolved administrator nonce');
  if (!isDeepStrictEqual(before, await heads(hre, client, target))) throw new Error('Chain changed during inspection');
  return { ...before, ...evidence, nonce };
}

type Observation = Awaited<ReturnType<typeof observe>>;

// The only writer lives in the test fixture. It uses automining with exactly
// one transaction in the next block. This lets a lost acknowledgement recover
// by direct read without a log scan or a second submission.
async function reconcile(ctx: Context, reviewed: Observation, acknowledgement?: Hex) {
  const { client, hre, target, data } = ctx;
  const { admin, runtime, latest, nonce } = reviewed;
  const now = await heads(hre, client, target);
  if (now.instance !== reviewed.instance || now.finalized.number < reviewed.finalized.number || now.latest.number < latest.number)
    throw new Error('Reviewed chain changed');
  await canonical(client, reviewed.finalized);
  await canonical(client, latest);
  if (now.latest.number === latest.number) return { state: 'pending' } as const;
  const number = latest.number + 1n;
  const block = await client.getBlock({ blockNumber: number, includeTransactions: true });
  const [tx] = block.transactions;
  if (
    block.number !== number ||
    block.parentHash !== latest.hash ||
    !validHash(block.hash) ||
    block.transactions.length !== 1 ||
    !validHash(tx.hash) ||
    (acknowledgement !== undefined && tx.hash !== acknowledgement) ||
    tx.blockHash !== block.hash ||
    tx.blockNumber !== number ||
    tx.transactionIndex !== 0 ||
    tx.chainId !== target.chainId ||
    tx.type !== 'eip1559' ||
    tx.nonce !== nonce ||
    getAddress(tx.from) !== admin ||
    !tx.to ||
    getAddress(tx.to) !== runtime ||
    tx.value !== 0n ||
    tx.input !== data
  )
    throw new Error('Transaction does not match the reviewed Add');
  const receipt = await client.getTransactionReceipt({ hash: tx.hash });
  const [log] = receipt.logs;
  if (
    receipt.status !== 'success' ||
    receipt.transactionHash !== tx.hash ||
    receipt.blockNumber !== number ||
    receipt.blockHash !== block.hash ||
    receipt.transactionIndex !== 0 ||
    getAddress(receipt.from) !== admin ||
    !receipt.to ||
    getAddress(receipt.to) !== runtime ||
    receipt.logs.length !== 1 ||
    log.removed !== false ||
    log.logIndex !== 0 ||
    log.transactionIndex !== 0 ||
    log.transactionHash !== tx.hash ||
    log.blockHash !== block.hash ||
    log.blockNumber !== number ||
    getAddress(log.address) !== runtime ||
    log.topics.length !== 1 ||
    log.topics[0] !== cutEvent ||
    log.data !== sliceHex(data, 4)
  )
    throw new Error('Receipt does not prove the reviewed Add');
  if (now.finalized.number < number) return { state: 'pending', transactionHash: tx.hash } as const;
  const installed = await observe(ctx, 'matched', { number, hash: block.hash });
  if (installed.instance !== reviewed.instance || installed.finalized.number < number || installed.admin !== admin || installed.catalog !== reviewed.catalog)
    throw new Error('Finalized installation does not match the review');
  return { state: 'finalized', transactionHash: tx.hash, block: installed.finalized } as const;
}

/**
 * Cooperative local rehearsal, not proof of wallet consent. No signer,
 * transaction adapter, inventory export or serialized approval is accepted.
 * A decision consumes this review before any asynchronous work. Once pending,
 * the only remaining operation is a read. No durable restart journal.
 */
export async function reviewMetadataAdd(hre: HardhatRuntimeEnvironment, trusted: MetadataTarget, clock = Date.now) {
  const target = structuredClone(trusted);
  requireLocal(hre, target);
  const { chainId, deployment, deployer } = target;
  const client = await hre.viem.getPublicClient({ cacheTime: 0 });
  const data = encodeFunctionData({
    abi: (await hre.artifacts.readArtifact('IDiamondCut')).abi as Abi,
    functionName: 'diamondCut',
    args: [[{ facetAddress: deployment.pallets.metadataPallet, action: 0, functionSelectors: [selector] }], zeroAddress, '0x']
  });
  const ctx = { hre, target, client, data };
  const reviewed = await observe(ctx, 'metadata-available');
  const issuedAt = clock();
  const expiresAt = issuedAt + 60_000;
  function checkTime() {
    const now = clock();
    if (!Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now) || now < issuedAt || now >= expiresAt) throw new Error('Review expired');
  }
  checkTime();
  const proposal = Object.freeze({
    ...reviewed,
    chainId,
    deployer,
    directory: deployment.directory,
    factory: deployment.factory,
    nativeTokenDecimals: deployment.nativeTokenDecimals,
    generation,
    selector,
    action: 'Add',
    initializer: 'none',
    value: 0n,
    data,
    expiresAt,
    effect: 'The original artist can correct a title, description and metadata reference. This installation changes no recording, listening terms or payments.',
    risk: 'The new code runs by delegatecall with access to all runtime storage, including royalties and claims.'
  });
  let consumed = false;
  async function decide(choice: 'approve-metadata-add' | 'reject', account: Address, seen: typeof proposal) {
    if (consumed) throw new Error('Review already consumed');
    consumed = true;
    if (choice === 'reject') return { state: 'rejected' } as const;
    if (choice !== 'approve-metadata-add' || seen !== proposal || getAddress(account) !== reviewed.admin)
      throw new Error('Explicit approval of this proposal by the current administrator is required');
    checkTime();
    if (!isDeepStrictEqual(await observe(ctx, 'metadata-available'), reviewed)) throw new Error('Review changed');
    checkTime();
    let known: Hex | undefined;
    let reading = false;
    async function readBack(hash?: Hex) {
      if (reading) throw new Error('Reconciliation already in progress');
      if (hash !== undefined && (!validHash(hash) || (known && known !== hash))) throw new Error('Conflicting acknowledgement');
      reading = true;
      try {
        // An acknowledgement constrains this attempt. Only the canonical
        // child transaction and its exact successful receipt can bind retries.
        const result = await reconcile(ctx, reviewed, known ?? hash);
        if (result.transactionHash) known = result.transactionHash;
        return result;
      } finally {
        reading = false;
      }
    }
    return Object.freeze({ state: 'pending', readBack } as const);
  }
  return Object.freeze({ proposal, decide });
}
