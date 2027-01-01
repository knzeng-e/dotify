import { provisionLedger, reopenLedger, type Binding } from '../ledgerCustody';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import hre from 'hardhat';
import { reference } from '../orderTerms';
import { store } from '../privateOrders';
import { privateDelivery } from '../privateDelivery';
import * as fixtures from './artist.fixture';
const { artistFixture, memoryFixture } = fixtures as typeof fixtures & { memoryFixture?: () => DatabaseSync };
import { Route } from '../localReader';

describe('Private checkout · isolated local credit', () => {
  let path: string, db: DatabaseSync, binding: Binding;
  beforeEach(() => {
    path = mkdtempSync(join(tmpdir(), 'dotify-orders-'));
    binding = provisionLedger(join(path, 'shop'), join(path, 'witness'));
    db = reopenLedger(binding);
  });
  afterEach(() => {
    db.close();
    rmSync(path, { recursive: true, force: true });
  });

  it('refuses to take credit on a changed master, unsigned replacement, missing file or newly restricted title', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init'));
    const o = f.terms('purchase');
    const signed = await f.approve(o, 'first');
    const file = f.originals.get(f.single)!;
    f.originals.delete(f.single);
    await assert.rejects(f.shop.accept(signed), /missing/);
    f.originals.set(f.single, { ...file, digest: reference('substitution') });
    await assert.rejects(f.shop.accept(signed), /original changed/);
    const replacement = await f.approve(f.terms('purchase', 'edited'), 'second');
    await assert.rejects(f.shop.accept(replacement), /original changed/);
    f.originals.set(f.single, { ...file, size: file.size + 1 });
    await assert.rejects(f.shop.accept(signed), /original changed/);
    f.originals.set(f.single, file);
    const edited = structuredClone(signed);
    edited.purchase.offer.lines[0].original!.size++;
    await assert.rejects(f.shop.accept(edited), /Approval mismatch/);
    const none = structuredClone(o);
    none.lines[0].original = null;
    await assert.rejects(f.approve(none, 'missing'), /needs an original/);
    f.policies.set(f.monthly, 2);
    await assert.rejects(f.shop.accept(signed), /Offer changed/);
    assert.equal(f.shop.balance(f.listener), 1000n);
    assert.equal(f.shop.earnings(f.publisher).length, 0);
    await assert.rejects(f.shop.accept(await f.approve(f.terms('purchase', 'disclosed'), 'new')), /Offer changed/);
    f.policies.set(f.monthly, 0);
    f.routes.set(f.monthly, Route.Single);
    await assert.rejects(f.shop.accept(signed), /Offer changed/);
    await assert.rejects(f.shop.accept(await f.approve(f.terms('month'), 'month')), /Offer changed/);
    f.routes.set(f.monthly, Route.Month);
    const reordered = f.terms('purchase', 'reordered');
    reordered.lines.reverse();
    f.offers.set(reordered.revision, reordered);
    await assert.rejects(f.shop.accept(await f.approve(reordered, 'reordered')), /Offer changed/);
    assert.equal(f.shop.balance(f.listener), 1000n);
    assert.equal((await f.shop.accept(signed)).state, 'pending');
  });
  it('rejects concurrent changes to an earlier policy, original or month row before reserving any money', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init'));
    const original = f.originals.get(f.single)!;
    for (const change of ['proof', 'file', 'month'] as const) {
      const signed = await f.approve(f.terms(change === 'month' ? 'month' : 'purchase', change), change);
      let index = 0;
      f.hooks.onRecording = async () => {
        if (++index !== 2) return;
        if (change === 'proof') f.policies.set(f.single, 2);
        else if (change === 'file') f.originals.delete(f.single);
        else f.routes.set(f.monthly, Route.Single);
      };
      await assert.rejects(f.shop.accept(signed), /Offer changed/);
      assert.ok(index >= 2);
      delete f.hooks.onRecording;
      f.policies.set(f.single, 0);
      f.originals.set(f.single, original);
      f.routes.set(f.monthly, Route.Month);
      assert.equal(f.shop.balance(f.listener), 1000n);
      assert.equal(f.shop.earnings(f.publisher).length, 0);
      assert.equal(db.prepare('SELECT count(*) AS n FROM purchases').get()!.n, 0);
    }
  });
  it('checks the final artist allocation after reading the recordings for either kind of purchase', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init'));
    for (const kind of ['month', 'purchase'] as const) {
      const offer = f.terms(kind);
      const signed = await f.approve(offer, kind);
      f.hooks.onRecording = async () => {
        f.offers.get(offer.revision)!.lines[0].shares[1].recipient = f.recipient;
      };
      await assert.rejects(f.shop.accept(signed), /Offer changed/);
      delete f.hooks.onRecording;
      f.offers.delete(offer.revision);
      f.terms(kind, 'successor ' + kind);
      await assert.rejects(f.shop.accept(signed), /Offer changed/);
    }
    assert.equal(f.shop.balance(f.listener), 1000n);
    assert.equal(f.shop.earnings(f.publisher).length, 0);
    assert.equal(f.shop.earnings(f.recipient).length, 0);
    assert.equal(f.shop.priorMonth(f.listener, f.issuer, f.runtime), null);
    assert.equal(db.prepare('SELECT count(*) AS n FROM purchases').get()!.n, 0);
  });
  it('revalidates both shares and holder from one head before replenishing an exhausted copy', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init'));
    const album = await f.approve(f.terms('purchase'), 'album');
    const copy = await f.issue((await f.shop.accept(album)).issue);
    await f.shop.reconcile(album.purchase.id);
    const target = { holder: f.listener, copy, track: f.single };
    const claim = privateDelivery(db, f.contract, f.sources.readCopy, f.now);
    for (let i = 0; i < 4; i++) await claim(target, reference('start ' + i));
    const selection = { copy, version: 0n, cycle: 1 };
    const offer = f.terms('extend');
    const request = await f.approve(offer, 'recharge', { selection });
    const file = f.originals.get(f.single)!;
    f.originals.set(f.single, { ...file, digest: reference('new original') });
    await assert.rejects(f.shop.accept(request), /original changed/);
    f.originals.set(f.single, file);
    f.hooks.onRecording = async () => {
      f.offers.get(offer.revision)!.lines[0].shares[1].recipient = f.recipient;
    };
    await assert.rejects(f.shop.accept(request), /Offer changed/);
    delete f.hooks.onRecording;
    f.offers.delete(offer.revision);
    f.terms('extend', 'superseding offer');
    await assert.rejects(f.shop.accept(request), /Offer changed/);
    f.offers.set(offer.revision, structuredClone(offer));
    f.hooks.onRecording = async () => {
      await hre.network.provider.send('evm_mine');
    };
    await assert.rejects(f.shop.accept(request), /New local head/);
    delete f.hooks.onRecording;
    f.policies.set(f.single, 2);
    await assert.rejects(f.shop.accept(request), /Offer changed/);
    const fresh = await f.approve(f.terms('extend', 'full'), 'another', { selection });
    await assert.rejects(f.shop.accept(fresh), /Proof required/);
    assert.equal(f.shop.balance(f.listener), 700n);
    assert.equal(f.shop.earnings(f.publisher).length, 3);
    assert.equal(f.shop.earnings(f.recipient).length, 0);
    f.proofs.set(f.listener, 2);
    await assert.rejects(claim(target, reference('still empty')), /Download limit/);
    f.reads.length = 0;
    assert.equal((await f.shop.accept(fresh)).state, 'paid');
    assert.deepEqual(f.reads.map(r => r.part).sort(), ['proof', 'recording', 'terms']);
    assert.equal(new Set(f.reads.map(r => r.at)).size, 1);
    assert.equal(f.shop.balance(f.listener), 600n);
    assert.equal((await claim(target, reference('fifth'))).remaining, 3);
  });
  it('reserves an approval only at the displayed treasury even if both ledgers know the same offer', async () => {
    const f = await artistFixture(db);
    const other = memoryFixture ? memoryFixture() : new DatabaseSync(':memory:');
    try {
      const otherVault = f.recipient;
      assert.notEqual(f.vault, otherVault);
      const alternate = store(other, otherVault, f.sources, f.now);
      const second = f.deposit('second ledger');
      f.receipts.set(second.id, { ...f.receipts.get(second.id)!, treasury: otherVault });
      await alternate.fund(second);
      await f.shop.fund(f.deposit('first ledger'));
      const signed = await f.approve(f.terms('purchase'), 'one album');
      const month = await f.approve(f.terms('month'), 'one month');
      for (const approval of [signed, month]) {
        await assert.rejects(alternate.accept(approval), /Wrong treasury/);
        const changed = structuredClone(approval);
        changed.purchase.offer.treasury = otherVault;
        await assert.rejects(alternate.accept(changed), /Approval mismatch/);
        const redirected = await f.approve(changed.purchase.offer, 'unused', { id: approval.purchase.id });
        // Neither one of the two signatures can be carried to the other ledger.
        const { artistSignature, listenerSignature } = approval;
        await assert.rejects(alternate.accept({ ...redirected, artistSignature }), /Approval mismatch/);
        await assert.rejects(alternate.accept({ ...redirected, listenerSignature }), /Approval mismatch/);
        const unbound = structuredClone(approval);
        Reflect.deleteProperty(unbound.purchase.offer, 'treasury');
        await assert.rejects(f.shop.accept(unbound), /Unexpected order field/);
      }
      const accepted = await f.shop.accept(signed);
      assert.ok(accepted.issue);
      assert.equal((await f.shop.accept(signed)).issue, undefined);
      assert.equal((await f.shop.accept(month)).state, 'paid');
      assert.equal(f.shop.balance(f.listener), 500n);
      assert.equal(alternate.balance(f.listener), 1000n);
      assert.equal(alternate.priorMonth(f.listener, f.issuer, f.runtime), null);
      assert.equal(alternate.earnings(f.issuer).length, 0);
      assert.equal(other.prepare('SELECT count(*) AS n FROM purchases').get()!.n, 0);
      assert.equal(other.prepare('SELECT count(*) AS n FROM allocations').get()!.n, 0);
    } finally {
      other.close();
    }
  });
  it('only credits a verified full receipt once, with exact purpose, payer, network, recipient, asset and integer units', async () => {
    const f = await artistFixture(db);
    const fund = f.deposit('one', 2n ** 80n);
    const valid = f.receipts.get(fund.id)!;
    for (const mismatch of [
      { final: false },
      { network: 3 },
      { asset: 'PAS' },
      { payer: f.recipient },
      { amount: 100n },
      { treasury: f.issuer },
      { id: reference('other') },
      { purpose: 'month' }
    ]) {
      f.receipts.set(fund.id, { ...valid, ...mismatch });
      await assert.rejects(f.shop.fund(fund));
    }
    assert.equal(f.shop.balance(f.listener), 0n);
    f.receipts.set(fund.id, valid);
    await Promise.all([f.shop.fund(fund), f.shop.fund(fund)]);
    const other = f.deposit('two', fund.amount);
    f.receipts.set(other.id, { ...valid, id: other.id });
    await assert.rejects(f.shop.fund(other));
    assert.equal(f.shop.balance(f.listener), fund.amount);
    assert.equal(f.shop.earnings(f.issuer).length, 0);
  });

  it('requires two matching approvals and every purchased track, before holding a cent', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init'));
    const o = f.terms('purchase'),
      signed = await f.approve(o, 'valid');
    await assert.rejects(f.approve(o, 'hidden', { acceptsProofConditions: false }));
    await assert.rejects(f.shop.accept({ ...signed, artistSignature: signed.listenerSignature }));
    await assert.rejects(f.shop.accept({ ...signed, listenerSignature: signed.artistSignature }));
    const changed = structuredClone(signed);
    changed.purchase.offer.lines[0].shares[0].recipient = f.recipient;
    await assert.rejects(f.shop.accept(changed));
    for (const change of ['absent', 'outside', 'proof', 'recipient']) {
      const altered = f.terms('purchase', change);
      if (change === 'absent') {
        altered.price -= 100n;
        altered.lines.pop();
      }
      if (change === 'outside') altered.lines[1].track = f.outside;
      if (change === 'proof') altered.lines[2].proof = 1;
      if (change === 'recipient') altered.lines[0].shares[0].recipient = f.recipient;
      else f.offers.set(altered.revision, altered);
      await assert.rejects(f.shop.accept(await f.approve(altered, change)));
    }
    f.environment.active = false;
    await assert.rejects(f.shop.accept(signed));
    f.environment.active = true;
    f.environment.now += 300000;
    await assert.rejects(f.shop.accept(signed));
    assert.equal(f.shop.balance(f.listener), 1000n);
  });

  it('resumes the same order after a lost mint response and a transfer without paying the wrong party or issuing twice', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init'));
    const signed = await f.approve(f.terms('purchase'), 'album');
    const order = await f.shop.accept(signed);
    assert.equal(order.state, 'pending');
    assert.equal((await f.shop.accept(signed)).issue, undefined);
    assert.equal(f.shop.balance(f.listener), 700n);
    assert.equal(f.shop.earnings(f.issuer).length, 0);
    assert.equal((await f.shop.reconcile(signed.purchase.id)).state, 'pending');
    const copy = await f.issue(order.issue);
    await f.handoff(copy);
    db.close();
    db = reopenLedger(binding);
    const recovered = store(db, f.vault, f.sources, f.now);
    const bad = store(
      db,
      f.vault,
      {
        ...f.sources,
        outcome: async (contract, key) => ({
          network: 31337,
          contract,
          order: key,
          copy,
          kind: 'issued',
          final: true,
          recipient: f.recipient,
          edition: f.edition
        })
      },
      f.now
    );
    await assert.rejects(bad.reconcile(signed.purchase.id));
    const r = await recovered.reconcile(signed.purchase.id);
    assert.equal(r.copy, copy);
    assert.equal(r.state, 'paid');
    assert.deepEqual(await recovered.reconcile(signed.purchase.id), r);
    assert.equal(recovered.balance(f.listener), 700n);
    assert.deepEqual(
      recovered.earnings(f.issuer).map(x => x.units),
      [71n, 71n, 71n]
    );
    assert.deepEqual(
      recovered.earnings(f.publisher).map(x => x.units),
      [29n, 29n, 29n]
    );
    assert.ok(!recovered.earnings(f.publisher).some(x => x.track === f.outside));
    await assert.rejects(f.issue(order.issue));
    await assert.rejects(f.copies.write.voidForTest([r.key], { account: f.authority.account }));
  });

  it('requires a final void to release credit, even after expiry, and prevents a late mint', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init', 300n));
    const o = f.terms('purchase'),
      a = await f.approve(o, 'first'),
      b = await f.approve(o, 'second');
    const [one, two] = await Promise.allSettled([f.shop.accept(a), f.shop.accept(b)]);
    assert.ok(one.status !== two.status);
    const original = one.status === 'fulfilled' ? a : b;
    const pending = one.status === 'fulfilled' ? one : two;
    assert.ok(pending.status === 'fulfilled');
    f.environment.now += 400000;
    assert.equal((await f.shop.reconcile(original.purchase.id)).state, 'pending');
    assert.equal(f.shop.balance(f.listener), 0n);
    const key = pending.value.key;
    await assert.rejects(f.copies.write.voidForTest([key], { account: f.buyer.account }));
    await f.copies.write.voidForTest([key], { account: f.authority.account });
    assert.equal((await f.shop.reconcile(original.purchase.id)).state, 'void');
    await f.shop.reconcile(original.purchase.id);
    assert.equal(f.shop.balance(f.listener), 300n);
    assert.equal(f.shop.earnings(f.publisher).length, 0);
    await assert.rejects(f.issue(pending.value.issue));
  });

  it('renews only a chosen artist, restores the January anchor, and never mints for a month or a tip', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('init'));
    const m = f.terms('month');
    const month = await f.approve(m, 'January'),
      duplicate = await f.approve(m, 'same period');
    const jan = await f.shop.accept(month);
    assert.equal(jan.issue, undefined);
    await assert.rejects(f.shop.accept(duplicate));
    const tip = await f.shop.accept(await f.approve(f.terms('tip'), 'thanks'));
    assert.equal(tip.issue, undefined);
    const covered = () => f.shop.coversMonth(f.listener, f.issuer, f.runtime, f.monthly);
    assert.ok(covered());
    assert.ok(!f.shop.coversMonth(f.listener, f.publisher, f.runtime, f.monthly));
    assert.ok(!f.shop.coversMonth(f.listener, f.issuer, f.runtime, f.single));
    assert.equal(f.shop.priorMonth(f.listener, f.issuer, f.runtime)?.end, Date.UTC(2027, 1, 28, 11));
    const renewed = await f.approve(m, 'February');
    await f.shop.accept(renewed);
    assert.equal(renewed.purchase.period?.end, Date.UTC(2027, 2, 31, 11));
    f.environment.now = Date.UTC(2027, 2, 31, 11);
    assert.ok(!covered());
    assert.equal(f.shop.balance(f.listener), 500n);
    assert.equal((await f.copies.getEvents.Issued({}, { fromBlock: 0n, toBlock: 'latest' })).length, 0);
  });

  it('settles an extension in one transaction at zero, checks the current holder and charges only once', async () => {
    const f = await artistFixture(db);
    await f.shop.fund(f.deposit('start', 300n));
    const order = await f.approve(f.terms('purchase'), 'album');
    const copy = await f.issue((await f.shop.accept(order)).issue);
    await f.shop.reconcile(order.purchase.id);
    const target = { copy, track: f.single, holder: f.listener };
    const claim = privateDelivery(db, f.contract, f.sources.readCopy, f.now);
    const topup = await f.approve(f.terms('extend'), 'reset', { selection: { copy, version: 0n, cycle: 1 } });
    await assert.rejects(f.shop.accept(topup), /Downloads still available/);
    for (let i = 0; i < 4; i++) await claim(target, reference('request ' + i));
    await assert.rejects(f.shop.accept(topup), /Insufficient credit/);
    await assert.rejects(claim(target, reference('cannot')), /Download limit/);
    await f.shop.fund(f.deposit('extra', 200n));
    await f.handoff(copy);
    await f.handoff(copy, f.next, f.buyer);
    await assert.rejects(f.shop.accept(topup));
    const current = await f.approve(f.terms('extend'), 'again', { selection: { copy, version: 2n, cycle: 1 } });
    await Promise.all([f.shop.accept(current), f.shop.accept(current)]);
    assert.equal(f.shop.balance(f.listener), 100n);
    assert.equal((await claim(target, reference('fifth'))).remaining, 3);
    assert.equal(f.shop.earnings(f.publisher).length, 4);
    assert.equal((await f.copies.getEvents.Issued({}, { fromBlock: 0n, toBlock: 'latest' })).length, 1);
  });
});
