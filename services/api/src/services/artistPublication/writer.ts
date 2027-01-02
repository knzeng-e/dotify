// A caller explicitly requests ONE step. There is deliberately no automatic
// wallet loop, payer fallback, recovery submission or token transaction.
import assert from 'node:assert/strict';
import { termEnd, type Term } from '../artistConservation.js';
import { extensionQuote, checkDecisionTime, type ExtensionDecision } from './termReview.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { canonicalCheckpointDirectory } from '../bulletinCheckpointFiles.js';
import { interruptible } from './interruptible.js';
import { recordPoint, reserve, restoreDraft, signingWindow as day } from './draftHandoff.js';
import type { Recovery } from './draftEncoding.js';
import { heldRecording, mismatch, privateAction, reconcileFirst, reviewBlockLimit, reviewLifetimeMs, unavailable } from './heldRecording.js';
import { observeRecordingPlan } from './observation.js';
import { integer, save } from '../bulletinMediaState.js';
import type { ConservationPlan } from '../bulletinConservation.js';
import { accepts, active, allowance, checkPositions, membership, parts, quote, unregistered, validateReading, type Choice } from './admission.js';
import { configuration, exclusive, identity, inventory, type Identity, type Limits, type Outbox, type State } from './ledger.js';
import { eraLength, type Inclusion, type Protocol, type Anchor } from './protocol.js';
import { describeStep, type SigningPort, type Answer } from './stepReview.js';
import { assertPrepared, fingerprint, type Prepared } from './recording.js';
import type { Reading } from './read.js';
import { fitsReview, projectTerm, reviewedBudget } from './termBudget.js';

export type Port = SigningPort & {
  // Bound to this session. Abort on disconnect or an account change, even
  // when the user switches back before a pending archive read completes.
  readonly session: AbortSignal;
  // Resolve from the current wallet session AND a finalized registered
  // artist read. The account is never chosen from the draft itself.
  registered(signal: AbortSignal): Promise<Identity>;
  observe(plan: ConservationPlan, signal?: AbortSignal): Promise<Reading>;
  observeAt(plan: ConservationPlan, location: Pick<Inclusion, 'at' | 'height'>, signal: AbortSignal): Promise<Reading>;
  finalizedHead(signal: AbortSignal): Promise<string>;
  broadcast(signed: Uint8Array): Promise<void>;
  finalized(tx: string, after: number, signal: AbortSignal): Promise<Inclusion | null>;
  read(cid: string, signal: AbortSignal): Promise<Uint8Array>;
};
const selection = (open: Outbox): Choice => (open.kind === 'stop' ? { kind: 'stop' } : { kind: 'publish', months: open.months });
const sameDraft = (state: State, draft: Prepared) => {
  assertPrepared(draft);
  assert.ok(state.open && state.open.id === draft.id && state.open.content === draft.scope.contentHash, 'Resume the exact held recording');
  return state.open;
};
export function artistWriter(root: string, artist: Identity, bounds: Limits, wire: Protocol, port: Port, clock = Date.now) {
  const config = configuration(root, artist, bounds);
  const { who, directory } = config;
  const { session, forReview, wallet: directWallet } = port;
  assert.ok(
    (typeof forReview === 'function' && directWallet === undefined) || (forReview === undefined && typeof directWallet === 'function'),
    'Choose one artist wallet'
  );
  async function current(signal: AbortSignal) {
    signal.throwIfAborted();
    const registered = await port.registered(signal);
    signal.throwIfAborted();
    assert.deepEqual(identity.parse(registered), who, 'Artist account or runtime changed');
  }
  // Stop waiting for read-only evidence on disconnect. The write journal,
  // wallet prompt and broadcast must always settle on their own.
  const read = <T>(run: (signal: AbortSignal) => Promise<T>) => interruptible(session, BULLETIN_RPC_READ_MS, run);
  const checkArtist = () => read(current);
  // A renewal can spend quota without changing the nonce while the journal
  // or directory is slow. Reuse the pinned reading only at the same tip.
  function settledHead() {
    return read(async signal => {
      await current(signal);
      return port.finalizedHead(signal);
    });
  }
  async function inspect(state: State, plan: ConservationPlan) {
    if (state.open?.handoff) {
      const started = integer.min(state.lastSeen).parse(clock());
      const view = await observeRecordingPlan(port, config, state, plan, session, signal => port.registered(signal));
      const { head, blockHash, nonce } = view;
      state.lastSeen = integer.min(started).parse(clock());
      assert.ok(state.lastSeen - started < BULLETIN_RPC_READ_MS);
      return { view, point: { head, blockHash, nonce } };
    }
    await checkArtist();
    const view = await read(signal => port.observe(structuredClone(plan), signal));
    const point = validateReading(view, state, config, plan);
    await checkArtist();
    const observed = clock();
    assert.ok(Number.isSafeInteger(observed) && observed >= state.lastSeen, 'Invalid observation time');
    state.lastSeen = observed;
    return { view, point };
  }
  // A re-opened preparation is a view of one exact journal step. Only
  // its own successful requests can advance the state shown in this view.
  const handles = new WeakMap<Prepared, ReturnType<typeof heldRecording>>();
  type Recheck = (intent: string, eligible: boolean, view: Anchor, consent?: string, validUntil?: number) => Promise<string | undefined>;
  function workOn<T>(draft: Prepared, run: (state: State, persist: () => Promise<void>, job: Outbox, verify: Recheck) => Promise<T>) {
    const handle = handles.get(draft);
    const step = handle?.begin();
    return exclusive(config, clock, async (state, persist) => {
      const job = sameDraft(state, draft);
      assert.ok(step ? step.matches(job) : !job.handoff, mismatch);
      const verify: Recheck = async (intent, eligible, reading, consent, validUntil) => {
        if (!step) {
          if (consent !== undefined) assert.ok(eligible && consent === intent, 'Reconcile or review the remaining plan');
          return intent;
        }
        const tip = await settledHead();
        session.throwIfAborted();
        assert.equal(tip, reading.blockHash);
        const now = integer.min(state.lastSeen).parse(clock());
        // A step must still be within its original day. Return through
        // workOn so it records the expiry even if the last read took time.
        // A separate budget review can deliberately extend an expired hold.
        if (validUntil !== undefined && now >= validUntil) {
          state.lastSeen = now;
          return;
        }
        return step.check(intent, eligible, reading, state.lastSeen, now, consent);
      };
      const result = await run(state, persist, job, verify);
      if (step && state.open) {
        // An expired review remains expired across restart and clock
        // rollback, even when no signed call was ready to journal.
        const now = integer.min(state.lastSeen).parse(clock());
        if (now >= state.open.expires) {
          state.lastSeen = now;
          await persist();
        }
        step.refresh(state.open);
      }
      return result;
    });
  }
  function review(draft: Prepared, choice: Choice, consent?: string) {
    const selected = structuredClone(choice);
    return exclusive(config, clock, async (state, persist) => {
      assert.ok(!state.open, 'A recording is waiting for this account');
      const scope = membership(state, draft, selected, config);
      const { view } = await inspect(state, scope.plan);
      const reviewed = quote(view, config, scope, selected, draft, state);
      const { summary } = reviewed;
      if (!consent || summary.alreadyEnrolled || summary.reasons.length) return { ...summary, held: false };
      assert.ok(directWallet, 'Review a held preparation first');
      assert.equal(consent, summary.consent, 'Recording or required signatures changed');
      reserve(state, draft, selected, view, reviewed);
      await persist();
      return { ...summary, held: true };
    });
  }

  async function finish(state: State, job: Outbox, draft: Prepared, persist: () => Promise<void>) {
    const { plan, shared } = membership(state, draft, selection(job), config, job.kind !== 'publish');
    // Cold read every required byte. Reconstructing the approved graph from
    // the original custody files alone is insufficient proof of retrieval.
    if (job.kind === 'publish')
      for (const { cid } of parts(draft)) {
        const expected = draft.block(cid).bytes;
        assert.ok(Buffer.from(expected).equals(await read(signal => port.read(cid, signal))), 'Cold storage read differs');
      }
    const { view } = await inspect(state, plan);
    const items = parts(draft);
    const retiring = new Set((job.retiring ?? job.program.filter(p => p.op === 'disable').map(p => p.index)).map(i => items[i].cid));
    if (job.kind === 'publish' && job.retention !== view.retention) return { status: 'blocked', reasons: ['retention-changed'] } as const;
    for (const entry of view.blocks) {
      if (job.kind === 'publish') assert.ok(active(entry), 'Incomplete recurring coverage');
      else if (!shared.has(entry.cid) && (job.kind === 'stop' || retiring.has(entry.cid))) assert.ok(unregistered(entry), 'Unconfirmed retirement');
    }
    // The last inventory can age while the registered owner is checked.
    // Leave even a fully signed outbox intact for a fresh observation.
    const tip = await settledHead();
    session.throwIfAborted();
    if (tip !== view.blockHash) return { status: 'review-changed' } as const;
    const start = clock();
    assert.ok(start >= state.lastSeen && Number.isSafeInteger(start));
    const until = termEnd(start, job.months);
    if (job.kind === 'publish') {
      const actual = projectTerm(view, state.tracks, items, job.months, start);
      if (start >= job.expires || !fitsReview(job.budget, actual)) return { status: 'review-expired' } as const;
      const { reasons } = allowance(view, config, items, [], actual);
      if (reasons.length) return { status: 'blocked', reasons } as const;
    }
    const record = {
      id: draft.id,
      content: draft.scope.contentHash,
      keyVersion: draft.scope.keyVersion,
      start,
      until,
      months: job.months,
      sources: draft.sources(),
      receipts: job.chain
    };
    if (job.kind === 'publish') state.tracks.push(record);
    else state.tracks = state.tracks.filter(t => t.id !== draft.id);
    recordPoint(state, view);
    state.open = null;
    state.lastSeen = start;
    await persist();
    return {
      status: job.kind === 'publish' ? 'covered' : job.kind === 'stop' ? 'stopped' : 'withdrawn',
      until: job.kind === 'publish' ? until : null,
      actions: job.cursor,
      receipts: job.chain
    } as const;
  }

  function registeredPosition(view: Reading) {
    const item = view.blocks[0];
    assert.ok(active(item) && item.registration?.own === true && item.registration.recurring === true, 'Unconfirmed artist renewal');
    // The pinned conservation reader derives expiry from the actual
    // TransactionByContentHash height and the period at this same hash.
    const height = item.expiresAt! - view.retention;
    assert.ok(Number.isSafeInteger(item.expiresAt) && height > 0 && height <= view.head, 'Invalid renewal position');
    return { height, paid: item.registration.paid };
  }
  async function checkPrepayment(state: State, plan: ConservationPlan, proof: Pick<Inclusion, 'at' | 'height'>, nonce: number, observed: Reading) {
    // The ordinary immediate read can prove both facts at the same block.
    // Once the tip advances, only the inclusion state proves prepayment.
    const { at, height } = proof;
    const same = observed.head === height && observed.blockHash === at;
    const inclusion = same ? observed : await read(signal => port.observeAt(structuredClone(plan), { at, height }, signal));
    if (!same) {
      await checkArtist();
      validateReading(inclusion, state, config, plan);
      assert.ok(
        inclusion.head === height && inclusion.blockHash === at && inclusion.nonce > nonce && inclusion.nonce <= observed.nonce,
        'Wrong inclusion state'
      );
    }
    const initial = registeredPosition(inclusion);
    // A replacement registration by the same payer can have the same
    // cadence and content. Do not assign intervening signed work to us.
    assert.equal(inclusion.nonce, nonce + 1, 'Unexplained artist transaction at inclusion');
    assert.equal(initial.paid, true, 'No artist prepayment');
    if (same) return observed;

    // A slow archive response must not conceal a cancellation or a lost
    // registration. Never advance on a stale or conflicting finalized read.
    const { view } = await inspect(state, plan);
    assert.ok(
      view.head >= observed.head && view.nonce >= observed.nonce && (view.head !== observed.head || view.blockHash === observed.blockHash),
      'Stale renewal readback'
    );
    if (view.head === observed.head)
      assert.deepEqual([view.nonce, view.retention, view.blocks], [observed.nonce, observed.retention, observed.blocks], 'Conflicting renewal readback');
    const latest = registeredPosition(view);
    assert.equal(view.nonce, inclusion.nonce, 'Unexplained artist transaction during recovery');
    if (latest.paid === true) assert.equal(latest.height, initial.height, 'Changed prepaid position');
    else {
      // The pinned runtime renews the obsolete position at period + 1.
      // A newer head, a longer retention period or ownership alone cannot
      // establish that the artist's first prepaid cycle ran.
      const advance = latest.height - initial.height;
      assert.ok(
        latest.paid === false && view.retention === inclusion.retention && advance > 0 && advance % (inclusion.retention + 1) === 0,
        'Unconfirmed prepaid renewal'
      );
    }
    return view;
  }

  function subject(state: State, draft: Prepared, job: Outbox) {
    const items = parts(draft);
    const { shared, plan: all } = membership(state, draft, selection(job), config);
    const { op, index } = job.program[job.cursor];
    const b = items[index];
    assert.ok(b && !shared.has(b.cid) && (op === 'disable') === (job.kind !== 'publish'), 'Invalid action on a shared or unrelated block');
    const step = { op, cid: b.cid };
    const plan = inventory(config, [{ kind: 'diagnostic', id: 'current', blocks: [b], root: b.cid }]);
    const inspectNext = async () => {
      const remaining = job.program.slice(job.cursor);
      const { point, view } = await inspect(state, job.kind === 'publish' ? all : plan);
      if (job.kind !== 'publish') return { point, reasons: accepts(op, view.blocks[0], view, config) ? [] : ['position-changed'] };
      if (job.retention !== view.retention) return { point, reasons: ['retention-changed'] };
      const issue = checkPositions(view, config, items, remaining);
      if (issue) return { point, reasons: [issue] };
      const priceAt = (time: number) => projectTerm(view, state.tracks, items, job.months, time, remaining);
      const fresh = priceAt(state.lastSeen);
      if (!fitsReview(job.budget, fresh)) return { point, reasons: ['term-review-required'] };
      return {
        point,
        reasons: allowance(view, config, items, remaining, fresh).reasons,
        // A slow journal flush or head read can cross a calendar boundary
        // even if the chain didn't advance. Never exceed this last quote.
        stillPriced: (now: number) => fitsReview(fresh, priceAt(now))
      };
    };
    return { op, b, step, plan, inspectNext };
  }

  // A review can report a pending receipt but may never resolve it, ask a
  // wallet, retire the job or advance the cursor. Confirmation reacquires
  // the lock and consumes the one-use review on this session and revision.
  async function reviewNext(draft: Prepared, reference: string) {
    const original = handles.get(draft)?.visible;
    assert.ok(original);
    let observedAt = 0;
    const result = await workOn(draft, async (state, _persist, job, verify) => {
      assert.ok(forReview && job.handoff);
      await checkArtist();
      if (job.pending) return { status: 'reconcile' } as const;
      if (job.cursor === job.program.length) return { status: 'complete' } as const;
      if (clock() >= job.expires) return { status: 'review-expired' } as const;
      const { step, b, inspectNext } = subject(state, draft, job);
      const { details, intent } = describeStep(config.binding, draft, job, reference, step, b.bytes);
      const { point, reasons } = await inspectNext();
      if (reasons.length) return { status: 'blocked', reasons } as const;
      observedAt = state.lastSeen;
      const expiresAt = Math.min(job.expires, observedAt + reviewLifetimeMs);
      const token = await verify(intent, true, point, undefined, expiresAt);
      if (!token || clock() >= expiresAt) return { status: 'review-expired' } as const;
      let used = false;
      return Object.freeze({
        status: 'offered',
        ...details,
        expiresAt,
        approve: () =>
          privateAction(() => {
            if (used) throw unavailable();
            used = true;
            return advance(draft, { reference, token, reviewedHead: point.head, expiresAt });
          })
      } as const);
    });
    // The last directory sync can complete after the artist has left.
    session.throwIfAborted();
    if (result.status === 'offered') {
      const now = integer.parse(clock());
      if (now >= original.expires) {
        // The hold may expire during the final directory sync. Record the
        // time we saw, even if the clock rolls back as we retake the lock.
        // Never modify an intervening replacement, receipt or extension.
        await exclusive(config, clock, async (state, persist) => {
          if (!state.open?.handoff || heldRecording(state.open).visible.revision !== original.revision) return;
          state.lastSeen = Math.max(now, state.lastSeen);
          await persist();
        });
        return { status: 'review-expired' } as const;
      }
      if (now >= result.expiresAt || now < observedAt) return { status: 'review-expired' } as const;
    }
    return result;
  }

  function next(draft: Prepared) {
    return advance(draft);
  }

  async function advance(draft: Prepared, answer?: Answer) {
    return workOn(draft, async (state, persist, job, verify) => {
      await checkArtist();
      if (answer) assert.ok(forReview && !job.pending && job.cursor < job.program.length);
      if (job.cursor === job.program.length) return finish(state, job, draft, persist);
      const { op, b, step, plan, inspectNext } = subject(state, draft, job);
      const block = draft.block(b.cid);
      if (!job.pending) {
        const deadline = answer?.expiresAt ?? job.expires;
        if (clock() >= deadline) return { status: 'review-expired' } as const;
        if (forReview && !answer) return { status: 'review-required' } as const;
        const before = await inspectNext();
        if (before.reasons.length) return { status: 'blocked', reasons: before.reasons } as const;
        if (state.lastSeen >= deadline) return { status: 'review-expired' } as const;
        const point = before.point;
        let wallet = directWallet?.bind(port);
        if (forReview) {
          assert.ok(answer && job.handoff);
          const { intent } = describeStep(config.binding, draft, job, answer.reference, step, b.bytes);
          assert.ok(deadline <= job.expires);
          await verify(intent, true, point, answer.token, deadline);
          const now = integer.min(state.lastSeen).parse(clock());
          if (now >= deadline) return { status: 'review-expired' } as const;
          if (before.stillPriced && !before.stillPriced(now)) return { status: 'review-changed' } as const;
          wallet = forReview.call(
            port,
            Object.freeze({
              account: who.account,
              genesis: who.genesis,
              ...point,
              ...step,
              bytes: b.bytes,
              expiresAt: deadline
            })
          );
        }
        assert.ok(wallet);
        session.throwIfAborted();
        const request = wire.request(who.account, point, step, block);
        // Keep a separate copy for envelope validation even if a Host mutates
        // the display request during approval. A declined prompt cannot send.
        const prompt = structuredClone(request);
        session.throwIfAborted();
        const sentAt = integer.min(state.lastSeen).parse(clock());
        if (sentAt >= deadline) return { status: 'review-expired' } as const;
        if (before.stillPriced && !before.stillPriced(sentAt)) return { status: 'review-changed' } as const;
        const result = await wallet(prompt);
        if (result === 'declined' || result === 'unavailable') return { status: result } as const;
        const signed = Uint8Array.from(result);
        const tx = wire.checkSigned(request, signed);
        const again = await inspectNext();
        if (again.reasons.length) return { status: 'blocked', reasons: again.reasons } as const;
        const head = again.point.head;
        if (
          clock() >= deadline ||
          again.point.nonce !== point.nonce ||
          head < point.head ||
          head - point.head >= eraLength / 2 ||
          (answer && head - answer.reviewedHead >= reviewBlockLimit) ||
          (head === point.head && again.point.blockHash !== point.blockHash)
        )
          return { status: 'review-changed' } as const;
        job.pending = { point, tx };
        recordPoint(state, again.point);
        await persist();
        // A final local refusal is distinguishable from a lost network
        // acknowledgement. Only this pre-broadcast path may clear the marker.
        let refusal: 'review-expired' | 'review-changed' | undefined;
        try {
          const settled = await settledHead();
          session.throwIfAborted();
          const now = clock();
          if (!Number.isSafeInteger(now) || now < state.lastSeen || now >= deadline) refusal = 'review-expired';
          else if (settled !== again.point.blockHash || (again.stillPriced && !again.stillPriced(now))) refusal = 'review-changed';
        } catch (error) {
          job.pending = null;
          await persist();
          throw error;
        }
        if (refusal) {
          job.pending = null;
          await persist();
          return { status: refusal } as const;
        }
        try {
          await port.broadcast(signed);
        } catch {
          return { status: 'reconcile' } as const;
        }
      }
      // Recovery follows only the recorded transaction. A timeout, active
      // CID, wallet success message or newer nonce can never stand in for it.
      const { tx, point } = job.pending;
      const proof = await read(signal => port.finalized(tx, point.head, signal));
      if (!proof) return { status: 'reconcile' } as const;
      const original = wire.request(who.account, point, step, block);
      wire.inclusion(original, tx, proof);
      const { at, height, index: receiptIndex } = proof;
      const { view: observed } = await inspect(state, plan);
      assert.ok(
        observed.head >= height && observed.nonce > point.nonce && (observed.head !== height || observed.blockHash === at),
        'Waiting for canonical readback'
      );
      const view = op === 'enable' ? await checkPrepayment(state, plan, { at, height }, point.nonce, observed) : observed;
      const position = view.blocks[0];
      if (op === 'disable') assert.ok(unregistered(position), 'Unconfirmed retirement');
      if (op === 'store') {
        assert.equal(position.state, 'retained');
        assert.ok(!position.registration, 'Another payer intervened');
        assert.ok(Buffer.from(block.bytes).equals(await read(signal => port.read(b.cid, signal))), 'Stored bytes differ');
      }
      const receipt = { previous: job.chain, action: step, point, tx, at, height, index: receiptIndex };
      await save(directory, tx + '.json', receipt);
      job.chain = fingerprint(receipt);
      job.pending = null;
      job.cursor++;
      recordPoint(state, view);
      state.lastNonce = point.nonce;
      await persist();
      return { status: 'confirmed', completed: job.cursor, total: job.program.length } as const;
    });
  }
  async function resume(draft: Prepared, consent?: string) {
    return workOn(draft, async (state, persist, job, verify) => {
      const scope = membership(state, draft, selection(job), config, job.kind !== 'publish');
      const { view } = await inspect(state, scope.plan);
      // An unknown receipt may already have consumed its allowance.
      // Show progress only until we can price the exact remaining work.
      if (job.pending) {
        assert.ok(!consent, 'Reconcile the remaining plan');
        return { reconciling: true, kind: job.kind, completed: job.cursor, expires: job.expires } as const;
      }
      const positions = new Map(view.blocks.map(b => [b.cid, b]));
      const items = parts(draft);
      // Re-review a partly cancelled track if the chain dropped another
      // registration in the meantime. Never remove an unresolved send.
      const remaining = job.program.slice(job.cursor).filter(({ op, index }) => op !== 'disable' || !unregistered(positions.get(items[index].cid)!));
      const budget = job.kind === 'publish' ? projectTerm(view, state.tracks, items, job.months, state.lastSeen, remaining) : undefined;
      const cost = allowance(view, config, items, remaining, budget);
      if (budget) {
        const issue = checkPositions(view, config, items, remaining);
        if (issue) cost.reasons.push(issue);
      }
      const approval = [
        'dotify.recording-resume.v4',
        config.binding,
        draft.id,
        job.chain,
        remaining,
        job.expires,
        view.retention,
        reviewedBudget(budget, state.tracks, job.months, state.lastSeen, remaining.length)
      ];
      const intent = fingerprint(approval);
      const offered = await verify(intent, !cost.reasons.length, view, consent);
      if (consent) {
        job.expires = state.lastSeen + day;
        job.retention = view.retention;
        job.budget = budget;
        job.program = [...job.program.slice(0, job.cursor), ...remaining];
        await save(directory, intent + '.json', approval);
        if (job.handoff) await verify(intent, true, view, consent);
        job.chain = intent;
        recordPoint(state, view);
        await persist();
      }
      return { ...cost, kind: job.kind, consent: offered, completed: job.cursor, expires: job.expires, retention: view.retention, reconciling: false as const };
    });
  }
  // Partial publication may already own prepaid registrations. Withdraw
  // only registrations confirmed in this draft. Keep every other obligation.
  async function withdraw(draft: Prepared, consent?: string) {
    return workOn(draft, async (state, persist, job, verify) => {
      assert.ok(!job.pending && job.kind === 'publish' && job.cursor > 0, 'Reconcile before withdrawal');
      const { plan, shared } = membership(state, draft, selection(job), config, true);
      const { view } = await inspect(state, plan);
      const items = parts(draft),
        byId = new Map(view.blocks.map(b => [b.cid, b]));
      const retiring = job.program
        .slice(0, job.cursor)
        .filter(p => p.op === 'enable')
        .map(({ index }) => index);
      const program: Outbox['program'] = [];
      let waiting = 0;
      for (const index of retiring) {
        const cid = items[index].cid,
          entry = byId.get(cid)!;
        if (!shared.has(cid) && unregistered(entry)) continue;
        assert.ok(!shared.has(cid) && active(entry), 'Check ownership before withdrawal');
        if (entry.registration!.paid) waiting++;
        program.push({ op: 'disable', index });
      }
      const intent = fingerprint(['dotify.recording-withdraw.v1', config.binding, draft.id, job.chain, program]);
      if (!job.handoff && consent) assert.ok(!waiting && intent === consent, 'Wait for prepaid renewals and review again');
      const offered = await verify(intent, !waiting, view, consent);
      if (consent) {
        state.open = { ...job, kind: 'withdraw', expires: state.lastSeen + day, cursor: 0, program, retiring, chain: intent };
        recordPoint(state, view);
        await persist();
      }
      return { stops: program.length, waiting, consent: offered };
    });
  }
  async function release(draft: Prepared) {
    return workOn(draft, async (state, persist, job) => {
      await checkArtist();
      assert.ok(!job.pending && !job.cursor && job.kind !== 'withdraw', reconcileFirst);
      state.open = null;
      await persist();
    });
  }
  // Change only the planning date of a healthy retained recording. There
  // is no need to reopen a master or authorize a new wallet operation.
  async function extend(content: string, months: Term, decision?: ExtensionDecision) {
    const accepted = decision && structuredClone(decision);
    return exclusive(config, clock, async (state, persist) => {
      assert.ok(!state.open, 'Finish or withdraw the held recording before extending');
      const track = state.tracks.find(t => t.content === content);
      assert.ok(track, 'Track is not enrolled');
      const plan = inventory(
        config,
        state.tracks.flatMap(t => t.sources)
      );
      const { view } = await inspect(state, plan);
      const observedAt = accepted?.observedAt ?? state.lastSeen;
      const { summary, record } = extensionQuote(config, state, view, track, months, observedAt);
      if (!accepted || summary.reasons.length) return { ...summary, updated: false };
      assert.equal(accepted.consent, summary.consent, 'Recording or extension changed');
      await save(directory, summary.consent + '.json', record);
      assert.equal(await settledHead(), view.blockHash, 'Recheck the latest quota');
      session.throwIfAborted();
      const now = clock();
      checkDecisionTime(observedAt, track.until, now);
      assert.ok(now >= state.lastSeen, 'Invalid observation time');
      track.months = months;
      track.until = summary.until;
      track.lastReview = summary.consent;
      recordPoint(state, view);
      state.lastSeen = now;
      await persist();
      return { ...summary, updated: true };
    });
  }
  async function portfolio() {
    return exclusive(config, clock, async state => {
      await checkArtist();
      assert.ok(!state.open, 'Finish or withdraw the held recording before exporting coverage');
      if (!state.tracks.length) return null;
      const plan = inventory(
        config,
        state.tracks.flatMap(t => t.sources)
      );
      const { view } = await inspect(state, plan);
      const tracks = state.tracks.map(({ content, start, until, receipts }) => ({ content, start, until, receipts, reviewDue: until <= state.lastSeen }));
      return {
        plan,
        tracks,
        head: view.head,
        uncovered: view.blocks.filter(b => !active(b)).length,
        prepaid: view.blocks.filter(b => active(b) && b.registration?.paid).length
      };
    });
  }
  // Reopen one exact local hold with the original session's artist.
  // Never hand the caller a raw recording, key, ticket or sendable bytes.
  // Each operation reacquires the lock and verifies the same reservation.
  async function reopenPreparation(custody: Recovery) {
    try {
      session.throwIfAborted();
      await canonicalCheckpointDirectory(root);
      await canonicalCheckpointDirectory(directory);
      const held = await exclusive(config, clock, async (state, persist) => {
        await checkArtist();
        const job = state.open;
        if (!job) return null;
        assert.ok(job.handoff);
        const { draft } = await restoreDraft(config, state, job.handoff.ticket, custody, session);
        assert.ok(job.id === draft.id && job.content === draft.scope.contentHash, mismatch);
        await checkArtist();
        state.lastSeen = integer.min(state.lastSeen).parse(clock());
        if (state.lastSeen >= job.expires) await persist();
        const active = heldRecording(job);
        handles.set(draft, active);
        return Object.freeze({
          get kind() {
            return active.visible.kind;
          },
          get months() {
            return active.visible.months;
          },
          get completed() {
            return active.visible.completed;
          },
          get total() {
            return active.visible.total;
          },
          get pending() {
            return active.visible.pending;
          },
          get expires() {
            return active.visible.expires;
          },
          ...(forReview ? { reviewNext: (reference: string) => privateAction(() => reviewNext(draft, reference)) } : {}),
          next: () => privateAction(() => next(draft)),
          resume: (consent?: string) => privateAction(() => resume(draft, consent)),
          withdraw: (consent?: string) => privateAction(() => withdraw(draft, consent)),
          release: () => privateAction(() => release(draft))
        });
      });
      session.throwIfAborted();
      return held;
    } catch {
      throw unavailable();
    }
  }
  return { review, next, resume, withdraw, release, portfolio, extend, reopenPreparation };
}
