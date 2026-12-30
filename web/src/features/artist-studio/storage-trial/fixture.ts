import * as pb from '@ipld/dag-pb';
import { UnixFS } from 'ipfs-unixfs';
import { CID } from 'multiformats/cid';
import { create as multihash } from 'multiformats/hashes/digest';
import { hashBytes } from '../../../shared/utils/hash';
import { hexToBytes } from 'viem';

export type Digest = `0x${string}`;
export type Item = { cid: string; digest: Digest; codec: 85 | 112; data: Uint8Array; part: 'art' | 'sample' | 'index'; copies: readonly (1 | 2)[] };
export const network = '0xe101f0fa4627d29a257645e02be86d80378fea1a2bf8fa6a918d150ebc760a59';
export const product = 'dotify-test01.dot';
export function requireTrial(ok: unknown): asserts ok {
  if (!ok) throw Error('Storage trial not confirmed');
}
export function digest(value: unknown): value is Digest {
  return typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value);
}
export function number(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 0xffffffff;
}

function item(data: Uint8Array, part: Item['part'], copies: Item['copies']): Item {
  const digest = hashBytes(data),
    codec = part === 'index' ? 112 : 85;
  const cid = CID.createV1(codec, multihash(0xb220, hexToBytes(digest)));
  return { cid: cid.toString(), digest, codec, data, part, copies };
}

// Two small independent UnixFS directories. Three raw placeholders,
// two roots and one shared raw block. No song, filename or account is read.
export function trialGraph(id: string): Item[] {
  requireTrial(/^[a-f0-9]{32}$/.test(id));
  const raw = (name: string) => hexToBytes(hashBytes(new TextEncoder().encode('dotify-devnet-check/v1/' + id + '/' + name)));
  const art = item(raw('cover'), 'art', [1, 2]);
  const entry = (n: 1 | 2) => {
    const sample = item(raw('sample' + n), 'sample', [n]);
    const data = pb.encode(
      pb.prepare({
        Data: new UnixFS({ type: 'directory' }).marshal(),
        Links: [art, sample].map(b => ({ Name: b.part, Hash: CID.parse(b.cid), Tsize: b.data.length }))
      })
    );
    requireTrial(data instanceof Uint8Array);
    return [sample, item(data, 'index', [n])];
  };
  const blocks = [art, ...entry(1), ...entry(2)];
  requireTrial(new Set(blocks.map(b => b.digest)).size === 5 && blocks.reduce((n, b) => n + b.data.length, 0) <= 512);
  return blocks;
}

export type Operation = 'store' | 'enable' | 'disable';
// Byte-for-byte approval of the reviewed DevNet calls, including the
// raw/DAG-PB codec and BLAKE2b-256 discriminant. No generic call input.
export function expectedCall(op: Operation, b: Item) {
  if (op === 'store') {
    const n = b.data.length;
    requireTrial(n > 0 && n <= 512 && hashBytes(b.data) === b.digest);
    const length = n < 64 ? [n << 2] : [((n << 2) | 1) & 255, n >> 6];
    return Uint8Array.of(40, 9, b.codec, 0, 0, 0, 0, 0, 0, 0, 0, ...length, ...b.data);
  }
  requireTrial(op === 'enable' || op === 'disable');
  return Uint8Array.of(42, op === 'enable' ? 2 : 3, ...hexToBytes(b.digest));
}
