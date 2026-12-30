import assert from 'node:assert/strict';
import { type TrialReview } from './artistTrialRecord.js';
import { trialArchive, type TrialArchive } from './artistTrialRpc.js';
import { inspectLocation, schedule, transition, type Location } from './artistTrialTransitions.js';
import type { BulletinRpc } from './bulletinTransport.js';
import { withDeadline } from './deadline.js';

// The caller provides a separately approved policy and an archive RPC.
// Local structural checks cannot be upgraded to chain evidence by CLI flags.
export async function auditArtistTrial(review: TrialReview, request: BulletinRpc, owner: AbortSignal) {
  return withDeadline(owner, 180_000, async signal => {
    const {
      snapshot,
      approved: { account, checkpoint },
      graph
    } = review;
    const api = await trialArchive(review, request, signal);
    const { at } = await api.point(snapshot.head);
    assert.equal(at, snapshot.at);
    const period = await api.period(at);
    const steps = schedule(review, period);
    const locations = new Map<string, Location>();
    let last: Awaited<ReturnType<TrialArchive['counters']>> | undefined;
    for (const step of steps) {
      const { after, next } = await transition(api, account, step, period, locations.get(step.item.hash) ?? null, last);
      last = after;
      locations.set(step.item.hash, next);
    }
    const final = await api.counters(at, snapshot.head);
    assert.deepEqual(final, last);
    assert.equal(snapshot.nonce, final.nonce);
    assert.equal(snapshot.ops, final.transactions_allowance - final.transactions_used);
    assert.equal(snapshot.store, String(final.bytes_allowance - final.bytes_used));
    assert.equal(snapshot.renew, String(final.bytes_allowance - final.bytes_permanent_used));
    assert.equal(snapshot.grantEnd, final.expires_at);
    assert.equal(snapshot.shared, String(await api.shared(at)));
    let active = 0;
    for (const [i, item] of graph.entries()) {
      const current = locations.get(item.hash);
      assert.ok(current);
      const { height, index, paid } = current;
      const required = checkpoint !== 'closed' && (checkpoint !== 'first-retired' || i === 0 || i >= 3);
      assert.equal(paid !== null, required);
      if (required) active++;
      const info = await inspectLocation(api, account, at, item, current);
      assert.equal(info?.meta.type, checkpoint === 'registered' ? 'Store' : 'Renew');
      assert.deepEqual(snapshot.inventory[item.hash], {
        height,
        position: index,
        expires: height + period,
        registration: paid === null ? 'none' : paid ? 'prepaid' : 'ongoing',
        eligible: required ? false : await api.eligible(at, item.hash)
      });
    }
    signal.throwIfAborted();
    return {
      result: 'archive-observed',
      checkpoint,
      blocks: locations.size,
      active,
      signed: review.receipts.length,
      prepaidDelivered: steps.filter(s => s.kind === 'prepaid').length,
      recurringCharged: steps.filter(s => s.kind === 'recurring').length
    };
  });
}
