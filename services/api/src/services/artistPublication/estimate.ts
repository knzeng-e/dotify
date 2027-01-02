// Compare the two review horizons before offering a reservation. The custody
// worker owns the verified Prepared object throughout. This module has no
// signer, allowance request, broadcast, file upload or ledger-write port.
import assert from 'node:assert/strict';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { integer } from '../bulletinMediaState.js';
import { membership, parts } from './admission.js';
import { compareTerms } from './compareTerms.js';
import { configuration, exclusive, type Identity, type Limits } from './ledger.js';
import { observeRecordingPlan, type Reader } from './observation.js';
import type { Port } from './writer.js';
import type { Prepared } from './recording.js';

type PricePort = Reader & Pick<Port, 'session' | 'registered'>;

// Both options must see precisely the same grant, retention period and
// obligations. Review still checks the exact choice again before any hold.
export async function estimateRecording(root: string, artist: Identity, bounds: Limits, draft: Prepared, reader: PricePort, clock = Date.now) {
  try {
    const config = configuration(root, artist, bounds);
    const { session } = reader;
    session.throwIfAborted();
    let requested = 0;
    const result = await exclusive(config, clock, async state => {
      requested = state.lastSeen;
      assert.ok(!state.open, 'A recording is waiting for this account');
      const scope = membership(state, draft, { kind: 'publish', months: 6 }, config);
      assert.ok(!scope.existing, 'Already enrolled');
      const reading = await observeRecordingPlan(reader, config, state, scope.plan, session, signal => reader.registered(signal));
      const checkedAt = integer.min(state.lastSeen).parse(clock());
      assert.ok(checkedAt - state.lastSeen < BULLETIN_RPC_READ_MS);
      state.lastSeen = checkedAt;
      const { grantEnd, six, year } = compareTerms(reading, config, scope, draft, state);
      return {
        checkedAt,
        head: reading.head,
        retention: reading.retention,
        grantEnd,
        uploadedCover: draft.sources().some(s => s.kind === 'cover'),
        blocks: parts(draft).length,
        existingTracks: state.tracks.length,
        reserve: { operations: config.cap.maxBlocks, renewBytes: String(config.cap.maxBytes) },
        six,
        year
      };
    });
    session.throwIfAborted();
    // Releasing the account lock also waits for a directory sync.
    assert.ok(integer.min(result.checkedAt).parse(clock()) - requested < BULLETIN_RPC_READ_MS);
    return result;
  } catch {
    // Includes account changes, unsupported readers, unverified counters
    // and busy accounts. Never return the account, path, CID or stale budget.
    throw new Error('Recording estimate unavailable');
  }
}
