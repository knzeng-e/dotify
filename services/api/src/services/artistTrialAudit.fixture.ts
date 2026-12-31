// In-memory archive with the public v15 descriptor, no signer, no listener
// content and deliberately zeroed signatures. Only used by the local tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AccountId, Bytes, Option, compactNumber } from '@polkadot-api/substrate-bindings';
import { reviewedGraph, trialDigest, type TrialReceipt, type TrialCheckpoint } from './artistTrialRecord.js';
import { createBulletinCodecs, bulletinHex } from './bulletinReceipt.js';
import { BULLETIN_MEDIA_GENESIS as genesis } from './bulletinHttpReader.js';
import { deriveProductAccountH160 } from './signatures.js';
import type { BulletinRpc } from './bulletinTransport.js';

const raw = Uint8Array.from(readFileSync(new URL('../../../../research/bulletin-prototype/fixtures/bulletin-devnet-2005005-v15.scale', import.meta.url)));
const { builder } = createBulletinCodecs(raw);
const sender = new Uint8Array(32).fill(93),
  account = AccountId().dec(sender);
const foreign = AccountId().dec(new Uint8Array(32).fill(42));
const id = 'ad'.repeat(16),
  runtime = '0x' + '23'.repeat(20),
  owner = deriveProductAccountH160(sender);
const tip = 690,
  period = 200;
const hash = (n: number) => (n === 0 ? genesis : '0x' + n.toString(16).padStart(64, '0'));
const publicKey = bulletinHex(sender);
const graph = reviewedGraph(id);
const binding = bulletinHex(trialDigest(Buffer.from([genesis, publicKey, owner, runtime, id].join('/'))));
const key = (p: string, s: string, ...args: unknown[]) => builder.buildStorage(p, s).keys.enc(...args);
type Action = 'store' | 'enable' | 'prepaid' | 'ongoing' | 'disable';
type Disturbance =
  | 'wrong account'
  | 'paid twice'
  | 'free recurrence'
  | 'no success'
  | 'wrong index'
  | 'wrong nonce'
  | 'body changed'
  | 'short bytes'
  | 'other payment'
  | 'missed'
  | 'different payer'
  | 'wrong content'
  | 'flag'
  | 'premature cleanup'
  | 'short cap'
  | 'elsewhere';
const events = (type: string, name: string, value: unknown, index: number) => ({
  phase: { type: 'ApplyExtrinsic', value: index },
  event: { type, value: { type: name, value } },
  topics: []
});
const info = { weight: { ref_time: 0n, proof_size: 0n }, class: { type: 'Normal' }, pays_fee: { type: 'No' } };

export function archiveFixture(checkpoint: TrialCheckpoint, fault?: Disturbance) {
  const book = {
    version: 1,
    binding,
    stage: checkpoint === 'closed' ? 'closing' : checkpoint === 'first-retired' ? 'second-only' : 'two',
    pending: null,
    confirmed: null,
    receipts: [] as TrialReceipt[]
  };
  const policy = { schema: 'dotify.trial-audit.v1', id, account, owner, runtime, after: 100, through: 660, checkpoint };
  const head = { registered: 150, 'prepaid-delivered': 350, 'recurring-charged': 550, 'first-retired': 580, closed: 610 }[checkpoint];
  const frames = new Map<number, Map<string, string>>();
  const state = new Map<string, string>();
  const inventory: Record<string, { height: number; expires: number; position: number; registration: string; eligible: boolean }> = {};
  const grant = { expires_at: 100000, bytes_allowance: 1000000n, bytes_used: 0n, bytes_permanent_used: 0n, transactions_allowance: 1000, transactions_used: 0 };
  const save = (h: number) => frames.set(h, new Map(state));
  const set = (p: string, s: string, value: unknown, ...keys: unknown[]) => {
    const entry = builder.buildStorage(p, s);
    state.set(entry.keys.enc(...keys), bulletinHex(entry.value.enc(value)));
  };
  const runtimeResult = (name: string, method: string, args: unknown[], result: unknown) => {
    const api = builder.buildRuntimeCall(name, method);
    state.set(name + '_' + method + ':' + bulletinHex(api.args.enc(args)), bulletinHex(api.value.enc(result)));
  };
  const txs = 'TransactionStorage',
    renewal = 'DataRenewal';
  const capture = () => {
    runtimeResult('AccountNonceApi', 'account_nonce', [account], 65 + book.receipts.length);
    runtimeResult('BulletinTransactionStorageApi', 'account_authorization', [account], grant);
  };
  set(txs, 'RetentionPeriod', period);
  let allocated = 0n;
  capture();
  const action = (n: number, i: number, op: Action) => {
    if (n > head) return;
    const item = graph[i],
      content_hash = item.hash,
      bytes = item.bytes,
      size = BigInt(bytes.length);
    const auto = op === 'prepaid' || op === 'ongoing';
    const index = auto ? 0 : 1;
    save(n - 1);
    if (!auto) {
      const nonce = book.receipts.length + 65;
      const call =
        op === 'store'
          ? [40, 9, item.cid.code, ...new Uint8Array(8), ...compactNumber.enc(bytes.length), ...bytes]
          : [42, op === 'enable' ? 2 : 3, ...trialDigest(bytes)];
      const body = Uint8Array.of(
        0x84,
        0,
        ...(fault === 'wrong account' ? new Uint8Array(32).fill(42) : sender),
        1,
        ...new Uint8Array(64),
        212,
        0,
        ...compactNumber.enc(nonce + Number(fault === 'wrong nonce')),
        0,
        0,
        ...call
      );
      const encoded = Uint8Array.of(...compactNumber.enc(body.length), ...body);
      book.receipts.push({
        height: n,
        op,
        nonce,
        hash: content_hash,
        index,
        tx: bulletinHex(trialDigest(encoded)),
        at: hash(n),
        after: n - 1,
        ...(op === 'store' ? { storageIndex: 0 } : {})
      });
      if (fault === 'body changed') encoded[42] = 7;
      state.set('extrinsic', bulletinHex(encoded));
    }
    const emit = (pallet: string, name: string, payload: unknown) => events(pallet, name, payload, fault === 'wrong index' ? index + 1 : index);
    const event =
      op === 'store'
        ? emit(txs, 'Stored', { index: 0, content_hash, cid: Uint8Array.from(item.cid.bytes) })
        : auto
          ? emit(renewal, fault === 'missed' ? 'RenewalFailed' : 'DataRenewed', {
              account: fault === 'different payer' ? foreign : account,
              index: 0,
              content_hash
            })
          : emit(renewal, op === 'enable' ? 'RenewalEnabled' : 'AutoRenewalDisabled', { who: account, content_hash, recurring: true });
    set('System', 'Events', [event, ...(fault === 'no success' ? [] : [events('System', 'ExtrinsicSuccess', { dispatch_info: info }, index)])]);
    if (op === 'store' || auto) {
      set(txs, 'TransactionByContentHash', [n, 0], content_hash);
      set(
        txs,
        'Transactions',
        [
          {
            chunk_root: hash(n + 900),
            content_hash: fault === 'wrong content' ? hash(n) : content_hash,
            hashing: { type: 'Blake2b256' },
            cid_codec: BigInt(item.cid.code),
            size: bytes.length,
            extrinsic_index: index,
            block_chunks: 1,
            meta: { type: auto ? 'Renew' : 'Store' }
          }
        ],
        n
      );
      inventory[content_hash] = { height: n, expires: n + period, position: 0, registration: auto ? 'ongoing' : 'none', eligible: !auto };
      if (!auto) {
        grant.transactions_used++;
        grant.bytes_used += size - BigInt(fault === 'short bytes');
      }
    }
    if (op === 'enable' || auto) {
      if (op === 'enable') allocated += size;
      if (op === 'enable' || (op === 'prepaid' && fault === 'paid twice') || (op === 'ongoing' && fault !== 'free recurrence')) {
        grant.bytes_permanent_used += size;
        grant.transactions_used++;
      }
      set(renewal, 'Renewals', { account: fault === 'elsewhere' ? foreign : account, paid: !auto || fault === 'flag', recurring: true }, content_hash);
      inventory[content_hash].registration = auto ? 'ongoing' : 'prepaid';
      inventory[content_hash].eligible = false;
      set(renewal, 'PermanentStorageUsed', allocated);
    }
    if (op === 'disable') {
      if (fault === 'premature cleanup') state.delete(key(renewal, 'Renewals', graph[0].hash));
      state.delete(key(renewal, 'Renewals', content_hash));
      inventory[content_hash].registration = 'none';
      inventory[content_hash].eligible = true;
      runtimeResult('BulletinTransactionStorageApi', 'can_renew', [account, { type: 'ContentHash', value: content_hash }], true);
    }
    capture();
    save(n);
    if (n === 104 && fault === 'other payment') {
      grant.transactions_used++;
      capture();
    }
  };
  const storeHeights = [102, 104, 106, 114, 116];
  for (let i = 0; i < 3; i++) action(storeHeights[i], i, 'store');
  for (let i = 0; i < 3; i++) action(108 + i * 2, i, 'enable');
  for (let i = 3; i < 5; i++) action(storeHeights[i], i, 'store');
  for (let i = 3; i < 5; i++) action(112 + i * 2, i, 'enable');
  storeHeights.forEach((n, i) => action(n + 201, i, 'prepaid'));
  storeHeights.forEach((n, i) => action(n + 402, i, 'ongoing'));
  [1, 2, 0, 3, 4].forEach((i, j) => action([560, 562, 590, 592, 594][j], i, 'disable'));
  if (fault === 'short cap') set(renewal, 'PermanentStorageUsed', allocated + 1n);
  save(head);
  const snapshot = {
    at: hash(head),
    genesis,
    head,
    publicKey,
    nonce: 65 + book.receipts.length,
    grantEnd: grant.expires_at,
    ops: 1000 - grant.transactions_used,
    store: String(grant.bytes_allowance - grant.bytes_used),
    renew: String(grant.bytes_allowance - grant.bytes_permanent_used),
    shared: String((1n << 40n) - allocated),
    inventory
  };
  const record = { network: genesis, account: publicKey, blocks: graph.map(x => x.cid.toString()), book, snapshot };
  const rpc: BulletinRpc = async (method, params, signal) => {
    signal.throwIfAborted();
    if (method === 'chain_getFinalizedHead') return hash(tip);
    if (method === 'chain_getBlockHash') return hash(Number(params[0]));
    const at = params.at(-1),
      height = Number(at);
    assert.equal(at, hash(height));
    const header = { number: '0x' + height.toString(16), parentHash: hash(height - 1) };
    if (method === 'chain_getHeader') return header;
    if (method === 'state_getRuntimeVersion') return { specVersion: 2005005 };
    if (method === 'state_getStorageHash') return hash(700);
    const frame = frames.get(height);
    assert.ok(frame);
    if (method === 'chain_getBlock') return { block: { header, extrinsics: ['0x', frame.get('extrinsic')] } };
    if (method === 'state_getStorage') return frame.get(String(params[0])) ?? null;
    if (method === 'state_call') {
      if (params[0] === 'Metadata_metadata_at_version' && params[1] === '0x0f000000') return bulletinHex(Option(Bytes()).enc(raw));
      const key = params[0] + ':' + params[1];
      assert.ok(frame.has(key));
      return frame.get(key);
    }
    throw new Error('Unexpected request');
  };
  return { record, policy, rpc };
}
