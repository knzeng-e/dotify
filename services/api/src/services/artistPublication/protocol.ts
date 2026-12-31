// Restricted single-call dialect for the reviewed Bulletin runtime. Bind
// the exact bytes before an external wallet's result can enter the outbox.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { blake2b } from '@noble/hashes/blake2';
import { AccountId, compactNumber, u16, u32 } from '@polkadot-api/substrate-bindings';
import { verify } from '@scure/sr25519';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { BULLETIN_MEDIA_GENESIS } from '../bulletinHttpReader.js';
import { verifyBulletinBlock, type BulletinBlock } from '../bulletinGraph.js';
import { integer } from '../bulletinMediaState.js';
import { bulletinBytes, bulletinHex, createBulletinCodecs } from '../bulletinReceipt.js';
import { digestOf } from './recording.js';

const checksum = 'eca41de15e976fe44a447e64477815fa480b34ae381abb0493362acda5bbfe2b';
export const hash = z.string().regex(/^0x[0-9a-f]{64}$/);
export const anchor = z.object({ head: integer.min(1).max(0xffffffff - 64), blockHash: hash, nonce: integer.max(0xffffffff - 1) }).strict();
export const action = z.object({ op: z.enum(['store', 'enable', 'disable']), cid: z.string().min(1).max(128) }).strict();
export type Action = z.infer<typeof action>;
export type Anchor = z.infer<typeof anchor>;
export type Inclusion = { height: number; at: string; index: number; encoded: Uint8Array; events: Uint8Array };
export const txDigest = (b: Uint8Array) => bulletinHex(blake2b(b, { dkLen: 32 }));
export const eraLength = 64;
const concat = (...items: Uint8Array[]) => Uint8Array.from(Buffer.concat(items));

export function approvedMetadata(metadata: Uint8Array) {
  assert.equal(createHash('sha256').update(metadata).digest('hex'), checksum, 'Unknown Bulletin runtime');
}
export function protocol(metadata: Uint8Array) {
  approvedMetadata(metadata);
  const codecs = createBulletinCodecs(metadata);
  const version = codecs.constant('System', 'Version') as { spec_version: number; transaction_version: number };
  assert.ok(version.spec_version === 2005005 && version.transaction_version === 1);
  function request(account: string, point: Anchor, step: Action, block: BulletinBlock) {
    const { head, nonce, blockHash } = anchor.parse(point);
    const { op, cid } = action.parse(step);
    assert.equal(cid, block.cid);
    const checked = verifyBulletinBlock(cid, block.bytes);
    const method =
      op === 'store'
        ? codecs.builder.buildCall('TransactionStorage', 'store_with_cid_config')
        : codecs.builder.buildCall('DataRenewal', op === 'enable' ? 'enable_auto_renew' : 'disable_auto_renew');
    const args =
      op === 'store'
        ? { data: block.bytes, cid: { codec: BigInt(checked.code), hashing: { type: 'Blake2b256', value: undefined } } }
        : { content_hash: digestOf(cid) };
    const call = concat(Uint8Array.from(method.location), method.codec.enc(args));
    // Mortal era 64, anchored on this finalized block, zero tip,
    // CheckMetadataHash disabled. Other reviewed extensions encode as ().
    const extra = concat(u16.enc(((head % eraLength) << 4) | 5), compactNumber.enc(nonce), compactNumber.enc(0), Uint8Array.of(0));
    const additional = concat(
      u32.enc(version.spec_version),
      u32.enc(version.transaction_version),
      bulletinBytes(BULLETIN_MEDIA_GENESIS, 32),
      bulletinBytes(blockHash, 32),
      Uint8Array.of(0)
    );
    const payload = concat(call, extra, additional);
    return { account, head, blockHash, nonce, op, cid, call, extra, additional, signing: payload.length > 256 ? blake2b(payload, { dkLen: 32 }) : payload };
  }
  function checkSigned(r: ReturnType<typeof request>, encoded: Uint8Array) {
    assert.ok(encoded.length <= r.call.length + 256 && encoded.length >= r.call.length + 100, 'Signed call size differs');
    const signed = codecs.decodeSigned(encoded);
    assert.ok(signed && signed.account === r.account && signed.nonce === r.nonce, 'Wrong artist or nonce');
    const key = AccountId(42).enc(r.account);
    const size = compactNumber.dec(encoded);
    const start = encoded.length - size;
    // Signed V4, MultiAddress::Id, MultiSignature::Sr25519. Reject a
    // different fee, era, wrapper, trailing byte or even a different CID codec.
    const prefix = concat(Uint8Array.of(0x84, 0), key, Uint8Array.of(1));
    const sig = start + prefix.length;
    assert.ok(Buffer.from(prefix).equals(encoded.subarray(start, sig)));
    assert.ok(
      Buffer.from(r.extra).equals(encoded.subarray(sig + 64, sig + 64 + r.extra.length)) &&
        Buffer.from(r.call).equals(encoded.subarray(sig + 64 + r.extra.length)),
      'Changed call or extensions'
    );
    let valid = false;
    try {
      valid = verify(r.signing, encoded.subarray(sig, sig + 64), key);
    } catch {
      // The library may throw for a malformed signature or return false.
      // Expose one refusal in either case without logging signed bytes.
    }
    assert.ok(valid, 'Invalid wallet signature');
    return txDigest(encoded);
  }
  function inclusion(r: ReturnType<typeof request>, tx: string, proof: Inclusion) {
    hash.parse(proof.at);
    integer.max(4095).parse(proof.index);
    integer
      .min(r.head + 1)
      .max(r.head + eraLength - 1)
      .parse(proof.height);
    assert.equal(checkSigned(r, proof.encoded), tx, 'Unexpected signed receipt');
    assert.ok(proof.events.length <= 2 * 1024 * 1024);
    const events = codecs
      .decodeEvents(proof.events)
      .filter(e => e.phase.type === 'ApplyExtrinsic' && e.phase.value === proof.index)
      .map(e => e.event);
    const system = events.filter(e => e.type === 'System' && ['ExtrinsicSuccess', 'ExtrinsicFailed'].includes(e.value.type));
    assert.ok(system.length === 1 && system[0].value.type === 'ExtrinsicSuccess', 'Wallet call did not succeed');
    const matches = events.filter(
      e =>
        (e.type === 'TransactionStorage' && e.value.type === 'Stored') ||
        (e.type === 'DataRenewal' && ['RenewalEnabled', 'AutoRenewalDisabled'].includes(e.value.type))
    );
    assert.equal(matches.length, 1, 'Missing or ambiguous operation');
    const { type, value } = matches[0].value;
    assert.equal(bulletinHex(value.content_hash), digestOf(r.cid));
    if (r.op === 'store') {
      assert.equal(type, 'Stored');
      integer.parse(value.index);
      assert.equal(bulletinHex(value.cid), bulletinHex(CID.parse(r.cid).bytes));
    } else {
      assert.equal(value.who, r.account);
      assert.ok(r.op === 'enable' ? type === 'RenewalEnabled' && value.recurring === true : type === 'AutoRenewalDisabled');
    }
  }
  return { request, checkSigned, inclusion };
}
export type Protocol = ReturnType<typeof protocol>;
export type WalletRequest = ReturnType<Protocol['request']>;
