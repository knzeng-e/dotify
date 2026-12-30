// Private Hardhat exercise. A command describes one fictional DEMO movement.
// Nothing here sends it, accepts Host status or grants access to a recording.
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual as same } from 'node:util';
import { verifyMessage, type Address, type Hex } from 'viem';
import { address, clock, ref, reference, units, type Share } from './orderTerms';

export type Allocation = Share & { purchase: Hex; commitment: Hex; track: Hex };
export type Withdrawal = { id: Hex; treasury: Address; listener: Address; amount: bigint; validFrom: number; expires: number };
export type Command = {
  id: Hex;
  network: 31337;
  asset: 'DEMO';
  purpose: 'payout' | 'withdrawal';
  treasury: Address;
  recipient: Address;
  amount: bigint;
};
export type Confirmation = Command & { reference: Hex; settlementId: Hex; status: 'finalized'; canonical: true };
type Result = { id: Hex; state: 'pending' | 'confirmed' | 'review'; command?: Command };
type State = Result['state'] | 'checking';
type Atomic = <T>(action: (at: number) => T) => T;

export function withdrawalMessage(w: Withdrawal) {
  assert.deepEqual(Object.keys(w).sort(), ['amount', 'expires', 'id', 'listener', 'treasury', 'validFrom'], 'Unexpected withdrawal field');
  ref(w.id);
  address(w.treasury);
  address(w.listener);
  units(w.amount);
  clock(w.validFrom);
  clock(w.expires);
  assert.ok(w.validFrom < w.expires && w.expires - w.validFrom <= 300000, 'Invalid review window');
  return [
    'Dotify · local withdrawal v1',
    'Return unused listening credit on chain 31337',
    'Reference ' + w.id,
    'Treasury ' + w.treasury,
    'Return ' + w.amount + ' DEMO units to my account ' + w.listener,
    'Review ' + new Date(w.validFrom).toISOString() + ' to ' + new Date(w.expires).toISOString()
  ].join('\n');
}

export function privateSettlement(db: DatabaseSync, treasury: Address, atomic: Atomic, move: (listener: Address, delta: bigint) => bigint) {
  // Earlier fixtures identify a deposit's transfer by its external receipt.
  // Keep those receipts consumed on reopening a pre-disbursement ledger.
  atomic(() =>
    db.exec(`
    CREATE TABLE IF NOT EXISTS treasury_receipts (
      id TEXT NOT NULL, purpose TEXT NOT NULL, receipt TEXT NOT NULL, settlement TEXT NOT NULL, PRIMARY KEY(purpose,id)
    );
    INSERT INTO treasury_receipts
      SELECT id,'credit',receipt,receipt FROM deposits d WHERE NOT EXISTS (SELECT 1 FROM treasury_receipts r WHERE r.purpose='credit' AND r.id=d.id);
    CREATE TABLE IF NOT EXISTS treasury_proofs (
      proof TEXT PRIMARY KEY, purpose TEXT NOT NULL, id TEXT NOT NULL
    );
    INSERT OR IGNORE INTO treasury_proofs SELECT receipt,purpose,id FROM treasury_receipts;
    INSERT OR IGNORE INTO treasury_proofs SELECT settlement,purpose,id FROM treasury_receipts;
    CREATE TABLE IF NOT EXISTS disbursements (
      id TEXT PRIMARY KEY, purpose TEXT NOT NULL CHECK(purpose IN ('payout','withdrawal')), commitment TEXT NOT NULL,
      recipient TEXT NOT NULL, amount TEXT NOT NULL, purchase TEXT, track TEXT, role TEXT,
      state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','checking','confirmed','review')), generation INTEGER NOT NULL DEFAULT 0,
      UNIQUE(purchase,track,role,recipient),
      FOREIGN KEY(purchase,track,role,recipient) REFERENCES allocations(purchase,track,role,beneficiary)
    );
  `)
  );

  // Keep the first pair and independently quarantine every distinct proof
  // observed by the private reader. Never overwrite another movement's claim
  // or evict an old proof. Storage grows with distinct proofs, not retries.
  function bind(id: Hex, purpose: Command['purpose'] | 'credit', receipt?: Hex, settlement?: Hex) {
    let owned = true;
    for (const proof of [receipt, settlement]) {
      if (!proof) continue;
      db.prepare('INSERT INTO treasury_proofs VALUES (?,?,?) ON CONFLICT(proof) DO NOTHING').run(proof, purpose, id);
      const owner = db.prepare('SELECT purpose,id FROM treasury_proofs WHERE proof=?').get(proof)!;
      if (owner.purpose !== purpose || owner.id !== id) owned = false;
    }
    if (!receipt || !settlement) return false;
    if (purpose !== 'credit' && (receipt === settlement || receipt === id || settlement === id)) return false;
    // Even a refused funding request cannot retry under the same id with a
    // replacement pair. Only treasury_proofs determines individual ownership.
    const first = db.prepare('SELECT receipt,settlement FROM treasury_receipts WHERE purpose=? AND id=?').get(purpose, id);
    if (first) return owned && first.receipt === receipt && first.settlement === settlement;
    db.prepare('INSERT INTO treasury_receipts VALUES (?,?,?,?)').run(id, purpose, receipt, settlement);
    return owned;
  }
  function fundingReceipt(id: Hex, receipt: Hex, settlement: Hex = receipt) {
    ref(settlement);
    return bind(id, 'credit', receipt, settlement);
  }
  function reserve(command: Command, commitment: Hex, line?: Allocation): Result {
    const { id, purpose, recipient, amount } = command;
    const existing = db.prepare('SELECT * FROM disbursements WHERE id=?').get(id);
    if (existing) {
      assert.ok(existing.purpose === purpose && existing.commitment === commitment, 'Conflicting command');
      return { id, state: existing.state === 'checking' ? 'pending' : (existing.state as Result['state']) };
    }
    // An earlier command may already have moved value. Leave its receipt
    // recoverable and block only new reservations against a disputed copy.
    if (line) {
      const hold = db.prepare("SELECT 1 FROM issuance_checks WHERE purchase=? AND state!='verified'").get(line.purchase);
      assert.ok(!hold, 'Issuance under review');
    }
    db.prepare('INSERT INTO disbursements (id,purpose,commitment,recipient,amount,purchase,track,role) VALUES (?,?,?,?,?,?,?,?)').run(
      id,
      purpose,
      commitment,
      recipient,
      amount.toString(),
      line?.purchase ?? null,
      line?.track ?? null,
      line?.role ?? null
    );
    return { id, state: 'pending', command };
  }

  function payout(input: Allocation) {
    const line = structuredClone(input);
    assert.deepEqual(Object.keys(line).sort(), ['commitment', 'purchase', 'recipient', 'role', 'track', 'units'], 'Unexpected allocation field');
    const { purchase, commitment, track, recipient, role, units: amount } = line;
    ref(purchase);
    ref(commitment);
    ref(track);
    address(recipient);
    units(amount);
    assert.ok(role === 'artist' || role === 'master' || role === 'work');
    const id = reference(['Dotify · local payout v1', '31337', 'DEMO', treasury, purchase, commitment, track, role, recipient, amount].join('\n'));
    return atomic(() => {
      const paid = db
        .prepare(
          `SELECT 1 FROM allocations a JOIN purchases p ON p.id=a.purchase
        WHERE p.id=? AND p.state='paid' AND p.commitment=? AND a.track=? AND a.role=? AND a.beneficiary=? AND a.amount=?`
        )
        .get(purchase, commitment, track, role, recipient, amount.toString());
      assert.ok(paid, 'No matching paid allocation');
      return reserve({ id, purpose: 'payout', network: 31337, asset: 'DEMO', treasury, recipient, amount }, commitment, line);
    });
  }

  async function withdraw(input: Withdrawal, signature: Hex) {
    const w = structuredClone(input);
    const message = withdrawalMessage(w);
    const { listener: recipient, amount } = w;
    assert.ok(w.treasury === treasury && (await verifyMessage({ address: recipient, message, signature })), 'Withdrawal approval mismatch');
    // The listener controls a nonce in their own namespace, never the id of
    // an artist's future payout or another listener's withdrawal.
    const id = reference(['Dotify · local withdrawal id v1', '31337', 'DEMO', treasury, recipient, w.id].join('\n'));
    return atomic(t => {
      const result = reserve({ id, purpose: 'withdrawal', network: 31337, asset: 'DEMO', treasury, recipient, amount }, reference(message));
      if (result.command) {
        assert.ok(w.validFrom <= t && t < w.expires, 'Expired withdrawal');
        move(recipient, -amount);
      }
      return result;
    });
  }

  // The fixture reader is configured privately, never supplied by a caller
  // asking to reconcile. Read by id alone, outside the write transaction.
  function settlements(read: (id: Hex) => Promise<unknown>) {
    async function reconcile(id: Hex): Promise<Result> {
      ref(id);
      const generation = atomic(() => {
        // A crash during revalidation leaves any previous confirmation held.
        const row = db
          .prepare(
            `UPDATE disbursements SET generation=generation+1,
          state=CASE WHEN state='confirmed' THEN 'checking' ELSE state END WHERE id=? RETURNING generation`
          )
          .get(id);
        assert.ok(row, 'Unknown command');
        return row.generation;
      });
      let observation: unknown;
      try {
        observation = await read(id);
      } catch {
        observation = null;
      }
      return atomic(() => {
        const row = db.prepare('SELECT * FROM disbursements WHERE id=?').get(id)!;
        const state = row.state as State;
        const latest = row.generation === generation;
        const command: Command = {
          id,
          purpose: row.purpose as Command['purpose'],
          network: 31337,
          asset: 'DEMO',
          treasury,
          recipient: row.recipient as Address,
          amount: BigInt(String(row.amount))
        };
        // Even a disputed transfer can have a real receipt. Keep its identities
        // unavailable to other commands, including after a later finality loss.
        const proof = identity(observation, command);
        const bound = proof && bind(id, command.purpose, proof.reference, proof.settlementId);
        const waiting = observation == null || same(observation, { status: 'pending' }) || same(observation, { status: 'unknown' });
        const final = bound && same(observation, { ...command, ...proof, status: 'finalized', canonical: true });
        // Only the most recent read can confirm. Terminal contradictions, even
        // delayed ones, require investigation and cannot clear automatically.
        let next = state;
        if (waiting) {
          if (latest && state === 'checking') next = 'review';
        } else if (!final) next = 'review';
        else if (latest && state !== 'review') next = 'confirmed';
        if (next !== state) db.prepare('UPDATE disbursements SET state=? WHERE id=?').run(next, id);
        return { id, state: next === 'checking' ? 'pending' : next };
      });
    }
    return { payout, withdraw, reconcile, audit };
  }

  // Keep gross earnings intact. Pending and disputed movements are held once,
  // never counted as available credit, unpaid allocations or confirmed outflow.
  function audit() {
    return atomic(() => {
      const total = (sql: string) =>
        db
          .prepare(sql)
          .all()
          .reduce((sum, row) => sum + BigInt(String(row.amount)), 0n);
      const funded = total('SELECT amount FROM deposits');
      const available = total('SELECT amount FROM credit');
      const pendingOrders = total("SELECT amount FROM purchases WHERE state='pending'");
      const unreserved = `SELECT a.amount FROM allocations a JOIN purchases p ON p.id=a.purchase
        LEFT JOIN issuance_checks c ON c.purchase=p.id
        LEFT JOIN disbursements d ON d.purchase=a.purchase AND d.track=a.track AND d.role=a.role AND d.recipient=a.beneficiary
        WHERE p.state='paid' AND d.id IS NULL`;
      const due = total(unreserved + " AND (c.state IS NULL OR c.state='verified')");
      const held = total(unreserved + " AND c.state!='verified'") + total("SELECT amount FROM disbursements WHERE state!='confirmed'");
      const payouts = total("SELECT amount FROM disbursements WHERE state='confirmed' AND purpose='payout'");
      const returned = total("SELECT amount FROM disbursements WHERE state='confirmed' AND purpose='withdrawal'");
      assert.equal(funded, available + pendingOrders + due + held + payouts + returned, 'Unbalanced DEMO ledger');
      return { funded, available, pendingOrders, due, held, payouts, returned };
    });
  }
  return { fundingReceipt, settlements };
}

function identifier(value: unknown) {
  try {
    ref(value);
    return value;
  } catch {
    return undefined;
  }
}

// Only evidence attributable to this exact private command may reserve proof
// identities. Foreign observations and malformed callback data cannot consume
// another account's receipt. A partial can identify a movement without paying it.
function identity(value: unknown, command: Command) {
  if (!value || typeof value !== 'object') return null;
  const { reference, settlementId, ...details } = value as Record<string, unknown>;
  const { status, canonical, amount } = details;
  if (typeof status !== 'string' || !['finalized', 'partial', 'reverted', 'failed'].includes(status) || typeof canonical !== 'boolean') return null;
  if (amount !== command.amount && !(status === 'partial' && typeof amount === 'bigint' && amount > 0n && amount < command.amount)) return null;
  if (!same(details, { ...command, amount, status, canonical })) return null;
  return { reference: identifier(reference), settlementId: identifier(settlementId) };
}
