type Viewer = { account: string; runtime: string; chainId: number };
const address = (s: unknown): s is string => typeof s === 'string' && /^0x[0-9a-f]{40}$/i.test(s) && !/^0x0{40}$/i.test(s);

export function readTools(value: unknown, viewer: Viewer, now: number) {
  if (!value || typeof value !== 'object') return null;
  const { artist, runtime, chainId, admin, metadata, contributions, transferPending, observedAt, expiresAt, block } = value as Record<string, unknown>;
  if (
    !address(artist) ||
    !address(admin) ||
    !address(runtime) ||
    artist.toLowerCase() !== viewer.account.toLowerCase() ||
    runtime.toLowerCase() !== viewer.runtime.toLowerCase() ||
    chainId !== viewer.chainId ||
    !Number.isSafeInteger(chainId) ||
    viewer.chainId <= 0 ||
    (metadata !== 'installed' && metadata !== 'missing') ||
    contributions !== 'installed' ||
    typeof transferPending !== 'boolean' ||
    typeof block !== 'number' ||
    !Number.isSafeInteger(block) ||
    block <= 0 ||
    typeof observedAt !== 'number' ||
    !Number.isSafeInteger(observedAt) ||
    observedAt > now + 60000 ||
    typeof expiresAt !== 'number' ||
    expiresAt !== observedAt + 3600000 ||
    expiresAt <= now
  )
    return null;
  return { admin, self: artist.toLowerCase() === admin.toLowerCase(), editing: metadata === 'installed', transferPending, block, observedAt, expiresAt };
}
