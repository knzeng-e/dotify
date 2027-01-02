// Private, on-demand observation. No signer, grant write, access verdict
// or publication retry belongs in this check.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import type { Address, Hash, PublicClient } from 'viem';
import { artistDirectoryLookupAbi } from '../../generated/artistDirectoryLookup.js';
import { runtimeArtistAbi } from '../../generated/runtimeArtist.js';
import { musicRegistryStatusAbi } from '../../generated/musicRegistryStatus.js';
import { withDeadline } from '../deadline.js';
import { observedCatalog, type CatalogObservation } from '../artistCatalogExport.js';
import { ViemCatalogChainGateway } from '../catalog/chain.js';
import { catalogSnapshotSchema } from '../catalog/types.js';
import { approvedRecording, committedRecording, listing } from './catalogApproval.js';
import { configuration, identity, type Identity, type Limits } from './ledger.js';
import type { Prepared } from './recording.js';
import type { Port } from './writer.js';

export type CatalogPort = Pick<Port, 'session' | 'registered'> & {
  client: PublicClient;
  catalog(signal: AbortSignal, deployment: Readonly<Pick<Identity, 'chainId' | 'directoryAddress'>>): Promise<CatalogObservation>;
  confirmations: number;
  pollMs?: number;
  clock?: () => number;
};
type Approval = Awaited<ReturnType<typeof approvedRecording>>;
type Observation = { status: 'unconfirmed' } | { status: 'listed' | 'waiting-for-catalog' | 'review'; checkedAt: number };
const observationLimit = 15_000;
const missing = Object.freeze({ status: 'unconfirmed' } as const);

type Header = { number: bigint; hash: Hash; timestamp: bigint };
function header(block: Header) {
  const { number, hash, timestamp } = block;
  assert.ok(
    typeof number === 'bigint' && number > 0n && number <= BigInt(Number.MAX_SAFE_INTEGER) && /^0x[0-9a-f]{64}$/i.test(hash) && BigInt(hash) !== 0n,
    'Invalid block'
  );
  assert.ok(typeof timestamp === 'bigint' && timestamp > 0n && timestamp <= BigInt(Number.MAX_SAFE_INTEGER) / 1000n, 'Invalid block time');
  return { number, hash: hash.toLowerCase() as Hash, timestamp };
}
function ordered(a: Header, b: Header) {
  assert.ok(
    a.number <= b.number && a.timestamp <= b.timestamp && (a.number === b.number ? isDeepStrictEqual(a, b) : a.hash !== b.hash),
    'Inconsistent block observations'
  );
}

async function observeRegistration(client: PublicClient, who: Identity, approval: Approval, signal: AbortSignal) {
  const directoryAddress = who.directoryAddress as Address,
    owner = who.owner as Address,
    runtime = who.runtime as Address,
    content = approval.receipt.content as Hash;
  assert.equal(await client.getChainId(), who.chainId, 'Check the configured chain');
  signal.throwIfAborted();
  const finalized = header(await client.getBlock({ blockTag: 'finalized', includeTransactions: false }));
  signal.throwIfAborted();
  const latest = header(await client.getBlock({ blockTag: 'latest', includeTransactions: false }));
  ordered(finalized, latest);
  const gateway = new ViemCatalogChainGateway({ client, rpcUrl: '', chainId: who.chainId, directoryAddress, concurrency: 2 });
  const read = async (head: Header) => {
    signal.throwIfAborted();
    const pin = { blockHash: head.hash, requireCanonical: true } as const;
    const mapped = await client.readContract({ address: directoryAddress, abi: artistDirectoryLookupAbi, functionName: 'runtimeOf', args: [owner], ...pin });
    assert.equal(mapped.toLowerCase(), runtime, 'Check the artist directory');
    signal.throwIfAborted();
    const artist = await client.readContract({ address: runtime, abi: runtimeArtistAbi, functionName: 'runtimeArtist', ...pin });
    assert.equal(artist.toLowerCase(), owner, 'Check the runtime owner');
    signal.throwIfAborted();
    const registered = await client.readContract({
      address: runtime,
      abi: musicRegistryStatusAbi,
      functionName: 'musicRegIsRegistered',
      args: [content],
      ...pin
    });
    assert.equal(registered, true, 'Registration is unconfirmed');
    const record = await gateway.readCanonicalRelease(owner, runtime, content, head.hash, signal);
    assert.ok(record.owner.toLowerCase() === owner && BigInt(record.release.registeredAtBlock) <= head.number, 'Check the registered owner and height');
    return { level: record.requiredPersonhood, registeredAt: record.release.registeredAtBlock, terms: listing(record.release) };
  };
  const settled = await read(finalized),
    current = await read(latest);
  assert.deepEqual(settled, current, 'Wait for one settled policy');
  return { settled, finalized, latest };
}

async function observeListing(port: CatalogPort, who: Identity, approval: Approval, signal: AbortSignal) {
  const { client, confirmations, pollMs = 10_000 } = port;
  assert.ok(Number.isInteger(pollMs) && pollMs >= 1000 && pollMs <= 60_000, 'Check the catalog poll interval');
  assert.ok(Number.isInteger(confirmations) && confirmations >= 0 && confirmations <= 100, 'Check the catalog configuration');
  const scope = { chainId: who.chainId, directoryAddress: who.directoryAddress, artists: [who] };
  const row = structuredClone(await port.catalog(signal, { chainId: who.chainId, directoryAddress: who.directoryAddress }));
  signal.throwIfAborted();
  const current = observedCatalog(scope, row, confirmations, pollMs);
  const base = catalogSnapshotSchema.parse(row.content);
  const { settled, latest, finalized } = await observeRegistration(client, who, approval, signal);
  assert.ok(BigInt(current.chainHeadBlock) <= latest.number, 'Catalog is ahead of the provider');
  // A fresh heartbeat alone cannot revive an old or replaced checkpoint.
  async function checkpoint(point: typeof current) {
    signal.throwIfAborted();
    const number = BigInt(point.lastIndexedBlock);
    const pin = header(await client.getBlock({ blockNumber: number, includeTransactions: false }));
    assert.ok(pin.number === number && pin.hash === point.lastIndexedBlockHash.toLowerCase(), 'Check catalog history');
    ordered(pin, latest);
    if (number <= finalized.number) ordered(pin, finalized);
    else ordered(finalized, pin);
    return pin;
  }
  const indexed = await checkpoint(current);
  if (base.lastIndexedBlock !== current.lastIndexedBlock) ordered(await checkpoint(base), indexed);
  const release = current.releases.find(r => r.id.toLowerCase() === approval.expected.id);
  const status =
    settled.level !== approval.level || !isDeepStrictEqual(settled.terms, approval.expected)
      ? 'review'
      : !release
        ? 'waiting-for-catalog'
        : release.registeredAtBlock === settled.registeredAt && isDeepStrictEqual(listing(release), approval.expected)
          ? 'listed'
          : 'unconfirmed';
  return (checkedAt: number): Observation => {
    const age = checkedAt - Number(indexed.timestamp) * 1000;
    assert.ok(
      age >= 0 && age <= 300000 && Number(latest.timestamp) * 1000 <= checkedAt && checkedAt - Number(finalized.timestamp) * 1000 <= 300000,
      'Old block observation'
    );
    observedCatalog(scope, { ...row, serverNow: checkedAt }, confirmations, pollMs);
    return status === 'unconfirmed' ? missing : { status, checkedAt };
  };
}

async function verify(root: string, artist: Identity, bounds: Limits, draft: Prepared, port: CatalogPort, signal: AbortSignal): Promise<Observation> {
  // A runtime cannot redirect a read to an off-chain gateway.
  if (port.client.ccipRead !== false || port.client.account || port.client.batch?.multicall) return missing;
  const config = configuration(root, artist, bounds);
  const { who } = config;
  const time = port.clock ?? Date.now;
  let previous = 0;
  const clock = () => {
    const now = time();
    assert.ok(Number.isSafeInteger(now) && now >= previous, 'Observation clock changed');
    previous = now;
    return now;
  };
  const started = clock();

  const session = async () => {
    signal.throwIfAborted();
    assert.deepEqual(identity.parse(await port.registered(signal)), who, 'Check the artist session');
    signal.throwIfAborted();
  };
  await session();
  const approval = await approvedRecording(config, draft, clock, signal);
  // Keep remote work outside the writer lock. Reopen the private ledger
  // afterwards so a concurrent stop or replacement invalidates the result.
  signal.throwIfAborted();
  const observation = await observeListing(port, who, approval, signal);
  await session();
  assert.deepEqual(await committedRecording(config, draft, clock), approval.receipt, 'Recording changed during confirmation');
  const now = clock();
  assert.ok(now - started <= observationLimit, 'Observation expired');
  signal.throwIfAborted();
  return observation(now);
}

export async function confirmRecordingCatalog(root: string, artist: Identity, bounds: Limits, draft: Prepared, port: CatalogPort): Promise<Observation> {
  try {
    return await withDeadline(port.session, observationLimit, async signal => {
      // End even if an injected provider ignores cancellation. Each later
      // read also checks its owner before contacting an authority.
      let interrupt!: () => void;
      const interrupted = new Promise<never>((_, reject) => {
        interrupt = () => reject(signal.reason);
        signal.addEventListener('abort', interrupt, { once: true });
      });
      try {
        return await Promise.race([verify(root, artist, bounds, draft, port, signal), interrupted]);
      } finally {
        signal.removeEventListener('abort', interrupt);
      }
    });
  } catch {
    return missing;
  }
}
