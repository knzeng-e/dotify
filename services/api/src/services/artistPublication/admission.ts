import assert from 'node:assert/strict';
import { capacity } from '../artistAllowance.js';
import type { Term } from '../artistConservation.js';
import { conservationSnapshotSchema, conservationTemplateSchema, type ConservationPlan } from '../bulletinConservation.js';
import { integer } from '../bulletinMediaState.js';
import { inventory, type Configuration, type Outbox, type State } from './ledger.js';
import { anchor, type Action } from './protocol.js';
import { assertPrepared, fingerprint, type Prepared } from './recording.js';
import type { Position, Reading } from './read.js';
import { projectTerm, reviewedBudget, remainingTerm, type Projection } from './termBudget.js';

export type Choice = { kind: 'publish'; months: Term } | { kind: 'stop' };
export const parts = (draft: Prepared) => Array.from(new Map(draft.sources().flatMap(s => s.blocks.map(b => [b.cid, b] as const))).values());
export const active = (p: Position) => p.state === 'retained' && p.renewal === 'registered' && !!p.registration?.own && p.registration.recurring;
export function membership(state: State, draft: Prepared, choice: Choice, config: Configuration, retiring = choice.kind === 'stop') {
  assertPrepared(draft);
  assert.ok(draft.scope.runtimeAddress === config.who.runtime && draft.scope.chainId === config.who.chainId, 'Recording belongs to another space');
  const existing = state.tracks.find(t => t.content === draft.scope.contentHash);
  assert.ok(!existing || existing.id === draft.id, 'A different edition of this track is enrolled');
  if (choice.kind === 'stop') assert.ok(existing, 'Track is not enrolled');
  else {
    assert.ok(choice.kind === 'publish', 'Unknown recording action');
    assert.ok(choice.months === 6 || choice.months === 12);
    assert.ok(existing || state.tracks.length < config.cap.maxTracks, 'Artist track limit reached');
  }
  // A new reservation or a fresh signature spends the artist's allowance.
  // Leave pending receipts, final readback and cancellation available to
  // older drafts, even if they can no longer be published.
  const job = state.open;
  if (!retiring && choice.kind === 'publish' && (!job || (job.kind === 'publish' && !job.pending && job.cursor < job.program.length))) {
    assert.ok(draft.canRegister, 'Check the recording registration terms before approving storage');
  }
  const others = state.tracks.filter(t => t.id !== draft.id).flatMap(t => t.sources);
  const shared = new Set(others.flatMap(o => o.blocks.map(b => b.cid)));
  // A sibling's missing grant cannot hold another song's cancellation hostage.
  // The journal still protects every shared digest, including a degraded cover.
  const exclusive = retiring ? parts(draft).filter(b => !shared.has(b.cid)) : [];
  const plan = exclusive.length
    ? inventory(config, [{ kind: 'diagnostic', id: 'retirement', root: exclusive[0].cid, blocks: exclusive }])
    : inventory(config, [...others, ...draft.sources()]);
  return { plan, shared, existing };
}
export function unregistered(p: Position) {
  if (p.registration !== null) return false;
  if (p.state === 'retained') return p.renewal === 'eligible' || p.renewal === 'refused';
  return (p.state === 'missing' || p.state === 'expired') && p.renewal === 'not-retained' && p.absenceConfirmed === true;
}
type Assembler = ReturnType<typeof membership>;

export function validateReading(read: Reading, state: State, config: Configuration, plan: ConservationPlan) {
  assert.equal(read.genesis, config.who.genesis);
  assert.equal(read.renewalAccount, config.who.account);
  const point = anchor.parse({ head: read.head, blockHash: read.blockHash, nonce: read.nonce });
  for (const prior of [state.accountPoint, state.preparation?.point]) {
    if (!prior) continue;
    assert.ok(point.head >= prior.head && point.nonce >= prior.nonce, 'Observation predates the recording review');
    if (point.head === prior.head) assert.ok(point.blockHash === prior.blockHash && point.nonce === prior.nonce, 'Finalized observation changed');
  }
  assert.ok(point.head >= state.lastHead && (state.lastNonce === null || point.nonce > state.lastNonce), 'Stale finalized head or nonce');
  integer.min(1).max(0xffffffff).parse(read.retention);
  const expected = new Map(plan.sources.flatMap(s => s.blocks.map(b => [b.cid, b.bytes] as const)));
  assert.equal(expected.size, read.blocks.length);
  for (const item of read.blocks) {
    assert.ok(expected.get(item.cid) === item.bytes && expected.delete(item.cid), 'Coverage does not match the recording');
    if (item.state === 'retained') {
      if (item.absenceConfirmed !== undefined) assert.equal(item.absenceConfirmed, item.registration === null, 'Conflicting registration check');
      assert.ok(
        item.expiresAt && item.expiresAt > point.head && (item.renewal === 'registered') === !!item.registration && item.renewal !== 'unknown',
        'Unconfirmed retention'
      );
    } else {
      // An interrupted draft can have an expired, unregistered store by
      // the time its *other* prepaid registrations can be withdrawn.
      const absent = item.state === 'missing' && item.expiresAt === null;
      const expired = item.state === 'expired' && !!item.expiresAt && item.expiresAt <= point.head;
      assert.ok((absent || expired) && !item.registration && item.renewal === 'not-retained', 'Ambiguous block');
    }
  }
  return point;
}
// A hold cannot weaken the evidence required for the initial quote. Both
// sides of a signature must see a complete, internally consistent grant.
function checkFunding(read: Reading) {
  const grant = conservationSnapshotSchema.shape.authorization.parse(read.authorization);
  assert.equal(read.grantAbsent, grant === null);
  if (grant) {
    integer.max(0xffffffff).parse(grant.expiresAt);
    assert.ok(grant.remainingStoreBytes !== undefined);
  }
  conservationTemplateSchema.shape.retainedReserve.shape.bytes.parse(read.remainingChainRenewBytes);
}

export function allowance(read: Reading, config: Configuration, items: ReturnType<typeof parts>, program: Outbox['program'], budget?: Projection) {
  const { cap, who } = config;
  const charge = (op: Action['op']) => program.filter(a => a.op === op).map(a => items[a.index].bytes);
  const stores = charge('store'),
    enables = charge('enable');
  if (budget || stores.length || enables.length) checkFunding(read);
  const cost = capacity(read, { genesis: who.genesis, payer: who.account, maxBlocks: cap.maxBlocks, maxBytes: cap.maxBytes }, enables, stores);
  if (read.authorization && read.authorization.expiresAt - read.head < cap.minimumLifetimeBlocks) cost.reasons.push('grant-ending');
  if (read.retention <= cap.minimumLifetimeBlocks) cost.reasons.push('retention-too-short');
  if (!budget && !stores.length && !enables.length) {
    // Removing a spent registration must not require buying the reserve for
    // another cycle. No automatic stop is inferred from a review date.
    return { term: null, reasons: [] as string[], operations: 0, renewBytes: '0', storeBytes: '0', stores: 0, prepayments: 0, stops: charge('disable').length };
  }
  const term = budget ? remainingTerm(read, cost, budget) : null;
  return { ...cost, term, stores: stores.length, prepayments: enables.length, stops: charge('disable').length };
}
export function quote(view: Reading, config: Configuration, scope: Assembler, choice: Choice, draft: Prepared, state: State) {
  const blocks = new Map(view.blocks.map(b => [b.cid, b]));
  const program: Outbox['program'] = [];
  const items = parts(draft);
  if (choice.kind === 'publish') for (const cid of scope.shared) assert.ok(active(blocks.get(cid)!), 'Repair the existing recording first');
  const issues = new Set<string>();
  for (const [index, b] of items.entries()) {
    if (scope.shared.has(b.cid)) continue;
    const item = blocks.get(b.cid)!;
    if (scope.existing) {
      if (choice.kind === 'stop' && unregistered(item)) continue;
      assert.ok(active(item), 'A managed recording lost its registration');
      if (choice.kind === 'stop') {
        if (item.registration?.paid) issues.add('first-cycle-pending');
        program.push({ op: 'disable', index });
      }
      continue;
    }
    if (item.state === 'missing') {
      if (!unregistered(item)) issues.add('check-registration');
      program.push({ op: 'store', index });
    } else if (item.state === 'expired') issues.add('recover-expired-block');
    else if (item.registration) issues.add('other-registration');
    else if (item.renewal !== 'eligible') issues.add('not-eligible');
    else if (!accepts('enable', item, view, config, program.length)) issues.add('retention-ending');
    program.push({ op: 'enable', index });
  }
  const projection = choice.kind === 'publish' ? projectTerm(view, state.tracks, items, choice.months, state.lastSeen, program) : undefined;
  const budget = allowance(view, config, items, program, projection);
  const months = choice.kind === 'publish' ? choice.months : scope.existing!.months;
  const count = items.filter(b => scope.shared.has(b.cid)).length;
  const consent = fingerprint([
    'dotify.recording-approval.v3',
    config.binding,
    draft.id,
    choice.kind,
    months,
    program,
    count,
    view.retention,
    reviewedBudget(projection, state.tracks, months, state.lastSeen, program.length)
  ]);
  return {
    program,
    projection,
    summary: {
      ...budget,
      months,
      shared: count,
      retention: view.retention,
      consent,
      reasons: [...new Set([...budget.reasons, ...issues])],
      alreadyEnrolled: choice.kind === 'publish' && !!scope.existing
    }
  };
}

export function accepts(op: Action['op'], p: Position, view: Reading, config: Configuration, offset = 0) {
  if (op === 'store') return p.state === 'missing' && unregistered(p);
  if (op === 'disable') return active(p) && p.registration?.paid === false;
  // Every earlier call needs at least one finalized block. Preserve the
  // full minimum lifetime at the earliest head where this enable can start.
  return p.state === 'retained' && p.renewal === 'eligible' && !p.registration && p.expiresAt! - view.head >= config.cap.minimumLifetimeBlocks + offset;
}

// For each unconfirmed pair, only the store can be valid before the
// prepayment. Earlier positions, including shared covers, must stay active.
export function checkPositions(view: Reading, config: Configuration, items: ReturnType<typeof parts>, remaining: Outbox['program']) {
  const upcoming = new Map<string, number>();
  for (const [offset, { index }] of remaining.entries()) {
    const cid = items[index].cid;
    if (!upcoming.has(cid)) upcoming.set(cid, offset);
  }
  for (const b of view.blocks) {
    const offset = upcoming.get(b.cid);
    if (offset === undefined) {
      if (!active(b)) return 'registration-changed';
    } else if (!accepts(remaining[offset].op, b, view, config, offset)) return 'position-changed';
  }
  return null;
}
