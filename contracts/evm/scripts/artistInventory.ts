import type { HardhatRuntimeEnvironment } from 'hardhat/types';
import {
  concatHex,
  encodeFunctionData,
  getAddress,
  isAddress,
  keccak256,
  padHex,
  stringToHex,
  toHex,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
  type PublicClient
} from 'viem';
import { inspectInstalledSystem } from './freshDeployment';
import { hashCanonical, registrySelectorsFromAbi } from './registryUpgrade';
import { PALLET_CONTRACTS, type SmartRuntimeDeploymentRecord } from './smartRuntime';

// Reconstruct the selector and authority slots from the reviewed LibDiamond
// and LibRuntimeArtist layouts. A loupe is itself an upgradable facet.
const diamond = keccak256(stringToHex('dotify.contract.storage'));
const identity = keccak256(stringToHex('dotify.runtime.artist.storage'));
const price = keccak256(stringToHex('dotify.runtime.native-price.storage'));
const mask = (1n << 160n) - 1n;
const word = (value: bigint) => toHex(value, { size: 32 });
const ownerSlot = word(BigInt(diamond) + 4n);
const pendingSlot = word(BigInt(diamond) + 5n);
const routeSlot = (selector: Hex) => keccak256(concatHex([padHex(selector, { dir: 'right', size: 32 }), diamond]));
const facetSlot = (facet: Address) => keccak256(concatHex([padHex(facet, { size: 32 }), word(BigInt(diamond) + 1n)]));
const addressOf = (value: bigint) => getAddress(toHex(value & mask, { size: 20 }));

export type InventoryInput = {
  chainId: number;
  deployer: Address;
  deployment: SmartRuntimeDeploymentRecord;
  offset: number;
  limit: number;
  // Continue a scan only against the exact finalized snapshot it started on.
  anchor?: { number: string; hash: Hex };
};

function address(value: unknown): Address {
  if (typeof value !== 'string' || !isAddress(value) || value.toLowerCase() === zeroAddress) throw new Error('Invalid runtime address');
  return getAddress(value);
}

async function snapshot(client: PublicClient, { chainId, anchor, offset, limit }: InventoryInput) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20 || !Number.isSafeInteger(offset) || offset < 0 || (offset > 0 && !anchor))
    throw new Error('Invalid page or missing inventory anchor');
  if (!Number.isSafeInteger(chainId) || chainId < 1 || (await client.getChainId()) !== chainId) throw new Error('Unexpected inventory network');
  const current = await client.getBlock({ blockTag: 'finalized' });
  if (typeof current.number !== 'bigint' || current.number < 0n || !/^0x[0-9a-f]{64}$/i.test(current.hash)) throw new Error('Unavailable finalized snapshot');
  if (!anchor) return { number: current.number.toString(), hash: current.hash };
  if (
    !/^(0|[1-9][0-9]{0,19})$/.test(anchor.number) ||
    !/^0x[0-9a-f]{64}$/i.test(anchor.hash) ||
    BigInt(anchor.number) > current.number ||
    (await client.getBlock({ blockNumber: BigInt(anchor.number) })).hash !== anchor.hash
  )
    throw new Error('Inventory anchor no longer matches');
  return anchor;
}

async function catalog(hre: HardhatRuntimeEnvironment, system: Awaited<ReturnType<typeof inspectInstalledSystem>>) {
  const modules = await Promise.all(
    PALLET_CONTRACTS.map(async ([key, name]) => {
      const ref = system.implementationCodeHashes.find(entry => entry.name === name);
      if (!ref) throw new Error('Missing reviewed implementation');
      const abi = (await hre.artifacts.readArtifact(name)).abi as Abi;
      const selectors = registrySelectorsFromAbi(abi).map(x => x.selector);
      if (!selectors.length) throw new Error('Empty implementation');
      return { key, name, address: address(ref.address), codeHash: ref.codeHash, selectors };
    })
  );
  const selectors = modules.flatMap(m => m.selectors);
  if (new Set(selectors).size !== selectors.length || new Set(modules.map(m => m.address)).size !== modules.length)
    throw new Error('Overlapping module declarations');
  return modules;
}

type Modules = Awaited<ReturnType<typeof catalog>>;
type InventoryEntry = { artist: Address; runtime: Address };
type Facet = { facetAddress: Address; functionSelectors: Hex[] };
type RuntimeStatus = 'matched' | 'metadata-available' | 'pending-admin' | 'review' | 'unavailable';
type RuntimeRow = InventoryEntry & {
  state: RuntimeStatus;
  admin: Address | null;
  offeredAdmin: Address | null;
  installed: Modules[number]['key'][];
  metadata: 'installed' | 'missing' | 'unknown';
  contributions: 'installed' | 'unknown';
  // This is a local simulation fingerprint only. Never return transaction
  // bytes, acquire a signer, send a cut or turn this result into authority.
  simulation: null | { fingerprint: Hex; selector: Hex; target: Address; authority: Address; value: '0'; initializer: 'none' };
};

function refused(entry: InventoryEntry, state: 'review' | 'unavailable' = 'review'): RuntimeRow {
  return { ...entry, state, admin: null, offeredAdmin: null, metadata: 'unknown', contributions: 'unknown', installed: [], simulation: null };
}

async function inspectRuntime(
  hre: HardhatRuntimeEnvironment,
  client: PublicClient,
  input: Pick<InventoryInput, 'chainId' | 'deployment'>,
  blockNumber: bigint,
  entry: InventoryEntry,
  modules: Modules
): Promise<RuntimeRow> {
  const { artist, runtime } = entry;
  const code = await client.getCode({ address: runtime, blockNumber });
  if (!code || code === '0x' || code.toLowerCase() !== (await hre.artifacts.readArtifact('SmartRuntime')).deployedBytecode.toLowerCase()) return refused(entry);
  const read = async (contract: string, functionName: string, args: unknown[] = [], target = runtime) =>
    client.readContract({ address: target, abi: (await hre.artifacts.readArtifact(contract)).abi as Abi, functionName, args, blockNumber });
  const storage = async (slot: Hex) => {
    const data = await client.getStorageAt({ address: runtime, slot, blockNumber });
    if (!data || !/^0x[0-9a-f]{64}$/i.test(data)) throw new Error('Storage unavailable');
    return BigInt(data);
  };
  if (
    address(await read('ArtistDirectory', 'runtimeOf', [artist], input.deployment.directory)) !== runtime ||
    (await storage(identity)) !== (BigInt(artist) | (1n << 160n))
  )
    return refused(entry);
  const ownerWord = await storage(ownerSlot);
  const pendingWord = await storage(pendingSlot);
  const decimals = input.deployment.nativeTokenDecimals;
  if (
    ownerWord > mask ||
    pendingWord > mask ||
    decimals === undefined ||
    (await storage(price)) !== BigInt(decimals) ||
    (await storage(word(BigInt(price) + 1n))) !== 10n ** BigInt(18 - decimals)
  )
    return refused(entry);
  const admin = address(addressOf(ownerWord));
  const pending = addressOf(pendingWord);

  // Check storage before making calls through any mutable routing table.
  // Read at most four slots at once. The only recognized optional gap is
  // the single metadata selector, whose implementation has no initializer.
  const routes = modules.flatMap(module => module.selectors.map(selector => ({ module, selector })));
  const positions = new Map<Hex, number>();
  const optional = modules.find(m => m.key === 'metadataPallet')!;
  if (optional.selectors.length !== 1) return refused(entry);
  let missing = false;
  for (let i = 0; i < routes.length; i += 4) {
    const part = routes.slice(i, i + 4);
    const values = await Promise.all(part.map(({ selector }) => storage(routeSlot(selector))));
    for (const [index, { module, selector }] of part.entries()) {
      const raw = values[index];
      if (module === optional && raw === 0n) {
        missing = true;
        continue;
      }
      if (addressOf(raw) !== module.address || raw >> 160n >= BigInt(module.selectors.length)) return refused(entry);
      positions.set(selector, Number(raw >> 160n));
    }
  }
  const expected = modules.filter(module => !missing || module !== optional);
  // An orphaned selector array would make LibDiamond skip adding the facet
  // to the loupe even though an Add call could simulate successfully.
  const gap = facetSlot(optional.address);
  if (missing && ((await storage(gap)) !== 0n || (await storage(word(BigInt(gap) + 1n))) !== 0n)) return refused(entry);
  // Inspect the array lengths before using the dynamic loupe response.
  if ((await storage(word(BigInt(diamond) + 2n))) !== BigInt(expected.length)) return refused(entry);
  const facetArray = BigInt(keccak256(word(BigInt(diamond) + 2n)));
  const seen = new Set<Address>();
  for (const [index] of expected.entries()) {
    const installed = addressOf(await storage(word(facetArray + BigInt(index))));
    const module = expected.find(row => row.address === installed);
    if (!module || seen.has(installed)) return refused(entry);
    seen.add(installed);
    const slot = facetSlot(module.address);
    if ((await storage(slot)) !== BigInt(module.selectors.length) || (await storage(word(BigInt(slot) + 1n))) !== BigInt(index)) return refused(entry);
  }
  const facets = (await read('DiamondLoupePallet', 'facets')) as Facet[];
  if (facets.length !== expected.length) return refused(entry);
  for (const module of expected) {
    const row = facets.find(f => address(f.facetAddress) === module.address);
    if (
      !row ||
      row.functionSelectors.length !== module.selectors.length ||
      row.functionSelectors.some((selector, i) => !module.selectors.includes(selector) || positions.get(selector) !== i)
    )
      return refused(entry);
  }
  if (
    address(await read('OwnershipPallet', 'owner')) !== admin ||
    getAddress(String(await read('OwnershipPallet', 'pendingOwner'))) !== pending ||
    address(await read('OwnershipPallet', 'runtimeArtist')) !== artist ||
    Number(await read('MusicRegistryPallet', 'musicRegNativeDecimals')) !== input.deployment.nativeTokenDecimals
  )
    return refused(entry);
  const inspected: RuntimeRow = {
    ...entry,
    state: pending !== zeroAddress ? 'pending-admin' : 'matched',
    admin,
    offeredAdmin: pending === zeroAddress ? null : pending,
    metadata: missing ? 'missing' : 'installed',
    contributions: 'installed',
    installed: expected.map(m => m.key),
    simulation: null
  };
  if (!missing || pending !== zeroAddress) return inspected;

  const data = encodeFunctionData({
    abi: (await hre.artifacts.readArtifact('DiamondCutPallet')).abi as Abi,
    functionName: 'diamondCut',
    args: [[{ facetAddress: optional.address, action: 0, functionSelectors: optional.selectors }], zeroAddress, '0x']
  });
  const result = await client.call({ account: admin, to: runtime, data, blockNumber, value: 0n });
  if (result.data && result.data !== '0x') return refused(entry);
  return {
    ...inspected,
    state: 'metadata-available',
    simulation: {
      fingerprint: hashCanonical({
        chainId: input.chainId,
        directory: input.deployment.directory,
        artist,
        runtime,
        admin,
        codeHash: optional.codeHash,
        data,
        value: '0'
      }),
      selector: optional.selectors[0],
      target: optional.address,
      authority: admin,
      value: '0',
      initializer: 'none'
    }
  };
}

/** Single trusted target. The caller must pin and recheck chain and block hashes. */
export async function inspectArtistAt(
  hre: HardhatRuntimeEnvironment,
  client: PublicClient,
  input: Pick<InventoryInput, 'chainId' | 'deployer' | 'deployment'> & InventoryEntry,
  blockNumber: bigint
) {
  const system = await inspectInstalledSystem(hre, client, input.deployment, blockNumber, address(input.deployer));
  const modules = await catalog(hre, system);
  const entry = { artist: address(input.artist), runtime: address(input.runtime) };
  const row = await inspectRuntime(hre, client, input, blockNumber, entry, modules);
  return { row, modules };
}

export async function inspectArtistPage(hre: HardhatRuntimeEnvironment, client: PublicClient, input: InventoryInput) {
  const anchor = await snapshot(client, input);
  const blockNumber = BigInt(anchor.number);
  const { deployment, offset, limit } = input;
  const system = await inspectInstalledSystem(hre, client, deployment, blockNumber, address(input.deployer));
  const modules = await catalog(hre, system);
  const count = Number(system.artistCount);
  if (!Number.isSafeInteger(count) || offset > count) throw new Error('Directory page is out of bounds');
  const abi = (await hre.artifacts.readArtifact('ArtistDirectory')).abi as Abi;
  const [artists, runtimes] = (await client.readContract({
    address: deployment.directory,
    abi,
    functionName: 'artistsPage',
    args: [BigInt(offset), BigInt(limit)],
    blockNumber
  })) as [Address[], Address[]];
  const size = Math.min(limit, count - offset);
  if (artists.length !== size || runtimes.length !== size) throw new Error('Incomplete directory page');
  const entries = artists.map((a, i) => ({ artist: address(a), runtime: address(runtimes[i]) }));
  if (new Set(entries.map(e => e.artist)).size !== size || new Set(entries.map(e => e.runtime)).size !== size) throw new Error('Duplicate directory entry');
  const rows: RuntimeRow[] = [];
  for (const entry of entries) {
    try {
      rows.push(await inspectRuntime(hre, client, input, blockNumber, entry, modules));
    } catch {
      rows.push(refused(entry, 'unavailable'));
    }
  }
  const checked = await client.getBlock({ blockNumber });
  if (checked.hash !== anchor.hash || checked.number !== blockNumber || (await client.getChainId()) !== input.chainId)
    throw new Error('Network or finalized block changed during inventory');
  const observedAt = Number(checked.timestamp) * 1000;
  if (!Number.isSafeInteger(observedAt) || observedAt <= 0) throw new Error('Unknown block time');
  return {
    schema: 'dotify.artist-inventory.v1',
    chainId: input.chainId,
    anchor,
    observedAt,
    directory: address(deployment.directory),
    factory: address(deployment.factory),
    offset,
    count,
    next: offset + size < count ? offset + size : null,
    modules,
    rows
  };
}
