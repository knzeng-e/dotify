// Opt-in local rehearsal. This service can reserve an official use for at
// most one minute. It has no operator key, no payment path and no ability
// to move the copy. A direct ERC-1155 transfer always remains possible.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { verifyMessage, type Address, type Hex } from 'viem';
import { atomic, copyFence, observe, setupLedger, witnessTime } from './copyLedger';
import {
  acceptance,
  deadline,
  expiry,
  inviteMessage,
  match,
  receiptMessage,
  requestMessage,
  terms,
  type Campaigns,
  type Challenge,
  type Invitation
} from './giftTerms';
import type { HandoffSource } from './localHandoff';
import { address, ref, reference } from './orderTerms';

const nonce = () => ('0x' + randomBytes(32).toString('hex')) as Hex;
async function signed(wallet: Address, message: string, signature: Hex) {
  assert.ok(await verifyMessage({ address: wallet, message, signature }), 'Approval mismatch');
}

export function privateHandoff(db: DatabaseSync, contract: Address, source: HandoffSource, campaigns: Campaigns, now = Date.now) {
  address(contract);
  setupLedger(db);
  atomic(db, () =>
    db.exec(`
    CREATE TABLE IF NOT EXISTS gifts (
      id TEXT PRIMARY KEY, expires INTEGER NOT NULL, stamp INTEGER NOT NULL,
      phase TEXT NOT NULL, review TEXT, terms TEXT, accepted_height INTEGER,
      accepted_hash TEXT, until_ms INTEGER, movement TEXT UNIQUE
    );
    CREATE TABLE IF NOT EXISTS gift_requests (id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  `)
  );

  function mutate<T>(run: (time: number) => T) {
    atomic(db, () => {
      const stamp = now();
      witnessTime(db, stamp);
      db.prepare('DELETE FROM gift_requests WHERE expires<=?').run(stamp);
      db.prepare('DELETE FROM gifts WHERE expires<=?').run(stamp);
    });
    return atomic(db, () => {
      const time = now();
      witnessTime(db, time);
      return run(time);
    });
  }

  function requireOffer(o: Invitation, phase: string, time: number) {
    const id = reference(inviteMessage(o));
    const row = db.prepare('SELECT * FROM gifts WHERE id=? AND phase=?').get(id, phase);
    assert.ok(o.contract === contract && row && row.expires === expiry(o) && time >= Number(row.stamp) && time < expiry(o), 'Offer unavailable');
    db.prepare('UPDATE gifts SET stamp=? WHERE id=?').run(time, id);
    return { id, row };
  }

  // This unsigned step returns public ownership facts only.
  async function prepare(from: Address, to: Address, copy: bigint) {
    address(from);
    address(to);
    const state = await source.read(from, copy);
    return mutate(time => {
      const { artist, runtime, edition, version } = state;
      const invitation: Invitation = { contract, artist, runtime, edition, version, copy, from, to, start: time, nonce: nonce() };
      match(invitation, state);
      const message = inviteMessage(invitation);
      db.prepare("INSERT INTO gifts(id,expires,stamp,phase) VALUES (?,?,?,'draft')").run(reference(message), expiry(invitation), time);
      return { invitation, message };
    });
  }
  async function offer(input: Invitation, signature: Hex) {
    const o = structuredClone(input);
    await signed(o.from, inviteMessage(o), signature);
    const state = await source.read(o.from, o.copy);
    match(o, state);
    mutate(time => {
      const { id } = requireOffer(o, 'draft', time);
      observe(db, contract, state, time);
      copyFence(db, state, time, 'observe');
      db.prepare("UPDATE gifts SET phase='open' WHERE id=?").run(id);
    });
  }
  function challenge(input: Invitation, purpose: Challenge['purpose']) {
    const invitation = structuredClone(input);
    return mutate(time => {
      requireOffer(invitation, 'open', time);
      const request: Challenge = { invitation, purpose, start: time, nonce: nonce() };
      const message = requestMessage(request);
      db.prepare('INSERT INTO gift_requests VALUES (?,?)').run(reference(message), deadline(request));
      return { request, message };
    });
  }
  function consume(c: Challenge, time: number) {
    const { id } = requireOffer(c.invitation, 'open', time);
    assert.ok(time >= c.start && time < deadline(c), 'Review expired');
    const used = db.prepare('DELETE FROM gift_requests WHERE id=? AND expires>?').run(reference(requestMessage(c)), time);
    assert.ok(used.changes === 1, 'Unknown or used request');
    return id;
  }
  async function dismiss(input: Challenge, signature: Hex) {
    const c = structuredClone(input);
    assert.ok(c.purpose === 'cancel' || c.purpose === 'decline');
    await signed(c.purpose === 'cancel' ? c.invitation.from : c.invitation.to, requestMessage(c), signature);
    mutate(time => db.prepare('DELETE FROM gifts WHERE id=?').run(consume(c, time)));
  }
  async function review(input: Challenge, signature: Hex) {
    const c = structuredClone(input);
    assert.equal(c.purpose, 'review');
    const o = c.invitation;
    await signed(o.to, requestMessage(c), signature);
    const state = await source.read(o.from, o.copy);
    match(o, state);
    return mutate(time => {
      const id = consume(c, time);
      observe(db, contract, state, time);
      copyFence(db, state, time, 'observe');
      const quote = terms(db, state, campaigns, time);
      const message = acceptance(c, quote);
      db.prepare('UPDATE gifts SET review=? WHERE id=?').run(reference(message), id);
      return { quote, message };
    });
  }

  async function accept(input: Challenge, message: string, signature: Hex) {
    const c = structuredClone(input);
    const o = c.invitation;
    assert.ok(c.purpose === 'review' && typeof message === 'string' && message.length <= 32768);
    await signed(o.to, message, signature);
    const state = await source.read(o.from, o.copy);
    match(o, state);
    return mutate(time => {
      const { id, row } = requireOffer(o, 'open', time);
      const until = deadline(c);
      assert.ok(time >= c.start && time < until && row.review === reference(message), 'Review again');
      observe(db, contract, state, time);
      // The exact counters and offer usage are checked under the writer
      // lock. A stale decision cannot silently accept a different balance.
      const quote = terms(db, state, campaigns, time);
      assert.ok(acceptance(c, quote) === message, 'Terms changed, review again');
      copyFence(db, state, time, { holdUntil: until });
      db.prepare("UPDATE gifts SET phase='accepted', terms=?, accepted_height=?, accepted_hash=?, until_ms=? WHERE id=?").run(
        quote.commitment,
        state.height,
        state.blockHash,
        until,
        id
      );
      return { contract, from: o.from, to: o.to, copy: o.copy, amount: 1n, until };
    });
  }

  // This evidence identifies the observed movement. It cannot prove a
  // wallet used the assisted UI. A timeout is never proof of non-transfer.
  async function reconcile(input: Invitation, tx: Hex, signature: Hex) {
    const o = structuredClone(input);
    await signed(o.to, receiptMessage(o, tx), signature);
    const pending = (time: number) => {
      const { id, row } = requireOffer(o, 'accepted', time);
      assert.ok(time < Number(row.until_ms), 'Check current holder separately');
      const at = row.accepted_hash;
      ref(at);
      return { id, after: BigInt(String(row.accepted_height)), at, commitment: row.terms };
    };
    const accepted = mutate(pending);
    const { from, to, copy } = o;
    const { state, event } = await source.movement({ from, to, copy, tx, after: accepted.after, at: accepted.at });
    match(o, state, true);
    assert.ok(event.tx === tx && event.height > accepted.after && event.height <= state.height && Number.isSafeInteger(event.logIndex) && event.logIndex >= 0);
    return mutate(time => {
      const p = pending(time);
      assert.ok(p.after === accepted.after && p.at === accepted.at && p.commitment === accepted.commitment);
      observe(db, contract, state, time);
      copyFence(db, state, time, 'observe');
      const movement = reference([contract, tx, event.logIndex, copy].join('/'));
      const sameTerms = terms(db, state, campaigns, time).commitment === p.commitment;
      db.prepare("UPDATE gifts SET phase='observed', movement=? WHERE id=?").run(movement, p.id);
      return { status: 'observed' as const, movement, version: state.version, sameTerms };
    });
  }
  return { prepare, offer, challenge, review, dismiss, accept, reconcile };
}
