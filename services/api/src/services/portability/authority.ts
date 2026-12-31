// Private rehearsal boundary. The release register and the authority at
// publication are independent inputs. Admin and listener access confer neither.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { canonicalCheckpointDirectory } from '../bulletinCheckpointFiles.js';
import type { ChainAccessService, TrackAccessResult } from '../chainAccess.js';
import { verifySignatureEnvelope } from '../signatures.js';
import { streamingCanonicalJson } from '../streamingFormat.js';
import { parseStreamingReference } from '../streamingReference.js';

export const rehearsalMs = 30 * 60_000;
const artist = z
  .string()
  .regex(/^0x[0-9a-f]{40}$/)
  .refine(s => !/^0x0+$/.test(s));
export const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
export function digest(data: Uint8Array | string) {
  return createHash('sha256').update(data).digest('hex');
}
const work = z
  .object({
    contentHash: z.string().regex(/^0x[0-9a-f]{64}$/),
    keyVersion: z
      .string()
      .max(80)
      .regex(/^dotify-content-key-v(?:[2-9]|[1-9][0-9]+)$/),
    audioRef: z.string().max(256),
    archiveManifestSha256: fingerprint
  })
  .strict();
export const planSchema = z
  .object({
    schema: z.literal('dotify.artist-handoff.v1'),
    chainId: z.number().int().positive(),
    directoryAddress: artist,
    artistAddress: artist,
    runtimeAddress: artist,
    issuer: fingerprint,
    recipient: fingerprint,
    works: z.array(work).min(1).max(8)
  })
  .strict()
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    for (const w of p.works) {
      try {
        const ref = parseStreamingReference(w.audioRef, s => CID.parse(s));
        assert.ok(ref && ref.keyVersion === w.keyVersion);
        const cid = CID.parse(ref.root);
        assert.ok(cid.version === 1 && cid.code === 0x70 && cid.multihash.code === 0xb220 && cid.multihash.digest.length === 32 && cid.toString() === ref.root);
        assert.ok(!seen.has(w.contentHash));
        seen.add(w.contentHash);
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Expected a unique, registered v3 Bulletin work' });
      }
    }
  });
export type Plan = z.infer<typeof planSchema>;
export type Work = z.infer<typeof work>;
export type Authority = {
  chainId: number;
  directoryAddress: string;
  access: ChainAccessService;
  // Independently retained publication custody record. No automatic transfer.
  publication: (
    runtimeAddress: string,
    contentHash: string
  ) => Promise<{ artistAddress: string; runtimeAddress: string; contentHash: string; keyVersion: string; audioRef: string; retired: boolean } | null>;
};
export function scopeFor(p: Plan, w: Work) {
  return { chainId: p.chainId, runtimeAddress: p.runtimeAddress, keyVersion: w.keyVersion, contentHash: w.contentHash };
}
export function identityFor(p: Plan, w: Work) {
  return {
    releaseId: p.runtimeAddress + ':' + w.contentHash,
    runtimeAddress: p.runtimeAddress,
    artistAddress: p.artistAddress,
    audioRef: w.audioRef,
    keyVersion: w.keyVersion
  };
}
export function matchesRelease(p: Plan, w: Work, access: TrackAccessResult, now: number) {
  if (!access.allowed || typeof access.validUntil !== 'number' || !Number.isSafeInteger(access.validUntil) || access.validUntil <= now) return false;
  const { sourceBlock, ...identity } = access.release;
  return (
    sourceBlock !== null &&
    Number.isSafeInteger(sourceBlock) &&
    sourceBlock >= 0 &&
    access.runtime.toLowerCase() === p.runtimeAddress &&
    streamingCanonicalJson(identity) === streamingCanonicalJson({ ...identityFor(p, w), contentHash: w.contentHash }) &&
    streamingCanonicalJson(access.keyScope) === streamingCanonicalJson(scopeFor(p, w))
  );
}
export async function activeRegistration(p: Plan, w: Work, authority: Authority) {
  if (p.chainId !== authority.chainId || p.directoryAddress !== authority.directoryAddress) return false;
  const row = await authority.publication(p.runtimeAddress, w.contentHash);
  return (
    !!row &&
    row.retired === false &&
    row.artistAddress === p.artistAddress &&
    row.runtimeAddress === p.runtimeAddress &&
    row.contentHash === w.contentHash &&
    row.keyVersion === w.keyVersion &&
    row.audioRef === w.audioRef
  );
}
export async function confirmWorks(p: Plan, authority: Authority, signal: AbortSignal) {
  signal.throwIfAborted();
  const status = await authority.access.checkArtistAuthority(p.artistAddress);
  assert.ok(status.allowed && status.runtime.toLowerCase() === p.runtimeAddress);
  const receipts: TrackAccessResult[] = [];
  for (const w of p.works) {
    signal.throwIfAborted();
    assert.ok(await activeRegistration(p, w, authority));
    receipts.push(
      await authority.access.checkTrackAccess({ requester: p.artistAddress, purpose: 'individual', contentHash: w.contentHash, release: identityFor(p, w) })
    );
  }
  signal.throwIfAborted();
  assert.ok(p.works.every((w, i) => matchesRelease(p, w, receipts[i], Date.now())));
}

const challenge = z
  .object({
    action: z.enum(['EXPORT_ARTIST_KEYS', 'ACCEPT_ARTIST_KEYS']),
    nonce: fingerprint,
    issuedAt: z.number().int().positive(),
    expiresAt: z.number().int().positive(),
    packageSha256: fingerprint.nullable()
  })
  .strict();
export type Challenge = z.infer<typeof challenge>;
const signature = z.discriminatedUnion('signatureScheme', [
  z.object({ signatureScheme: z.literal('eip191'), signature: z.string().regex(/^0x[a-fA-F0-9]{130}$/) }).strict(),
  z
    .object({
      signatureScheme: z.literal('product-sr25519-v1'),
      signature: z.string().regex(/^0x[a-fA-F0-9]{128}([a-fA-F0-9]{2})?$/),
      productPublicKey: z.string().regex(/^0x[a-fA-F0-9]{64}$/)
    })
    .strict()
]);
export const approvalSchema = z.object({ challenge, signature }).strict();
export type Approval = z.infer<typeof approvalSchema>;

export function requestApproval(packageSha256: string | null): Challenge {
  const issuedAt = Date.now();
  return challenge.parse({
    action: packageSha256 === null ? 'EXPORT_ARTIST_KEYS' : 'ACCEPT_ARTIST_KEYS',
    nonce: randomBytes(32).toString('hex'),
    issuedAt,
    expiresAt: issuedAt + 300000,
    packageSha256
  });
}
export function approvalMessage(input: Plan, request: Challenge) {
  const p = planSchema.parse(input),
    c = challenge.parse(request);
  return [
    'Dotify · Artist key recovery v1',
    c.action,
    'I authorize this operator to hold the keys for the listed recordings. Copies already shared cannot be recalled.',
    ...(c.action === 'ACCEPT_ARTIST_KEYS' ? ['This rehearsal may serve authorized listeners for up to 30 minutes on this start.'] : []),
    'Chain ' + p.chainId + ' · Directory ' + p.directoryAddress,
    'Artist ' + p.artistAddress,
    'Runtime ' + p.runtimeAddress,
    'Sending operator SHA256 ' + p.issuer,
    'Recovery key SHA256 ' + p.recipient,
    ...p.works.map((w, i) => 'Work ' + (i + 1) + ' · ' + w.contentHash + ' · ' + w.keyVersion + ' · ' + w.audioRef),
    'Plan SHA256 ' + digest(streamingCanonicalJson(p)),
    ...(c.packageSha256 ? ['Exact package SHA256 ' + c.packageSha256] : []),
    'Nonce ' + c.nonce,
    'Issued ' + new Date(c.issuedAt).toISOString(),
    'Expires ' + new Date(c.expiresAt).toISOString()
  ].join('\n');
}
export function requireTime(c: Challenge, now: number) {
  assert.ok(Number.isSafeInteger(now) && c.issuedAt <= now && now < c.expiresAt && c.expiresAt - c.issuedAt === 300000);
}
export async function verifyApproval(p: Plan, input: Approval, archive: string | null, at: number) {
  const consent = approvalSchema.parse(input);
  const c = consent.challenge;
  requireTime(c, at);
  assert.equal(c.packageSha256, archive);
  assert.equal(c.action, archive === null ? 'EXPORT_ARTIST_KEYS' : 'ACCEPT_ARTIST_KEYS');
  const verified = await verifySignatureEnvelope({ ...consent.signature, requester: p.artistAddress }, approvalMessage(p, c), 'Approval does not match');
  assert.ok(verified.valid);
  return consent;
}

// The one-use marker survives restarts, including a failed preparation.
// The dedicated journal is part of the trust state and must never be reset.
export async function consume(directory: string, approval: Approval) {
  await canonicalCheckpointDirectory(directory);
  const c = approval.challenge;
  requireTime(c, Date.now());
  const handle = await open(join(directory, digest(c.nonce) + '.used'), 'wx', 0o600);
  try {
    await handle.writeFile('Used\n');
    await handle.sync();
  } finally {
    await handle.close();
  }
  const dir = await open(directory, 'r');
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}
