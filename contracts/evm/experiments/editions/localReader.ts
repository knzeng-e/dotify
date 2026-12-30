// Hardhat adapter for the exercise. Resolve all ownership facts at one local
// block and reject a replaced head. A local block is not public-chain finality.
import assert from 'node:assert/strict';
import hre from 'hardhat';
import { type Address, type Hex } from 'viem';
import { address, ref, type Offer } from './orderTerms';
import type { Check, Selection } from './privateDelivery';
import type { Sources } from './privateOrders';

type Block = { height: bigint; blockHash: Hex };
type Registry = {
  // Validate the current price, version and each accepted beneficiary.
  offer: (revision: Hex, block: Block) => Promise<Offer | null>;
  recording: (track: Hex, block: Block) => Promise<{ active: boolean; bytes: number; master?: Hex }>;
  proof: (holder: Address, block: Block) => Promise<Check['proof']>;
};
export type Ownership = { artist: Address; runtime: Address; contract: Address; edition: Hex; holder: Address; copy: bigint; version: bigint };
export type HolderReader = (holder: Address, copy: bigint) => Promise<Ownership>;
export async function localReader(contract: Address, registry: Registry): Promise<Omit<Sources, 'payment'> & { owner: HolderReader }> {
  address(contract);
  assert.equal(hre.network.name, 'hardhat');
  const publicClient = await hre.viem.getPublicClient();
  assert.equal(await publicClient.getChainId(), 31337);
  const copies = await hre.viem.getContractAt('ArtistCopies', contract);
  async function snapshot<T>(action: (block: Block) => Promise<T>) {
    const block = await publicClient.getBlock({ blockTag: 'latest' });
    const result = await action({ height: block.number, blockHash: block.hash });
    assert.equal((await publicClient.getBlock({ blockTag: 'latest' })).hash, block.hash, 'New local head, check again');
    return result;
  }

  return {
    owner: async (holder, copy) =>
      snapshot(async block => {
        const at = { blockNumber: block.height };
        const [artist, runtime, edition, version, balance] = await Promise.all([
          copies.read.artist(at),
          copies.read.runtime(at),
          copies.read.editionOf([copy], at),
          copies.read.ownershipVersion([copy], at),
          copies.read.balanceOf([holder, copy], at)
        ]);
        assert.ok(balance === 1n && typeof version === 'bigint', 'Not a current holder');
        ref(edition);
        return {
          contract,
          holder,
          copy,
          edition,
          version,
          artist: String(artist).toLowerCase() as Address,
          runtime: String(runtime).toLowerCase() as Address
        };
      }),
    approved: async (which, revision) =>
      snapshot(async block => {
        assert.equal(contract, which);
        const offer = await registry.offer(revision, block);
        if (!offer) return null;
        const at = { blockNumber: block.height };
        const [artist, runtime] = await Promise.all([copies.read.artist(at), copies.read.runtime(at)]);
        assert.ok(
          offer.contract === contract &&
            offer.revision === revision &&
            String(artist).toLowerCase() === offer.artist &&
            String(runtime).toLowerCase() === offer.runtime
        );
        if (offer.kind === 'purchase' || offer.kind === 'extend') {
          const id = offer.edition;
          ref(id);
          const [listed, exists] = (await copies.read.editions([id], at)) as [boolean, boolean];
          if (!exists || (offer.kind === 'purchase' && (!listed || (await copies.read.purchasedTrackCount([id], at)) !== BigInt(offer.lines.length))))
            return null;
          for (const row of offer.lines) {
            const [included, tier] = await Promise.all([copies.read.included([id, row.track], at), copies.read.requiredTier([id, row.track], at)]);
            if (included !== true || tier !== row.proof) return null;
          }
        }
        for (const row of offer.lines) if ((await registry.recording(row.track, block)).active !== true) return null;
        return offer;
      }),
    readCopy: async ({ holder, copy, track }: Selection) =>
      snapshot(async block => {
        const at = { blockNumber: block.height };
        const edition = (await copies.read.editionOf([copy], at)) as Hex;
        ref(edition);
        const [version, covered, tier, file] = await Promise.all([
          copies.read.ownershipVersion([copy], at),
          copies.read.covers([holder, copy, track], at),
          copies.read.requiredTier([edition, track], at),
          registry.recording(track, block)
        ]);
        assert.ok(typeof version === 'bigint' && typeof tier === 'number' && [0, 1, 2].includes(tier) && typeof covered === 'boolean');
        const proof = covered && file.active && tier !== 0 ? await registry.proof(holder, block) : undefined;
        return {
          ...block,
          network: 31337,
          contract,
          version,
          edition,
          covered,
          available: file.active,
          bytes: file.bytes,
          master: file.master,
          minimum: tier,
          proof
        };
      }),
    outcome: async (which, order) =>
      snapshot(async block => {
        assert.equal(contract, which);
        const at = { blockNumber: block.height };
        const [copy, buyer, voided] = (await copies.read.outcome([order], at)) as [bigint, Address, boolean];
        if ((await copies.read.settled([order], at)) !== true) return { kind: 'unknown' as const };
        const base = { network: 31337, final: true, contract, order, copy };
        if (voided) {
          assert.ok(copy === 0n && /^0x0{40}$/.test(buyer));
          return { ...base, kind: 'void' as const, recipient: null, edition: null };
        }
        const edition = (await copies.read.editionOf([copy], at)) as Hex;
        ref(edition);
        return { ...base, kind: 'issued' as const, recipient: buyer.toLowerCase() as Address, edition };
      })
  };
}
