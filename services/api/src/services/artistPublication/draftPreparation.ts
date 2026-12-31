// Custody-side rehearsal before the first store. Never reserve allowance,
// sign or publish. A draft can survive an unavailable grant or a lost reply.
import assert from 'node:assert/strict';
import { canonicalCheckpointDirectory } from '../bulletinCheckpointFiles.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { integer } from '../bulletinMediaState.js';
import { interruptible } from './interruptible.js';
import { compareTerms } from './compareTerms.js';
import type { StreamingScope } from '../streamingFormat.js';
import { membership } from './admission.js';
import { authenticate, snapshot, type Custody, type DraftInput } from './draftEncoding.js';
import { discardDraft, hasDraft, locateDraft, readDraft, saveDraft } from './draftFiles.js';
import { configuration, exclusive, identity, type Identity, type Limits, type State } from './ledger.js';
import { observeRecordingPlan, type Reader } from './observation.js';
import type { Port } from './writer.js';

const lifetime = 7 * 86400000;
const initial = { kind: 'publish', months: 6 } as const;
const unavailable = () => new Error('Recording preparation unavailable');
type Dependencies = Custody & Reader & Pick<Port, 'session' | 'registered'>;
type Operation<T> = (state: State, persist: () => Promise<void>) => Promise<T>;

export function artistPreparation(root: string, artist: Identity, bounds: Limits, deps: Dependencies, clock = Date.now) {
  const config = configuration(root, artist, bounds);
  const { directory, who, binding } = config;
  const { session } = deps;

  async function registered() {
    const current = await interruptible(session, BULLETIN_RPC_READ_MS, signal => deps.registered(signal));
    session.throwIfAborted();
    assert.deepEqual(identity.parse(current), who);
  }

  async function locked<T>(operation: Operation<T>) {
    try {
      session.throwIfAborted();
      await canonicalCheckpointDirectory(root);
      await canonicalCheckpointDirectory(directory);
      const result = await exclusive(config, clock, async (state, persist) => {
        assert.ok(!state.open);
        await registered();
        return operation(state, persist);
      });
      session.throwIfAborted();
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

  const resume = async (state: State, ticket: string) => {
    assert.ok(state.preparation && state.preparation.ticket === ticket);
    const { header, files } = await readDraft(directory, ticket, session);
    assert.equal(header.binding, binding);
    assert.equal(header.layout, 'unixfs-files-v1');
    assert.ok(header.startedAt <= state.lastSeen && header.expiresAt === header.startedAt + lifetime);
    checkScope(header.scope);
    const { draft } = await authenticate(deps, header.scope, files, session);
    assert.equal(draft.id, header.recording);
    await registered();
    return { draft, expiresAt: header.expiresAt };
  };
  return {
    async stage(source: DraftInput) {
      let input: DraftInput;
      try {
        session.throwIfAborted();
        input = snapshot(source);
      } catch {
        throw unavailable();
      }
      try {
        return await locked(async (state, persist) => {
          checkScope(input.scope);
          assert.ok(!state.preparation && !(await hasDraft(directory)));
          assert.ok(state.tracks.length < config.cap.maxTracks && !state.tracks.some(t => t.content === input.scope.contentHash));
          const startedAt = state.lastSeen;
          const expiresAt = integer.parse(startedAt + lifetime);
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
              state.preparation = { ticket: seal, head: 0 };
              await persist();
            }
          );
          await registered();
          assert.ok((await tick(state, persist)) < expiresAt);
          return { ticket, expiresAt, expired: false };
        });
      } finally {
        input.master.fill(0);
      }
    },
    pending: () =>
      locked(async (state, persist) => {
        const ticket = await locateDraft(directory, session);
        assert.equal(ticket, state.preparation?.ticket ?? null);
        if (ticket === null) return null;
        const { expiresAt } = await resume(state, ticket);
        return { ticket, expiresAt, expired: (await tick(state, persist)) >= expiresAt };
      }),
    review: (ticket: string) =>
      locked(async (state, persist) => {
        const { draft, expiresAt } = await resume(state, ticket);
        const scope = membership(state, draft, initial, config);
        assert.ok(!scope.existing && state.preparation);
        const requested = await tick(state, persist);
        assert.ok(requested < expiresAt);
        const reading = await observeRecordingPlan(deps, config, state, scope.plan, session, signal => deps.registered(signal));
        assert.ok(reading.head >= state.preparation.head);
        const checkedAt = await tick(state, persist);
        assert.ok(checkedAt < expiresAt && checkedAt - requested < BULLETIN_RPC_READ_MS);
        const { six, year } = compareTerms(reading, config, scope, draft, state);
        // A refused estimate cannot advance the writer's view of finality.
        // Remember progress separately, only after both projections validate.
        state.preparation.head = reading.head;
        await persist();
        const offer = ({ months, reasons, opening, forecast, shortfall }: typeof six) => ({ months, reasons, ...opening, term: forecast, shortfall });
        return { head: reading.head, checkedAt, expiresAt, six: offer(six), year: offer(year) };
      }),
    discard: (ticket: string) =>
      locked(async (state, persist) => {
        await resume(state, ticket);
        await tick(state, persist);
        // An unsubmitted local draft never serves as a durable backup.
        // Publication capacity is not needed to retire it. An open writer
        // still blocks all changes, including deletion.
        await discardDraft(directory, ticket, session, async () => {
          await registered();
          await tick(state, persist);
        });
        delete state.preparation;
        await persist();
      })
  };
}
