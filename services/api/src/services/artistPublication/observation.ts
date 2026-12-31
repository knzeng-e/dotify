import assert from 'node:assert/strict';
import type { ConservationPlan } from '../bulletinConservation.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { integer } from '../bulletinMediaState.js';
import { withDeadline } from '../deadline.js';
import { validateReading } from './admission.js';
import { identity, type Configuration, type State, type Identity } from './ledger.js';
import type { archive } from './read.js';

// Monitoring starts from a verified operator enrollment. Studio estimates also
// verify the active artist before any archive request and again at readback.
export type Reader = Pick<ReturnType<typeof archive>, 'observe' | 'finalizedHead'>;
const expiry = integer.max(0xffffffff - 1);

export function observeRecordingPlan(
  reader: Reader,
  config: Configuration,
  state: State,
  plan: ConservationPlan,
  owner: AbortSignal,
  registered?: (signal: AbortSignal) => Promise<Identity>
) {
  return withDeadline(owner, BULLETIN_RPC_READ_MS, async signal => {
    // Release the account lock even when a disconnected reader never replies.
    let abort!: () => void;
    const interrupted = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    const current = async () => {
      signal.throwIfAborted();
      if (registered) assert.deepEqual(identity.parse(await Promise.race([registered(signal), interrupted])), config.who);
      signal.throwIfAborted();
    };
    try {
      await current();
      const read = structuredClone(await Promise.race([reader.observe(structuredClone(plan), signal), interrupted]));
      signal.throwIfAborted();
      const point = validateReading(read, state, config, plan);
      if ('inventoryAccount' in read) assert.equal(read.inventoryAccount, config.who.account);
      const pending = state.open?.pending?.point;
      if (pending) {
        assert.ok(point.head >= pending.head && point.nonce >= pending.nonce, 'Observation predates the outbox');
        if (point.head === pending.head) assert.ok(point.blockHash === pending.blockHash && point.nonce === pending.nonce, 'Conflicting observation');
      }
      for (const { registration, expiresAt, renewal, state, absenceConfirmed } of read.blocks) {
        if (registration !== null) {
          assert.ok(!absenceConfirmed, 'Conflicting registration');
          assert.ok(
            typeof registration.own === 'boolean' && typeof registration.recurring === 'boolean' && typeof registration.paid === 'boolean',
            'Invalid registration'
          );
        }
        if (state === 'retained') assert.ok(renewal === 'registered' || renewal === 'eligible' || renewal === 'refused', 'Unknown renewal state');
        if (expiresAt !== null) {
          const stored = expiry.parse(expiresAt) - read.retention;
          assert.ok(stored > 0 && stored <= read.head, 'Invalid storage height');
        }
      }
      await current();
      const tip = await Promise.race([reader.finalizedHead(signal), interrupted]);
      signal.throwIfAborted();
      assert.equal(tip, point.blockHash);
      await current();
      return read;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  });
}
