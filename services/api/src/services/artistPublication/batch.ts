// One private, read-only snapshot for an archive that supports exact
// state_queryStorageAt responses. Never retain a table between observations.
import assert from 'node:assert/strict';
import { compactNumber } from '@polkadot-api/substrate-bindings';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { conservationPlanSchema, type ConservationPlan } from '../bulletinConservation.js';
import { integer } from '../bulletinMediaState.js';
import { bulletinBytes, bulletinHex, createBulletinCodecs } from '../bulletinReceipt.js';
import type { BulletinRpc } from '../bulletinTransport.js';
import { approvedMetadata, hash } from './protocol.js';

const digest = (cid: string) => bulletinHex(CID.parse(cid).multihash.digest);
const changeSet = z.object({ block: hash, changes: z.unknown() }).strict();
const position = z.tuple([integer.min(1), integer.max(4095)]);
const mib = 1024 * 1024;
function fields(metadata: Uint8Array) {
  approvedMetadata(metadata);
  const { builder } = createBulletinCodecs(metadata);
  return {
    period: builder.buildStorage('TransactionStorage', 'RetentionPeriod').keys.enc(),
    usage: builder.buildStorage('DataRenewal', 'PermanentStorageUsed').keys.enc(),
    positions: builder.buildStorage('TransactionStorage', 'TransactionByContentHash'),
    registrations: builder.buildStorage('DataRenewal', 'Renewals'),
    transactions: builder.buildStorage('TransactionStorage', 'Transactions')
  };
}
type Fields = ReturnType<typeof fields>;
type Table = Map<string, string | null>;

function get(table: Table, key: string) {
  const value = table.get(key);
  assert.ok(value !== undefined, 'Incomplete storage snapshot');
  return value;
}

// At most 8,192 inventory entries. Request one page at a time under the
// reader's deadline. A block can contain many rows and the canonical reader
// decodes it for each relevant CID, so bound repeated decoding as well.
async function prefetch(request: BulletinRpc, signal: AbortSignal, at: string, head: number, keys: Fields, hashes: string[]) {
  const table: Table = new Map();
  const rows = new Map<string, number>();
  let remaining = 16 * mib;
  async function load(list: string[], width: number, maxBytes: number) {
    for (let i = 0; i < list.length; i += width) {
      signal.throwIfAborted();
      const page = list.slice(i, i + width);
      const expected = new Set(page);
      const raw = await request('state_queryStorageAt', [page, at], signal);
      signal.throwIfAborted();
      assert.ok(Array.isArray(raw) && raw.length === 1, 'Expected one storage change set');
      const { block, changes } = changeSet.parse(raw[0]);
      assert.equal(block, at, 'Different storage snapshot');
      assert.ok(Array.isArray(changes) && changes.length === expected.size, 'Incomplete storage batch');
      let available = 2 * mib;
      for (const pair of changes) {
        assert.ok(
          Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && pair[0].length <= 258 && expected.delete(pair[0]),
          'Unexpected or repeated storage key'
        );
        const [key, value] = pair;
        if (value !== null) {
          assert.ok(typeof value === 'string' && value.length <= 2 + maxBytes * 2, 'Storage value exceeds bound');
          const bytes = bulletinBytes(value, maxBytes);
          available -= bytes.length;
          remaining -= bytes.length * (rows.get(key) ?? 1);
          assert.ok(available >= 0 && remaining >= 0, 'Storage batch exceeds budget');
          if (rows.has(key)) {
            const count = compactNumber.dec(bytes);
            assert.ok(count > 0 && count <= 4096, 'Invalid number of storage rows');
          }
        } else assert.ok(!rows.has(key), 'Missing storage rows');
        table.set(key, value);
      }
    }
  }
  const { positions, registrations, transactions } = keys;
  await load(
    hashes.flatMap(h => [positions.keys.enc(h), registrations.keys.enc(h)]),
    128,
    64
  );
  for (const h of hashes) {
    // Validate registrations even for missing and expired media, where the
    // scalar conservation reader only needs to know whether a record exists.
    const record = get(table, registrations.keys.enc(h));
    if (record !== null) {
      const bytes = bulletinBytes(record, 64);
      assert.deepEqual(registrations.value.enc(registrations.value.dec(bytes)), bytes, 'Malformed renewal');
    }
    const value = get(table, positions.keys.enc(h));
    if (value === null) continue;
    const bytes = bulletinBytes(value, 64);
    const pointer = position.parse(positions.value.dec(bytes));
    assert.deepEqual(positions.value.enc(pointer), bytes, 'Malformed storage position');
    assert.ok(pointer[0] <= head, 'Unfinalized position');
    const key = transactions.keys.enc(pointer[0]);
    rows.set(key, (rows.get(key) ?? 0) + 1);
  }
  await load([...rows.keys()], 16, 512 * 1024);
  return table;
}

export function batchSnapshot(plan: ConservationPlan, request: BulletinRpc) {
  const { sources } = conservationPlanSchema.parse(plan);
  const cids = new Set(sources.flatMap(s => s.blocks.map(b => b.cid)));
  const hashes = [...cids].map(digest);
  assert.equal(new Set(hashes).size, hashes.length, 'Ambiguous storage digest');
  let at: string;
  let head: number;
  let keys: Fields;
  let table: Table;
  function verify(metadata: Uint8Array) {
    keys = fields(metadata);
  }
  const rpc: BulletinRpc = async (method, params, owner) => {
    if (method === 'chain_getHeader') {
      at = hash.parse(params[0]);
      const result = await request(method, params, owner);
      const header = z.object({ number: z.string().regex(/^0x[0-9a-f]{1,8}$/) }).parse(result);
      head = Number(header.number);
      return result;
    }
    if (method === 'chain_getBlockHash' || method === 'chain_getFinalizedHead') return request(method, params, owner);
    assert.equal(params.at(-1), at, 'Unpinned archive read');
    if (method === 'state_call') return request(method, params, owner);
    assert.equal(method, 'state_getStorage', 'Unsupported batch read');
    const key = params[0];
    assert.ok(keys && typeof key === 'string', 'Missing reviewed storage metadata');
    // Retention is the mandatory first storage read after v16 verification.
    // Fail the whole snapshot here, before per-CID errors can become unknowns.
    if (key === keys.period) {
      const period = await request(method, params, owner);
      table = await prefetch(request, owner, at, head, keys, hashes);
      return period;
    }
    if (key === keys.usage) return request(method, params, owner);
    return get(table, key);
  };
  function absent(cid: string, block: string) {
    assert.equal(block, at);
    return get(table, keys.registrations.keys.enc(digest(cid))) === null;
  }
  return { rpc, verify, absent };
}
