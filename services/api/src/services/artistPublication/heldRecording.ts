import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { integer } from '../bulletinMediaState.js';
import type { Outbox } from './ledger.js';
import type { Anchor } from './protocol.js';
import { fingerprint } from './recording.js';

export const reviewBlockLimit = 10;
export const reviewLifetimeMs = 60_000;
export const mismatch = 'Resume the exact held recording';
export const reconcileFirst = 'Reconcile incomplete publication first';
export const unavailable = () => new Error('Recording handoff unavailable');

type Preview = Anchor & { at: number; token: string; intent: string };

// The receipt chain changes on each confirmed call or accepted review.
// The pending transaction distinguishes a receipt lookup from a new call.
function snapshot(job: Outbox) {
  assert.ok(job.handoff);
  const revision = fingerprint([job.handoff.decision, job.handoff.ticket, job.kind, job.months, job.chain, job.cursor, job.pending?.tx, job.expires]);
  return { revision, kind: job.kind, months: job.months, completed: job.cursor, total: job.program.length, pending: !!job.pending, expires: job.expires };
}

export function heldRecording(job: Outbox) {
  let visible = snapshot(job);
  let preview: Preview | undefined;
  return {
    get visible() {
      return visible;
    },
    // Capture what was visible before entering the lock. A second window
    // must reopen when the first one reconciles, releases or withdraws.
    begin() {
      const expected = visible.revision;
      const previous = preview;
      preview = undefined;
      return {
        matches: (current: Outbox) => !!current.handoff && expected === snapshot(current).revision,
        refresh(current: Outbox) {
          visible = snapshot(current);
        },
        // Only a fresh, affordable review issues a private one-use token.
        // Never allow a blocked or older presentation to activate later.
        check(intent: string, eligible: boolean, point: Anchor, observed: number, returned: number, answer?: string) {
          const now = integer.min(observed).parse(returned);
          assert.ok(now - observed < BULLETIN_RPC_READ_MS);
          const { head, blockHash, nonce } = point;
          if (answer === undefined) {
            if (!eligible) return;
            const token = fingerprint([randomUUID(), expected, intent, head, blockHash, nonce, observed]);
            preview = { at: observed, head, blockHash, nonce, intent, token };
            return token;
          }
          assert.ok(eligible && previous && answer === previous.token && previous.intent === intent);
          assert.ok(now >= previous.at && now - previous.at < reviewLifetimeMs);
          assert.ok(head >= previous.head && head - previous.head < reviewBlockLimit && nonce === previous.nonce);
          if (head === previous.head) assert.equal(previous.blockHash, blockHash);
        }
      };
    }
  };
}

// Assertion errors can carry identifiers or provider responses in their
// metadata. Preserve only two local, actionable instructions.
export async function privateAction<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && (error.message === mismatch || error.message === reconcileFirst)) throw new Error(error.message);
    throw unavailable();
  }
}
