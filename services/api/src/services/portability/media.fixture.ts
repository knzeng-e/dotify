// Real AAC in both Bulletin layouts. No external files or public RPC.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { cp, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { blake2b } from '@noble/hashes/blake2';
import { CID } from 'multiformats/cid';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { capturePublishedBulletinArchive, withVerifiedPublishedBulletinArchive } from '../bulletinPublishedArchive.js';
import { buildBulletinMediaGraph, readBulletinMediaPath } from '../bulletinGraph.js';
import { buildBulletinCompactMediaGraph } from '../bulletinCompactGraph.js';
import { readAuthenticatedCompactObject } from '../bulletinCompactReader.js';
import { deriveReleaseKeyMaterial } from '../contentKeyMaterial.js';
import { initializeStreamingNonceLedger, StreamingNonceLedger } from '../streamingNonces.js';
import { encodeStreamingRelease } from '../streamingEncoder.js';
import { decryptStreamingObject, parseStreamingManifest, verifyStreamingManifest, type StreamingScope } from '../streamingFormat.js';
import { formatStreamingReference, parseStreamingReference } from '../streamingReference.js';
import { approvalMessage, requestApproval, scopeFor, type Approval, type Challenge, type Plan, type Work } from './authority.js';
import { authorities, chainId, directoryAddress, guarded, runtimeAddress } from './authority.fixture.js';
import { operatorId } from './envelope.js';

function wave(seconds: number): Buffer {
  const sampleRate = 48000;
  const frames = Math.floor(sampleRate * seconds);
  const bytes = Buffer.alloc(44 + frames * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(frames * 2, 40);
  for (let index = 0; index < frames; index += 1) bytes.writeInt16LE(Math.round(Math.sin((index * 2 * Math.PI * 440) / sampleRate) * 2000), 44 + index * 2);
  return bytes;
}

export const wallet = () => privateKeyToAccount(generatePrivateKey());
export async function consent(plan: Plan, signer: ReturnType<typeof wallet>, c: Challenge = requestApproval(null)): Promise<Approval> {
  return { challenge: c, signature: { signatureScheme: 'eip191', signature: await signer.signMessage({ message: approvalMessage(plan, c) }) } };
}
export const spki = (key: import('node:crypto').KeyObject) => key.export({ type: 'spki', format: 'pem' }).toString();
export const receiverKeys = () => generateKeyPairSync('rsa', { modulusLength: 3072 });
export async function generate(t: TestContext, recipientPublic: import('node:crypto').KeyObject, artistAddress: string, versions = 2) {
  assert.ok(process.env.DOTIFY_TEST_FFMPEG);
  const base = await mkdtemp(join(await realpath(tmpdir()), 'dotify-operators-'));
  t.after(() => rm(base, { force: true, recursive: true }));
  const source = join(base, 'source'),
    destination = join(base, 'recovery');
  for (const d of [source, destination]) {
    await mkdir(d, { mode: 0o700 });
    await mkdir(join(d, 'approvals'), { mode: 0o700 });
  }
  const signer = generateKeyPairSync('ed25519');
  const plan: Plan = {
    schema: 'dotify.artist-handoff.v1',
    artistAddress,
    runtimeAddress,
    chainId,
    directoryAddress,
    issuer: operatorId(signer.publicKey),
    recipient: operatorId(recipientPublic),
    works: []
  };
  const sourceArchives = new Map<string, string>();
  const masters = new Map<string, Buffer>();
  const ledgerPath = join(source, 'ledger');
  await initializeStreamingNonceLedger(ledgerPath);
  const ledger = new StreamingNonceLedger(ledgerPath);
  const derive = (s: StreamingScope) => {
    const secret = masters.get(s.keyVersion);
    return secret ? deriveReleaseKeyMaterial(secret, s) : null;
  };
  for (let i = 0; i < versions; i++) {
    const master = wave(2.2 + i);
    const keyVersion = 'dotify-content-key-v' + (2 + i);
    const contentHash = '0x' + Buffer.from(blake2b(master, { dkLen: 32 })).toString('hex');
    masters.set(keyVersion, randomBytes(32));
    const scope = { chainId, runtimeAddress, keyVersion, contentHash },
      key = derive(scope)!;
    const encoded = await encodeStreamingRelease({ key, master, scope, ledger, ffmpegPath: process.env.DOTIFY_TEST_FFMPEG });
    key.fill(0);
    master.fill(0);
    const build = i === 0 ? buildBulletinMediaGraph : buildBulletinCompactMediaGraph;
    const result = await build(
      encoded.files.map(f => ({ path: f.name, bytes: f.bytes })),
      guarded()
    );
    const audioRef = formatStreamingReference(result.root, keyVersion, i === 0 ? 'unixfs-files-v1' : 'rendition-pack-v1', value => CID.parse(value));
    const original = join(source, 'copy-' + i);
    const captured = await capturePublishedBulletinArchive({
      root: result.root,
      destination: original,
      readBlock: async cid => result.blocks.find(b => b.cid === cid)!.bytes,
      signal: guarded()
    });
    const archiveManifestSha256 = captured.manifestSha256;
    sourceArchives.set(archiveManifestSha256, original);
    await cp(original, join(destination, archiveManifestSha256), { recursive: true, errorOnExist: true, force: false });
    plan.works.push({ audioRef, contentHash, keyVersion, archiveManifestSha256 });
  }
  const sender = authorities(plan);
  async function loseSource() {
    for (const key of masters.values()) key.fill(0);
    masters.clear();
    sourceArchives.clear();
    await rm(source, { recursive: true });
  }
  t.after(() => {
    for (const key of masters.values()) key.fill(0);
  });
  return {
    plan,
    destination,
    masters,
    loseSource,
    sender,
    issuerPublic: signer.publicKey,
    input: {
      plan,
      authority: sender.authority,
      signal: guarded(),
      journal: join(source, 'approvals'),
      archive: (s: string) => sourceArchives.get(s)!,
      signingKey: signer.privateKey,
      recipientPublic,
      derive
    }
  };
}

export async function decode(directory: string, plan: Plan, w: Work, key: Buffer) {
  const ref = parseStreamingReference(w.audioRef, s => CID.parse(s));
  assert.ok(ref);
  const signal = guarded(),
    scope = scopeFor(plan, w);
  const binary = process.env.DOTIFY_TEST_FFMPEG;
  assert.ok(binary);
  await withVerifiedPublishedBulletinArchive(directory, w.archiveManifestSha256, signal, async ({ root, readBlock }) => {
    const manifestBytes = await readBulletinMediaPath(readBlock, root, 'manifest.json', 256 * 1024, signal);
    const manifest = parseStreamingManifest(manifestBytes);
    verifyStreamingManifest(manifest, key, scope);
    const rendition = manifest.renditions[1];
    const parts: Buffer[] = [];
    for (const o of [rendition.init, ...rendition.segments]) {
      const encrypted =
        ref.layout === 'unixfs-files-v1'
          ? await readBulletinMediaPath(readBlock, root, o.path, o.encryptedLength, signal)
          : await readAuthenticatedCompactObject({ readBlock, root, manifestBytes, key, scope, objectPath: o.path, maxBytes: o.encryptedLength, signal });
      parts.push(decryptStreamingObject(encrypted, key, manifest, o));
    }
    const audio = execFileSync(
      binary,
      ['-nostdin', '-v', 'error', '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-ar', '24000', '-ac', '1', '-f', 's16le', 'pipe:1'],
      { env: { PATH: process.env.PATH }, input: Buffer.concat(parts), timeout: 15000, maxBuffer: 1024 * 1024 }
    );
    assert.ok(audio.length >= 48000 && audio.some((_, i) => !(i % 2) && Math.abs(audio.readInt16LE(i)) > 300));
    audio.fill(0);
    for (const part of parts) part.fill(0);
  });
}
