import { memoryFixture, provisionLedger, reopenLedger } from '../ledgerCustody';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { artistFixture } from './artist.fixture';
import { delivery, sealFixture, startReview } from '../masterDelivery';
import { chunkBytes } from '../privateDelivery';
const sample = Buffer.alloc(chunkBytes * 2 + 9);
for (let i = 0; i < sample.length; i++) sample[i] = i % 251;

async function checkout(db: DatabaseSync) {
  const f = await artistFixture(db);
  await f.shop.fund(f.deposit('init'));
  const purchase = await f.approve(f.terms('purchase'), 'album');
  const copy = await f.issue((await f.shop.accept(purchase)).issue);
  await f.shop.reconcile(purchase.purchase.id);
  const read = delivery(db, f.contract, f.sources.readCopy, f.now);
  async function review(vault: ReturnType<typeof sealFixture>, version = 0n, owner = f.buyer) {
    const { secret, request, message } = startReview(owner.account.address, copy, version, vault.manifest, f.now());
    const signature = await owner.signMessage({ account: owner.account, message });
    return { request, secret, signature, offset: 0 };
  }
  const master = (track = f.single, bytes = sample) => {
    const vault = sealFixture(f.contract, track, bytes);
    f.environment.bytes = bytes.length;
    f.environment.master = vault.manifest.digest;
    return vault;
  };
  return { ...f, read, copy, review, master };
}
describe('Local encrypted originals', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = memoryFixture();
  });
  afterEach(() => db.close());
  it('charges only when the authenticated original opens, resumes in order and refuses a completed replay', async () => {
    const f = await checkout(db);
    const vault = f.master(f.monthly);
    const auth = await f.review(vault);
    await assert.rejects(f.read({ ...auth, secret: Buffer.alloc(32) }, vault));
    await assert.rejects(f.read({ ...auth, request: { ...auth.request, version: 1n } }, vault));
    await assert.rejects(f.read({ ...auth, offset: chunkBytes }, vault));
    f.environment.active = false;
    await assert.rejects(f.read(auth, vault));
    f.environment.active = true;
    const broken = f.master(f.monthly);
    broken.destroy();
    await assert.rejects(f.read(auth, broken));
    const a = await f.read(auth, vault);
    assert.equal(a.remaining, 3);
    assert.equal(a.cacheControl, 'private, no-store');
    assert.equal(a.resumed, false);
    await assert.rejects(f.read(auth, vault));
    await assert.rejects(f.read({ ...auth, offset: a.end + 1 }, vault));
    f.environment.now += 140000;
    const b = await f.read({ ...auth, offset: a.end }, vault);
    assert.ok(b.resumed && !b.complete);
    const c = await f.read({ ...auth, offset: b.end }, vault);
    assert.ok(c.resumed && c.complete);
    assert.equal(c.remaining, 3);
    assert.deepEqual(Buffer.concat([a.body, b.body, c.body]), sample);
    await assert.rejects(f.read({ ...auth, offset: b.end }, vault));
    const changed = f.master(f.monthly, Buffer.alloc(sample.length, 7));
    await assert.rejects(f.read(await f.review(changed), changed), /original changed/);
    vault.destroy();
    changed.destroy();
  });
  it('requires the current holder’s proof even on resume. A transfer back invalidates the first session', async () => {
    const f = await checkout(db);
    const vault = f.master(f.human);
    const auth = await f.review(vault);
    await assert.rejects(f.read(auth, vault), /Proof required/);
    f.proofs.set(f.listener, 1);
    await assert.rejects(f.read(auth, vault), /Proof required/);
    f.proofs.set(f.listener, 2);
    const part = await f.read(auth, vault);
    assert.equal(part.remaining, 3);
    const resume = { ...auth, offset: part.end };
    f.proofs.clear();
    await assert.rejects(f.read(resume, vault));
    f.proofs.set(f.listener, 2);
    await f.handoff(f.copy);
    await assert.rejects(f.read(resume, vault));
    const next = await f.review(vault, 1n, f.next);
    await assert.rejects(f.read(next, vault), /Proof required/);
    f.proofs.set(f.recipient, 2);
    assert.equal((await f.read(next, vault)).remaining, 2);
    await f.handoff(f.copy, f.next, f.buyer);
    await assert.rejects(f.read(resume, vault));
    assert.equal((await f.read(await f.review(vault, 2n), vault)).remaining, 1);
    vault.destroy();
  });
  it('keeps four slots across transfers for each included recording, refuses an excluded title even with a paid month', async () => {
    const f = await checkout(db);
    await f.shop.accept(await f.approve(f.terms('month'), 'listen'));
    assert.ok(f.shop.coversMonth(f.listener, f.issuer, f.runtime, f.outside));
    const denied = f.master(f.outside);
    await assert.rejects(f.read(await f.review(denied), denied));
    denied.destroy();
    const vault = f.master(f.monthly, Buffer.from('local bytes'));
    for (let i = 0; i < 3; i++) assert.equal((await f.read(await f.review(vault), vault)).remaining, 3 - i);
    await f.handoff(f.copy);
    const a = await f.review(vault, 1n, f.next),
      b = await f.review(vault, 1n, f.next);
    const results = await Promise.allSettled([f.read(a, vault), f.read(b, vault)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    await f.handoff(f.copy, f.next, f.buyer);
    await assert.rejects(f.read(await f.review(vault, 2n), vault), /Download limit/);
    const single = f.master();
    assert.equal((await f.read(await f.review(single, 2n), single)).remaining, 3);
    vault.destroy();
    single.destroy();
  });
  it('expires the first approval and each unfinished delivery on the service clock', async () => {
    const f = await checkout(db);
    const vault = f.master();
    const stale = await f.review(vault);
    f.environment.now += 120000;
    await assert.rejects(f.read(stale, vault));
    const ok = await f.review(vault);
    const first = await f.read(ok, vault);
    assert.equal(first.remaining, 3);
    f.environment.now = first.expiresAt;
    await assert.rejects(f.read({ ...ok, offset: first.end }, vault));
    vault.destroy();
  });
});

it('erases staged bytes and charges nothing when the witness cannot commit', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'dotify-test-body-'));
  const pair = provisionLedger(join(folder, 'history'), join(folder, 'proof'));
  const db = reopenLedger(pair);
  try {
    const f = await checkout(db);
    const vault = f.master();
    try {
      const auth = await f.review(vault);
      const staged: Buffer[] = [];
      db.exec("CREATE TEMP TRIGGER fail_head BEFORE UPDATE ON witness.proof BEGIN SELECT RAISE(ABORT,'witness unavailable'); END");
      await assert.rejects(
        f.read(auth, {
          ...vault,
          open(...args) {
            const plaintext = vault.open(...args);
            staged.push(plaintext);
            return plaintext;
          }
        }),
        /witness unavailable/
      );
      assert.equal(staged.length, 1);
      assert.ok(staged[0].length > 0 && staged[0].every(byte => byte === 0));
      assert.equal(db.prepare('SELECT count(*) n FROM deliveries').get()!.n, 0);
      db.exec('DROP TRIGGER temp.fail_head');
      const retry = await f.read(auth, vault);
      assert.equal(retry.remaining, 3);
      assert.deepEqual(retry.body, sample.subarray(0, retry.end));
      retry.body.fill(0);
    } finally {
      vault.destroy();
    }
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
