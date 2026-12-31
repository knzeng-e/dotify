// Hardhat adapter for the exercise. Resolve all ownership facts at one local
// block and reject a replaced head. A local block is not public-chain finality.
import assert from 'node:assert/strict';
import hre from 'hardhat';
import { type Address, type Hex } from 'viem';
import { address, masterCommitment, ref, type Offer, type Original } from './orderTerms';
import type { Check, Selection } from './privateDelivery';
import type { Sources } from './privateOrders';

type Block = { height: bigint; blockHash: Hex };
export enum Route {
  Single,
  Month,
  Personhood,
  Free,
  MonthOrSingle
}
type Recording = { active: boolean; route: Route; proof: 0 | 1 | 2; original: Original | null };
// The registry may live outside the contract. Give each read its own
// immutable view, then check it again after the last asynchronous block read.
type Registry = {
  unchanged: () => boolean;
  // Validate the current price, version and each accepted beneficiary.
  offer: (revision: Hex, block: Block) => Promise<Offer | null>;
  recording: (track: Hex, block: Block) => Promise<Recording>;
  proof: (holder: Address, block: Block) => Promise<Check['proof']>;
};
export type Ownership = { artist: Address; runtime: Address; contract: Address; edition: Hex; holder: Address; copy: bigint; version: bigint };
export type HolderReader = (holder: Address, copy: bigint) => Promise<Ownership>;
export async function localReader(
  contract: Address,
  openRegistry: (block: Block) => Registry
): Promise<Omit<Sources, 'payment'> & { owner: HolderReader }> {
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

  async function catalogSnapshot<T>(read: (block: Block, registry: Registry) => Promise<T>) {
    const { registry, value } = await snapshot(async block => {
      const registry = openRegistry(block);
      return { registry, value: await read(block, registry) };
    });
    assert.ok(registry.unchanged() === true, 'Offer changed, verify the catalog again');
    return value;
  }

  // Resolve a policy and its downloadable bytes at the very same block.
  // Proof may become stricter. An edition never loses its own proof floor.
  async function recordingAt(edition: Hex, track: Hex, block: Block, registry: Registry) {
    const at = { blockNumber: block.height };
    const [tier, committed, current] = await Promise.all([
      copies.read.requiredTier([edition, track], at),
      copies.read.masterOf([track], at),
      registry.recording(track, block)
    ]);
    assert.ok(typeof tier === 'number' && [0, 1, 2].includes(tier) && [0, 1, 2].includes(current.proof), 'Unknown proof policy');
    assert.ok(
      [Route.Single, Route.Month, Route.Personhood, Route.Free, Route.MonthOrSingle].includes(current.route) &&
        (current.route === Route.Personhood) === (current.proof !== 0),
      'Unknown recording policy'
    );
    const original = current.original;
    assert.ok(original && masterCommitment(contract, track, original) === committed, 'The original changed or is missing');
    return {
      available: current.active === true,
      minimum: Math.max(tier, current.proof),
      bytes: original.size,
      master: original.digest,
      sameTier: tier === current.proof,
      route: current.route
    };
  }
  async function readAt({ holder, copy, track }: Selection, block: Block, registry: Registry): Promise<Check> {
    const at = { blockNumber: block.height };
    const edition = (await copies.read.editionOf([copy], at)) as Hex;
    ref(edition);
    const [version, covered] = await Promise.all([copies.read.ownershipVersion([copy], at), copies.read.covers([holder, copy, track], at)]);
    assert.ok(typeof version === 'bigint' && covered === true, 'Unavailable');
    const file = await recordingAt(edition, track, block, registry);
    const proof = file.available && file.minimum !== 0 ? await registry.proof(holder, block) : undefined;
    return { ...block, network: 31337, contract, version, edition, covered, ...file, proof };
  }
  async function termsAt(revision: Hex, block: Block, registry: Registry) {
    const offer = structuredClone(await registry.offer(revision, block));
    if (!offer) return null;
    const at = { blockNumber: block.height };
    const [artist, runtime] = await Promise.all([copies.read.artist(at), copies.read.runtime(at)]);
    assert.ok(
      offer.contract === contract &&
        offer.revision === revision &&
        String(artist).toLowerCase() === offer.artist &&
        String(runtime).toLowerCase() === offer.runtime
    );
    return offer;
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
    approved: async offer =>
      catalogSnapshot(async (block, registry) => {
        // Check the signed rows first. Obtain current registry terms last,
        // so a revoked offer or changed split cannot survive the file reads.
        assert.equal(contract, offer.contract);
        if (offer.kind === 'extend') return null;
        const at = { blockNumber: block.height };
        if (offer.kind === 'purchase') {
          const id = offer.edition;
          ref(id);
          const [listed, exists] = (await copies.read.editions([id], at)) as [boolean, boolean];
          if (!exists || !listed || (await copies.read.purchasedTrackCount([id], at)) !== BigInt(offer.lines.length)) return null;
          for (const [index, row] of offer.lines.entries()) {
            const [track, route] = (await copies.read.purchasedTracks([id, BigInt(index)], at)) as [Hex, Route];
            if (row.track !== track) return null;
            const file = await recordingAt(id, row.track, block, registry);
            // Existing copies honor the stricter rule. A different sale needs a new edition.
            if (
              !file.available ||
              !file.sameTier ||
              file.route !== route ||
              file.minimum !== row.proof ||
              file.master !== row.original?.digest ||
              file.bytes !== row.original.size
            )
              return null;
          }
        } else {
          for (const row of offer.lines) {
            const file = await registry.recording(row.track, block);
            if (file.active !== true || (offer.kind === 'month' && (file.proof !== 0 || ![Route.Month, Route.MonthOrSingle].includes(file.route))))
              return null;
          }
        }
        return termsAt(offer.revision, block, registry);
      }),
    readCopy: async selection => catalogSnapshot((block, registry) => readAt(selection, block, registry)),
    extension: async (selection, revision) =>
      catalogSnapshot(async (block, registry) => {
        const check = await readAt(selection, block, registry);
        const offer = await termsAt(revision, block, registry);
        if (offer?.kind !== 'extend' || offer.edition !== check.edition || offer.lines.length !== 1) return null;
        const [row] = offer.lines;
        if (
          !check.available ||
          row.track !== selection.track ||
          row.proof !== check.minimum ||
          !row.original ||
          row.original.digest !== check.master ||
          row.original.size !== check.bytes
        )
          return null;
        return { offer, check };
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
