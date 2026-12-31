// Compute both horizons from a single verified observation while the
// account lock is held. Expose requirements and shortfalls, never consent.
import assert from 'node:assert/strict';
import { conservationSnapshotSchema, conservationTemplateSchema } from '../bulletinConservation.js';
import { integer } from '../bulletinMediaState.js';
import { quote, type membership } from './admission.js';
import type { Configuration, State } from './ledger.js';
import type { Prepared } from './recording.js';
import type { Reading } from './read.js';

const block = integer.max(0xffffffff);
export function compareTerms(reading: Reading, config: Configuration, scope: ReturnType<typeof membership>, draft: Prepared, state: State) {
  // Never quote an amount from partial counters or a contradictory grant.
  for (const item of reading.blocks) {
    if (item.state !== 'retained') assert.equal(item.absenceConfirmed, true);
  }
  const grant = conservationSnapshotSchema.shape.authorization.parse(reading.authorization);
  assert.equal(reading.grantAbsent, grant === null);
  if (grant) {
    block.parse(grant.expiresAt);
    assert.ok(grant.remainingStoreBytes !== undefined);
  }
  conservationTemplateSchema.shape.retainedReserve.shape.bytes.parse(reading.remainingChainRenewBytes);

  function term(months: 6 | 12) {
    const { summary } = quote(reading, config, scope, { kind: 'publish', months }, draft, state);
    const { reasons, shared, stores, prepayments, storeBytes, renewBytes, operations, term: forecast } = summary;
    assert.ok(forecast);
    block.parse(forecast.throughBlock);
    const required = { operations: forecast.operations, storeBytes, renewBytes: forecast.renewBytes };
    // An expired or absent grant is unusable, even if a stale reading
    // still shows positive counters. Network headroom is a separate limit.
    const usable = grant && grant.expiresAt > reading.head ? grant : null;
    const gap = (need: string, have = '0') => (BigInt(need) > BigInt(have) ? String(BigInt(need) - BigInt(have)) : '0');
    return {
      months,
      reasons,
      shared,
      opening: { stores, prepayments, storeBytes, renewBytes, operations },
      forecast,
      shortfall: {
        operations: Math.max(0, required.operations - (usable?.remainingTransactions ?? 0)),
        storeBytes: gap(required.storeBytes, usable?.remainingStoreBytes),
        renewBytes: gap(required.renewBytes, usable?.remainingRenewBytes),
        needsLongerGrant: !usable || usable.expiresAt <= forecast.throughBlock
      }
    };
  }

  return { grantEnd: grant?.expiresAt ?? null, six: term(6), year: term(12) };
}
