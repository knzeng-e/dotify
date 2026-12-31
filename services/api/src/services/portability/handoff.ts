// No route or configuration switch activates a handoff. The source and
// destination independently review the plan and resolve private archives.
import assert from 'node:assert/strict';
import type { KeyObject } from 'node:crypto';
import { authenticateArchivedReleaseKey } from '../bulletinPublishedAudio.js';
import { withDeadline } from '../deadline.js';
import type { StreamingScope } from '../streamingFormat.js';
import type { KeyRouteDeps } from '../../routes/keys.js';
import {
  confirmWorks,
  consume,
  digest,
  planSchema,
  rehearsalMs,
  requireTime,
  scopeFor,
  verifyApproval,
  type Authority,
  type Approval,
  type Work,
  type Plan
} from './authority.js';
import { maxEnvelopeBytes, seal, withPackage } from './envelope.js';
import { rehearsalReader } from './reader.js';

type IndependentInputs = {
  plan: Plan;
  approval: Approval;
  journal: string;
  authority: Authority;
  signal: AbortSignal;
  archive: (expectedSha256: string) => string;
};
type Source = IndependentInputs & {
  signingKey: KeyObject;
  recipientPublic: KeyObject;
  // Each call returns a fresh disposable 32-byte release key. Never a master.
  derive: (scope: StreamingScope) => Buffer | null;
};
type Destination = IndependentInputs & {
  issuerPublic: KeyObject;
  openingKey: KeyObject;
  wire: Buffer;
  verifySessionToken: KeyRouteDeps['verifySessionToken'];
};

async function authenticate(input: IndependentInputs, p: Plan, w: Work, key: Buffer, signal: AbortSignal) {
  assert.ok(Buffer.isBuffer(key) && key.length === 32);
  signal.throwIfAborted();
  const result = await authenticateArchivedReleaseKey(
    input.archive(w.archiveManifestSha256),
    { archiveManifestSha256: w.archiveManifestSha256, registeredReference: w.audioRef, scope: scopeFor(p, w) },
    key,
    signal
  );
  assert.ok(result.authenticatedObjects >= 7);
}

export async function exportArtistPackage(input: Source) {
  try {
    return await withDeadline(input.signal, 300_000, async signal => {
      const p = planSchema.parse(input.plan);
      const approval = await verifyApproval(p, input.approval, null, Date.now());
      await confirmWorks(p, input.authority, signal);
      await consume(input.journal, approval);
      const keys: Buffer[] = [];
      try {
        for (const w of p.works) {
          signal.throwIfAborted();
          const key = input.derive(scopeFor(p, w));
          assert.ok(key);
          keys.push(key);
          await authenticate(input, p, w, key, signal);
        }
        await confirmWorks(p, input.authority, signal);
        const approvedAt = Date.now();
        requireTime(approval.challenge, approvedAt);
        const out = seal(p, approval, approvedAt, keys, input.signingKey, input.recipientPublic);
        signal.throwIfAborted();
        requireTime(approval.challenge, Date.now());
        return out;
      } finally {
        for (const key of keys) key.fill(0);
      }
    });
  } catch {
    throw new Error('Artist export refused. Preserve the journal and review the work, approval and archive.');
  }
}

export async function receiveArtistPackage(input: Destination) {
  try {
    return await withDeadline(input.signal, 300_000, async signal => {
      const p = planSchema.parse(input.plan);
      assert.ok(input.wire.length > 0 && input.wire.length <= maxEnvelopeBytes);
      const wire = Buffer.from(input.wire);
      const approval = await verifyApproval(p, input.approval, digest(wire), Date.now());
      await confirmWorks(p, input.authority, signal);
      await consume(input.journal, approval);
      return withPackage(p, wire, input.issuerPublic, input.openingKey, async (receipt, keys) => {
        assert.ok(receipt.approvedAt <= approval.challenge.issuedAt);
        await verifyApproval(p, receipt.approval, null, receipt.approvedAt);
        // All-or-nothing. The public reader is built after the final check.
        for (const [i, w] of p.works.entries()) await authenticate(input, p, w, keys[i], signal);
        await confirmWorks(p, input.authority, signal);
        requireTime(approval.challenge, Date.now());
        return rehearsalReader(p, input.authority, keys, input.verifySessionToken, input.signal, Date.now() + rehearsalMs);
      });
    });
  } catch {
    throw new Error('Artist recovery refused. No keys were installed.');
  }
}
