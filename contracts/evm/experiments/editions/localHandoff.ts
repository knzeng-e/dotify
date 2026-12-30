// Local, read-only handoff evidence. Hardhat supplies the chain history and
// a trusted fixture supplies an immutable recording view at the requested block.
// Neither constitutes finality, payment, personal proof or file authorization.
import assert from 'node:assert/strict';
import hre from 'hardhat';
import { decodeFunctionData, encodeAbiParameters, getAbiItem, keccak256, parseEventLogs, zeroHash, type Address, type Hex } from 'viem';
import type { Check, Reader } from './privateDelivery';
import * as terms from './orderTerms';

type Block = { height: bigint; blockHash: Hex };
type Original = { bytes: number; master: Hex };
type Track = { track: Hex; route: number; proof: number; active: boolean } & (
  | ({ included: true } & Original)
  | { included: false; bytes?: never; master?: never }
);
type Registry = {
  personalProof?: (holder: Address, block: Block) => Promise<Check['proof']>;
  publication: (edition: Hex, block: Block) => Promise<Hex | null>;
  recording: (track: Hex, block: Block) => Promise<{ active: boolean; proof?: number } & Partial<Original>>;
  unchanged?: (block: Block) => boolean;
};
export type HandoffState = Block & {
  contract: Address;
  artist: Address;
  runtime: Address;
  edition: Hex;
  copy: bigint;
  holder: Address;
  version: bigint;
  tracks: Track[];
};
export type HandoffEvent = Block & { tx: Hex; logIndex: number };
export type HandoffSource = {
  read: (holder: Address, copy: bigint) => Promise<HandoffState>;
  movement: (input: { from: Address; to: Address; copy: bigint; tx: Hex; after: bigint; at: Hex }) => Promise<{ state: HandoffState; event: HandoffEvent }>;
};

function participant(value: unknown) {
  const normalized = typeof value === 'string' && value.toLowerCase();
  terms.address(normalized);
  return normalized;
}

export async function localHandoff(contract: Address, registry: Registry): Promise<HandoffSource & { delivery: Reader }> {
  terms.address(contract);
  assert.equal(hre.network.name, 'hardhat');
  const client = await hre.viem.getPublicClient();
  assert.equal(await client.getChainId(), 31337);
  const copies = await hre.viem.getContractAt('ArtistCopies', contract);
  const abi = copies.abi;
  const publish = getAbiItem({ abi, name: 'publish' });
  assert.ok(publish?.type === 'function');
  const inputs = publish.inputs;
  const list = inputs[1];
  assert.ok(list.type === 'tuple[]' && 'components' in list);
  const committed = list.components.some(field => field.name === 'masterCommitment');

  async function snapshot<T>(action: (block: Block) => Promise<T>) {
    const head = await client.getBlock({ blockTag: 'latest' });
    const block = Object.freeze({ height: head.number, blockHash: head.hash });
    const result = await action(block);
    assert.equal((await client.getBlock({ blockTag: 'latest' })).hash, block.blockHash, 'New local head, check again');
    if (registry.unchanged) assert.equal(registry.unchanged(block), true, 'Recording registry changed');
    return result;
  }

  // Only direct calls to the selected fixture count. Tie the receipt and its
  // logs to the transaction in the canonical block, including historical reads.
  async function receiptAt(hash: Hex, sender: Address, block: Block) {
    terms.ref(hash);
    const receipt = await client.getTransactionReceipt({ hash });
    assert.ok(
      receipt.status === 'success' &&
        receipt.transactionHash === hash &&
        receipt.blockNumber <= block.height &&
        receipt.to?.toLowerCase() === contract &&
        receipt.from.toLowerCase() === sender,
      'Unexpected transaction'
    );
    const canonical = await client.getBlock({ blockNumber: receipt.blockNumber });
    assert.ok(canonical.hash === receipt.blockHash && canonical.transactions[receipt.transactionIndex] === hash, 'Replaced transaction');
    const logs = receipt.logs.filter(log => log.address.toLowerCase() === contract);
    for (const log of logs) assert.ok(!log.removed && log.transactionHash === hash && log.blockHash === canonical.hash && log.blockNumber === canonical.number);
    return parseEventLogs({ abi, logs, strict: true });
  }

  async function manifestAt(edition: Hex, artist: Address, runtime: Address, block: Block) {
    const hash = await registry.publication(edition, block);
    terms.ref(hash);
    const [events, tx] = await Promise.all([receiptAt(hash, artist, block), client.getTransaction({ hash })]);
    const published = events.filter(log => log.eventName === 'Published');
    assert.ok(published.length === 1 && tx.hash === hash && tx.blockHash === published[0].blockHash, 'Missing publication');
    const { functionName, args } = decodeFunctionData({ abi, data: tx.input });
    assert.ok(functionName === 'publish' && args?.length === 2);
    const [manifest, rows] = args;
    terms.ref(manifest);
    assert.ok(Array.isArray(rows) && rows.length > 0 && rows.length <= 32);
    // The published hash also binds excluded rows and their exact positions.
    // Use this build's tuple layout, including master commitments when present.
    const encoded = encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, ...inputs],
      [31337n, contract, runtime, artist, manifest, rows]
    );
    assert.equal(keccak256(encoded), edition, 'Different edition manifest');
    assert.deepEqual(published[0].args, { edition, manifest });
    return Promise.all(
      rows.map(async ({ recording: track, route, included, proofTier, masterCommitment }): Promise<Track> => {
        terms.ref(track);
        const recording = await registry.recording(track, block);
        const { active, proof } = recording;
        assert.ok(typeof active === 'boolean', 'Invalid recording');
        assert.ok((!committed && proof === undefined) || proof === 0 || proof === 1 || proof === 2, 'Unknown proof policy');
        const policy = { track, route, proof: Math.max(proofTier, proof ?? 0), active };
        // An excluded title keeps its place and policy even if another edition offers its original.
        if (!included) {
          if (committed) assert.equal(masterCommitment, zeroHash, 'Excluded recording has a file commitment');
          return { ...policy, included: false };
        }
        const { bytes, master } = recording;
        terms.ref(master);
        assert.ok(typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes > 0, 'Invalid recording');
        if (committed) {
          assert.ok('masterCommitment' in terms && typeof terms.masterCommitment === 'function');
          const expected = terms.masterCommitment(contract, track, { digest: master, size: bytes });
          assert.equal(masterCommitment, expected, 'Original differs from publication');
        }
        return { ...policy, included: true, bytes, master };
      })
    );
  }

  async function stateAt(holder: Address, copy: bigint, block: Block): Promise<HandoffState> {
    terms.address(holder);
    assert.ok(typeof copy === 'bigint' && copy > 0n && copy < 1n << 256n);
    const at = { blockNumber: block.height };
    const [issuer, origin, edition, version, balance] = await Promise.all([
      copies.read.artist(at),
      copies.read.runtime(at),
      copies.read.editionOf([copy], at),
      copies.read.ownershipVersion([copy], at),
      copies.read.balanceOf([holder, copy], at)
    ]);
    assert.ok(balance === 1n && typeof version === 'bigint', 'Not a current holder');
    const artist = participant(issuer);
    const runtime = participant(origin);
    terms.ref(edition);
    const tracks = await manifestAt(edition, artist, runtime, block);
    return { ...block, contract, artist, runtime, edition, holder, copy, version, tracks };
  }

  return {
    // The same registry and stricter tier govern file requests. Only this
    // separate, authenticated operation may ask for the new holder's proof.
    delivery: ({ holder, copy, track }) =>
      snapshot(async block => {
        const state = await stateAt(holder, copy, block);
        const item = state.tracks.find(row => row.track === track);
        assert.ok(item?.included && item.active, 'Unavailable');
        const proof = item.proof > 0 ? await registry.personalProof?.(holder, block) : undefined;
        return {
          ...block,
          network: 31337,
          contract,
          version: state.version,
          edition: state.edition,
          covered: true,
          available: item.active,
          bytes: item.bytes,
          master: item.master,
          minimum: item.proof,
          proof
        };
      }),
    read: (holder, copy) => snapshot(block => stateAt(holder, copy, block)),
    movement: ({ from, to, copy, tx, after, at }) =>
      snapshot(async block => {
        terms.address(from);
        terms.address(to);
        terms.ref(at);
        assert.ok(from !== to && typeof after === 'bigint' && after > 0n && after < block.height, 'Expected a later transfer');
        assert.equal((await client.getBlock({ blockNumber: after })).hash, at, 'Replaced acceptance block');
        const events = await receiptAt(tx, from, block);
        const matches = events.filter(({ eventName, args }) => {
          if (eventName !== 'TransferSingle' && eventName !== 'TransferBatch') return false;
          const row = args as Record<string, unknown>;
          if (participant(row.operator) !== from || participant(row.from) !== from || participant(row.to) !== to) return false;
          if (eventName === 'TransferSingle') return row.id === copy && row.value === 1n;
          const { ids, values } = row;
          if (!Array.isArray(ids) || !Array.isArray(values) || ids.length !== values.length) return false;
          const index = ids.indexOf(copy);
          return index >= 0 && ids.lastIndexOf(copy) === index && values[index] === 1n;
        });
        assert.ok(matches.length === 1 && matches[0].blockNumber > after, 'No unique matching transfer after acceptance');
        const { blockNumber: height, blockHash, logIndex } = matches[0];
        const [version, balance] = await Promise.all([
          copies.read.ownershipVersion([copy], { blockNumber: after }),
          copies.read.balanceOf([from, copy], { blockNumber: after })
        ]);
        assert.equal(balance, 1n, 'Sender did not hold this copy at acceptance');
        const state = await stateAt(to, copy, block);
        assert.ok(typeof version === 'bigint' && state.version === version + 1n, 'Copy moved again');
        return { state, event: { tx, logIndex, height, blockHash } };
      })
  };
}
