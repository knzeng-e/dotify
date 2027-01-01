// Private settlement experiment on Hardhat only. Local DEMO units have no
// monetary value. The readers below are trusted service boundaries. The
// exercise has no public HTTP route, Host bridge, payment key or deploy script.
import { change, inspect } from './ledgerCustody';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual as same } from 'node:util';
import { encodeAbiParameters, keccak256, type Address, type Hex } from 'viem';
import { privateSettlement } from './privateSettlement';
import {
  address,
  ref,
  units,
  clock,
  verifyOrder,
  nextPeriod,
  offerMessage,
  type Offer,
  type Period,
  type Purchase,
  type SignedOrder
} from './orderTerms';
import { privateDelivery, type Check, type Reader, type Selection } from './privateDelivery';

export type Funding = { id: Hex; payer: Address; amount: bigint };
export type Receipt = Funding & {
  network: number;
  asset: string;
  treasury: Address;
  reference: Hex;
  settlementId?: Hex;
  purpose: string;
  final: boolean;
};
export type Outcome =
  | { kind: 'unknown' }
  | {
      kind: 'issued' | 'void';
      network: number;
      final: boolean;
      contract: Address;
      order: Hex;
      recipient: Address | null;
      edition: Hex | null;
      copy: bigint;
    };
export type Issue = { contract: Address; order: Hex; edition: Hex; recipient: Address };
export type Sources = {
  // Read a canonical test receipt, never the wallet's callback.
  payment: (id: Hex) => Promise<Receipt | null>;
  // Rebuild current, approved terms from the artist registry, recording
  // policies and accepted split instructions. Return null if any are stale.
  approved: (reviewed: Offer) => Promise<Offer | null>;
  // The split, owner version, edition and delivery policy must all refer to one block.
  extension: (target: Selection, revision: Hex) => Promise<{ offer: Offer; check: Check } | null>;
  readCopy: Reader;
  outcome: (contract: Address, order: Hex) => Promise<Outcome>;
};
type State = 'pending' | 'paid' | 'void';
type Result = { state: State; key: Hex; copy: bigint | null };
export function tokenId(key: Hex, contract: Address, edition: Hex) {
  return BigInt(
    keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }], [31337n, contract, edition, key]))
  );
}

export function store(db: DatabaseSync, treasury: Address, source: Sources, now = Date.now) {
  address(treasury);
  function setup() {
    db.exec(`
    CREATE TABLE IF NOT EXISTS exercise (
      id INTEGER PRIMARY KEY CHECK(id=1), treasury TEXT NOT NULL, last_clock INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deposits (
      id TEXT PRIMARY KEY, receipt TEXT UNIQUE NOT NULL, listener TEXT NOT NULL, amount TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS credit (
      listener TEXT PRIMARY KEY, amount TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY, commitment TEXT UNIQUE NOT NULL, listener TEXT NOT NULL, artist TEXT NOT NULL,
      runtime TEXT NOT NULL, contract TEXT NOT NULL, edition TEXT, kind TEXT NOT NULL,
      amount TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','paid','void')),
      start INTEGER, finish INTEGER, anchor INTEGER, token TEXT, accepted INTEGER NOT NULL,
      UNIQUE(contract,token)
    );
    CREATE TABLE IF NOT EXISTS allocations (
      purchase TEXT NOT NULL REFERENCES purchases(id), track TEXT NOT NULL, role TEXT NOT NULL, beneficiary TEXT NOT NULL,
      amount TEXT NOT NULL, PRIMARY KEY(purchase,track,role,beneficiary)
    );
    CREATE TABLE IF NOT EXISTS issuance_checks (
      purchase TEXT PRIMARY KEY REFERENCES purchases(id), generation INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('checking','verified','review'))
    );
    CREATE INDEX IF NOT EXISTS by_artist ON purchases(listener,artist,runtime,kind,finish);
    CREATE INDEX IF NOT EXISTS by_recipient ON allocations(beneficiary);
  `);
    db.prepare('INSERT OR IGNORE INTO exercise VALUES (1,?,0)').run(treasury);
  }
  function time(t = now()) {
    clock(t);
    const origin = db.prepare('SELECT * FROM exercise WHERE id=1').get();
    assert.ok(origin && origin.treasury === treasury && Number(origin.last_clock) <= t, 'Wrong ledger or clock');
    return t;
  }
  change(db, () => {
    setup();
    time();
  });
  function atomic<T>(action: (at: number) => T) {
    return change(db, () => {
      const t = time();
      const result = action(t);
      assert.ok(!(result instanceof Promise));
      db.prepare('UPDATE exercise SET last_clock=? WHERE id=1').run(t);
      return result;
    });
  }
  function balance(listener: Address) {
    return inspect(db, () => {
      address(listener);
      const row = db.prepare('SELECT amount FROM credit WHERE listener=?').get(listener);
      return row ? BigInt(String(row.amount)) : 0n;
    });
  }
  function move(listener: Address, delta: bigint) {
    const value = balance(listener) + delta;
    assert.ok(value >= 0n, 'Insufficient credit');
    db.prepare('INSERT OR REPLACE INTO credit VALUES (?,?)').run(listener, value.toString());
    return value;
  }
  const { fundingReceipt, settlements } = privateSettlement(db, treasury, atomic, move);
  async function fund(input: Funding) {
    const { id, payer, amount } = input;
    address(payer);
    ref(id);
    units(amount);
    const r = await source.payment(id);
    assert.ok(
      r?.final === true &&
        r.network === 31337 &&
        r.asset === 'DEMO' &&
        r.treasury === treasury &&
        r.id === id &&
        r.purpose === 'credit' &&
        r.payer === payer &&
        r.amount === amount &&
        Object.keys(r).every(key => ['id', 'payer', 'amount', 'network', 'asset', 'treasury', 'reference', 'settlementId', 'purpose', 'final'].includes(key)),
      'Funding unverified'
    );
    const receipt = r.reference;
    ref(receipt);
    const result = atomic(() => {
      // Commit disputed proof identities even when refusing a second credit.
      if (!fundingReceipt(id, receipt, r.settlementId)) return null;
      const earlier = db.prepare('SELECT * FROM deposits WHERE id=? OR receipt=?').all(id, receipt);
      if (earlier.length) {
        assert.ok(
          earlier.length === 1 &&
            earlier[0].id === id &&
            earlier[0].listener === payer &&
            earlier[0].amount === amount.toString() &&
            earlier[0].receipt === receipt,
          'Conflicting deposit'
        );
        return balance(payer);
      }
      db.prepare('INSERT INTO deposits VALUES (?,?,?,?)').run(id, receipt, payer, amount.toString());
      return move(payer, amount);
    });
    assert.ok(result !== null, 'Conflicting deposit');
    return result;
  }
  function priorMonth(listener: Address, artist: Address, runtime: Address): Period | null {
    return inspect(db, () => {
      address(listener);
      address(artist);
      address(runtime);
      const row = db
        .prepare(
          "SELECT start,finish,anchor FROM purchases WHERE listener=? AND artist=? AND runtime=? AND kind='month' AND state='paid' ORDER BY finish DESC LIMIT 1"
        )
        .get(listener, artist, runtime);
      return row ? { start: Number(row.start), end: Number(row.finish), anchor: Number(row.anchor) } : null;
    });
  }
  function existing(id: Hex, key: Hex): Result | null {
    return inspect(db, () => readExisting(id, key));
  }
  function readExisting(id: Hex, key: Hex): Result | null {
    const row = db.prepare('SELECT state,commitment,token FROM purchases WHERE id=?').get(id);
    if (!row) return null;
    time();
    assert.equal(row.commitment, key, 'Conflicting order');
    // A settled copy can be held after a later finality check. Confirm the
    // same copy and order are still available at the time of this reply.
    if (row.token !== null) {
      const current = db.prepare(`SELECT 1 FROM purchases p LEFT JOIN issuance_checks c ON c.purchase=p.id
        WHERE p.id=? AND p.commitment=? AND p.token=? AND p.state='paid'
        AND (c.purchase IS NULL OR c.state='verified')`).get(id, key, row.token);
      assert.ok(current, 'Issuance under review');
    }
    return { state: row.state as State, key, copy: row.token === null ? null : BigInt(String(row.token)) };
  }
  function record(p: Purchase, key: Hex, t: number): Result {
    assert.ok(p.validFrom <= t && t < p.expires, 'Expired order');
    const { offer: o, period, listener } = p;
    const state = o.kind === 'purchase' ? 'pending' : 'paid';
    if (o.kind === 'month') assert.deepEqual(period, nextPeriod(p.validFrom, priorMonth(listener, o.artist, o.runtime)), 'Review the next month');
    move(listener, -o.price);
    db.prepare('INSERT INTO purchases VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
      p.id,
      key,
      listener,
      o.artist,
      o.runtime,
      o.contract,
      o.edition,
      o.kind,
      o.price.toString(),
      state,
      period?.start ?? null,
      period?.end ?? null,
      period?.anchor ?? null,
      null,
      t
    );
    const write = db.prepare('INSERT INTO allocations VALUES (?,?,?,?,?)');
    for (const line of o.lines) for (const share of line.shares) write.run(p.id, line.track, share.role, share.recipient, share.units.toString());
    return { state, key, copy: null };
  }
  // Returns an issue command only for the first successful reservation.
  // Recovery after a crash reads the outcome. It never issues on a retry.
  async function accept(input: SignedOrder): Promise<Result & { issue?: Issue }> {
    const signed = structuredClone(input);
    const key = await verifyOrder(signed);
    const p = signed.purchase,
      o = p.offer;
    // The same artist and catalog can operate against independent balances.
    // Scope both approvals to the displayed ledger, including retries.
    assert.equal(o.treasury, treasury, 'Wrong treasury');
    const known = existing(p.id, key);
    if (known) return known;
    if (o.kind === 'extend') {
      const selection = p.selection!;
      const guard = privateDelivery(
        db,
        o.contract,
        async target => {
          const current = await source.extension(target, o.revision);
          assert.ok(current && offerMessage(current.offer) === offerMessage(o), 'Offer changed');
          return current.check;
        },
        now
      );
      const target = { holder: p.listener, copy: selection.copy, track: o.lines[0].track };
      try {
        await guard.withExhaustedCopy(target, key, (ledger, check, cycle, t) => {
          time(t);
          assert.ok(
            ledger === db &&
              check.edition === o.edition &&
              check.version === selection.version &&
              check.minimum === o.lines[0].proof &&
              check.master === o.lines[0].original?.digest &&
              check.bytes === o.lines[0].original?.size &&
              cycle === selection.cycle,
            'Check the current owner and balance'
          );
          record(p, key, t);
          db.prepare('UPDATE exercise SET last_clock=? WHERE id=1').run(t);
          return true;
        });
      } catch (e) {
        const previous = existing(p.id, key);
        if (!previous) throw e;
        return previous;
      }
      return existing(p.id, key)!;
    }
    const active = await source.approved(structuredClone(o));
    assert.ok(active && offerMessage(active) === offerMessage(o), 'Offer changed');
    return atomic(t => {
      const prior = existing(p.id, key);
      if (prior) return prior;
      const result = record(p, key, t);
      return o.kind === 'purchase' ? { ...result, issue: { contract: o.contract, order: key, edition: o.edition!, recipient: p.listener } } : result;
    });
  }
  async function reconcile(id: Hex): Promise<Result> {
    ref(id);
    const { row, generation } = atomic(() => {
      const row = db.prepare('SELECT * FROM purchases WHERE id=?').get(id);
      assert.ok(row && row.kind === 'purchase', 'No purchase');
      if (row.state !== 'paid') return { row, generation: null };
      // Suspend fresh payouts before the read. A new exact check can recover
      // an interrupted one, but cannot clear a recorded contradiction.
      const check = db
        .prepare(
          `INSERT INTO issuance_checks VALUES (?,1,'checking')
          ON CONFLICT(purchase) DO UPDATE SET generation=generation+1,state='checking'
          WHERE state!='review' RETURNING generation`
        )
        .get(id);
      assert.ok(check, 'Issuance under review');
      return { row, generation: check.generation };
    });
    const contract = row.contract,
      key = row.commitment,
      edition = row.edition,
      listener = row.listener;
    address(contract);
    ref(key);
    ref(edition);
    address(listener);
    let outcome: Outcome | null;
    try {
      outcome = await source.outcome(contract, key);
    } catch {
      outcome = null;
    }
    const expected = { network: 31337, final: true, contract, order: key };
    const copy = tokenId(key, contract, edition);
    const issued = same(outcome, { ...expected, kind: 'issued', copy, recipient: listener, edition });
    const voided = same(outcome, { ...expected, kind: 'void', copy: 0n, recipient: null, edition: null });
    const result = atomic(() => {
      const current = db.prepare('SELECT state,token FROM purchases WHERE id=? AND commitment=?').get(id, key);
      assert.ok(current, 'Conflicting order');
      if (current.state === 'paid') {
        // A late contradiction still matters. Only the newest matching read
        // may reopen settlement. Keep the historical debit and copy intact.
        if (!issued || current.token !== copy.toString()) {
          db.prepare(
            `INSERT INTO issuance_checks VALUES (?,1,'review')
            ON CONFLICT(purchase) DO UPDATE SET state='review'`
          ).run(id);
          return null;
        }
        db.prepare("UPDATE issuance_checks SET state='verified' WHERE purchase=? AND generation=? AND state='checking'").run(id, generation);
      } else if (!same(outcome, { kind: 'unknown' })) {
        assert.ok(issued || voided, 'Unverified issuance');
        if (current.state === 'void') assert.ok(voided, 'Conflicting outcome');
        else {
          if (voided) move(listener, BigInt(String(row.amount)));
          db.prepare('UPDATE purchases SET state=?,token=? WHERE id=?').run(issued ? 'paid' : 'void', issued ? copy.toString() : null, id);
        }
      }
      return existing(id, key)!;
    });
    // Reject only after committing the hold.
    assert.ok(result, 'Issuance under review');
    return result;
  }
  // A positive month is private selection evidence only. A playback service
  // must still check the recording's current release status and signed caller.
  function coversMonth(listener: Address, artist: Address, runtime: Address, track: Hex) {
    address(listener);
    address(artist);
    address(runtime);
    ref(track);
    return atomic(
      t =>
        !!db
          .prepare(
            `SELECT 1 FROM purchases p JOIN allocations a ON a.purchase=p.id
      WHERE p.state='paid' AND p.kind='month' AND p.listener=? AND p.artist=? AND p.runtime=? AND a.track=?
      AND p.start<=? AND p.finish>?`
          )
          .get(listener, artist, runtime, track, t, t)
    );
  }
  function earnings(account: Address) {
    return inspect(db, () => {
      address(account);
      const rows = db
        .prepare(
          `SELECT a.track,a.role,a.amount,p.kind,p.commitment FROM allocations a JOIN purchases p ON p.id=a.purchase
      WHERE a.beneficiary=? AND p.state='paid' ORDER BY p.accepted,p.id,a.track,a.role`
        )
        .all(account);
      return rows.map(({ track, role, amount, kind, commitment }) => ({ track, role, units: BigInt(String(amount)), kind, commitment }));
    });
  }
  return { fund, balance, accept, reconcile, priorMonth, coversMonth, earnings, settlements };
}
