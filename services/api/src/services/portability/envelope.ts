// Operator-to-operator package. The outer envelope contains no artist, work
// identifiers, approvals or raw keys. Both operator keys are pinned separately.
import assert from 'node:assert/strict';
import {
  constants,
  createCipheriv,
  createDecipheriv,
  createPublicKey,
  type KeyObject,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  sign,
  verify
} from 'node:crypto';
import { z } from 'zod';
import { streamingCanonicalJson as canonical } from '../streamingFormat.js';
import { approvalSchema, digest, fingerprint, planSchema, type Approval, type Plan } from './authority.js';

const format = 'dotify.artist-handoff.envelope.v1';
export const maxEnvelopeBytes = 48 * 1024;
const header = z
  .object({
    schema: z.literal(format),
    issuer: fingerprint,
    recipient: fingerprint,
    wrap: z.literal('RSA-OAEP-256'),
    enc: z.literal('A256GCM'),
    signature: z.literal('Ed25519'),
    wrapped: z.string().regex(/^[0-9a-f]{768}([0-9a-f]{256})?$/),
    iv: z.string().regex(/^[0-9a-f]{24}$/)
  })
  .strict();
const outer = z
  .object({
    header,
    bytes: z
      .string()
      .max(40960)
      .regex(/^([0-9a-f]{2})+$/),
    tag: z.string().regex(/^[0-9a-f]{32}$/),
    proof: z.string().regex(/^[0-9a-f]{128}$/)
  })
  .strict();
const stamp = z.object({ plan: planSchema, media: z.literal('dotify.audio.v3'), approvedAt: z.number().int().positive(), approval: approvalSchema }).strict();
const oaep = { oaepHash: 'sha256', oaepLabel: Buffer.from(format), padding: constants.RSA_PKCS1_OAEP_PADDING };

export function operatorId(key: KeyObject) {
  const pub = key.type === 'private' ? createPublicKey(key) : key;
  assert.equal(pub.type, 'public');
  return digest(pub.export({ type: 'spki', format: 'der' }));
}
function requireOperators(p: Plan, sender: KeyObject, destination: KeyObject) {
  assert.ok(sender.asymmetricKeyType === 'ed25519' && destination.asymmetricKeyType === 'rsa');
  assert.ok([3072, 4096].includes(destination.asymmetricKeyDetails?.modulusLength ?? 0));
  assert.equal(destination.asymmetricKeyDetails?.publicExponent, 65537n);
  assert.equal(operatorId(sender), p.issuer);
  assert.equal(operatorId(destination), p.recipient);
}

export function seal(p: Plan, approval: Approval, approvedAt: number, keys: Buffer[], sender: KeyObject, destination: KeyObject) {
  requireOperators(p, sender, destination);
  assert.ok(sender.type === 'private' && destination.type === 'public');
  assert.ok(keys.length === p.works.length && keys.every(k => k.length === 32));
  const secret = randomBytes(32);
  try {
    const iv = randomBytes(12);
    const h = header.parse({
      schema: format,
      issuer: p.issuer,
      recipient: p.recipient,
      wrap: 'RSA-OAEP-256',
      enc: 'A256GCM',
      signature: 'Ed25519',
      wrapped: publicEncrypt({ key: destination, ...oaep }, secret).toString('hex'),
      iv: iv.toString('hex')
    });
    // Include the exact works and references inside the encrypted package.
    // The destination still requires its own independent matching plan.
    const receipt = Buffer.from(canonical(stamp.parse({ plan: p, media: 'dotify.audio.v3', approvedAt, approval })));
    const cipher = createCipheriv('aes-256-gcm', secret, iv);
    cipher.setAAD(Buffer.from(canonical(h)));
    const bytes = Buffer.concat([cipher.update(receipt), ...keys.map(k => cipher.update(k)), cipher.final()]).toString('hex');
    const payload = { header: h, bytes, tag: cipher.getAuthTag().toString('hex') };
    const proof = sign(null, Buffer.from(canonical(payload)), sender).toString('hex');
    const out = Buffer.from(canonical(outer.parse({ ...payload, proof })));
    assert.ok(out.length <= maxEnvelopeBytes);
    return out;
  } finally {
    secret.fill(0);
  }
}

export async function withPackage<T>(
  p: Plan,
  wire: Buffer,
  sender: KeyObject,
  destination: KeyObject,
  use: (receipt: z.infer<typeof stamp>, keys: readonly Buffer[]) => Promise<T>
) {
  requireOperators(p, sender, destination);
  assert.ok(sender.type === 'public' && destination.type === 'private');
  assert.ok(wire.length > 0 && wire.length <= maxEnvelopeBytes);
  const input = outer.parse(JSON.parse(wire.toString('utf8')));
  assert.ok(Buffer.from(canonical(input)).equals(wire));
  const { proof, ...payload } = input;
  assert.ok(verify(null, Buffer.from(canonical(payload)), sender, Buffer.from(proof, 'hex')));
  const h = payload.header;
  assert.ok(h.issuer === p.issuer && h.recipient === p.recipient);
  const secret = privateDecrypt({ key: destination, ...oaep }, Buffer.from(h.wrapped, 'hex'));
  let decrypted: Buffer | undefined;
  try {
    assert.equal(secret.length, 32);
    const box = createDecipheriv('aes-256-gcm', secret, Buffer.from(h.iv, 'hex'));
    box.setAAD(Buffer.from(canonical(h)));
    box.setAuthTag(Buffer.from(payload.tag, 'hex'));
    decrypted = box.update(Buffer.from(payload.bytes, 'hex'));
    assert.equal(box.final().length, 0);
    const cut = decrypted.length - 32 * p.works.length;
    assert.ok(cut > 0);
    const receipt = stamp.parse(JSON.parse(decrypted.subarray(0, cut).toString('utf8')));
    assert.ok(canonical(receipt.plan) === canonical(p));
    const material = decrypted;
    return await use(
      receipt,
      p.works.map((_, i) => material.subarray(cut + i * 32, cut + i * 32 + 32))
    );
  } finally {
    secret.fill(0);
    decrypted?.fill(0);
  }
}
