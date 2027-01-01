// Hardhat 31337 only. The repository holds rights history. A second private
// SQLite file stays outside the unit restored from a backup. Neither is a
// substitute for a trusted, shared production authority.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Binding = Readonly<{ ledger: string; witness: string; id: string }>;
type Authority = { verifyPaths: () => void; binding: string };
const handles = new WeakMap<DatabaseSync, Authority | null>();
const busy = new WeakSet<DatabaseSync>();
const unavailable = 'Check ledger recovery before continuing';
const random = () => randomBytes(32).toString('hex');

function entry(path: string, dir: boolean) {
  const info = lstatSync(path, { bigint: true });
  assert.ok(info.uid === BigInt(process.getuid!()) && (info.mode & 0o777n) === (dir ? 0o700n : 0o600n), unavailable);
  assert.ok(dir ? info.isDirectory() : info.isFile() && info.nlink === 1n, unavailable);
  return [info.dev, info.ino].join('/');
}

// Only the database and SQLite's temporary rollback journals may live here.
// Do not attach another file from the same directory or follow replacement links.
function files({ ledger, witness }: Binding) {
  const stamps = [ledger, witness].map(path => {
    const folder = dirname(path);
    assert.ok(realpathSync(folder) === folder && resolve(path) === path && path === join(folder, 'history.db'), unavailable);
    const home = entry(folder, true);
    for (const name of readdirSync(folder)) {
      assert.ok(/^history\.db(?:-journal|-mj[0-9a-f]+)?$/i.test(name), unavailable);
      if (name !== 'history.db') entry(join(folder, name), false);
    }
    return home + '|' + entry(path, false);
  });
  assert.equal(stamps[0].split('/')[0], stamps[1].split('/')[0], unavailable);
  assert.notEqual(dirname(witness), dirname(ledger), unavailable);
  return stamps.join('|');
}

// The rehearsal is small. Cover every persistent table, column and index,
// including future consumers of the same ledger. A monotonic revision alone
// cannot detect a deleted dispatch, a dropped table or a changed allocation.
function state(db: DatabaseSync) {
  const hash = createHash('sha256');
  const append = (line: unknown) => hash.update(JSON.stringify(line) + '\n');
  const schema = db.prepare('SELECT type,name,sql FROM main.sqlite_schema ORDER BY type,name').all();
  for (const entry of schema) {
    assert.ok(entry.type === 'table' || entry.type === 'index', unavailable);
    append(entry);
    if (entry.type !== 'table') continue;
    const table = String(entry.name);
    assert.match(table, /^[a-z][a-z0-9_]*$/);
    const columns = db.prepare('SELECT name FROM pragma_table_info(?,?) ORDER BY cid').all(table, 'main');
    const values = columns.map(({ name }, i) => {
      assert.match(String(name), /^[a-z][a-z0-9_]*$/);
      return 'typeof("' + name + '") as kind' + i + ',hex("' + name + '") as value' + i;
    });
    for (const row of db.prepare('SELECT ' + values.join(',') + ' FROM main."' + table + '" ORDER BY rowid').all()) append(row);
  }
  return hash.digest('hex');
}

function validate(db: DatabaseSync, authority: Authority) {
  authority.verifyPaths();
  for (const name of ['main', 'witness']) {
    assert.ok(
      db.prepare('PRAGMA ' + name + '.journal_mode').get()?.journal_mode === 'delete' && db.prepare('PRAGMA ' + name + '.synchronous').get()?.synchronous === 3,
      unavailable
    );
  }
  const proof = db.prepare('SELECT binding,stamp,digest FROM witness.proof WHERE id=1').get();
  const header = db.prepare('SELECT stamp FROM main.custody WHERE id=1').get();
  assert.ok(proof && header && proof.binding === authority.binding && proof.stamp === header.stamp && proof.digest === state(db), unavailable);
  return proof.digest;
}

function mark(db: DatabaseSync, authority: Authority) {
  const stamp = random();
  assert.equal(db.prepare('UPDATE main.custody SET stamp=? WHERE id=1').run(stamp).changes, 1, unavailable);
  const digest = state(db);
  assert.equal(db.prepare('UPDATE witness.proof SET stamp=?,digest=? WHERE id=1 AND binding=?').run(stamp, digest, authority.binding).changes, 1, unavailable);
  authority.verifyPaths();
}

// Never release a reservation or other result before the joint COMMIT.
// The ledger and its witness use SQLite's multi-file rollback journal.
function locked<T>(db: DatabaseSync, run: () => T) {
  assert.ok(!busy.has(db), 'Nested ledger write');
  db.exec('BEGIN IMMEDIATE');
  busy.add(db);
  try {
    const result = run();
    assert.ok(!(result instanceof Promise), 'Keep ledger work synchronous');
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      handles.delete(db);
    }
    throw error;
  } finally {
    busy.delete(db);
  }
}

export function change<T>(db: DatabaseSync, action: () => T) {
  const authority = handles.get(db);
  assert.ok(authority !== undefined, unavailable);
  return locked(db, () => {
    const prior = authority && validate(db, authority);
    const result = action();
    // Opening the same schema again must leave a current backup usable.
    if (authority && state(db) !== prior) mark(db, authority);
    return result;
  });
}

// Read callbacks used during an already protected mutation see the same snapshot.
export function inspect<T>(db: DatabaseSync, read: () => T) {
  const authority = handles.get(db);
  assert.ok(authority !== undefined, unavailable);
  if (busy.has(db)) return read();
  return locked(db, () => {
    if (authority) validate(db, authority);
    return read();
  });
}

function connect(pair: Binding, provision: boolean) {
  const { ledger, witness, id } = pair;
  assert.match(id, /^[a-f0-9]{64}$/);
  const original = files(pair);
  const authority = {
    verifyPaths: () => assert.ok(original === files(pair), unavailable),
    binding: createHash('sha256')
      .update(JSON.stringify(['Dotify local custody v1', ledger, witness, id]))
      .digest('hex')
  };
  const db = new DatabaseSync(ledger);
  try {
    db.exec('PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
    db.prepare('ATTACH DATABASE ? AS witness').run(witness);
    for (const schema of ['main', 'witness']) {
      assert.equal(db.prepare('PRAGMA ' + schema + '.journal_mode=DELETE').get()?.journal_mode, 'delete', unavailable);
      db.exec('PRAGMA ' + schema + '.synchronous=EXTRA;');
    }
    locked(db, () => {
      authority.verifyPaths();
      for (const schema of ['main', 'witness']) assert.equal(db.prepare('PRAGMA ' + schema + '.integrity_check').get()?.integrity_check, 'ok', unavailable);
      if (provision) {
        db.exec(`
          CREATE TABLE main.custody (id INTEGER PRIMARY KEY CHECK(id=1), stamp TEXT NOT NULL);
          CREATE TABLE witness.proof (id INTEGER PRIMARY KEY CHECK(id=1), binding TEXT NOT NULL, stamp TEXT NOT NULL, digest TEXT NOT NULL);
          INSERT INTO main.custody VALUES (1,'');`);
        db.prepare("INSERT INTO witness.proof VALUES (1,?,'','')").run(authority.binding);
        mark(db, authority);
      }
      validate(db, authority);
    });
    handles.set(db, authority);
    return db;
  } catch {
    db.close();
    throw new Error(unavailable);
  }
}

export function provisionLedger(historyDirectory: string, witnessDirectory: string): Binding {
  const fresh = (folder: string) => {
    mkdirSync(folder, { mode: 0o700 });
    const file = join(realpathSync(folder), 'history.db');
    closeSync(openSync(file, 'wx', 0o600));
    return file;
  };
  const a = resolve(historyDirectory),
    b = resolve(witnessDirectory);
  assert.ok(a !== b && !a.startsWith(b + '/') && !b.startsWith(a + '/'), unavailable);
  const pair = Object.freeze({ ledger: fresh(a), witness: fresh(b), id: random() });
  connect(pair, true).close();
  return pair;
}

export function reopenLedger(binding: Binding) {
  try {
    return connect(Object.freeze({ ...binding }), false);
  } catch {
    throw new Error(unavailable);
  }
}

export function memoryFixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  handles.set(db, null);
  return db;
}
