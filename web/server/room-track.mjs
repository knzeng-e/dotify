import { zeroAddress, zeroHash } from 'viem';

// Different artist runtimes can publish the same recording. Only the host's
// explicit pair identifies a release, even if a catalog shows one result.
export function roomReleaseKey(runtime, hash) {
  if (
    typeof runtime !== 'string' ||
    !/^0x[\da-f]{40}$/i.test(runtime) ||
    runtime.toLowerCase() === zeroAddress ||
    typeof hash !== 'string' ||
    !/^0x[\da-f]{64}$/i.test(hash) ||
    hash.toLowerCase() === zeroHash
  )
    return null;
  return `${runtime}:${hash}`.toLowerCase();
}

// For "Now playing" announcements only. Capture/duration updates and a
// later host-supplied runtime need not announce the same song twice.
export function sameRoomTrack(a, b) {
  if (!a || !b) return false;
  const sameRelease = a.hash ? a.hash.toLowerCase() === b.hash?.toLowerCase() : a.title === b.title && a.artist === b.artist;
  return Boolean(sameRelease && (!a.runtimeAddress || !b.runtimeAddress || a.runtimeAddress.toLowerCase() === b.runtimeAddress.toLowerCase()));
}
