// A caller explicitly requests ONE step. There is deliberately no automatic
// wallet loop, payer fallback, recovery submission or token transaction.
import assert from 'node:assert/strict';
import { termEnd } from '../artistConservation.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { save } from '../bulletinMediaState.js';
import type { ConservationPlan } from '../bulletinConservation.js';
import { withDeadline } from '../deadline.js';
import { accepts, active, allowance, membership, parts, quote, unregistered, validateReading, type Choice } from './admission.js';
import { configuration, exclusive, identity, inventory, type Identity, type Limits, type Outbox, type State } from './ledger.js';
import { eraLength, type Inclusion, type Protocol, type WalletRequest } from './protocol.js';
import { fingerprint, type Prepared } from './recording.js';
import type { Reading } from './read.js';

export type Port = {
  // Bound to this session. Abort on disconnect or an account change, even
  // when the user switches back before a pending archive read completes.
  readonly session: AbortSignal;
  // Resolve from the current wallet session AND a finalized registered
  // artist read. The account is never chosen from the draft itself.
  registered(signal: AbortSignal): Promise<Identity>;
  observe(plan: ConservationPlan): Promise<Reading>;
  finalizedHead(signal: AbortSignal): Promise<string>;
  wallet(request: WalletRequest): Promise<Uint8Array | 'declined' | 'unavailable'>;
  broadcast(signed: Uint8Array): Promise<void>;
  finalized(tx: string, after: number): Promise<Inclusion | null>;
  read(cid: string): Promise<Uint8Array>;
};
const day = 24 * 60 * 60 * 1000;
const selection = (open: Outbox): Choice => (open.kind === 'stop' ? { kind: 'stop' } : { kind: 'publish', months: open.months });
const sameDraft = (state: State, draft: Prepared) => {
  assert.ok(state.open && state.open.id === draft.id && state.open.content === draft.scope.contentHash, 'Resume the exact held recording');
  return state.open;
};
export function artistWriter(root: string, artist: Identity, bounds: Limits, wire: Protocol, port: Port, clock = Date.now) {
  const config = configuration(root, artist, bounds);
  const { who, directory } = config;
  const { session } = port;
  async function current(signal = session) {
    signal.throwIfAborted();
    const registered = await port.registered(signal);
    signal.throwIfAborted();
    assert.deepEqual(identity.parse(registered), who, 'Artist account or runtime changed');
  }
  // A renewal can spend quota without changing the nonce while the journal
  // or directory is slow. Reuse the pinned reading only at the same tip.
  function settledHead() {
    return withDeadline(session, BULLETIN_RPC_READ_MS, async signal => {
      let abort!: () => void;
      const interrupted = new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
      });
      try {
        // Even an adapter ignoring cancellation must release the account lock.
        await Promise.race([current(signal), interrupted]);
        signal.throwIfAborted();
        const head = await Promise.race([port.finalizedHead(signal), interrupted]);
        signal.throwIfAborted();
        return head;
      } finally {
        signal.removeEventListener('abort', abort);
      }
    });
  }
  async function inspect(state: State, plan: ConservationPlan) {
    await current();
    const view = await port.observe(structuredClone(plan));
    const point = validateReading(view, state, config, plan);
    await current();
    return { view, point };
  }
  function review(draft: Prepared, choice: Choice, consent?: string) {
    const selected = structuredClone(choice);
    return exclusive(config, clock, async (state, persist) => {
      assert.ok(!state.open, 'A recording is waiting for this account');
      const scope = membership(state, draft, selected, config);
      const { view } = await inspect(state, scope.plan);
      const { program, summary } = quote(view, config, scope, selected, draft);
      if (!consent || summary.alreadyEnrolled || summary.reasons.length) return { ...summary, held: false };
      assert.equal(consent, summary.consent, 'Recording or required signatures changed');
      state.lastHead = view.head;
      state.open = {
        kind: selected.kind,
        id: draft.id,
        content: draft.scope.contentHash,
        months: summary.months,
        retention: summary.retention,
        expires: state.lastSeen + day,
        program,
        cursor: 0,
        chain: summary.consent,
        pending: null
      };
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
        assert.ok(Buffer.from(expected).equals(await port.read(cid)), 'Cold storage read differs');
      }
    const { view } = await inspect(state, plan);
    const items = parts(draft);
    const retiring = new Set((job.retiring ?? job.program.filter(p => p.op === 'disable').map(p => p.index)).map(i => items[i].cid));
    if (job.kind === 'publish' && job.retention !== view.retention) return { status: 'blocked', reasons: ['retention-changed'] } as const;
    for (const entry of view.blocks) {
      if (job.kind === 'publish') assert.ok(active(entry), 'Incomplete recurring coverage');
      else if (!shared.has(entry.cid) && (job.kind === 'stop' || retiring.has(entry.cid))) assert.ok(unregistered(entry), 'Unconfirmed retirement');
    }
    const start = clock();
    assert.ok(start >= state.lastSeen && Number.isSafeInteger(start));
    const until = termEnd(start, job.months);
    const record = { id: draft.id, content: draft.scope.contentHash, start, until, months: job.months, sources: draft.sources(), receipts: job.chain };
    if (job.kind === 'publish') state.tracks.push(record);
    else state.tracks = state.tracks.filter(t => t.id !== draft.id);
    state.open = null;
    state.lastHead = view.head;
    state.lastSeen = start;
    await persist();
    return {
      status: job.kind === 'publish' ? 'covered' : job.kind === 'stop' ? 'stopped' : 'withdrawn',
      until: job.kind === 'publish' ? until : null,
      actions: job.cursor,
      receipts: job.chain
    } as const;
  }

  async function next(draft: Prepared) {
    return exclusive(config, clock, async (state, persist) => {
      const job = sameDraft(state, draft);
      await current();
      const items = parts(draft);
      const { shared } = membership(state, draft, selection(job), config);
      if (job.cursor === job.program.length) return finish(state, job, draft, persist);
      const { op, index } = job.program[job.cursor];
      const b = items[index];
      assert.ok(b && !shared.has(b.cid) && (op === 'disable') === (job.kind !== 'publish'), 'Invalid action on a shared or unrelated block');
      const block = draft.block(b.cid);
      const step = { op, cid: b.cid };
      const plan = inventory(config, [{ kind: 'diagnostic', id: 'current', blocks: [b], root: b.cid }]);
      const inspectNext = async () => {
        const { point, view } = await inspect(state, plan);
        if (job.kind === 'publish' && job.retention !== view.retention) return { point, reasons: ['retention-changed'] };
        const cost = allowance(view, config, items, job.program.slice(job.cursor));
        const reasons = cost.reasons.length ? cost.reasons : accepts(op, view.blocks[0], view, config) ? [] : ['position-changed'];
        return { point, reasons };
      };
      if (!job.pending) {
        if (clock() >= job.expires) return { status: 'review-expired' } as const;
        const before = await inspectNext();
        if (before.reasons.length) return { status: 'blocked', reasons: before.reasons } as const;
        const point = before.point;
        const request = wire.request(who.account, point, step, block);
        // Keep a separate copy for envelope validation even if a Host mutates
        // the display request during approval. A declined prompt cannot send.
        const result = await port.wallet(structuredClone(request));
        if (result === 'declined' || result === 'unavailable') return { status: result } as const;
        const signed = Uint8Array.from(result);
        const tx = wire.checkSigned(request, signed);
        const again = await inspectNext();
        if (again.reasons.length) return { status: 'blocked', reasons: again.reasons } as const;
        const head = again.point.head;
        if (
          clock() >= job.expires ||
          again.point.nonce !== point.nonce ||
          head < point.head ||
          head - point.head >= eraLength / 2 ||
          (head === point.head && again.point.blockHash !== point.blockHash)
        )
          return { status: 'review-changed' } as const;
        job.pending = { point, tx };
        state.lastHead = head;
        await persist();
        // A final local refusal is distinguishable from a lost network
        // acknowledgement. Only this pre-broadcast path may clear the marker.
        let refusal: 'review-expired' | 'review-changed' | undefined;
        try {
          const settled = await settledHead();
          session.throwIfAborted();
          const now = clock();
          if (!Number.isSafeInteger(now) || now < state.lastSeen || now >= job.expires) refusal = 'review-expired';
          else if (settled !== again.point.blockHash) refusal = 'review-changed';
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
      const proof = await port.finalized(tx, point.head);
      if (!proof) return { status: 'reconcile' } as const;
      const original = wire.request(who.account, point, step, block);
      wire.inclusion(original, tx, proof);
      const { view } = await inspect(state, plan);
      assert.ok(
        view.head >= proof.height && view.nonce > point.nonce && (view.head !== proof.height || view.blockHash === proof.at),
        'Waiting for canonical readback'
      );
      const position = view.blocks[0];
      if (op === 'disable') assert.ok(unregistered(position), 'Unconfirmed retirement');
      else {
        assert.equal(position.state, 'retained');
        if (op === 'store') {
          assert.ok(!position.registration, 'Another payer intervened');
          assert.ok(Buffer.from(block.bytes).equals(await port.read(b.cid)), 'Stored bytes differ');
        } else assert.ok(active(position) && position.registration?.paid, 'No artist prepayment');
      }
      const receipt = { previous: job.chain, action: step, point, tx, at: proof.at, height: proof.height, index: proof.index };
      await save(directory, tx + '.json', receipt);
      job.chain = fingerprint(receipt);
      job.pending = null;
      job.cursor++;
      state.lastHead = view.head;
      state.lastNonce = point.nonce;
      await persist();
      return { status: 'confirmed', completed: job.cursor, total: job.program.length } as const;
    });
  }
  async function resume(draft: Prepared, consent?: string) {
    return exclusive(config, clock, async (state, persist) => {
      const job = sameDraft(state, draft);
      const scope = membership(state, draft, selection(job), config, job.kind !== 'publish');
      const { view } = await inspect(state, scope.plan);
      const positions = new Map(view.blocks.map(b => [b.cid, b]));
      const items = parts(draft);
      // Re-review a partly cancelled track if the chain dropped another
      // registration in the meantime. Never remove an unresolved send.
      const remaining = job.program
        .slice(job.cursor)
        .filter(({ op, index }) => op !== 'disable' || job.pending || !unregistered(positions.get(items[index].cid)!));
      const cost = allowance(view, config, items, remaining);
      const approval = ['dotify.recording-resume.v2', config.binding, draft.id, job.chain, remaining, job.expires, view.retention];
      const intent = fingerprint(approval);
      if (consent) {
        assert.ok(!job.pending && consent === intent && !cost.reasons.length, 'Reconcile or review the remaining plan');
        job.expires = state.lastSeen + day;
        job.retention = view.retention;
        job.program = [...job.program.slice(0, job.cursor), ...remaining];
        await save(directory, intent + '.json', approval);
        job.chain = intent;
        state.lastHead = view.head;
        await persist();
      }
      return { ...cost, kind: job.kind, consent: intent, completed: job.cursor, expires: job.expires, retention: view.retention, reconciling: !!job.pending };
    });
  }
  // Partial publication may already own prepaid registrations. Withdraw
  // only registrations confirmed in this draft. Keep every other obligation.
  async function withdraw(draft: Prepared, consent?: string) {
    return exclusive(config, clock, async (state, persist) => {
      const job = sameDraft(state, draft);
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
      if (consent) {
        assert.ok(!waiting && intent === consent, 'Wait for prepaid renewals and review again');
        state.open = { ...job, kind: 'withdraw', expires: state.lastSeen + day, cursor: 0, program, retiring, chain: intent };
        state.lastHead = view.head;
        await persist();
      }
      return { stops: program.length, waiting, consent: intent };
    });
  }
  async function release(draft: Prepared) {
    return exclusive(config, clock, async (state, persist) => {
      const job = sameDraft(state, draft);
      await current();
      assert.ok(!job.pending && !job.cursor && job.kind !== 'withdraw', 'Reconcile incomplete publication first');
      state.open = null;
      await persist();
    });
  }
  async function portfolio() {
    return exclusive(config, clock, async state => {
      await current();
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
  return { review, next, resume, withdraw, release, portfolio };
}
