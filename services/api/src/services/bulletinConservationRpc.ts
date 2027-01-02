// One finalized, read-only metadata snapshot. The chosen RPC is trusted for
// canonical chain data; this is not a light client or a payload availability test.
import assert from 'node:assert/strict';
import { AccountId, Bytes, Option, u32 } from '@polkadot-api/substrate-bindings';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { bulletinBytes, bulletinHex, createBulletinCodecs } from './bulletinReceipt.js';
import { conservationPlanSchema, conservationSnapshotSchema, type ConservationPlan, type ConservationSnapshot } from './bulletinConservation.js';
import { assessRenewalAccount, remainingRenewalBytes } from './bulletinRenewalCheck.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { createDeadline } from './deadline.js';
import type { BulletinRpc } from './bulletinTransport.js';

const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const hash = z.string().regex(/^0x[0-9a-f]{64}$/);
const opaque = Option(Bytes());
const methods = new Set(['chain_getBlockHash', 'chain_getFinalizedHead', 'chain_getHeader', 'state_call', 'state_getStorage']);

export async function readBulletinConservation(input: unknown, request: BulletinRpc, signal: AbortSignal): Promise<ConservationSnapshot> {
  return (await inspectInventory(conservationPlanSchema.parse(input), request, signal)).snapshot;
}

// The operator's two terms begin at the finalized observation. A long
// scan, or a workstation clock on the next day, must not move that date.
async function finalizedTime({ snapshot, codecs, rpc }: Awaited<ReturnType<typeof inspectInventory>>) {
  const clock = codecs.builder.buildStorage('Timestamp', 'Now');
  const bytes = bulletinBytes(await rpc('state_getStorage', [clock.keys.enc(), snapshot.blockHash]), 8);
  assert.equal(bytes.length, 8, 'Expected a Bulletin millisecond timestamp');
  const value = clock.value.dec(bytes);
  assert.ok(typeof value === 'bigint' && value > 0n && value <= BigInt(Number.MAX_SAFE_INTEGER), 'Invalid Bulletin block time');
  assert.deepEqual(clock.value.enc(value), bytes, 'Malformed Bulletin block time');
  return Number(value);
}

function forPayer(inventory: ConservationPlan, account: string) {
  assertRenewalAccount(account);
  return { ...inventory, identity: { ...inventory.identity, account } };
}

export async function readTimedRenewal(input: unknown, account: string, request: BulletinRpc, signal: AbortSignal) {
  const inventory = conservationPlanSchema.parse(input);
  const plan = forPayer(inventory, account);
  const sample = await inspectInventory(plan, request, signal);
  const blockTime = await finalizedTime(sample);
  const { snapshot, codecs, rpc, retention } = sample;
  const read = { ...(await assessRenewalAccount(inventory.identity.account, plan, snapshot, codecs, rpc, signal)), retention };
  return { read, blockTime };
}

// A provider can advance monotonically while still returning old blocks.
export async function readTimedConservation(input: unknown, request: BulletinRpc, signal: AbortSignal) {
  const sample = await inspectInventory(conservationPlanSchema.parse(input), request, signal);
  return { snapshot: sample.snapshot, blockTime: await finalizedTime(sample) };
}

export function assertRenewalAccount(account: string) {
  const ss58 = AccountId(42);
  assert.ok(account.length <= 64 && ss58.dec(ss58.enc(account)) === account, 'Expected a public SS58 address (prefix 42)');
}

// Evaluate the proposed payer in isolation. Keep the saved inventory and its
// existing reserve intact. This check grants no authority to use that account.
// The wallet path pins its reviewed v16 runtime before inspecting storage.
type ReviewedMetadata = { version: 16; verify: (bytes: Uint8Array) => void };
export async function checkBulletinRenewal(
  input: unknown,
  account: string,
  request: BulletinRpc,
  signal: AbortSignal,
  options?: ReviewedMetadata | { activeTerms: ReadonlyMap<string, number> }
) {
  const reviewed = options && 'version' in options ? options : undefined;
  const activeTerms = options && 'activeTerms' in options ? options.activeTerms : undefined;
  const inventory = conservationPlanSchema.parse(input);
  const plan = forPayer(inventory, account);
  const { snapshot, codecs, rpc, retention } = await inspectInventory(plan, request, signal, reviewed);
  return { ...(await assessRenewalAccount(inventory.identity.account, plan, snapshot, codecs, rpc, signal, activeTerms)), retention };
}

// A first publication has no CIDs yet. Read only the account and chain limits.
// The ordinary inventory and renewal reports still require a nonempty graph.
export async function readArtistGrant(account: string, request: BulletinRpc, signal: AbortSignal) {
  assertRenewalAccount(account);
  const identity = { account, genesis: BULLETIN_MEDIA_GENESIS };
  const { snapshot, codecs, rpc, retention } = await inspectInventory({ identity, sources: [] }, request, signal);
  const remaining = await remainingRenewalBytes(codecs, rpc, snapshot.blockHash);
  return {
    genesis: identity.genesis,
    renewalAccount: account,
    head: snapshot.head,
    blockHash: snapshot.blockHash,
    retention,
    authorization: snapshot.authorization,
    grantAbsent: snapshot.authorizationAbsent === true,
    remainingChainRenewBytes: remaining.toString()
  };
}

async function inspectInventory(
  plan: Pick<z.infer<typeof conservationPlanSchema>, 'identity' | 'sources'>,
  request: BulletinRpc,
  signal: AbortSignal,
  reviewed?: ReviewedMetadata
) {
  const rpc = async (method: string, params: unknown[]) => {
    assert.ok(methods.has(method), 'Conservation RPC method is not read-only');
    signal.throwIfAborted();
    const { signal: deadline, dispose } = createDeadline(signal, 10_000);
    let abort: () => void = () => undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(() => {
          deadline.throwIfAborted();
          return request(method, params, deadline);
        }),
        new Promise<never>((_, reject) => {
          abort = () => reject(deadline.reason);
          deadline.addEventListener('abort', abort, { once: true });
          if (deadline.aborted) abort();
        })
      ]);
    } finally {
      deadline.removeEventListener('abort', abort);
      dispose();
    }
  };
  assert.equal(hash.parse(await rpc('chain_getBlockHash', [0])), plan.identity.genesis, 'Wrong conservation genesis');
  const at = hash.parse(await rpc('chain_getFinalizedHead', []));
  const header = z.object({ number: z.string().regex(/^0x[0-9a-f]+$/) }).parse(await rpc('chain_getHeader', [at]));
  const head = integer.parse(Number(BigInt(header.number)));
  const encoded = bulletinBytes(await rpc('state_call', ['Metadata_metadata_at_version', bulletinHex(u32.enc(reviewed?.version ?? 15)), at]), 1024 * 1024 + 8);
  const metadata = opaque.dec(encoded);
  assert.ok(metadata, 'Conservation requires metadata v' + (reviewed?.version ?? 15));
  assert.deepEqual(opaque.enc(metadata), encoded, 'Malformed metadata envelope');
  reviewed?.verify(Uint8Array.from(metadata));
  const codecs = createBulletinCodecs(metadata);
  const { builder } = codecs;
  const storage = async (name: string, args: unknown[]) => {
    const entry = builder.buildStorage('TransactionStorage', name);
    const value = await rpc('state_getStorage', [entry.keys.enc(...args), at]);
    if (value === null) return null;
    const bytes = bulletinBytes(value, 2 * 1024 * 1024);
    const decoded = entry.value.dec(bytes);
    assert.deepEqual(entry.value.enc(decoded), bytes, 'Malformed conservation storage');
    return decoded;
  };
  // Failure to establish retention/runtime metadata invalidates the whole run.
  const retention = integer.min(1).parse(await storage('RetentionPeriod', []));
  let authorization: ConservationSnapshot['authorization'] = null;
  let authorizationAbsent = false;
  try {
    const entry = builder.buildRuntimeCall('BulletinTransactionStorageApi', 'account_authorization');
    const bytes = bulletinBytes(
      await rpc('state_call', ['BulletinTransactionStorageApi_account_authorization', bulletinHex(entry.args.enc([plan.identity.account])), at]),
      65536
    );
    const value = entry.value.dec(bytes);
    assert.deepEqual(entry.value.enc(value), bytes, 'Malformed conservation authorization');
    // The runtime can return None even while an expired grant remains in raw
    // storage. Only an explicit None is evidence of no current permission.
    if (value === undefined) authorizationAbsent = true;
    else {
      const auth = z
        .object({
          expires_at: integer,
          transactions_allowance: integer,
          transactions_used: integer,
          bytes_allowance: z.bigint().nonnegative(),
          bytes_used: z.bigint().nonnegative(),
          bytes_permanent_used: z.bigint().nonnegative()
        })
        .parse(value);
      assert.ok(
        auth.transactions_used <= auth.transactions_allowance && auth.bytes_used <= auth.bytes_allowance && auth.bytes_permanent_used <= auth.bytes_allowance
      );
      authorization = {
        expiresAt: auth.expires_at,
        remainingTransactions: auth.transactions_allowance - auth.transactions_used,
        remainingStoreBytes: (auth.bytes_allowance - auth.bytes_used).toString(),
        remainingRenewBytes: (auth.bytes_allowance - auth.bytes_permanent_used).toString()
      };
    }
  } catch {
    signal.throwIfAborted(); /* Missing or unreadable permission is critical, never healthy. */
  }

  const observations: ConservationSnapshot['observations'] = {};
  const cids = [...new Set(plan.sources.flatMap(source => source.blocks.map(block => block.cid)))];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, cids.length) }, async () => {
      while (next < cids.length) {
        signal.throwIfAborted();
        const cid = cids[next++];
        try {
          const parsed = CID.parse(cid),
            digest = bulletinHex(parsed.multihash.digest);
          const position = await storage('TransactionByContentHash', [digest]);
          if (position === null) {
            observations[cid] = { state: 'missing' };
            continue;
          }
          const [block, index] = z.tuple([integer, integer]).parse(position);
          assert.ok(block <= head, 'Unfinalized position');
          const entries = await storage('Transactions', [block]);
          assert.ok(Array.isArray(entries) && entries.length <= 4096 && entries[index], 'Missing storage metadata');
          const info = entries[index];
          assert.equal(bulletinHex(info.content_hash), digest);
          assert.equal(info.hashing?.type, parsed.multihash.code === 0x12 ? 'Sha2_256' : 'Blake2b256');
          assert.equal(BigInt(info.cid_codec), BigInt(parsed.code));
          observations[cid] = {
            state: 'present',
            cid,
            bytes: integer
              .min(1)
              .max(1024 * 1024)
              .parse(info.size),
            block,
            index,
            expiresAt: integer.parse(block + retention)
          };
        } catch {
          signal.throwIfAborted();
          observations[cid] = { state: 'unavailable' };
        }
      }
    })
  );
  const snapshot = conservationSnapshotSchema.parse({
    schema: 'dotify.bulletin.conservation-snapshot.v1',
    identity: plan.identity,
    head,
    blockHash: at,
    authorization,
    ...(authorizationAbsent ? { authorizationAbsent: true } : {}),
    observations
  });
  return { snapshot, codecs, rpc, retention };
}
