// Custody-side rehearsal before the first store. Only an explicit second
// decision can reserve a local writer. No signing or publication here.
import assert from 'node:assert/strict';
import { canonicalCheckpointDirectory } from '../bulletinCheckpointFiles.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { integer } from '../bulletinMediaState.js';
import { interruptible } from './interruptible.js';
import { compareTerms } from './compareTerms.js';
import type { StreamingScope } from '../streamingFormat.js';
import type { Term } from '../artistConservation.js';
import { membership, quote } from './admission.js';
import { checkOffer, draftLifetime, offerFor, reserve, restoreDraft, type Offer } from './draftHandoff.js';
import { authenticate, snapshot, type Custody, type DraftInput } from './draftEncoding.js';
import { discardDraft, hasDraft, locateDraft, saveDraft } from './draftFiles.js';
import { configuration, exclusive, identity, type Identity, type Limits, type State } from './ledger.js';
import { observeRecordingPlan, type Reader } from './observation.js';
import type { Prepared } from './recording.js';
import { confirmIndependentCopy } from './recordingArchive.js';
import type { Port } from './writer.js';

// Bound allocation even before the cross-process journal lock can be
// acquired. Calls for other artists are independent.
const staging = new Set<string>();
const initial = { kind: 'publish', months: 6 } as const;
const unavailable = () => new Error('Recording preparation unavailable');
type Dependencies = Custody & Reader & Pick<Port, 'session' | 'registered'>;
type Operation<T> = (state: State, persist: () => Promise<void>) => Promise<T>;

export function artistPreparation(root: string, artist: Identity, bounds: Limits, deps: Dependencies, clock = Date.now) {
  const config = configuration(root, artist, bounds);
  const { directory, who, binding } = config;
  const { session } = deps;
  const account = who.genesis + ':' + who.account;

  async function registered() {
    const current = await interruptible(session, BULLETIN_RPC_READ_MS, signal => deps.registered(signal));
    session.throwIfAborted();
    assert.deepEqual(identity.parse(current), who);
  }

  async function locked<T>(operation: Operation<T>, beforeReturn?: (result: T) => void) {
    try {
      session.throwIfAborted();
      await canonicalCheckpointDirectory(root);
      await canonicalCheckpointDirectory(directory);
      const result = await exclusive(config, clock, async (state, persist) => {
        assert.ok(!state.open, 'A recording writer is still open');
        await registered();
        return operation(state, persist);
      });
      session.throwIfAborted();
      beforeReturn?.(result);
      return result;
    } catch {
      throw unavailable();
    }
  }

  const checkScope = (scope: StreamingScope) => {
    assert.equal(scope.runtimeAddress, who.runtime);
    assert.equal(scope.chainId, who.chainId);
  };
  // Persist the high-water mark, including an observed expiry. It cannot
  // be undone by restarting the worker with an older wall clock.
  const tick = async (state: State, persist: () => Promise<void>) => {
    session.throwIfAborted();
    state.lastSeen = integer.min(state.lastSeen).parse(clock());
    await persist();
    session.throwIfAborted();
    return state.lastSeen;
  };

  // A slow sync can outlive a session or the remaining draft lifetime.
  // Check again before reporting a usable draft. Persist any expiry that
  // crossed the boundary during I/O before letting go of the ledger.
  const confirmedTime = async (state: State, persist: () => Promise<void>, expiresAt: number) => {
    await registered();
    const now = integer.min(state.lastSeen).parse(clock());
    if (state.lastSeen < expiresAt && now >= expiresAt) {
      state.lastSeen = now;
      await persist();
    }
    return now;
  };

  const resume = async (state: State, ticket: string) => {
    const restored = await restoreDraft(config, state, ticket, deps, session);
    await registered();
    return restored;
  };

  async function measure(state: State, persist: () => Promise<void>, ticket: string) {
    const { draft, expiresAt } = await resume(state, ticket);
    const scope = membership(state, draft, initial, config);
    assert.ok(!scope.existing && state.preparation);
    const requested = await tick(state, persist);
    assert.ok(requested < expiresAt);
    const reading = await observeRecordingPlan(deps, config, state, scope.plan, session, signal => deps.registered(signal));
    const { head, blockHash, nonce } = reading;
    const checkedAt = await tick(state, persist);
    assert.ok(checkedAt < expiresAt && checkedAt - requested < BULLETIN_RPC_READ_MS);
    const { six, year } = compareTerms(reading, config, scope, draft, state);
    // A refused estimate cannot advance the writer's view of finality.
    state.preparation.point = { head, blockHash, nonce };
    const show = ({ months, reasons, opening, forecast, shortfall }: typeof six) => ({ months, reasons, ...opening, term: forecast, shortfall });
    const review = { head, checkedAt, expiresAt, six: show(six), year: show(year) };
    return { requested, review, draft, scope, reading, shared: six.shared };
  }

  function returnInTime(checkedAt: number, requested: number, expiresAt: number) {
    // Unlocking also syncs the directory. A receipt can get lost here.
    const returnedAt = integer.min(checkedAt).parse(clock());
    assert.ok(returnedAt < expiresAt && returnedAt - requested < BULLETIN_RPC_READ_MS);
  }

  async function confirm(offer: Offer) {
    let checkedAt = 0;
    let requested = 0;
    return locked(
      async (state, persist) => {
        checkOffer(state, offer, state.lastSeen);
        const measured = await measure(state, persist, offer.ticket);
        const { review, draft, scope, reading } = measured;
        checkedAt = review.checkedAt;
        requested = measured.requested;
        const selection = { kind: 'publish', months: offer.months } as const;
        const confirmed = await confirmedTime(state, persist, review.expiresAt);
        // Durable reads and the account check can outlive the tip used for
        // pricing. Only commit if the entire inventory is still current.
        const tip = await interruptible(session, BULLETIN_RPC_READ_MS, signal => deps.finalizedHead(signal));
        assert.equal(tip, reading.blockHash);
        const now = integer.min(confirmed).parse(clock());
        assert.ok(now - requested < BULLETIN_RPC_READ_MS);
        checkOffer(state, offer, now);
        state.lastSeen = now;
        const reviewed = quote(reading, config, scope, selection, draft, state);
        assert.equal(reviewed.summary.consent, offer.consent);
        reserve(state, draft, selection, reading, reviewed, { ticket: offer.ticket, decision: offer.decision });
        // One local commit, no wallet prompt. After an uncertain sync, inspect
        // the held job instead of reserving or submitting a second time.
        session.throwIfAborted();
        await persist();
        return { status: 'held' } as const;
      },
      () => returnInTime(checkedAt, requested, offer.deadline)
    );
  }

  // Never capture the recording, key or reader response in an offer.
  // Choosing and accepting are two distinct artist actions. A refusal is
  // always possible and needs neither a network read nor a ledger write.
  function decision(offer: Offer) {
    let used = false;
    return async (action: 'hold' | 'decline') => {
      if (used) throw unavailable();
      used = true;
      if (action === 'decline') return { status: 'declined' } as const;
      if (action !== 'hold') throw unavailable();
      return confirm(offer);
    };
  }

  function compare(ticket: string, months?: Term) {
    let requested = 0;
    return locked(
      async (state, persist) => {
        const measured = await measure(state, persist, ticket);
        const { review, draft, scope, reading } = measured;
        requested = measured.requested;
        assert.ok(state.preparation);
        delete state.preparation.offer;
        let offer: Offer | undefined;
        if (months !== undefined) {
          const reviewed = quote(reading, config, scope, { kind: 'publish', months }, draft, state);
          if (!reviewed.summary.reasons.length) offer = offerFor(state, months, review.expiresAt, reviewed, draft.id);
        }
        await persist();
        const readyAt = await confirmedTime(state, persist, review.expiresAt);
        assert.ok(readyAt < review.expiresAt && readyAt - requested < BULLETIN_RPC_READ_MS);
        // The term decision includes the period behind the forecast and
        // the number of blocks already covered by this artist's other work.
        return { review, offer, retention: reading.retention, shared: measured.shared };
      },
      ({ review }) => returnInTime(review.checkedAt, requested, review.expiresAt)
    );
  }

  return {
    async stage(source: DraftInput) {
      if (staging.has(account)) throw unavailable();
      staging.add(account);
      let master: Buffer | undefined;
      try {
        session.throwIfAborted();
        const input = snapshot(source);
        master = input.master;
        return await locked(async (state, persist) => {
          checkScope(input.scope);
          assert.ok(!state.preparation && !(await hasDraft(directory)));
          assert.ok(state.tracks.length < config.cap.maxTracks && !state.tracks.some(t => t.content === input.scope.contentHash));
          const startedAt = state.lastSeen;
          const expiresAt = integer.parse(startedAt + draftLifetime);
          const { files, draft } = await authenticate(deps, input.scope, input, session);
          membership(state, draft, initial, config);
          await registered();
          assert.ok((await tick(state, persist)) < expiresAt);
          const ticket = await saveDraft(
            directory,
            { binding, recording: draft.id, scope: input.scope, layout: 'unixfs-files-v1', startedAt, expiresAt },
            files,
            session,
            async seal => {
              // Anchor the exact index separately at commit, after potentially
              // long file writes. After persistence, finish the rename even on
              // disconnect. A lost reply can only recover this original ticket.
              await registered();
              state.lastSeen = integer.min(state.lastSeen).parse(clock());
              assert.ok(state.lastSeen < expiresAt);
              state.preparation = { ticket: seal, point: null };
            },
            persist
          );
          await tick(state, persist);
          assert.ok((await confirmedTime(state, persist, expiresAt)) < expiresAt);
          return { ticket, expiresAt, expired: false };
        });
      } catch {
        throw unavailable();
      } finally {
        staging.delete(account);
        master?.fill(0);
      }
    },
    pending: () =>
      locked(async (state, persist) => {
        const ticket = await locateDraft(directory, session);
        assert.equal(ticket, state.preparation?.ticket ?? null);
        if (ticket === null) return null;
        const { expiresAt } = await resume(state, ticket);
        await tick(state, persist);
        return { ticket, expiresAt, expired: (await confirmedTime(state, persist, expiresAt)) >= expiresAt };
      }),
    review: async (ticket: string) => (await compare(ticket)).review,
    select: async (ticket: string, months: Term) => {
      if (months !== 6 && months !== 12) throw unavailable();
      const { offer, ...details } = await compare(ticket, months);
      if (!offer) return { status: 'blocked', months, ...details } as const;
      return { status: 'offered', months, ...details, deadline: offer.deadline, reference: () => offer.reference, decide: decision(offer) } as const;
    },
    discard: (ticket: string, recovered?: Prepared) =>
      locked(async (state, persist) => {
        const { draft } = await resume(state, ticket);
        // A separate writer can enroll the same master under revised
        // details. Match membership by content, then require restoration
        // of the exact edition that was actually enrolled.
        const enrolled = state.tracks.find(track => track.content === draft.scope.contentHash);
        await tick(state, persist);
        // A completed title may have this one remaining copy, even while
        // listed. A never-published or withdrawn draft still belongs to
        // the artist and can be dropped without creating a backup.
        assert.ok(enrolled || recovered === undefined, 'No matching recording for this recovery');
        const confirm = async () => {
          await tick(state, persist);
          await registered();
        };
        await discardDraft(
          directory,
          ticket,
          session,
          enrolled ? () => confirmIndependentCopy(config, enrolled, recovered, deps.nonceDirectory, session, confirm) : confirm
        );
        delete state.preparation;
        await persist();
      })
  };
}
