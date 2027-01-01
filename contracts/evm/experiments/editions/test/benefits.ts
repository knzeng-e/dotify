import { memoryFixture } from '../ledgerCustody';
import type { Address } from 'viem';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { artistFixture } from './artist.fixture';
import { reference } from '../orderTerms';
import { venueDesk, type Benefit } from '../holderBenefits';
import { privateDelivery } from '../privateDelivery';

describe('Private proof of possession', () => {
  it('passes a standing price to a new holder even at zero, with one admission per event for the whole copy', async () => {
    const db = memoryFixture();
    try {
      const f = await artistFixture(db);
      await f.shop.fund(f.deposit('received'));
      const order = await f.approve(f.terms('purchase'), 'album');
      const copy = await f.issue((await f.shop.accept(order)).issue);
      await f.shop.reconcile(order.purchase.id);
      const claim = privateDelivery(db, f.contract, f.sources.readCopy, f.now);
      for (let i = 0; i < 4; i++) assert.equal((await claim({ holder: f.listener, copy, track: f.single }, reference('download' + i))).remaining, 3 - i);
      const base = { artist: f.issuer, contract: f.contract, runtime: f.runtime, edition: f.edition, venue: f.publisher };
      const standing: Benefit = { ...base, kind: 'standing', until: null, campaign: reference('discount') };
      const ticket: Benefit = { ...base, kind: 'event', until: f.now() + 180000, campaign: reference('concert') };
      const offers = new Map([standing, ticket].map(b => [b.campaign, b]));
      const venue = (id: Address = f.publisher) => venueDesk(db, id, f.owner, c => offers.get(c) ?? null, f.now);
      const desk = venue();
      const prepare = async (benefit: Benefit, holder = f.buyer) => {
        const { challenge, message } = await desk.prepare(holder.account.address, copy, benefit.campaign);
        return { challenge, signature: await holder.signMessage({ account: holder.account, message }) };
      };
      const discount = await prepare(standing);
      assert.deepEqual(await desk.redeem(discount.challenge, discount.signature), { campaign: standing.campaign, accepted: true });
      await assert.rejects(desk.redeem(discount.challenge, discount.signature));
      const [a, b] = await Promise.all([prepare(ticket), prepare(ticket)]);
      const scans = await Promise.allSettled([desk.redeem(a.challenge, a.signature), desk.redeem(b.challenge, b.signature)]);
      assert.equal(scans.filter(s => s.status === 'fulfilled').length, 1);
      const old = await prepare(standing);
      await f.handoff(copy);
      await assert.rejects(desk.redeem(old.challenge, old.signature));
      const next = await prepare(standing, f.next);
      await assert.rejects(venue(f.runtime).redeem(next.challenge, next.signature));
      assert.ok((await desk.redeem(next.challenge, next.signature)).accepted);
      ticket.until! += 10000;
      const duplicate = await prepare(ticket, f.next);
      await assert.rejects(desk.redeem(duplicate.challenge, duplicate.signature), /already used/);
      ticket.campaign = reference('second concert');
      offers.set(ticket.campaign, ticket);
      const second = await prepare(ticket, f.next);
      assert.ok((await desk.redeem(second.challenge, second.signature)).accepted);
      const stale = await prepare(standing, f.next);
      f.environment.now += 60000;
      await assert.rejects(desk.redeem(stale.challenge, stale.signature));
      const retired = await prepare(standing, f.next);
      offers.delete(standing.campaign);
      await assert.rejects(desk.redeem(retired.challenge, retired.signature));
      assert.equal(f.shop.balance(f.listener), 700n);
    } finally {
      db.close();
    }
  });
});
