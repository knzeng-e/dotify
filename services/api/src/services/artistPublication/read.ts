// The operator's archive is trusted for canonical headers and finalized
// positions. This adapter cannot submit an extrinsic or request an allowance.
import assert from 'node:assert/strict';
import { AccountId, Bytes, Option, u32 } from '@polkadot-api/substrate-bindings';
import { z } from 'zod';
import { CID } from 'multiformats/cid';
import type { Grant } from '../artistAllowance.js';
import type { ConservationPlan } from '../bulletinConservation.js';
import { checkBulletinRenewal } from '../bulletinConservationRpc.js';
import { integer } from '../bulletinMediaState.js';
import { bulletinBytes, bulletinHex, createBulletinCodecs } from '../bulletinReceipt.js';
import type { BulletinRpc } from '../bulletinTransport.js';
import { anchor, hash, approvedMetadata, type Anchor, type Inclusion } from './protocol.js';

export type Position = {
  cid: string;
  bytes: number;
  expiresAt: number | null;
  state: 'missing' | 'retained' | 'invalid' | 'expired' | 'unknown';
  renewal: 'not-retained' | 'eligible' | 'registered' | 'refused' | 'unknown';
  registration: { own: boolean; recurring: boolean; paid: boolean } | null;
  // The conservation reader only checks registrations on retained blocks.
  absenceConfirmed?: boolean;
};
export type Reading = Grant & Anchor & { blocks: Position[] };
export type Location = Pick<Inclusion, 'at' | 'height' | 'index'>;

// The signed envelope, runtime calls and account nonce share the same
// reviewed metadata version and finalized block.
export function archive(request: BulletinRpc, signal: AbortSignal) {
  const read = async (method: string, params: unknown[], owner = signal) => {
    const deadline = AbortSignal.any([signal, owner, AbortSignal.timeout(15000)]);
    deadline.throwIfAborted();
    const value = await request(method, params, deadline);
    deadline.throwIfAborted();
    return value;
  };
  async function finalizedHead(owner: AbortSignal) {
    return hash.parse(await read('chain_getFinalizedHead', [], owner));
  }
  async function runtime(at: string) {
    const option = Option(Bytes());
    const raw = bulletinBytes(await read('state_call', ['Metadata_metadata_at_version', bulletinHex(u32.enc(16)), at]), 1048584);
    const meta = option.dec(raw);
    assert.ok(meta);
    assert.deepEqual(option.enc(meta), raw);
    approvedMetadata(meta);
    return createBulletinCodecs(meta);
  }
  async function observe(plan: ConservationPlan): Promise<Reading> {
    const account = plan.identity.account;
    const view = await checkBulletinRenewal(plan, account, request, signal, { version: 16, verify: approvedMetadata });
    const key = bulletinHex(AccountId(42).enc(account));
    const bytes = bulletinBytes(await read('state_call', ['AccountNonceApi_account_nonce', key, view.blockHash]), 4);
    const nonce = u32.dec(bytes);
    assert.deepEqual(u32.enc(nonce), bytes);
    const point = anchor.parse({ head: view.head, blockHash: view.blockHash, nonce });
    const blocks: Position[] = view.blocks;
    const absent = blocks.filter(b => b.state === 'missing' || b.state === 'expired');
    if (absent.length) {
      const { builder } = await runtime(view.blockHash);
      const registrations = builder.buildStorage('DataRenewal', 'Renewals');
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(4, absent.length) }, async () => {
          while (next < absent.length) {
            const item = absent[next++];
            const digest = bulletinHex(CID.parse(item.cid).multihash.digest);
            const value = await read('state_getStorage', [registrations.keys.enc(digest), view.blockHash]);
            item.absenceConfirmed = value === null;
          }
        })
      );
    }
    return { ...view, ...point, blocks };
  }
  // An index returned by a wallet or copied from a log is only a hint.
  async function included(location: Location): Promise<Inclusion> {
    const { at, height, index } = z
      .object({ at: hash, height: integer.min(1), index: integer.max(4095) })
      .strict()
      .parse(location);
    const tip = await finalizedHead(signal);
    const header = z.object({ number: z.string().regex(/^0x[0-9a-f]+$/) }).parse(await read('chain_getHeader', [tip]));
    assert.ok(BigInt(header.number) >= height, 'Waiting for finality');
    assert.equal(hash.parse(await read('chain_getBlockHash', [height])), at, 'Different canonical block');
    const block = z
      .object({
        block: z.object({ header: z.object({ parentHash: hash, number: z.string().regex(/^0x[0-9a-f]+$/) }), extrinsics: z.array(z.string()).max(4096) })
      })
      .parse(await read('chain_getBlock', [at])).block;
    assert.equal(BigInt(block.header.number), BigInt(height));
    assert.equal(hash.parse(await read('chain_getBlockHash', [height - 1])), block.header.parentHash);
    const { builder } = await runtime(block.header.parentHash);
    const key = builder.buildStorage('System', 'Events').keys.enc();
    const events = bulletinBytes(await read('state_getStorage', [key, at]), 2 * 1024 * 1024);
    const encoded = bulletinBytes(block.extrinsics[index], 512 * 1024 + 256);
    return { at, height, index, events, encoded };
  }
  return { observe, finalizedHead, included };
}
