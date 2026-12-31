// Compare the two review horizons before offering a reservation. The custody
// worker owns the verified Prepared object throughout. This module has no
// signer, allowance request, broadcast, file upload or ledger-write port.
import assert from 'node:assert/strict';
import { conservationSnapshotSchema, conservationTemplateSchema } from '../bulletinConservation.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { integer } from '../bulletinMediaState.js';
import { membership, parts, quote } from './admission.js';
import { configuration, exclusive, type Identity, type Limits } from './ledger.js';
import { observeRecordingPlan, type Reader } from './observation.js';
import type { Port } from './writer.js';
import type { Prepared } from './recording.js';

type PricePort = Reader & Pick<Port, 'session' | 'registered'>;
const block = integer.max(0xffffffff);

// Both options must see precisely the same grant, retention period and
// obligations. Review still checks the exact choice again before any hold.
export async function estimateRecording(root: string, artist: Identity, bounds: Limits, draft: Prepared, reader: PricePort, clock = Date.now) {
  try {
    const config = configuration(root, artist, bounds);
    const { session } = reader;
    session.throwIfAborted();
    const result = await exclusive(config, clock, async state => {
      assert.ok(!state.open, 'A recording is waiting for this account');
      const scope = membership(state, draft, { kind: 'publish', months: 6 }, config);
      assert.ok(!scope.existing, 'Already enrolled');
      const reading = await observeRecordingPlan(reader, config, state, scope.plan, session, signal => reader.registered(signal));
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
      const checkedAt = integer.min(state.lastSeen).parse(clock());
      assert.ok(checkedAt - state.lastSeen < BULLETIN_RPC_READ_MS);
      state.lastSeen = checkedAt;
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
      return {
        checkedAt,
        head: reading.head,
        retention: reading.retention,
        grantEnd: grant?.expiresAt ?? null,
        uploadedCover: draft.sources().some(s => s.kind === 'cover'),
        blocks: parts(draft).length,
        existingTracks: state.tracks.length,
        reserve: { operations: config.cap.maxBlocks, renewBytes: String(config.cap.maxBytes) },
        six: term(6),
        year: term(12)
      };
    });
    session.throwIfAborted();
    return result;
  } catch {
    // Includes account changes, unsupported readers, unverified counters
    // and busy accounts. Never return the account, path, CID or stale budget.
    throw new Error('Recording estimate unavailable');
  }
}
