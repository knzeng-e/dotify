// Local experiment. This ledger never receives media, balances or secrets.
// Only the trusted reader supplies identity evidence, immutable recording size
// and transfer version, pinned to the same block. Production requires finality,
// an authenticated holder, a verified source and a shared durable ledger.
import { DatabaseSync } from 'node:sqlite';
import { atomic, balance, copyFence, digest, itemKey, limit, observe, setupLedger } from './copyLedger';
import assert from 'node:assert/strict';
import type { Address, Hex } from 'viem';

export type Selection = { holder: Address; copy: bigint; track: Hex };
// The settlement reader supplies both the accepted quote and the independent
// receipt. This experiment cannot turn a browser assertion into a receipt.
export type Extension = Selection & {
  contract: Address;
  network: number;
  version: bigint;
  cycle: number;
  recipient: Address;
  units: bigint;
  asset: 'DEMO';
  kind: 'extend';
};
export type Check = {
  edition?: Hex;
  master?: Hex;
  quote?: Extension;
  settlement?: Extension & { id: Hex; final: boolean };
  minimum: number;
  proof?: { subject: Address; tier: number; blockHash: Hex; context: string };
  network: number;
  contract: Address;
  height: bigint;
  blockHash: Hex;
  covered: boolean;
  available: boolean;
  bytes: number;
  version: bigint;
};
export type Reader = (selection: Selection, extension?: Hex) => Promise<Check>;

const address = /^0x[0-9a-f]{40}$/i;
const hash = /^0x[0-9a-f]{64}$/i;
export { limit };
const lifetime = 15 * 60 * 1000;
export const chunkBytes = 256 * 1024;

export function privateDelivery(db: DatabaseSync, contract: Address, read: Reader, now = Date.now) {
  assert.match(contract, address);
  setupLedger(db);
  const scope = contract.toLowerCase();
  type Snapshot = {
    scope: string;
    item: string;
    user: string;
    time: number;
    used: number;
    cycle: number;
    bytes: number;
    version: bigint;
    check: Check;
  };
  // Reserve exactly one sequential slice. A completed request cannot be
  // replayed as a new full download. A failure after reservation needs
  // reconciliation in a real delivery service.
  async function verified<T>(selection: Selection, request: string, action: (snapshot: Snapshot) => T, extension?: Hex): Promise<T> {
    const { holder, copy, track } = selection;
    assert.ok(address.test(holder) && hash.test(track) && hash.test(request) && copy > 0n && copy < 1n << 256n);
    const check = await read({ holder, copy, track }, extension);
    assert.ok(check.network === 31337 && check.contract.toLowerCase() === scope && check.available === true && check.covered === true, 'Unavailable');
    const { bytes, version, minimum, proof } = check;
    // Proof is an independent, live read for this wallet, never an attribute
    // of the token. Do not retain the evidence or its alias in the ledger.
    if (minimum !== 0) {
      assert.ok(
        (minimum === 1 || minimum === 2) &&
          proof?.context === 'dotify' &&
          proof.subject.toLowerCase() === holder.toLowerCase() &&
          proof.blockHash === check.blockHash &&
          (proof.tier === 2 || (minimum === 1 && proof.tier === 1)),
        'Proof required'
      );
    }
    assert.ok(typeof version === 'bigint' && version >= 0n);
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0, 'Invalid length');
    const item = itemKey(scope, copy, track);
    const user = digest([item, holder.toLowerCase(), version.toString()]);
    return atomic(db, () => {
      const time = now();
      observe(db, scope, check, time);
      copyFence(db, { contract: scope, copy, version }, time, 'spend');
      const { used, cycle } = balance(db, item);
      return action({ scope, item, user, time, used, cycle, bytes, version, check });
    });
  }

  function claim(selection: Selection, request: string, offset = 0, guard?: (check: Check, time: number) => void) {
    return verified({ ...selection }, request, ({ scope, item, user, time, used, cycle, bytes, check }) => {
      const key = digest([scope, request.toLowerCase()]);
      const prior = db.prepare('SELECT * FROM deliveries WHERE request=?').get(key);
      assert.ok(Number.isSafeInteger(offset) && offset >= 0 && offset < bytes, 'Invalid range');
      const end = Math.min(offset + chunkBytes, bytes);
      if (prior) {
        assert.ok(prior.item === item && prior.holder === user && time < Number(prior.started) + lifetime, 'Request no longer usable');
        assert.ok(prior.bytes === bytes && prior.next_byte === offset, 'Invalid range');
        db.prepare('UPDATE deliveries SET next_byte=? WHERE request=?').run(end, key);
      } else {
        assert.equal(offset, 0, 'Start at byte zero');
        assert.ok(used < cycle * limit, 'Download limit reached');
        db.prepare('INSERT INTO deliveries VALUES (?,?,?,?,?,?)').run(key, user, item, time, end, bytes);
      }
      // Only open a range after the holder and quota have passed. Failure
      // while authenticating ciphertext rolls back this reservation.
      guard?.(check, time);
      return {
        offset,
        end,
        complete: end === bytes,
        remaining: cycle * limit - used - (prior ? 0 : 1),
        resumed: !!prior,
        expiresAt: Number(prior?.started ?? time) + lifetime
      };
    });
  }

  function replenish({ item, user, time, used, cycle }: Snapshot, receipt: Hex) {
    assert.equal(used, cycle * limit, 'Downloads still available');
    assert.ok(
      !db.prepare('SELECT 1 FROM deliveries WHERE item=? AND holder=? AND next_byte<bytes AND started>?').get(item, user, time - lifetime),
      'Finish existing download'
    );
    const payment = digest(['31337', receipt.toLowerCase()]);
    assert.ok(!db.prepare('SELECT 1 FROM extensions WHERE receipt=?').get(payment), 'Previously credited');
    db.prepare('INSERT INTO extensions VALUES (?,?,?,?)').run(payment, item, user, cycle);
    return { remaining: limit };
  }

  // An internal local-credit purchase uses the same transaction for the
  // debit, the beneficiary entries and the new cycle. Never hold a SQLite
  // transaction across a network read or an asynchronous payment.
  function withExhaustedCopy(selection: Selection, receipt: Hex, pay: (ledger: DatabaseSync, check: Check, cycle: number, time: number) => true) {
    return verified({ ...selection }, receipt, snapshot => {
      const result = replenish(snapshot, receipt);
      assert.equal(pay(db, snapshot.check, snapshot.cycle, snapshot.time), true);
      return result;
    });
  }
  function extend(selection: Selection, receipt: Hex) {
    const target = { ...selection };
    return verified(
      target,
      receipt,
      snapshot => {
        const { scope, version, cycle, check } = snapshot;
        const { quote, settlement } = check;
        assert.ok(quote && settlement && settlement.final === true && settlement.id === receipt, 'Unverified receipt');
        for (const row of [quote, settlement]) {
          assert.ok(
            row.kind === 'extend' &&
              row.network === 31337 &&
              row.contract.toLowerCase() === scope &&
              row.holder.toLowerCase() === target.holder.toLowerCase() &&
              row.version === version &&
              row.copy === target.copy &&
              row.track.toLowerCase() === target.track.toLowerCase() &&
              row.cycle === cycle &&
              row.asset === 'DEMO' &&
              typeof row.units === 'bigint' &&
              row.units > 0n &&
              address.test(row.recipient) &&
              !/^0x0{40}$/i.test(row.recipient),
            'Different extension'
          );
        }
        assert.ok(quote.units === settlement.units && quote.recipient.toLowerCase() === settlement.recipient.toLowerCase(), 'Different price or recipient');
        return replenish(snapshot, receipt);
      },
      receipt
    );
  }
  return Object.assign(claim, { extend, withExhaustedCopy });
}
