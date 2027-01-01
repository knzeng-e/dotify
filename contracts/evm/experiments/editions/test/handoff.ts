import { provisionLedger, reopenLedger, type Binding } from '../ledgerCustody';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256, type Hex } from 'viem';
import { artistFixture } from './artist.fixture';
import { store } from '../privateOrders';
import { reference } from '../orderTerms';
import { venueDesk, type Benefit } from '../holderBenefits';
import { localHandoff } from '../localHandoff';
import { privateHandoff } from '../privateHandoff';
import { chunkBytes, privateDelivery } from '../privateDelivery';
import { receiptMessage, type Invitation } from '../giftTerms';

async function fixture(db: DatabaseSync) {
  const f = await artistFixture(db);
  const publisher = (await f.copies.getEvents.Published())[0].transactionHash;
  await f.shop.fund(f.deposit('received'));
  const purchase = await f.approve(f.terms('purchase'), 'album');
  const copy = await f.issue((await f.shop.accept(purchase)).issue);
  await f.shop.reconcile(purchase.purchase.id);
  const facts = { active: true, proof: 0 };
  const originals: ReadonlyMap<Hex, { digest: Hex; size: number }> =
    'originals' in f && f.originals instanceof Map
      ? f.originals
      : new Map(purchase.purchase.offer.lines.map(({ track }) => [track, { digest: sha256(Buffer.alloc(1024)), size: 1024 }]));
  const lookedUp: string[] = [];
  const registry = {
    personalProof: async (holder: typeof f.listener, block: { blockHash: Hex }) => {
      lookedUp.push(holder);
      const tier = f.proofs.get(holder);
      return tier ? { subject: holder, context: 'dotify', tier, blockHash: block.blockHash } : undefined;
    },
    publication: async () => publisher,
    recording: async (track: Hex) => {
      const file = originals.get(track);
      return file ? { ...facts, bytes: file.size, master: file.digest } : { ...facts };
    },
    unchanged: () => true
  };
  const source = await localHandoff(f.contract, registry);
  const ticket: Benefit = {
    artist: f.issuer,
    contract: f.contract,
    runtime: f.runtime,
    edition: f.edition,
    venue: f.publisher,
    kind: 'event',
    until: f.now() + 86400000,
    campaign: reference('one entry')
  };
  const desk = venueDesk(db, f.publisher, f.owner, () => ticket, f.now);
  async function admission() {
    const { challenge, message } = await desk.prepare(f.listener, copy, ticket.campaign);
    const signature = await sign(message, f.buyer);
    return () => desk.redeem(challenge, signature);
  }
  const access = (ledger: DatabaseSync) => privateHandoff(ledger, f.contract, source, () => [ticket], f.now);
  const gifts = access(db);
  const claim = (ledger: DatabaseSync) => privateDelivery(ledger, f.contract, source.delivery, f.now);
  const single = { holder: f.listener, copy, track: f.single };
  const sign = (message: string, signer = f.next) => signer.signMessage({ account: signer.account, message });
  async function open() {
    const { invitation, message } = await gifts.prepare(f.listener, f.recipient, copy);
    await gifts.offer(invitation, await sign(message, f.buyer));
    return invitation;
  }
  async function inspect(invitation: Invitation) {
    const challenge = gifts.challenge(invitation, 'review');
    const approval = await sign(challenge.message);
    const { quote, message } = await gifts.review(challenge.request, approval);
    const signature = await sign(message);
    const accept = (service = gifts) => service.accept(challenge.request, message, signature);
    return { accept, challenge, quote, message, signature, approval };
  }
  const move = () => f.copies.write.safeTransferFrom([f.listener, f.recipient, copy, 1n, '0x'], { account: f.buyer.account });
  const reconcile = async (o: Invitation, tx: Hex) => gifts.reconcile(o, tx, await sign(receiptMessage(o, tx)));
  return { ...f, lookedUp, reconcile, facts, ticket, copy, singleSelection: single, sign, open, inspect, claim, move, admission, source, access, gifts };
}

describe('Giving a copy, after a private review', () => {
  let db: DatabaseSync, other: DatabaseSync, folder: string, path: Binding;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'dotify-test-handoff-'));
    path = provisionLedger(join(folder, 'book'), join(folder, 'witness'));
    db = reopenLedger(path);
    other = reopenLedger(path);
  });
  afterEach(() => {
    db.close();
    other.close();
    rmSync(folder, { recursive: true, force: true });
  });
  it('discloses to one intended recipient, carries remaining uses across the actual transfer and asks for fresh personal proof', async () => {
    const f = await fixture(db);
    const claim = f.claim(db);
    f.proofs.set(f.listener, 2);
    await claim(f.singleSelection, reference('one use'));
    await (
      await f.admission()
    )();
    const prepared = await f.gifts.prepare(f.listener, f.recipient, f.copy);
    assert.deepEqual(Object.keys(prepared).sort(), ['invitation', 'message']);
    const o = prepared.invitation;
    assert.throws(() => f.gifts.challenge(o, 'review'));
    await assert.rejects(f.gifts.offer(o, await f.sign(prepared.message)), /Approval mismatch/);
    const signature = await f.sign(prepared.message, f.buyer);
    await f.gifts.offer(o, signature);
    await assert.rejects(f.gifts.offer(o, signature), /unavailable/);
    assert.throws(() => f.gifts.challenge({ ...o, to: f.publisher }, 'review'));
    const untrusted = f.gifts.challenge(o, 'review');
    await assert.rejects(f.gifts.review(untrusted.request, await f.sign(untrusted.message, f.artist)), /Approval mismatch/);
    const r = await f.inspect(o);
    assert.deepEqual(
      r.quote.tracks.map(t => [t.included, t.remaining, t.proof]),
      [
        [true, 3, 0],
        [true, 4, 0],
        [true, 4, 2],
        [false, null, 0]
      ]
    );
    assert.equal(r.quote.benefits[0].used, true);
    assert.match(r.message, /Already used/);
    assert.deepEqual(r.quote.tracks[3], { track: f.outside, included: false, route: 1, proof: 0, active: true, remaining: null });
    assert.match(r.message, /Excluded · Streaming route month · Proof none · Listed as active/);
    assert.ok(!r.message.includes('subject'));
    await assert.rejects(f.gifts.review(r.challenge.request, r.approval), /used request/);
    await assert.rejects(f.gifts.accept(r.challenge.request, r.message, r.approval), /mismatch/);
    await assert.rejects(f.gifts.accept(r.challenge.request, r.message, await f.sign(r.message, f.buyer)), /mismatch/);
    const accepted = await r.accept();
    assert.equal(accepted.amount, 1n);
    assert.equal(await f.copies.read.balanceOf([f.listener, f.copy]), 1n);
    await assert.rejects(r.accept());
    const tx = await f.move();
    assert.deepEqual(f.lookedUp, []);
    await assert.rejects(f.gifts.reconcile(o, tx, await f.sign(receiptMessage(o, tx), f.artist)), /mismatch/);
    await assert.rejects(f.gifts.reconcile(o, tx, await f.sign(receiptMessage(o, reference('other tx')))), /mismatch/);
    const receipt = await f.reconcile(o, tx);
    assert.equal(receipt.status, 'observed');
    assert.equal(receipt.version, 1n);
    assert.equal(receipt.sameTerms, true);
    await assert.rejects(f.reconcile(o, tx));
    await assert.rejects(claim(f.singleSelection, reference('sender')));
    const target = { ...f.singleSelection, holder: f.recipient };
    assert.equal((await claim(target, reference('receiver'))).remaining, 2);
    assert.equal((await claim({ ...target, track: f.monthly }, reference('no membership'))).remaining, 3);
    await assert.rejects(claim({ ...target, track: f.human }, reference('no proof')), /Proof/);
    f.proofs.set(f.recipient, 1);
    await assert.rejects(claim({ ...target, track: f.human }, reference('Lite')), /Proof/);
    f.proofs.set(f.recipient, 2);
    assert.equal((await claim({ ...target, track: f.human }, reference('Full'))).remaining, 3);
    await assert.rejects(claim({ ...target, track: f.outside }, reference('excluded')), /Unavailable/);
    assert.deepEqual(f.lookedUp, [f.recipient, f.recipient, f.recipient]);
    const stored = JSON.stringify(db.prepare('SELECT * FROM gifts').all());
    for (const secret of [f.recipient, f.listener, f.single, r.signature, signature, o.nonce, r.message]) assert.ok(!stored.includes(secret));
  });
  it('allows the sender to withdraw and the recipient to decline without movement or replay', async () => {
    const f = await fixture(db);
    for (const purpose of ['cancel', 'decline'] as const) {
      const o = await f.open();
      const offer = await f.inspect(o);
      const c = f.gifts.challenge(o, purpose);
      const signer = purpose === 'cancel' ? f.buyer : f.next;
      await assert.rejects(f.gifts.dismiss(c.request, await f.sign(c.message, signer === f.buyer ? f.next : f.buyer)));
      await assert.rejects(f.gifts.dismiss(c.request, offer.approval));
      const proof = await f.sign(c.message, signer);
      await f.gifts.dismiss(c.request, proof);
      await assert.rejects(f.gifts.dismiss(c.request, proof));
      await assert.rejects(offer.accept());
    }
    const o = await f.open();
    const c = f.gifts.challenge(o, 'review');
    f.environment.now += 60000;
    await assert.rejects(f.gifts.review(c.request, await f.sign(c.message)), /expired/);
    const gift = await f.inspect(o);
    f.environment.now += 60000;
    await assert.rejects(gift.accept(), /Review again/);
    f.environment.now -= 1;
    await assert.rejects(gift.accept(f.access(other)), /Clock moved back/);
    f.environment.now += 1;
    f.environment.now += 180000;
    assert.throws(() => f.gifts.challenge(o, 'review'));
    assert.equal((await f.claim(db)(f.singleSelection, reference('still mine'))).remaining, 3);
  });
  it('requires review after activity, a benefit, proof policy or availability change, even after recharging to the same visible balance', async () => {
    const f = await fixture(db);
    const o = await f.open();
    const original = await f.inspect(o);
    const debit = f.claim(other);
    for (let i = 0; i < 4; i++) await debit(f.singleSelection, reference('download' + i));
    await assert.rejects(original.accept(), /Terms changed/);
    await f.shop.accept(await f.approve(f.terms('extend'), 'reset', { selection: { copy: f.copy, version: 0n, cycle: 1 } }));
    await assert.rejects(original.accept(), /Terms changed/);
    const beforeEntry = await f.inspect(o);
    assert.deepEqual(beforeEntry.quote.tracks, original.quote.tracks);
    assert.notEqual(beforeEntry.quote.commitment, original.quote.commitment);
    await (
      await f.admission()
    )();
    await assert.rejects(beforeEntry.accept(), /Terms changed/);
    const beforeChange = await f.inspect(o);
    f.facts.active = false;
    await assert.rejects(beforeChange.accept(), /Terms changed/);
    f.facts.active = true;
    f.facts.proof = 1;
    await assert.rejects(beforeChange.accept(), /Terms changed/);
    const revised = await f.inspect(o);
    assert.equal(revised.quote.tracks[0].proof, 1);
    assert.ok(revised.quote.benefits[0].used);
    await assert.rejects(beforeChange.accept(), /Review again/);
    await revised.accept();
    await f.reconcile(o, await f.move());
    const target = { ...f.singleSelection, holder: f.recipient };
    await assert.rejects(debit(target, reference('no new proof')), /Proof/);
    f.proofs.set(f.recipient, 1);
    f.facts.active = false;
    await assert.rejects(debit(target, reference('on hold')), /Unavailable/);
    f.facts.active = true;
    assert.equal((await debit(target, reference('active'))).remaining, 3);
  });
  it('serializes a last download against acceptance across independent connections', async () => {
    const f = await fixture(db);
    const claim = f.claim(other);
    for (let i = 0; i < 3; i++) await claim(f.singleSelection, reference('use' + i));
    const o = await f.open();
    const reviewed = await f.inspect(o);
    assert.equal(reviewed.quote.tracks[0].remaining, 1);
    const [download, decision] = await Promise.allSettled([claim(f.singleSelection, reference('last')), reviewed.accept()]);
    assert.equal([download, decision].filter(r => r.status === 'fulfilled').length, 1);
    const n = db.prepare('SELECT count(*) AS n FROM deliveries').get()!.n;
    if (decision.status === 'fulfilled') {
      assert.equal(n, 3);
      await assert.rejects(claim(f.singleSelection, reference('held')), /Transfer review/);
    } else {
      assert.equal(n, 4);
      assert.match(decision.reason.message, /Terms changed/);
      const revised = await f.inspect(o);
      assert.equal(revised.quote.tracks[0].remaining, 0);
      await revised.accept();
    }
  });
  it('blocks both recharge paths, an in-flight range and a ticket until timeout, even across a restart', async () => {
    const f = await fixture(db);
    const claim = f.claim(db);
    for (let i = 0; i < 4; i++) await claim(f.singleSelection, reference('used' + i));
    const recharge = await f.approve(f.terms('extend'), 'again', { selection: { copy: f.copy, version: 0n, cycle: 1 } });
    const resume = privateDelivery(db, f.contract, async s => ({ ...(await f.sources.readCopy(s)), bytes: chunkBytes + 8 }), f.now);
    const target = { ...f.singleSelection, track: f.monthly };
    const request = reference('partial');
    const start = await resume(target, request);
    const admit = await f.admission();
    const o = await f.open();
    const review = await f.inspect(o);
    const decision = await review.accept(f.access(other));
    other.close();
    other = reopenLedger(path);
    await assert.rejects(review.accept(f.access(other)));
    await assert.rejects(f.claim(other)(target, reference('restart')), /Transfer review/);
    await assert.rejects(admit(), /Transfer review/);
    await assert.rejects(f.shop.accept(recharge), /Transfer review/);
    await assert.rejects(claim.extend(f.singleSelection, reference('receipt')), /Transfer review/);
    await assert.rejects(resume(target, request, start.end), /Transfer review/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM extensions').get()!.n, 0);
    f.environment.now = decision.until;
    assert.equal((await resume(target, request, start.end)).complete, true);
    await f.shop.accept(recharge);
    assert.equal(db.prepare('SELECT count(*) AS n FROM extensions').get()!.n, 1);
    const tx = await f.move();
    await assert.rejects(f.reconcile(o, tx), /Check current holder/);
    assert.equal((await claim({ ...f.singleSelection, holder: f.recipient }, reference('new owner'))).remaining, 3);
  });
  it('recognizes a direct move, refuses a delayed old read and reports drift after the recipient spends', async () => {
    const f = await fixture(db);
    const o = await f.open();
    const before = await f.inspect(o);
    const obsolete = await f.sources.readCopy(f.singleSelection);
    await before.accept();
    const tx = await f.move();
    const target = { ...f.singleSelection, holder: f.recipient };
    assert.equal((await f.claim(other)(target, reference('new holder'))).remaining, 3);
    const receipt = await f.reconcile(o, tx);
    assert.equal(receipt.sameTerms, false);
    const delayed = privateDelivery(db, f.contract, async () => obsolete, f.now);
    await assert.rejects(delayed(f.singleSelection, reference('too late')), /Stale observation/);
    await f.handoff(f.copy, f.next, f.buyer);
    await assert.rejects(before.accept());
    const next = await f.open();
    const updated = await f.inspect(next);
    assert.equal(updated.quote.tracks[0].remaining, 3);
    await updated.accept();
    await assert.rejects(f.reconcile(next, tx));
    assert.equal((await f.reconcile(next, await f.move())).version, 3n);
  });
  it('rejects a late standing benefit check for a former owner, even across connections', async () => {
    const f = await fixture(db);
    const deal: Benefit = { ...f.ticket, kind: 'standing', until: null };
    const seen = await f.owner(f.listener, f.copy);
    const stale = venueDesk(
      db,
      f.publisher,
      async () => seen,
      () => deal,
      f.now
    );
    const o = await f.open();
    const current = await f.inspect(o);
    await current.accept(f.access(other));
    const verify = async () => {
      const check = await stale.prepare(f.listener, f.copy, deal.campaign);
      return stale.redeem(check.challenge, await f.sign(check.message, f.buyer));
    };
    assert.equal((await verify()).accepted, true);
    await f.reconcile(o, await f.move());
    await assert.rejects(verify(), /Stale ownership/);
  });
  it('refuses an older approval after the copy returns and ignores self transfers', async () => {
    const f = await fixture(db);
    const o = await f.open();
    const before = await f.inspect(o);
    await f.handoff(f.copy);
    await f.handoff(f.copy, f.next, f.buyer);
    await assert.rejects(before.accept(), /Ownership changed/);
    await assert.rejects(f.inspect(o), /Ownership changed/);
    const latest = await f.open();
    await (await f.inspect(latest)).accept();
    const tx = await f.copies.write.safeTransferFrom([f.listener, f.listener, f.copy, 1n, '0x'], { account: f.buyer.account });
    await assert.rejects(f.reconcile(latest, tx));
    await assert.rejects(f.claim(other)(f.singleSelection, reference('no release')), /Transfer review/);
    assert.equal((await f.reconcile(latest, await f.move())).sameTerms, true);
  });
  it('refuses yesterday’s three-use backup after the last dispatch and an event, even after a transfer', async () => {
    const f = await fixture(db);
    const first = f.claim(db);
    for (let i = 0; i < 3; i++) await first(f.singleSelection, reference('saved ' + i));
    const backup = join(folder, 'three');
    const oldWitness = join(folder, 'old-witness');
    // Simulate an operator with a verified offline copy of the primary file.
    db.close();
    other.close();
    copyFileSync(path.ledger, backup);
    copyFileSync(path.witness, oldWitness);
    db = reopenLedger(path);
    other = reopenLedger(path);
    const results = await Promise.allSettled([db, other].map((handle, i) => f.claim(handle)(f.singleSelection, reference('last ' + i))));
    const [granted] = results.filter(r => r.status === 'fulfilled');
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.ok(granted.status === 'fulfilled' && granted.value.remaining === 0);
    const desk = venueDesk(db, f.publisher, f.owner, () => f.ticket, f.now);
    const { challenge, message } = await desk.prepare(f.listener, f.copy, f.ticket.campaign);
    await desk.redeem(challenge, await f.sign(message, f.buyer));
    await f.move();
    db.close();
    other.close();
    const latest = join(folder, 'current');
    const witness = join(folder, 'current-witness');
    copyFileSync(path.ledger, latest);
    copyFileSync(path.witness, witness);
    // Keep path, ownership and mode unchanged to distinguish old content.
    copyFileSync(backup, path.ledger);
    assert.throws(() => reopenLedger(path), /recovery/);
    copyFileSync(latest, path.ledger);
    copyFileSync(oldWitness, path.witness);
    assert.throws(() => reopenLedger(path), /recovery/);
    copyFileSync(witness, path.witness);
    db = reopenLedger(path);
    other = reopenLedger(path);
    const target = { ...f.singleSelection, holder: f.recipient };
    await assert.rejects(f.claim(db)(target, reference('fifth')), /limit/);
    const current = venueDesk(other, f.publisher, f.owner, () => f.ticket, f.now);
    const attempt = await current.prepare(f.recipient, f.copy, f.ticket.campaign);
    await assert.rejects(current.redeem(attempt.challenge, await f.sign(attempt.message)), /already used/);
    assert.equal((await f.claim(db)({ ...target, track: f.monthly }, reference('separate'))).remaining, 3);
  });

  it('keeps the paid refill, remaining uses and artist proceeds together through an interrupted witness write', async () => {
    const f = await fixture(db);
    const claim = f.claim(db);
    for (let i = 0; i < 4; i++) await claim(f.singleSelection, reference('used ' + i));
    const order = await f.approve(f.terms('extend'), 'again', { selection: { copy: f.copy, version: 0n, cycle: 1 } });
    const balance = f.shop.balance(f.listener);
    const prior = f.shop.earnings(f.issuer);
    const redeem = await f.admission();
    db.exec("CREATE TEMP TRIGGER fail_head BEFORE UPDATE ON witness.proof BEGIN SELECT RAISE(ABORT,'witness unavailable'); END");
    await assert.rejects(f.shop.accept(order), /witness unavailable/);
    await assert.rejects(redeem(), /witness unavailable/);
    assert.equal(f.shop.balance(f.listener), balance);
    assert.deepEqual(f.shop.earnings(f.issuer), prior);
    await assert.rejects(f.claim(other)(f.singleSelection, reference('no bonus')), /limit/);
    db.exec('DROP TRIGGER temp.fail_head');
    await redeem();
    const success = await f.shop.accept(order);
    const recipient = f.shop.balance(f.listener);
    assert.equal(recipient, balance - order.purchase.offer.price);
    const credits = f.shop.earnings(f.issuer);
    assert.equal(credits.length, prior.length + 1);
    db.close();
    other.close();
    db = reopenLedger(path);
    other = reopenLedger(path);
    const recovered = store(db, f.vault, f.sources, f.now);
    assert.deepEqual(await recovered.accept(order), success);
    assert.equal(recovered.balance(f.listener), recipient);
    assert.deepEqual(recovered.earnings(f.issuer), credits);
    assert.equal((await f.claim(other)(f.singleSelection, reference('new use'))).remaining, 3);
    other.exec('DELETE FROM extensions');
    await assert.rejects(recovered.accept(order), /recovery/);
    assert.throws(() => recovered.balance(f.listener), /recovery/);
  });

  it('checks both open handles again after selective deletion before a download, gift review or payment', async () => {
    const f = await fixture(db);
    const a = f.claim(db),
      b = f.claim(other);
    await a(f.singleSelection, reference('first'));
    const o = await f.open();
    const invitation = await f.inspect(o);
    other.exec('DELETE FROM deliveries');
    await assert.rejects(a(f.singleSelection, reference('second')), /recovery/);
    await assert.rejects(b(f.singleSelection, reference('third')), /recovery/);
    await assert.rejects(invitation.accept(), /recovery/);
    assert.throws(() => f.shop.earnings(f.issuer), /recovery/);
    assert.throws(() => f.access(other), /recovery/);
    assert.throws(() => reopenLedger(path), /recovery/);
  });
});
