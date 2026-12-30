// A venue sees the decision for its challenge only. The local service reads
// ownership without consulting the download balance or personal evidence.
import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { verifyMessage, type Address, type Hex } from 'viem';
import type { HolderReader, Ownership } from './localReader';
import { copyFence, setupLedger } from './copyLedger';
import { address, ref, clock, reference } from './orderTerms';

export type Benefit = Pick<Ownership, 'artist' | 'runtime' | 'contract' | 'edition'> & {
  campaign: Hex;
  venue: Address;
  kind: 'standing' | 'event';
  until: number | null;
};
type Challenge = { current: Ownership; benefit: Benefit; nonce: Hex; start: number };
const domain = 'Dotify local holder offer v1 · 31337';
export function admissionKey(contract: Address, campaign: Hex, copy: bigint) {
  return reference([domain, contract, campaign, copy].join('/'));
}
export function campaignText(o: Benefit) {
  address(o.artist);
  address(o.runtime);
  address(o.contract);
  address(o.venue);
  ref(o.campaign);
  ref(o.edition);
  assert.ok(o.kind === 'standing' || o.kind === 'event');
  if (o.until !== null) clock(o.until);
  else assert.equal(o.kind, 'standing');
  return [domain, o.artist, o.runtime, o.contract, o.edition, o.campaign, o.venue, o.kind, o.until ?? 'while offered'].join('/');
}
function presentation(c: Challenge) {
  const { start, benefit, current, nonce } = c;
  clock(start);
  ref(nonce);
  address(current.holder);
  assert.ok(
    current.artist === benefit.artist && current.runtime === benefit.runtime && current.contract === benefit.contract && current.edition === benefit.edition
  );
  assert.ok(typeof current.copy === 'bigint' && current.copy > 0n && typeof current.version === 'bigint' && current.version >= 0n);
  return [
    domain,
    benefit.kind === 'event' ? 'Use the one admission on this copy.' : 'Check a standing holder offer.',
    'Venue ' + benefit.venue,
    'Offer ' + benefit.campaign,
    'Terms ' + reference(campaignText(benefit)),
    'Copy ' + current.copy + ' · ' + current.contract,
    'Holder ' + current.holder + ' · version ' + current.version,
    'Valid for one minute from ' + new Date(start).toISOString(),
    'Challenge ' + nonce
  ].join('\n');
}
export function venueDesk(db: DatabaseSync, venue: Address, inspect: HolderReader, currentOffer: (campaign: Hex) => Benefit | null, now = Date.now) {
  address(venue);
  setupLedger(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  `);
  function active(benefit: Benefit) {
    const t = now();
    clock(t);
    const latest = currentOffer(benefit.campaign);
    assert.ok(
      latest && benefit.venue === venue && campaignText(latest) === campaignText(benefit) && (benefit.until === null || t < benefit.until),
      'Offer unavailable'
    );
    return t;
  }
  async function prepare(holder: Address, copy: bigint, campaign: Hex) {
    const benefit = structuredClone(currentOffer(campaign));
    assert.ok(benefit && benefit.campaign === campaign);
    const current = await inspect(holder, copy);
    const start = active(benefit);
    const challenge: Challenge = { current, benefit, start, nonce: ('0x' + randomBytes(32).toString('hex')) as Hex };
    const message = presentation(challenge);
    db.prepare('DELETE FROM challenges WHERE expires<=?').run(start);
    db.prepare('INSERT INTO challenges VALUES (?,?)').run(reference(message), start + 60000);
    return { challenge, message };
  }
  async function redeem(input: Challenge, signature: Hex) {
    const c = structuredClone(input),
      message = presentation(c);
    const { holder, copy, contract } = c.current;
    assert.ok(await verifyMessage({ address: holder, message, signature }), 'Approval mismatch');
    assert.deepEqual(await inspect(holder, copy), c.current, 'Owner changed');
    db.exec('BEGIN IMMEDIATE');
    try {
      const t = active(c.benefit);
      assert.ok(t >= c.start && t < c.start + 60000, 'Check expired');
      assert.equal(db.prepare('DELETE FROM challenges WHERE id=? AND expires>?').run(reference(message), t).changes, 1, 'Unknown or completed check');
      copyFence(db, c.current, t, c.benefit.kind === 'event' ? 'spend' : 'observe');
      if (c.benefit.kind === 'event') {
        // A new venue, holder, end date or text edit cannot reset an admission.
        const claim = admissionKey(contract, c.benefit.campaign, copy);
        assert.equal(db.prepare('INSERT OR IGNORE INTO admissions VALUES (?)').run(claim).changes, 1, 'Offer already used');
      }
      db.exec('COMMIT');
      return { campaign: c.benefit.campaign, accepted: true };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { prepare, redeem };
}
