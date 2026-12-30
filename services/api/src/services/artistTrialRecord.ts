// Operator-side reconstruction. No browser journal, CID, signer or grant
// becomes authoritative just because a Device rendered an inspection record.
import assert from 'node:assert/strict';
import * as pb from '@ipld/dag-pb';
import { blake2b } from '@noble/hashes/blake2';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { UnixFS } from 'ipfs-unixfs';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { z } from 'zod';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { bulletinHex } from './bulletinReceipt.js';
import { deriveProductAccountH160 } from './signatures.js';

export const blockNumber = z.number().int().min(0).max(0xffffffff);
export const chainHash = z.string().regex(/^0x[0-9a-f]{64}$/);
const address = z.string().regex(/^0x[0-9a-f]{40}$/);
const amount = z.string().regex(/^(0|[1-9]\d{0,19})$/);
const ss58 = AccountId(42);
const policy = z
  .object({
    schema: z.literal('dotify.trial-audit.v1'),
    id: z.string().regex(/^[0-9a-f]{32}$/),
    account: z.string().min(44).max(52),
    owner: address,
    runtime: address,
    after: blockNumber.positive(),
    through: blockNumber.positive(),
    checkpoint: z.enum(['registered', 'prepaid-delivered', 'recurring-charged', 'first-retired', 'closed'])
  })
  .strict();

const receipt = z
  .object({
    op: z.enum(['store', 'enable', 'disable']),
    hash: chainHash,
    nonce: blockNumber,
    after: blockNumber,
    height: blockNumber.positive(),
    at: chainHash,
    index: blockNumber,
    tx: chainHash,
    storageIndex: blockNumber.optional()
  })
  .strict();

const entry = z
  .object({
    height: blockNumber.positive(),
    position: blockNumber,
    expires: blockNumber.positive(),
    registration: z.enum(['none', 'prepaid', 'ongoing']),
    eligible: z.boolean()
  })
  .strict();

const record = z
  .object({
    network: z.literal(BULLETIN_MEDIA_GENESIS),
    account: chainHash,
    blocks: z.array(z.string().max(120)).length(5),
    book: z
      .object({
        version: z.literal(1),
        binding: chainHash,
        stage: z.enum(['two', 'second-only', 'closing']),
        receipts: z.array(receipt).min(10).max(15),
        pending: z.null(),
        confirmed: z.null()
      })
      .strict(),
    snapshot: z
      .object({
        at: chainHash,
        genesis: z.literal(BULLETIN_MEDIA_GENESIS),
        head: blockNumber.positive(),
        publicKey: chainHash,
        nonce: blockNumber,
        grantEnd: blockNumber,
        ops: blockNumber,
        store: amount,
        renew: amount,
        shared: amount,
        inventory: z.record(chainHash, entry.nullable())
      })
      .strict()
  })
  .strict();

export type TrialReceipt = z.infer<typeof receipt>;
export type TrialCheckpoint = z.infer<typeof policy>['checkpoint'];
export type TrialItem = { hash: string; cid: CID; bytes: Uint8Array };
export const trialDigest = (bytes: Uint8Array) => blake2b(bytes, { dkLen: 32 });
function part(bytes: Uint8Array, codec: number): TrialItem {
  const digest = trialDigest(bytes);
  return { bytes, cid: CID.createV1(codec, create(0xb220, digest)), hash: bulletinHex(digest) };
}

// The independent verifier is intentionally tied to the v1 disposable graph,
// never to arbitrary artist uploads. It replays neither audio nor signed calls.
export function reviewedGraph(id: string) {
  const leaf = (label: string) => part(trialDigest(Buffer.from('dotify-devnet-check/v1/' + id + '/' + label)), 85);
  const art = leaf('cover');
  const directory = (n: number) => {
    const sample = leaf('sample' + n);
    const encoded = pb.encode(
      pb.prepare({
        Data: new UnixFS({ type: 'directory' }).marshal(),
        Links: [
          { Name: 'art', Hash: art.cid, Tsize: art.bytes.length },
          { Name: 'sample', Hash: sample.cid, Tsize: sample.bytes.length }
        ]
      })
    );
    assert.ok(encoded instanceof Uint8Array);
    const root = part(encoded, 112);
    return [sample, root];
  };
  const blocks = [art, ...directory(1), ...directory(2)];
  assert.equal(new Set(blocks.map(b => b.hash)).size, 5);
  assert.ok(blocks.reduce((sum, b) => sum + b.bytes.length, 0) <= 512);
  return blocks;
}

export function prepareTrialReview(reviewed: unknown, observed: unknown) {
  const approved = policy.parse(reviewed);
  const { book, account, blocks, snapshot } = record.parse(observed);
  assert.equal(approved.checkpoint === 'closed' ? 'closing' : approved.checkpoint === 'first-retired' ? 'second-only' : 'two', book.stage);
  const signer = ss58.enc(approved.account);
  assert.equal(ss58.dec(signer), approved.account);
  assert.notEqual(approved.account, '5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ');
  assert.ok(signer.some(n => n !== 0) && !signer.subarray(20).every(n => n === 0xee));
  assert.equal(deriveProductAccountH160(signer), approved.owner);
  assert.notEqual(approved.runtime, '0x' + '0'.repeat(40));
  assert.equal(bulletinHex(signer), account);
  assert.equal(snapshot.publicKey, account);
  assert.ok(snapshot.head <= approved.through && snapshot.head > approved.after);
  const binding = [BULLETIN_MEDIA_GENESIS, account, approved.owner, approved.runtime, approved.id].join('/');
  assert.equal(book.binding, bulletinHex(trialDigest(Buffer.from(binding))));
  const graph = reviewedGraph(approved.id);
  assert.deepEqual(
    blocks,
    graph.map(item => item.cid.toString())
  );
  assert.deepEqual(Object.keys(snapshot.inventory).sort(), graph.map(item => item.hash).sort());
  const ordered = [0, 1, 2, 0, 1, 2, 3, 4, 3, 4, 1, 2, 0, 3, 4];
  const count = book.stage === 'two' ? 10 : book.stage === 'second-only' ? 12 : 15;
  assert.equal(book.receipts.length, count);
  const txs = new Set<string>();
  let height = approved.after;
  for (const [i, r] of book.receipts.entries()) {
    const op = i >= 10 ? 'disable' : i <= 2 || i === 6 || i === 7 ? 'store' : 'enable';
    assert.equal(r.op, op);
    assert.equal(r.hash, graph[ordered[i]].hash);
    assert.equal(r.storageIndex !== undefined, op === 'store');
    assert.ok(r.after >= height && r.height > r.after && r.height <= snapshot.head);
    assert.equal(r.nonce, book.receipts[0].nonce + i);
    assert.ok(!txs.has(r.tx));
    txs.add(r.tx);
    height = r.height;
  }
  assert.equal(snapshot.nonce, book.receipts[0].nonce + count);
  return { approved, graph, receipts: book.receipts, snapshot };
}

export type TrialReview = ReturnType<typeof prepareTrialReview>;
