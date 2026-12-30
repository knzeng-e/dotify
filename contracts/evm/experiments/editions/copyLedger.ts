// Local 31337 exercise. One SQLite file is the authority for official file
// dispatches, recharges, admissions and short, recipient-approved handoffs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Hex } from 'viem';
import { clock } from './orderTerms';

export const limit = 4;
export const digest = (items: string[]) => createHash('sha256').update(JSON.stringify(items)).digest('hex');
export const itemKey = (contract: string, copy: bigint, track: Hex) => digest(['31337', contract.toLowerCase(), copy.toString(), track.toLowerCase()]);

export function setupLedger(db: DatabaseSync) {
  db.exec(`
    PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS deliveries (
      request TEXT PRIMARY KEY, holder TEXT NOT NULL, item TEXT NOT NULL,
      started INTEGER NOT NULL, next_byte INTEGER NOT NULL, bytes INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS by_item ON deliveries(item);
    CREATE TABLE IF NOT EXISTS extensions (
      receipt TEXT PRIMARY KEY, item TEXT NOT NULL, owner TEXT NOT NULL,
      cycle INTEGER NOT NULL, UNIQUE(item,cycle)
    );
    CREATE TABLE IF NOT EXISTS observation (
      scope TEXT PRIMARY KEY, height INTEGER NOT NULL, block_hash TEXT NOT NULL, clock INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admissions (claim TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS gift_clock (id INTEGER PRIMARY KEY, stamp INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS handoff_fences (
      token TEXT PRIMARY KEY, version TEXT NOT NULL, stamp INTEGER NOT NULL, until_ms INTEGER NOT NULL
    );
  `);
}

// The writer lock covers only synchronous validation and mutations. No I/O
// to the chain, wallet, registry or file service while this transaction is open.
export function atomic<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    assert.ok(!(result instanceof Promise), 'Asynchronous ledger mutation');
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function observe(db: DatabaseSync, contract: string, point: { height: bigint; blockHash: Hex }, time: number) {
  const height = Number(point.height);
  clock(time);
  assert.ok(Number.isSafeInteger(height) && height > 0 && /^0x[0-9a-f]{64}$/i.test(point.blockHash));
  const scope = contract.toLowerCase();
  const seen = db.prepare('SELECT * FROM observation WHERE scope=?').get(scope);
  if (seen) {
    assert.ok(
      Number(seen.clock) <= time && (height > Number(seen.height) || (height === Number(seen.height) && point.blockHash === seen.block_hash)),
      'Stale observation'
    );
  }
  db.prepare('INSERT OR REPLACE INTO observation VALUES (?,?,?,?)').run(scope, height, point.blockHash, time);
}

export function balance(db: DatabaseSync, item: string) {
  const used = Number(db.prepare('SELECT count(*) AS n FROM deliveries WHERE item=?').get(item)!.n);
  const added = db.prepare('SELECT count(*) AS n,coalesce(max(cycle),0) AS last FROM extensions WHERE item=?').get(item)!;
  const cycle = Number(added.n) + 1;
  assert.ok(added.last === added.n && used <= cycle * limit && used >= (cycle - 1) * limit, 'Inconsistent ledger');
  return { used, cycle };
}

// Handoff operations use one trusted service clock. Advance its high-water
// mark even on an expired decision, before starting the reversible mutation.
export function witnessTime(db: DatabaseSync, time: number) {
  clock(time);
  const updated = db
    .prepare(
      `INSERT INTO gift_clock VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET stamp=excluded.stamp WHERE gift_clock.stamp<=excluded.stamp`
    )
    .run(time);
  assert.ok(updated.changes === 1, 'Clock moved back');
}

// A hold binds one ownership version. A real transfer always supersedes it.
// Reject stale deliveries (including pending range reads) even if an old
// holder re-acquires the same copy or the application misses a transfer.
export function copyFence(
  db: DatabaseSync,
  { contract, copy, version }: { contract: string; copy: bigint; version: bigint },
  time: number,
  action: 'observe' | 'spend' | { holdUntil: number }
) {
  witnessTime(db, time);
  const token = digest(['31337', contract.toLowerCase(), copy.toString()]);
  const prior = db.prepare('SELECT * FROM handoff_fences WHERE token=?').get(token);
  const last = prior ? BigInt(String(prior.version)) : 0n;
  assert.ok(version >= last && (!prior || Number(prior.stamp) <= time), 'Stale ownership');
  let until = prior && version === last ? Number(prior.until_ms) : 0;
  if (action !== 'observe') assert.ok(until <= time, 'Transfer review in progress');
  if (typeof action === 'object') {
    clock(action.holdUntil);
    assert.ok(action.holdUntil > time && action.holdUntil <= time + 60000);
    until = action.holdUntil;
  }
  db.prepare('INSERT OR REPLACE INTO handoff_fences VALUES (?,?,?,?)').run(token, String(version), time, until);
}
