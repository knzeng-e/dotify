// Private bridge between an authenticated working copy and one local
// writer reservation. No signing, sending or implicit choice of term.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Term } from '../artistConservation.js';
import type { Choice, quote } from './admission.js';
import { authenticate, type Recovery } from './draftEncoding.js';
import { readDraft } from './draftFiles.js';
import type { Configuration, Outbox, State } from './ledger.js';
import type { Anchor } from './protocol.js';
import { choiceReference } from './stepReview.js';
import { fingerprint, type Prepared } from './recording.js';

export const draftLifetime = 7 * 86400000;
export const signingWindow = 86400000;
type Quote = ReturnType<typeof quote>;

// Keep the full finalized account observation with the working copy. A
// newer block number alone would allow an older nonce on the next prompt.
export function recordPoint(state: State, { head, blockHash, nonce }: Anchor) {
  state.lastHead = head;
  state.accountPoint = { head, blockHash, nonce };
  if (state.open?.handoff) {
    assert.ok(state.preparation);
    state.preparation.point = { head, blockHash, nonce };
  }
}

// Expiry limits NEW decisions. Already held work must remain recoverable,
// particularly when the last submission may have reached finality.
export async function restoreDraft(config: Configuration, state: State, ticket: string, custody: Recovery, session: AbortSignal) {
  assert.ok(state.preparation && state.preparation.ticket === ticket);
  const { header, files } = await readDraft(config.directory, ticket, session);
  assert.equal(header.binding, config.binding);
  assert.equal(header.layout, 'unixfs-files-v1');
  assert.ok(header.startedAt <= state.lastSeen && header.expiresAt === header.startedAt + draftLifetime);
  assert.equal(header.scope.runtimeAddress, config.who.runtime);
  assert.equal(header.scope.chainId, config.who.chainId);
  const { draft } = await authenticate(custody, header.scope, files, session);
  assert.equal(draft.id, header.recording);
  return { draft, expiresAt: header.expiresAt };
}

// Both entry points journal the very same program. A new job invalidates
// an outstanding private choice, even if released without a single call.
export function reserve(state: State, draft: Prepared, selected: Choice, point: Anchor, reviewed: Quote, handoff?: Outbox['handoff']) {
  const { program, projection, summary } = reviewed;
  assert.ok(!state.open && !summary.alreadyEnrolled && !summary.reasons.length);
  if (handoff) {
    assert.ok(state.preparation?.point);
    assert.deepEqual(state.preparation.point, { head: point.head, blockHash: point.blockHash, nonce: point.nonce });
    assert.ok(state.preparation.ticket === handoff.ticket && state.preparation.offer === handoff.decision);
  }
  if (state.preparation) delete state.preparation.offer;
  recordPoint(state, point);
  state.open = {
    kind: selected.kind,
    ...(handoff ? { handoff } : {}),
    id: draft.id,
    content: draft.scope.contentHash,
    months: summary.months,
    budget: projection,
    retention: summary.retention,
    expires: state.lastSeen + signingWindow,
    program,
    cursor: 0,
    chain: summary.consent,
    pending: null
  };
}

// A second review supersedes the first, even if the recording, clock,
// account and finalized block all stayed unchanged. The reference is
// private bookkeeping. Only the original session gets a decision callback.
export function offerFor(state: State, months: Term, expiresAt: number, reviewed: Quote, recording: string) {
  const entry = state.preparation;
  assert.ok(entry?.point && reviewed.summary.months === months && !reviewed.summary.alreadyEnrolled);
  const { head, nonce } = entry.point;
  const { consent } = reviewed.summary;
  const checkedAt = state.lastSeen;
  const deadline = Math.min(checkedAt + 60_000, expiresAt);
  const decision = fingerprint(['dotify.private-choice.v1', randomUUID(), state.binding, entry.ticket, entry.point, months, consent, checkedAt, deadline]);
  entry.offer = decision;
  const reference = choiceReference(state.binding, recording, months, { ticket: entry.ticket, decision });
  return { ticket: entry.ticket, decision, head, nonce, months, consent, checkedAt, deadline, reference };
}
export type Offer = ReturnType<typeof offerFor>;

export function checkOffer(state: State, offer: Offer, now: number) {
  const entry = state.preparation;
  assert.ok(entry?.point && entry.ticket === offer.ticket && entry.offer === offer.decision);
  assert.ok(offer.checkedAt <= now && now < offer.deadline);
  assert.ok(entry.point.head >= offer.head && entry.point.head - offer.head < 10 && entry.point.nonce === offer.nonce);
}
