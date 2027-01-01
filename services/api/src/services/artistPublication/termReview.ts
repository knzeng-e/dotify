import assert from 'node:assert/strict';
import { reviewWindow, termEnd, type Term } from '../artistConservation.js';
import { active, allowance } from './admission.js';
import type { Configuration, State, Track } from './ledger.js';
import type { Reading } from './read.js';
import { fingerprint } from './recording.js';
import { portfolioProjection } from './termBudget.js';

export type ExtensionDecision = { consent: string; observedAt: number };

// Same short review as the Studio planning path. If the date passes while
// deciding, show the artist a fresh period. Never promise backdated coverage.
export function checkDecisionTime(observedAt: number, until: number, now: number) {
  assert.ok(
    Number.isSafeInteger(observedAt) &&
      observedAt > 0 &&
      Number.isSafeInteger(now) &&
      observedAt <= now &&
      now - observedAt < 600_000 &&
      (observedAt >= until || now < until),
    'Review the period again'
  );
}

export function extensionQuote(config: Configuration, state: State, view: Reading, track: Track, months: Term, observedAt: number) {
  assert.ok(months === 6 || months === 12, 'Choose six or twelve months');
  const previousUntil = track.until;
  checkDecisionTime(observedAt, previousUntil, state.lastSeen);
  const from = Math.max(previousUntil, observedAt);
  const until = termEnd(from, months);
  const revised = state.tracks.map(t => (t === track ? { ...t, until } : t));
  const forecast = portfolioProjection(view, revised, observedAt);
  const cost = allowance(view, config, [], [], forecast);
  if (previousUntil > observedAt && reviewWindow(previousUntil, observedAt) === null) cost.reasons.push('review-too-early');
  if (!view.blocks.every(active)) cost.reasons.push('check-renewals');
  const record = {
    schema: 'dotify.recording-review.v1',
    binding: config.binding,
    recording: track.id,
    receipts: track.receipts,
    previous: track.lastReview ?? null,
    observedAt,
    previousUntil,
    from,
    until,
    months,
    retention: view.retention,
    forecast
  };
  const summary = { ...cost, months, observedAt, previousUntil, from, until, consent: fingerprint(record) };
  return { summary, record };
}
