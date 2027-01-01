import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, linkSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { change, inspect, provisionLedger, reopenLedger, type Binding } from '../ledgerCustody';
import { privateDelivery } from '../privateDelivery';
import { venueDesk } from '../holderBenefits';
import { store, type Sources } from '../privateOrders';

describe('Private ledger recovery · isolated local exercise', () => {
  let root: string, binding: Binding;
  const owner = '0x1111111111111111111111111111111111111111';
  const never = async () => {
    throw new Error('Reader must stay idle');
  };
  const history = () => join(root, 'history');
  const witness = () => join(root, 'witness');
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'dotify-test-custody-'));
    binding = provisionLedger(history(), witness());
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  it('refuses a raw SQLite connection before creating any table', () => {
    for (const raw of [new DatabaseSync(':memory:'), new DatabaseSync(join(root, 'blank'))]) {
      try {
        assert.throws(() => privateDelivery(raw, owner, never), /recovery/);
        assert.throws(() => venueDesk(raw, owner, never, () => null), /recovery/);
        assert.throws(() => store(raw, owner, {} as Sources), /recovery/);
        assert.equal(raw.prepare('SELECT count(*) AS n FROM sqlite_schema').get()!.n, 0);
      } finally {
        raw.close();
      }
    }
  });
  it('requires an exact pairing and out-of-band identifier, never provisions again and rejects alternate paths', () => {
    const other = provisionLedger(join(root, 'other'), join(root, 'second'));
    assert.throws(() => provisionLedger(history(), witness()));
    assert.throws(() => reopenLedger({ ...binding, id: other.id }), /recovery/);
    assert.throws(() => reopenLedger({ ...binding, witness: other.witness }), /recovery/);
    assert.throws(() => reopenLedger({ ...binding, witness: binding.ledger }), /recovery/);
    copyFileSync(binding.ledger, other.ledger);
    copyFileSync(binding.witness, other.witness);
    assert.throws(() => reopenLedger({ ...other, id: binding.id }), /recovery/);
    assert.equal(readdirSync(witness()).length, 1);
    const db = reopenLedger(binding);
    try {
      const proof = db.prepare('SELECT * FROM witness.proof').all();
      assert.equal(proof.length, 1);
      assert.deepEqual(Object.keys(proof[0]), ['id', 'binding', 'stamp', 'digest']);
      for (const k of ['binding', 'stamp', 'digest']) assert.match(String(proof[0][k]), /^[0-9a-f]{64}$/);
    } finally {
      db.close();
    }
  });
  for (const key of ['ledger', 'witness'] as const) {
    it('never recreates a missing ' + key + ' and refuses links, wrong modes or empty files', () => {
      const file = binding[key],
        moved = join(root, 'offline');
      chmodSync(file, 0o644);
      assert.throws(() => reopenLedger(binding), /recovery/);
      chmodSync(file, 0o600);
      linkSync(file, moved);
      assert.throws(() => reopenLedger(binding), /recovery/);
      rmSync(moved);
      renameSync(file, moved);
      assert.throws(() => reopenLedger(binding), /recovery/);
      assert.equal(existsSync(file), false);
      symlinkSync(moved, file);
      assert.throws(() => reopenLedger(binding), /recovery/);
      rmSync(file);
      writeFileSync(file, '', { mode: 0o600 });
      assert.throws(() => reopenLedger(binding), /recovery/);
    });
  }
  it('checks schema and rollback mode inside the writer lock and never fills in a missing table', () => {
    const db = reopenLedger(binding);
    try {
      privateDelivery(db, owner, never);
      db.exec('PRAGMA main.synchronous=OFF');
      assert.throws(() => change(db, () => assert.fail('should stop before mutation')), /recovery/);
      db.exec('PRAGMA main.synchronous=EXTRA');
      db.exec('DROP TABLE deliveries');
      assert.throws(() => privateDelivery(db, owner, never), /recovery/);
      assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='deliveries'").get()!.n, 0);
    } finally {
      db.close();
    }
    assert.throws(() => reopenLedger(binding), /recovery/);
  });
  it('does not rotate an unchanged snapshot on reopen and rolls back a failed write on both handles', () => {
    const db = reopenLedger(binding),
      other = reopenLedger(binding);
    try {
      privateDelivery(db, owner, never);
      const proof = () => inspect(other, () => other.prepare('SELECT * FROM witness.proof').get());
      const current = proof();
      privateDelivery(other, owner, never);
      assert.deepEqual(proof(), current);
      assert.throws(
        () =>
          change(db, () => {
            db.exec('DROP TABLE observation');
            throw new Error('rollback');
          }),
        /rollback/
      );
      assert.deepEqual(proof(), current);
      assert.throws(() => change(db, () => Promise.resolve()), /synchronous/);
    } finally {
      other.close();
      db.close();
    }
  });
});
