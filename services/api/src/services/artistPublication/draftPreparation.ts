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
        assert.ok(!state.open);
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
    review: (ticket: string) => {
      let requested = 0;
      return locked(
        async (state, persist) => {
          const { draft, expiresAt } = await resume(state, ticket);
          const scope = membership(state, draft, initial, config);
          assert.ok(!scope.existing && state.preparation);
          requested = await tick(state, persist);
          assert.ok(requested < expiresAt);
          const reading = await observeRecordingPlan(deps, config, state, scope.plan, session, signal => deps.registered(signal));
          const prior = state.preparation.point;
          const { head, blockHash, nonce } = reading;
          if (prior) {
            assert.ok(head >= prior.head && nonce >= prior.nonce);
            if (head === prior.head) assert.ok(blockHash === prior.blockHash && nonce === prior.nonce);
          }
          const checkedAt = await tick(state, persist);
          assert.ok(checkedAt < expiresAt && checkedAt - requested < BULLETIN_RPC_READ_MS);
          const { six, year } = compareTerms(reading, config, scope, draft, state);
          // A refused estimate cannot advance the writer's view of finality.
          // Remember progress separately, only after both projections validate.
          state.preparation.point = { head, blockHash, nonce };
          await persist();
          const readyAt = await confirmedTime(state, persist, expiresAt);
          assert.ok(readyAt < expiresAt && readyAt - requested < BULLETIN_RPC_READ_MS);
          const offer = ({ months, reasons, opening, forecast, shortfall }: typeof six) => ({ months, reasons, ...opening, term: forecast, shortfall });
          return { head: reading.head, checkedAt, expiresAt, six: offer(six), year: offer(year) };
        },
        result => {
          // Unlocking also syncs the directory. The comparison can go stale
          // while the lock is being released, after the last journal check.
          const returnedAt = integer.min(result.checkedAt).parse(clock());
          assert.ok(returnedAt < result.expiresAt && returnedAt - requested < BULLETIN_RPC_READ_MS);
        }
      );
    },
    discard: (ticket: string) =>
      locked(async (state, persist) => {
        await resume(state, ticket);
        await tick(state, persist);
        // An unsubmitted local draft never serves as a durable backup.
        // Publication capacity is not needed to retire it. An open writer
        // still blocks all changes, including deletion.
        await discardDraft(directory, ticket, session, async () => {
          await tick(state, persist);
          await registered();
        });
        delete state.preparation;
        await persist();
      })
  };
}
