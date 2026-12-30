import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Hex } from 'viem';
import { reference } from '../orderTerms';
import { store } from '../privateOrders';
import { withdrawalMessage, type Allocation, type Command, type Confirmation, type Withdrawal } from '../privateSettlement';
import { artistFixture } from './artist.fixture';
import host from './shared-status.json';

function confirmed(command: Command): Confirmation {
  return {
    ...command,
    status: 'finalized',
    canonical: true,
    reference: reference('external receipt ' + command.id),
    settlementId: reference('underlying transfer ' + command.id)
  };
}

describe('Private treasury · DEMO only', () => {
  let path: string, db: DatabaseSync, second: DatabaseSync;
  let f: Awaited<ReturnType<typeof artistFixture>>;
  let ledger: ReturnType<typeof f.shop.settlements>, other: typeof ledger;
  const evidence = new Map<Hex, unknown>();
  async function read(id: Hex) {
    const value = evidence.get(id);
    if (value instanceof Error) throw value;
    return value ?? null;
  }
  function reopen(connection: DatabaseSync) {
    return store(connection, f.vault, f.sources, f.now).settlements(read);
  }
  beforeEach(async () => {
    path = mkdtempSync(join(tmpdir(), 'dotify-treasury-'));
    db = new DatabaseSync(join(path, 'ledger'));
    f = await artistFixture(db);
    ledger = f.shop.settlements(read);
    second = new DatabaseSync(join(path, 'ledger'));
    other = reopen(second);
    evidence.clear();
  });
  afterEach(() => {
    db.close();
    second.close();
    rmSync(path, { recursive: true, force: true });
  });

  async function signed(label: string, amount: bigint, changes: Partial<Withdrawal> = {}) {
    const request = { id: reference(label), listener: f.listener, amount, treasury: f.vault, validFrom: f.now(), expires: f.now() + 120000, ...changes };
    const signature = await f.buyer.signMessage({ account: f.buyer.account, message: withdrawalMessage(request) });
    return [request, signature] as const;
  }
  async function order(label: string, kind: 'purchase' | 'tip' = 'purchase') {
    const signedOrder = await f.approve(f.terms(kind), label);
    const result = await f.shop.accept(signedOrder);
    const { id: purchase, offer } = signedOrder.purchase;
    const shares = offer.lines.flatMap(line => line.shares.map(share => ({ ...share, purchase, commitment: result.key, track: line.track })));
    return { ...result, purchase, shares };
  }

  it('reserves each exact paid share once across orders and connections, preserving gross earnings', async () => {
    await f.shop.fund(f.deposit('start'));
    const a = await order('album one'),
      b = await order('album two');
    assert.throws(() => ledger.payout(a.shares[0]), /No matching paid/);
    assert.equal(ledger.audit().pendingOrders, 600n);
    for (const album of [a, b]) {
      await f.issue(album.issue);
      await f.shop.reconcile(album.purchase);
    }
    const first = a.shares[0];
    const mismatches: Partial<Allocation>[] = [
      { purchase: b.purchase },
      { commitment: b.key },
      { track: f.outside },
      { role: 'work' },
      { recipient: f.recipient },
      { units: 70n }
    ];
    for (const change of mismatches) assert.throws(() => ledger.payout({ ...first, ...change }), /No matching paid/);
    const redirect = { ...first, destination: f.listener };
    assert.throws(() => ledger.payout(redirect), /Unexpected allocation/);
    assert.equal(ledger.audit().due, 600n);
    const commands: Command[] = [];
    for (const share of [...a.shares, ...b.shares]) {
      const results = await Promise.all([ledger, other].map(async desk => desk.payout(share)));
      const [once, again] = results;
      assert.deepEqual(again, { id: once.id, state: 'pending' });
      assert.deepEqual(once.command, {
        id: once.id,
        network: 31337,
        asset: 'DEMO',
        purpose: 'payout',
        treasury: f.vault,
        recipient: share.recipient,
        amount: share.units
      });
      commands.push(once.command!);
    }
    assert.equal(new Set(commands.map(c => c.id)).size, 12);
    assert.equal(other.audit().held, 600n);
    for (const cmd of commands) {
      evidence.set(cmd.id, confirmed(cmd));
      const result = await other.reconcile(cmd.id);
      assert.deepEqual(result, { id: cmd.id, state: 'confirmed' });
      assert.deepEqual(await ledger.reconcile(cmd.id), result);
    }
    assert.equal(ledger.payout(first).command, undefined);
    assert.equal(f.shop.earnings(f.issuer).length, 6);
    assert.equal(f.shop.earnings(f.publisher).length, 6);
    assert.deepEqual(other.audit(), { funded: 1000n, available: 400n, pendingOrders: 0n, due: 0n, held: 0n, payouts: 600n, returned: 0n });
  });

  it('never pays a void, releases it internally once and only returns credit through an independent signed withdrawal', async () => {
    await f.shop.fund(f.deposit('start', 300n));
    const a = await order('cancel');
    const approval = await signed('return', 300n);
    await assert.rejects(ledger.withdraw(...approval), /Insufficient credit/);
    await f.copies.write.voidForTest([a.key], { account: f.authority.account });
    await f.shop.reconcile(a.purchase);
    assert.throws(() => ledger.payout(a.shares[0]), /No matching paid/);
    assert.equal(ledger.audit().available, 300n);
    const [one, two] = await Promise.all([ledger.withdraw(...approval), other.withdraw(...approval)]);
    const once = one.command ?? two.command;
    assert.ok(once && !!one.command !== !!two.command);
    assert.notEqual(once.id, approval[0].id);
    assert.deepEqual(once, {
      id: one.id,
      network: 31337,
      asset: 'DEMO',
      purpose: 'withdrawal',
      treasury: f.vault,
      recipient: f.listener,
      amount: 300n
    });
    await f.shop.reconcile(a.purchase);
    assert.equal(other.audit().available, 0n);
    await assert.rejects(order('another album'), /Insufficient credit/);
    await assert.rejects(other.withdraw(...(await signed('second return', 300n))), /Insufficient credit/);
    evidence.set(once.id, confirmed(once));
    assert.equal((await ledger.reconcile(once.id)).state, 'confirmed');
    await f.shop.reconcile(a.purchase);
    assert.deepEqual(ledger.audit(), { funded: 300n, available: 0n, pendingOrders: 0n, due: 0n, held: 0n, payouts: 0n, returned: 300n });
  });

  it('scopes a chosen nonce to its own listener and separates funding ids from predictable beneficiary payouts', async () => {
    await f.shop.fund(f.deposit('start'));
    const tip = (await order('known', 'tip')).shares[0];
    const id = reference(
      ['Dotify · local payout v1', '31337', 'DEMO', f.vault, tip.purchase, tip.commitment, tip.track, tip.role, tip.recipient, tip.units].join('\n')
    );
    const first = await ledger.withdraw(...(await signed('same', 1n, { id })));
    assert.notEqual(first.id, id);
    const deposit = { id, payer: f.recipient, amount: 1n };
    f.receipts.set(id, { ...deposit, network: 31337, asset: 'DEMO', treasury: f.vault, reference: reference('unique'), purpose: 'credit', final: true });
    await f.shop.fund(deposit);
    const [request] = await signed('same', 1n, { id, listener: f.recipient });
    const signature = await f.next.signMessage({ account: f.next.account, message: withdrawalMessage(request) });
    const next = await ledger.withdraw(request, signature);
    const paid = other.payout(tip);
    assert.equal(paid.id, id);
    assert.equal(new Set([id, first.id, next.id]).size, 3);
    for (const result of [paid, first, next]) {
      evidence.set(result.id, confirmed(result.command!));
      assert.equal((await ledger.reconcile(result.id)).state, 'confirmed');
    }
    assert.equal(await f.shop.fund(deposit), 0n);
    assert.equal(ledger.audit().payouts, 100n);
  });

  it('binds exact listener consent and treasury, rejects redirects and serializes competing debits beyond safe JS integers', async () => {
    const amount = 2n ** 90n + 11n;
    await f.shop.fund(f.deposit('large', amount));
    const [request, signature] = await signed('approved', amount);
    for (const change of [
      { id: reference('changed') },
      { listener: f.recipient },
      { recipient: f.recipient },
      { amount: amount - 1n },
      { expires: request.expires - 1 },
      { network: 1 },
      { asset: 'PAS' },
      { amount: 0n }
    ])
      await assert.rejects(ledger.withdraw({ ...request, ...change }, signature));
    await assert.rejects(ledger.withdraw(...(await signed('foreign', amount, { treasury: f.publisher }))));
    await assert.rejects(ledger.withdraw(...(await signed('later', amount, { validFrom: f.now() + 1 }))));
    await assert.rejects(ledger.withdraw(request, await f.next.signMessage({ account: f.next.account, message: withdrawalMessage(request) })));
    assert.equal(ledger.audit().available, amount);
    const contender = await signed('second', amount);
    const [a, b] = await Promise.allSettled([ledger.withdraw(request, signature), other.withdraw(...contender)]);
    assert.notEqual(a.status, b.status);
    const success = a.status === 'fulfilled' ? a : b;
    assert.ok(success.status === 'fulfilled');
    const winner = a.status === 'fulfilled' ? ([request, signature] as const) : contender;
    await assert.rejects(ledger.withdraw(...(await signed('conflict', amount - 1n, { id: winner[0].id }))), /Conflicting command/);
    assert.equal(ledger.audit().held, amount);
    f.environment.now = request.expires;
    assert.deepEqual(await ledger.withdraw(...winner), { id: success.value.id, state: 'pending' });
    await assert.rejects(other.withdraw(...(a.status === 'fulfilled' ? contender : ([request, signature] as const))), /Expired/);
    assert.equal(f.shop.balance(f.listener), 0n);
  });

  it('recovers the committed command without retrying, including a failed receipt write and lost final response', async () => {
    await f.shop.fund(f.deposit('start'));
    const approval = await signed('crash', 1000n);
    const { id, command } = await ledger.withdraw(...approval);
    db.close();
    db = new DatabaseSync(join(path, 'ledger'));
    ledger = reopen(db);
    assert.deepEqual(await ledger.withdraw(...approval), { id, state: 'pending' });
    await assert.rejects(ledger.reconcile(reference('missing')), /Unknown command/);
    for (const value of [null, { status: 'pending' }, new Error('disconnected'), { status: 'unknown' }]) {
      evidence.set(id, value);
      assert.equal((await ledger.reconcile(id)).state, 'pending');
      assert.equal(ledger.audit().held, 1000n);
    }
    evidence.set(id, confirmed(command!));
    db.exec("CREATE TEMP TRIGGER fail_write BEFORE UPDATE OF state ON disbursements WHEN NEW.state='confirmed' BEGIN SELECT RAISE(ABORT,'write failure'); END");
    await assert.rejects(ledger.reconcile(id), /write failure/);
    assert.equal(other.audit().held, 1000n);
    assert.equal((await other.reconcile(id)).state, 'confirmed');
    second.close();
    second = new DatabaseSync(join(path, 'ledger'));
    other = reopen(second);
    assert.deepEqual(await other.withdraw(...approval), { id, state: 'confirmed' });
    assert.equal((await other.reconcile(id)).state, 'confirmed');
    assert.equal(other.audit().returned, 1000n);
  });

  it('refuses partial, foreign, malformed and ambiguous evidence including the matching Host Done amount', async () => {
    const amount = BigInt(host.item.value.value.cleared);
    assert.equal(amount, 1250n);
    assert.equal(host.item.value.tag, 'Done');
    const invalid = [
      { id: reference('different') },
      { purpose: 'payout' },
      { treasury: f.publisher },
      { recipient: f.issuer },
      { amount: amount - 1n },
      { amount: Number(amount) },
      { network: 1 },
      { asset: 'CASH' },
      { reference: undefined },
      { settlementId: undefined },
      { settlementId: '0x' + '0'.repeat(64) },
      { status: 'partial' },
      { status: 'failed' },
      { canonical: false },
      { partial: true }
    ];
    const gross = amount * BigInt(invalid.length + 2);
    await f.shop.fund(f.deposit('start', gross));
    for (const [i, change] of [...invalid, host.bytes, host.item].entries()) {
      const approval = await signed('bad ' + i, amount);
      const { id, command } = await ledger.withdraw(...approval);
      const valid = confirmed(command!);
      evidence.set(id, typeof change === 'string' || change === host.item ? change : { ...valid, ...change });
      assert.equal((await ledger.reconcile(id)).state, 'review');
      evidence.set(id, valid);
      assert.equal((await other.reconcile(id)).state, 'review');
      assert.deepEqual(await ledger.withdraw(...approval), { id, state: 'review' });
    }
    assert.equal(ledger.audit().held, gross);
    assert.equal(ledger.audit().returned, 0n);
  });

  it('keeps a confirmed transfer held across a failed recheck write and restart', async () => {
    await f.shop.fund(f.deposit('start'));
    const approval = await signed('unstable', 1000n);
    const { id, command } = await ledger.withdraw(...approval);
    const valid = confirmed(command!);
    evidence.set(id, valid);
    assert.equal((await ledger.reconcile(id)).state, 'confirmed');
    db.exec("CREATE TEMP TRIGGER fail_review BEFORE UPDATE OF state ON disbursements WHEN NEW.state='review' BEGIN SELECT RAISE(ABORT,'write failure'); END");
    const interrupted = f.shop.settlements(async () => {
      assert.equal(other.audit().held, 1000n);
      return { ...valid, status: 'reverted' };
    });
    await assert.rejects(interrupted.reconcile(id), /write failure/);
    db.close();
    db = new DatabaseSync(join(path, 'ledger'));
    ledger = reopen(db);
    assert.equal(ledger.audit().returned, 0n);
    assert.deepEqual(await ledger.withdraw(...approval), { id, state: 'pending' });
    evidence.set(id, null);
    assert.equal((await ledger.reconcile(id)).state, 'review');
    evidence.set(id, valid);
    assert.equal((await ledger.reconcile(id)).state, 'review');
    assert.equal(ledger.audit().held, 1000n);
  });

  it('keeps earlier deposit receipts consumed when opening a ledger without a treasury journal', async () => {
    const legacy = new DatabaseSync(':memory:');
    try {
      const deposit = f.deposit('earlier', 300n);
      const receipt = f.receipts.get(deposit.id)!.reference;
      legacy.exec(`
        CREATE TABLE deposits (id TEXT PRIMARY KEY, receipt TEXT UNIQUE NOT NULL, listener TEXT NOT NULL, amount TEXT NOT NULL);
        CREATE TABLE credit (listener TEXT PRIMARY KEY, amount TEXT NOT NULL);
      `);
      legacy.prepare('INSERT INTO deposits VALUES (?,?,?,?)').run(deposit.id, receipt, f.listener, '300');
      legacy.prepare('INSERT INTO credit VALUES (?,?)').run(f.listener, '300');
      const restored = store(legacy, f.vault, f.sources, f.now);
      const desk = restored.settlements(read);
      const { id, command } = await desk.withdraw(...(await signed('return', 300n)));
      evidence.set(id, { ...confirmed(command!), settlementId: receipt });
      assert.equal((await desk.reconcile(id)).state, 'review');
      assert.equal(await restored.fund(deposit), 0n);
      assert.equal(desk.audit().held, 300n);
    } finally {
      legacy.close();
    }
  });

  it('retains consumed proof identities across funding, withdrawal and payout even after a dispute', async () => {
    const deposit = f.deposit('start'),
      incoming = f.receipts.get(deposit.id)!;
    incoming.settlementId = reference('deposit transfer');
    await f.shop.fund(deposit);
    const first = ledger.payout((await order('first tip', 'tip')).shares[0]);
    const secondTip = other.payout((await order('second tip', 'tip')).shares[0]);
    const refund = await ledger.withdraw(...(await signed('return', 100n)));
    const payoutProof = confirmed(first.command!),
      returnProof = confirmed(refund.command!);
    for (const proof of [payoutProof, returnProof]) {
      evidence.set(proof.id, proof);
      assert.equal((await ledger.reconcile(proof.id)).state, 'confirmed');
    }
    evidence.set(refund.id, null);
    assert.equal((await other.reconcile(refund.id)).state, 'review');
    evidence.set(secondTip.id, { ...confirmed(secondTip.command!), settlementId: returnProof.settlementId });
    assert.equal((await ledger.reconcile(secondTip.id)).state, 'review');
    for (const [i, proof] of [incoming, payoutProof, returnProof].entries()) {
      for (const [name, alias] of [
        ['reference', proof.reference],
        ['settlementId', proof.settlementId!]
      ] as const) {
        const label = i + ' ' + name;
        const { id, command } = await other.withdraw(...(await signed('replay ' + label, 100n)));
        evidence.set(id, { ...confirmed(command!), [name]: alias });
        assert.equal((await ledger.reconcile(id)).state, 'review');
        const otherDeposit = f.deposit('reused ' + label);
        const row = f.receipts.get(otherDeposit.id)!;
        if (name === 'reference') row.settlementId = alias;
        else row.reference = alias;
        await assert.rejects(f.shop.fund(otherDeposit), /Conflicting deposit/);
      }
    }
    assert.deepEqual(ledger.audit(), { funded: 1000n, available: 100n, pendingOrders: 0n, due: 0n, held: 800n, payouts: 100n, returned: 0n });
  });

  it('holds a late partial and prevents replay of the disputed proof even under another purpose', async () => {
    await f.shop.fund(f.deposit('start'));
    const tip = ledger.payout((await order('contested', 'tip')).shares[0]);
    const valid = confirmed(tip.command!);
    let finish!: (value: unknown) => void;
    const slow = f.shop.settlements(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const stale = slow.reconcile(tip.id);
    assert.equal((await other.reconcile(tip.id)).state, 'pending');
    finish({ ...valid, status: 'partial', amount: 1n });
    assert.equal((await stale).state, 'review');
    const { id, command } = await other.withdraw(...(await signed('retry', 100n)));
    evidence.set(id, { ...confirmed(command!), settlementId: valid.settlementId });
    assert.equal((await ledger.reconcile(id)).state, 'review');
    const another = f.deposit('replay');
    f.receipts.get(another.id)!.reference = valid.reference;
    await assert.rejects(f.shop.fund(another), /Conflicting deposit/);
    evidence.set(tip.id, valid);
    assert.equal((await other.reconcile(tip.id)).state, 'review');
    assert.equal(ledger.audit().held, 200n);
  });

  it('quarantines changes to either proof, including lone fields and aliases seen during review, across restarts', async () => {
    await f.shop.fund(f.deposit('start'));
    const tip = ledger.payout((await order('changed', 'tip')).shares[0]);
    const valid = confirmed(tip.command!);
    evidence.set(tip.id, valid);
    assert.equal((await ledger.reconcile(tip.id)).state, 'confirmed');
    const aliases = [reference('new settlement'), reference('new receipt'), reference('lone receipt'), reference('lone settlement')];
    for (const change of [
      { settlementId: aliases[0] },
      { reference: aliases[1] },
      { reference: aliases[2], settlementId: undefined },
      { reference: undefined, settlementId: aliases[3] }
    ]) {
      evidence.set(tip.id, { ...valid, ...change });
      assert.equal((await ledger.reconcile(tip.id)).state, 'review');
      assert.equal((await other.reconcile(tip.id)).state, 'review');
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM treasury_proofs WHERE id=?').get(tip.id)?.n, 6);
    db.close();
    db = new DatabaseSync(join(path, 'ledger'));
    const recovered = store(db, f.vault, f.sources, f.now);
    ledger = recovered.settlements(read);
    for (const [i, alias] of aliases.entries()) {
      const { id, command } = await ledger.withdraw(...(await signed('retry ' + i, 1n)));
      evidence.set(id, { ...confirmed(command!), [i % 2 ? 'reference' : 'settlementId']: alias });
      assert.equal((await ledger.reconcile(id)).state, 'review');
      const deposit = f.deposit('redeposit ' + i);
      f.receipts.get(deposit.id)!.reference = alias;
      await assert.rejects(recovered.fund(deposit), /Conflicting deposit/);
    }
    assert.equal(ledger.audit().held, 104n);
  });

  it('preserves the first owner when a different movement pairs its proof with a fresh identifier', async () => {
    const original = f.deposit('first');
    const incoming = f.receipts.get(original.id)!;
    await f.shop.fund(original);
    const tip = ledger.payout((await order('owner', 'tip')).shares[0]);
    const valid = confirmed(tip.command!);
    evidence.set(tip.id, { ...valid, reference: incoming.reference });
    assert.equal((await ledger.reconcile(tip.id)).state, 'review');
    const alias = f.deposit('second');
    const secondReceipt = f.receipts.get(alias.id)!;
    secondReceipt.settlementId = valid.settlementId;
    await assert.rejects(f.shop.fund(alias), /Conflicting deposit/);
    secondReceipt.settlementId = reference('replacement after a conflict');
    await assert.rejects(f.shop.fund(alias), /Conflicting deposit/);
    const { id, command } = await other.withdraw(...(await signed('third', 1n)));
    evidence.set(id, { ...confirmed(command!), settlementId: secondReceipt.reference });
    assert.equal((await other.reconcile(id)).state, 'review');
    assert.equal(await f.shop.fund(original), 899n);
    assert.equal(ledger.audit().held, 101n);
  });

  it('cannot quarantine another account’s proof with a malformed or unrelated observation or self-confirm with command ids', async () => {
    await f.shop.fund(f.deposit('start'));
    const tip = ledger.payout((await order('foreign', 'tip')).shares[0]);
    const valid = confirmed(tip.command!);
    const { id, command } = await other.withdraw(...(await signed('untrusted', 1n)));
    const forged = { ...confirmed(command!), reference: valid.reference, settlementId: valid.settlementId };
    const badDeposit = f.deposit('bad');
    Object.assign(f.receipts.get(badDeposit.id)!, { reference: valid.reference, canonical: false });
    await assert.rejects(f.shop.fund(badDeposit), /Funding unverified/);
    for (const change of [
      { recipient: f.issuer },
      { treasury: f.issuer },
      { network: 7 },
      { purpose: 'payout' },
      { extra: true },
      { status: 'Done' },
      { amount: '1' },
      { canonical: 1 }
    ]) {
      evidence.set(id, { ...forged, ...change });
      assert.equal((await ledger.reconcile(id)).state, 'review');
    }
    evidence.set(tip.id, valid);
    assert.equal((await other.reconcile(tip.id)).state, 'confirmed');
    const self = await ledger.withdraw(...(await signed('self', 1n)));
    evidence.set(self.id, { ...confirmed(self.command!), reference: self.id, settlementId: self.id });
    assert.equal((await ledger.reconcile(self.id)).state, 'review');
    assert.equal(ledger.audit().payouts, 100n);
  });

  it('admits only one of two concurrent movements claiming one transfer identity', async () => {
    await f.shop.fund(f.deposit('start'));
    const a = ledger.payout((await order('race', 'tip')).shares[0]);
    const b = await other.withdraw(...(await signed('return', 100n)));
    for (const request of [a, b]) evidence.set(request.id, { ...confirmed(request.command!), settlementId: reference('one transfer') });
    const results = await Promise.all([ledger.reconcile(a.id), other.reconcile(b.id)]);
    assert.deepEqual(results.map(r => r.state).sort(), ['confirmed', 'review']);
    const audit = ledger.audit();
    assert.equal(audit.payouts + audit.returned, 100n);
    assert.equal(audit.held, 100n);
  });

  it('prevents older reads overwriting newer ones and holds any loss of finality or changed identity', async () => {
    await f.shop.fund(f.deposit('start'));
    const changes = [
      null,
      new Error('reader disconnected'),
      { status: 'reverted' },
      { canonical: false },
      { reference: reference('changed') },
      { settlementId: reference('replacement') }
    ];
    for (const [i, change] of changes.entries()) {
      const { id, command } = await ledger.withdraw(...(await signed('unstable ' + i, 100n)));
      const valid = confirmed(command!);
      let finish!: (value: unknown) => void;
      const slow = f.shop.settlements(
        () =>
          new Promise(resolve => {
            finish = resolve;
          })
      );
      const stale = slow.reconcile(id);
      assert.equal((await other.reconcile(id)).state, 'pending');
      finish(valid);
      assert.equal((await stale).state, 'pending');
      evidence.set(id, valid);
      assert.equal((await other.reconcile(id)).state, 'confirmed');
      const old = slow.reconcile(id);
      evidence.set(id, change && !(change instanceof Error) ? { ...valid, ...change } : change);
      assert.equal((await other.reconcile(id)).state, 'review');
      finish(valid);
      assert.equal((await old).state, 'review');
      evidence.set(id, valid);
      assert.equal((await ledger.reconcile(id)).state, 'review');
    }
    assert.equal(ledger.audit().held, 600n);
    assert.equal(ledger.audit().returned, 0n);
  });
});
