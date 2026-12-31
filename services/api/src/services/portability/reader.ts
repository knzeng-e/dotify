import type { TrackAccessResult } from '../chainAccess.js';
import type { ContentKeyDerivationScope } from '../keyVault.js';
import { verifySignedRequest } from '../signatures.js';
import { createKeyRoutes, type KeyRouteDeps } from '../../routes/keys.js';
import { activeRegistration, matchesRelease, type Authority, type Plan } from './authority.js';

// Only this closure retains the recovered keys. A fresh scope is a one-use
// capability. A matching string from a caller or a prior request cannot select
// a key, even when two recordings share a hash or a session changes mid-read.
export function rehearsalReader(
  p: Plan,
  authority: Authority,
  keys: readonly Buffer[],
  verifySessionToken: KeyRouteDeps['verifySessionToken'],
  signal: AbortSignal,
  until: number
) {
  signal.throwIfAborted();
  const material = keys.map(k => Buffer.from(k));
  const grants = new WeakMap<ContentKeyDerivationScope, { index: number; expires: number }>();
  let closed = false;
  const timer = setTimeout(() => close(), Math.max(1, until - Date.now()));
  timer.unref();
  function close() {
    closed = true;
    signal.removeEventListener('abort', close);
    clearTimeout(timer);
    for (const key of material) key.fill(0);
  }
  signal.addEventListener('abort', close, { once: true });
  const open = () => !closed && !signal.aborted && Date.now() < until;
  const denied: TrackAccessResult = { allowed: false, code: 'RELEASE_IDENTITY_MISMATCH', reason: 'This recording is unavailable on this service.' };
  async function authorize(read: () => Promise<TrackAccessResult>): Promise<TrackAccessResult> {
    if (!open()) return denied;
    try {
      const access = await read();
      if (!access.allowed) return access;
      const index = p.works.findIndex(w => matchesRelease(p, w, access, Date.now()));
      if (index < 0 || !(await activeRegistration(p, p.works[index], authority)) || !open()) return denied;
      const expires = Math.min(until, access.validUntil ?? 0);
      if (expires <= Date.now()) return denied;
      const keyScope = { ...access.keyScope };
      grants.set(keyScope, { index, expires });
      return { ...access, keyScope, validUntil: expires };
    } catch {
      return denied;
    }
  }
  return {
    close,
    until,
    routes: createKeyRoutes({
      verifySignedRequest,
      verifySessionToken,
      checkTrackAccess: req => authorize(() => authority.access.checkTrackAccess(req)),
      checkPublicAccess: req => authorize(() => authority.access.checkPublicAccess(req)),
      deriveContentKey: scope => {
        const grant = grants.get(scope);
        grants.delete(scope);
        if (!grant || !open() || grant.expires <= Date.now()) return { ok: false, code: 'KEY_SCOPE_INVALID', reason: 'Recheck your listening access.' };
        return { ok: true, contentKey: `0x${material[grant.index].toString('hex')}` };
      }
    })
  };
}
