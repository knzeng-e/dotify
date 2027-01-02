import assert from 'node:assert/strict';
import { createChainAccessService, type ChainAccessServiceOptions } from '../chainAccess.js';
import type { CatalogSnapshot, CatalogMetadata } from '../catalog/index.js';
import type { Plan, Authority } from './authority.js';

export const chainId = 420420417,
  directoryAddress = '0x' + '91'.repeat(20),
  runtimeAddress = '0x' + '92'.repeat(20);
export const guarded = () => new AbortController().signal;
export const other = '0x' + '23'.repeat(20);
const defaults = { runtimeAddress, directoryAddress };
// A stateful catalog/contract stand-in. The service under test still pins
// finalized and current state and enforces its normal release/artist checks.
// Supply the two addresses from the independent synthetic enrollment.
export function authorities(p: Plan, { runtimeAddress, directoryAddress } = defaults) {
  const state = {
    active: true,
    artist: p.artistAddress,
    original: p.artistAddress,
    removed: false,
    stale: false,
    allowed: new Set<string>([p.artistAddress]),
    head: 200,
    finalizedDenied: false,
    latestDenied: false,
    tipUnavailable: false
  };
  const entries = p.works.map(w => ({
    id: runtimeAddress + ':' + w.contentHash,
    runtimeAddress,
    artistAddress: p.artistAddress,
    hash: w.contentHash,
    sourceBlock: 110,
    active: true,
    audioRef: w.audioRef,
    accessMode: 'classic',
    encrypted: true
  }));
  const snapshot = { schemaVersion: 1, chainId, directoryAddress, releases: entries, artists: [] } as unknown as CatalogSnapshot;
  const catalog = {
    getSnapshot: () => snapshot,
    getMetadata: () => ({ state: state.stale ? 'stale' : 'fresh' }) as CatalogMetadata
  };
  const id = (n: number) => '0x' + n.toString(16).padStart(64, '0');
  const rpc = {
    getBlock: async ({ blockTag }: { blockTag: string }) => {
      if (state.tipUnavailable) throw new Error('RPC offline');
      const n = state.head + Number(blockTag === 'latest');
      return { number: BigInt(n), hash: id(n) };
    },
    readContract: async ({
      functionName,
      address,
      args,
      blockHash,
      requireCanonical
    }: {
      functionName: string;
      address: string;
      args: string[];
      blockHash: string;
      requireCanonical: boolean;
    }) => {
      assert.equal(requireCanonical, true);
      assert.ok([id(state.head), id(state.head + 1)].includes(blockHash));
      if (functionName === 'runtimeOf') return address === directoryAddress && args[0] === state.artist ? runtimeAddress : null;
      assert.equal(address, runtimeAddress);
      if (functionName === 'runtimeArtist') return state.artist;
      if (functionName === 'musicAccCanAccess') {
        const denied = blockHash === id(state.head) ? state.finalizedDenied : state.latestDenied;
        return state.allowed.has(args[1].toLowerCase()) && !denied;
      }
      if (functionName === 'musicRegGetTrack') {
        const w = entries.find(x => x.hash === args[0]);
        assert.ok(w);
        return { artist: state.artist, audioRef: w.audioRef, active: state.active };
      }
      throw new Error('Unexpected read');
    }
  };
  const authority: Authority = {
    chainId,
    directoryAddress,
    access: createChainAccessService({
      catalog,
      getChainId: () => chainId,
      getDirectoryAddress: () => directoryAddress as `0x${string}`,
      getClient: (() => rpc) as unknown as ChainAccessServiceOptions['getClient']
    }),
    publication: async (runtime, hash) => {
      const w = p.works.find(i => i.contentHash === hash);
      return w && runtime === runtimeAddress
        ? { artistAddress: state.original, runtimeAddress, contentHash: hash, keyVersion: w.keyVersion, audioRef: w.audioRef, retired: state.removed }
        : null;
    }
  };
  return { state, authority };
}
