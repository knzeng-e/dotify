import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import type { CatalogTrack } from '../../shared/types';
import { runtimeAddressFromTrackId } from '../catalog/trackModel';

type Account = `0x${string}`;

function artistNameKey(address: Account) {
  return `dotify:artist-name:${address.toLowerCase()}`;
}

function usableName(value: string | null) {
  const name = value?.trim();
  return name && name !== 'Dotify Artist' && name !== 'Unknown artist' ? name : null;
}

export function getStoredArtistName(address: Account) {
  try {
    return usableName(window.localStorage.getItem(artistNameKey(address)));
  } catch {
    return null;
  }
}

export function storeArtistName(address: Account, name: string) {
  try {
    window.localStorage.setItem(artistNameKey(address), name);
  } catch {
    // A private window may only retain the profile in memory.
  }
}

// The directory registers an address. A public artist name first appears
// on a release. Never take a credit from a collaborator's royalty split,
// a player selection, or a matching display name.
export function latestArtistCredit(tracks: CatalogTrack[], account: Account, runtime: Account | null) {
  if (!runtime) return null;
  let latestBlock = -1;
  let credit: string | null = null;
  for (const track of tracks) {
    if (track.artistAddress?.toLowerCase() !== account.toLowerCase() || runtimeAddressFromTrackId(track)?.toLowerCase() !== runtime.toLowerCase()) continue;
    const name = usableName(track.artist);
    const block = track.registeredAtBlock ?? 0;
    if (!name || block < latestBlock) continue;
    // Two different credits with no ordering information need a human choice.
    credit = block === latestBlock && name !== credit ? null : name;
    latestBlock = block;
  }
  return credit;
}

type Credit = { profile?: string; suggestion?: string; onboarding?: string; release?: string };

export function useArtistCredit(account: Account | null, scope?: string) {
  const owner = account ? (scope ?? account.toLowerCase()) : '';
  const saved = useMemo(() => (account && owner ? getStoredArtistName(account) : null), [account, owner]);
  const [credits, setCredits] = useState<ReadonlyMap<string, Credit>>(() => new Map());
  // A visitor can type before connecting. Offer that entry exactly once,
  // behind any registered name, and only persist it on explicit submission.
  const guest = credits.get('');
  useLayoutEffect(() => {
    if (!owner || !guest) return;
    setCredits(previous => {
      const next = new Map(previous);
      next.delete('');
      if (guest.profile && !saved && !next.has(owner)) next.set(owner, { onboarding: guest.profile });
      return next;
    });
  }, [owner, guest, saved]);
  const update = useCallback(
    (patch: Credit) => {
      setCredits(previous => new Map(previous).set(owner, { ...previous.get(owner), ...patch }));
    },
    [owner]
  );
  const setArtistName = useCallback((profile: string) => update({ profile }), [update]);
  const setReleaseCredit = useCallback((release?: string) => update({ release }), [update]);
  const suggestArtistName = useCallback(
    (name: string) => {
      if (!owner || saved) return;
      setCredits(previous => {
        const current = previous.get(owner);
        if (current?.profile !== undefined || current?.suggestion === name) return previous;
        return new Map(previous).set(owner, { ...current, suggestion: name });
      });
    },
    [owner, saved]
  );
  const current = credits.get(owner);
  // An intentionally emptied field or restored draft wins over a late profile.
  const artistName = current?.profile ?? saved ?? current?.suggestion ?? current?.onboarding ?? '';
  return { artistName, setArtistName, releaseCredit: current?.release ?? artistName, setReleaseCredit, suggestArtistName };
}
