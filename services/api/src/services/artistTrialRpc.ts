// Archive reads for the small, disposable artist storage trial. Do not select
// an endpoint, load operator credentials or expose a general RPC client here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Bytes, Option, decAnyMetadata, u32, unifyMetadata } from '@polkadot-api/substrate-bindings';
import { z } from 'zod';
import { blockNumber, chainHash, type TrialReview } from './artistTrialRecord.js';
import { bulletinBytes, bulletinHex, createBulletinCodecs } from './bulletinReceipt.js';
import type { BulletinRpc } from './bulletinTransport.js';
import { withDeadline } from './deadline.js';

const header = z.object({ number: z.string().regex(/^0x[0-9a-f]{1,8}$/), parentHash: chainHash });
const grantSchema = z
  .object({
    expires_at: blockNumber,
    bytes_allowance: z.bigint().nonnegative(),
    bytes_used: z.bigint().nonnegative(),
    bytes_permanent_used: z.bigint().nonnegative(),
    transactions_allowance: blockNumber,
    transactions_used: blockNumber
  })
  .strict();
const opaque = Option(Bytes());
const checksum = '44a55ecc123ceb96aa3074e62ac1a8d2a18427c424c0506b1532cae6819014a4';

export async function trialArchive(review: TrialReview, request: BulletinRpc, owner: AbortSignal) {
  const {
    approved: { account, after },
    snapshot
  } = review;
  let calls = 0;
  const rpc = (method: string, params: unknown[]) =>
    withDeadline(owner, 10_000, async signal => {
      assert.ok(++calls <= 950);
      // The WS driver need not support aborting in-flight requests. End the
      // audit on the first timeout, and let the owner tear down the connection.
      let abort: () => void = () => {};
      try {
        return await new Promise<unknown>((resolve, reject) => {
          abort = () => reject(signal.reason);
          signal.addEventListener('abort', abort, { once: true });
          request(method, params, signal).then(resolve, reject);
        });
      } finally {
        signal.removeEventListener('abort', abort);
      }
    });
  const hash = async (height: number) => chainHash.parse(await rpc('chain_getBlockHash', [blockNumber.parse(height)]));
  const readHeader = async (at: string) => header.parse(await rpc('chain_getHeader', [at]));
  assert.equal(await hash(0), snapshot.genesis);
  const tip = chainHash.parse(await rpc('chain_getFinalizedHead', []));
  const finalHeight = Number((await readHeader(tip)).number);
  assert.ok(finalHeight >= snapshot.head);
  assert.equal(await hash(finalHeight), tip);
  assert.equal(await hash(snapshot.head), snapshot.at);
  const codes = new Map<string, string>();
  async function code(at: string) {
    if (!codes.has(at)) {
      z.object({ specVersion: z.literal(2005005) }).parse(await rpc('state_getRuntimeVersion', [at]));
      codes.set(at, chainHash.parse(await rpc('state_getStorageHash', ['0x3a636f6465', at])));
    }
    return codes.get(at)!;
  }
  const expectedCode = await code(snapshot.at);
  const encoded = bulletinBytes(await rpc('state_call', ['Metadata_metadata_at_version', bulletinHex(u32.enc(15)), snapshot.at]), 1024 * 1024 + 8);
  const metadata = opaque.dec(encoded);
  assert.ok(metadata);
  assert.deepEqual(opaque.enc(metadata), encoded);
  assert.equal(createHash('sha256').update(metadata).digest('hex'), checksum);
  const codecs = createBulletinCodecs(metadata);
  const limit = unifyMetadata(decAnyMetadata(metadata))
    .pallets.find(p => p.name === 'DataRenewal')
    ?.constants.find(c => c.name === 'MaxPermanentStorageSize');
  assert.ok(limit);
  const sharedLimit = z
    .bigint()
    .positive()
    .parse(codecs.builder.buildDefinition(limit.type).dec(bulletinBytes(limit.value, 8)));
  async function point(height: number) {
    assert.ok(height > after && height <= snapshot.head);
    const at = await hash(height);
    const { number, parentHash: parent } = await readHeader(at);
    assert.equal(Number(number), height);
    assert.equal(await hash(height - 1), parent);
    assert.equal(await code(at), expectedCode);
    assert.equal(await code(parent), expectedCode);
    return { height, at, parent };
  }
  const storage = async (at: string, pallet: string, name: string, ...args: unknown[]): Promise<unknown> => {
    const entry = codecs.builder.buildStorage(pallet, name);
    const value = await rpc('state_getStorage', [entry.keys.enc(...args), at]);
    if (value === null) return null;
    const bytes = bulletinBytes(value, 2 * 1024 * 1024);
    if (name === 'Events') return codecs.decodeEvents(bytes);
    const result = entry.value.dec(bytes);
    assert.deepEqual(entry.value.enc(result), bytes);
    return result;
  };
  const runtime = async (at: string, api: string, method: string, ...args: unknown[]): Promise<unknown> => {
    const entry = codecs.builder.buildRuntimeCall(api, method);
    const bytes = bulletinBytes(await rpc('state_call', [api + '_' + method, bulletinHex(entry.args.enc(args)), at]), 65536);
    const value = entry.value.dec(bytes);
    assert.deepEqual(entry.value.enc(value), bytes);
    return value;
  };
  const counters = async (at: string, height: number) => {
    const g = grantSchema.parse(await runtime(at, 'BulletinTransactionStorageApi', 'account_authorization', account));
    const nonce = blockNumber.parse(await runtime(at, 'AccountNonceApi', 'account_nonce', account));
    assert.ok(
      g.expires_at > height &&
        g.transactions_allowance >= g.transactions_used &&
        g.bytes_allowance >= g.bytes_used &&
        g.bytes_allowance >= g.bytes_permanent_used
    );
    return { ...g, nonce };
  };
  async function body(at: string, height: number, index: number) {
    const value = await rpc('chain_getBlock', [at]);
    const { block } = z.object({ block: z.object({ header, extrinsics: z.array(z.unknown()).max(8192) }) }).parse(value);
    assert.equal(Number(block.header.number), height);
    assert.equal(block.header.parentHash, await hash(height - 1));
    return bulletinBytes(block.extrinsics[index], 4096);
  }
  return {
    point,
    codecs,
    counters,
    body,
    storage,
    period: async (at: string) => blockNumber.positive().parse(await storage(at, 'TransactionStorage', 'RetentionPeriod')),
    shared: async (at: string) => {
      // PermanentStorageUsed is ValueQuery with zero default in this metadata.
      const spent = z
        .bigint()
        .nonnegative()
        .parse((await storage(at, 'DataRenewal', 'PermanentStorageUsed')) ?? 0n);
      assert.ok(spent <= sharedLimit);
      return sharedLimit - spent;
    },
    eligible: async (at: string, digest: string) =>
      z.boolean().parse(await runtime(at, 'BulletinTransactionStorageApi', 'can_renew', account, { type: 'ContentHash', value: digest }))
  };
}
export type TrialArchive = Awaited<ReturnType<typeof trialArchive>>;
