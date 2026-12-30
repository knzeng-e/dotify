// Isolated file-service exercise. No frontend or live key route imports this
// file. Distinct from the listener derivative and the Room playback session.
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { verifyMessage, type Address, type Hex } from 'viem';
import { chunkBytes, privateDelivery, type Reader, type Selection } from './privateDelivery';
import { clock, ref, address, reference } from './orderTerms';

type Master = { contract: Address; track: Hex; digest: Hex; size: number };
const maximum = 64 * 1024 * 1024;
type Request = Selection &
  Master & {
    version: bigint;
    nonce: Hex;
    secretHash: Hex;
    reviewed: number;
  };
const hash = (data: Uint8Array): Hex => ('0x' + createHash('sha256').update(data).digest('hex')) as Hex;
const domain = 'Dotify local delivery v1 · 31337';
const aad = (master: Master, offset: number) => Buffer.from([domain, master.contract, master.track, master.digest, master.size, offset].join('/'));

export function sealFixture(contract: Address, track: Hex, input: Uint8Array) {
  address(contract);
  ref(track);
  assert.ok(input.byteLength > 0 && input.byteLength <= maximum);
  const manifest: Master = { contract, track, digest: hash(input), size: input.byteLength };
  // Each test file has a fresh key. Each record under that key has one
  // counter nonce. No key, filename or download token is stored in SQLite.
  const key = randomBytes(32);
  const ranges: { iv: Buffer; data: Buffer; tag: Buffer }[] = [];
  for (let offset = 0; offset < manifest.size; offset += chunkBytes) {
    const iv = Buffer.alloc(12);
    iv.writeUInt32BE(offset / chunkBytes, 8);
    const seal = createCipheriv('aes-256-gcm', key, iv);
    seal.setAAD(aad(manifest, offset));
    const data = Buffer.concat([seal.update(input.subarray(offset, offset + chunkBytes)), seal.final()]);
    ranges.push({ iv, data, tag: seal.getAuthTag() });
  }
  function open(wanted: Master, offset: number) {
    assert.deepEqual(wanted, manifest, 'Unexpected master');
    assert.ok(offset % chunkBytes === 0 && offset >= 0 && offset < manifest.size);
    const row = ranges[offset / chunkBytes];
    const decoder = createDecipheriv('aes-256-gcm', key, row.iv);
    decoder.setAAD(aad(manifest, offset));
    decoder.setAuthTag(row.tag);
    const bytes = Buffer.concat([decoder.update(row.data), decoder.final()]);
    assert.equal(bytes.length, Math.min(chunkBytes, manifest.size - offset));
    return bytes;
  }
  return {
    manifest: { ...manifest },
    open,
    destroy: () => {
      key.fill(0);
    }
  };
}

export function startReview(holder: Address, copy: bigint, version: bigint, master: Master, reviewed: number) {
  const secret = randomBytes(32);
  const request: Request = {
    ...master,
    holder,
    copy,
    version,
    reviewed,
    nonce: ('0x' + randomBytes(32).toString('hex')) as Hex,
    secretHash: hash(secret)
  };
  return { request, secret, message: reviewMessage(request) };
}
function reviewMessage(input: Request) {
  const { holder, copy, version, contract, track, digest, size, reviewed, nonce, secretHash } = input;
  ref(nonce);
  ref(secretHash);
  ref(track);
  ref(digest);
  address(holder);
  address(contract);
  clock(reviewed);
  assert.ok(typeof copy === 'bigint' && copy > 0n && copy < 1n << 256n && typeof version === 'bigint' && version >= 0n && version < 1n << 256n);
  assert.ok(Number.isSafeInteger(size) && size > 0 && size <= maximum);
  return [
    domain,
    'Use one download for this recording. No payment or transfer.',
    'Holder ' + holder,
    'Copies ' + contract,
    'Copy ' + copy + ' · holder version ' + version,
    'Recording ' + track,
    'File SHA-256 ' + digest + ' · ' + size + ' bytes',
    'Start within two minutes of ' + new Date(reviewed).toISOString(),
    'Request ' + nonce,
    'Session ' + secretHash
  ].join('\n');
}

export function delivery(db: DatabaseSync, contract: Address, reader: Reader, now = Date.now) {
  const reserve = privateDelivery(db, contract, reader, now);
  db.exec('CREATE TABLE IF NOT EXISTS originals (recording TEXT PRIMARY KEY, digest TEXT NOT NULL, bytes INTEGER NOT NULL)');
  return async (input: { request: Request; signature: Hex; secret: Uint8Array; offset: number }, vault: ReturnType<typeof sealFixture>) => {
    const { signature, offset } = input;
    const r = structuredClone(input.request);
    const { track, holder, copy, version, size, digest } = r;
    assert.ok(input.secret?.length === 32 && hash(input.secret) === r.secretHash && r.contract === contract, 'Invalid session');
    const message = reviewMessage(r);
    assert.ok(await verifyMessage({ address: holder, message, signature }), 'Approval mismatch');
    let body: Buffer | undefined;
    try {
      const progress = await reserve({ holder, copy, track }, reference(message), offset, (check, time) => {
        assert.ok(time >= r.reviewed && (offset !== 0 || time - r.reviewed < 120000), 'Start a new review');
        assert.ok(check.version === version && check.master === digest && check.bytes === size, 'File or holder changed');
        const recording = reference([domain, contract, track].join('/'));
        db.prepare('INSERT OR IGNORE INTO originals VALUES (?,?,?)').run(recording, digest, size);
        const original = db.prepare('SELECT digest,bytes FROM originals WHERE recording=?').get(recording);
        assert.ok(original?.digest === digest && original.bytes === size, 'The original changed');
        body = vault.open({ contract, track, digest, size }, offset);
      });
      assert.ok(body && body.length === progress.end - progress.offset);
      return { ...progress, body, cacheControl: 'private, no-store' as const };
    } catch (error) {
      if (body) body.fill(0);
      throw error;
    }
  };
}
