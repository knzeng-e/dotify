import { formatEther } from 'viem';
import type { OnchainTrackRecord, CatalogTrack } from '../../shared/types';
import { decodeAccessMode, decodePersonhood } from '../runtime/accessEncoding';
import { runtimeAddressFromTrackId } from './trackModel';

type PolicyRecord = Pick<OnchainTrackRecord, 'artist' | 'active' | 'accessMode' | 'pricePlanck' | 'requiredPersonhood'>;
type PolicyReader = { readTrack(runtime: `0x${string}`, hash: `0x${string}`): Promise<PolicyRecord> };

export function sameReleasePolicy(a: CatalogTrack, b: CatalogTrack) {
  return (
    a.id === b.id &&
    a.hash === b.hash &&
    a.artistAddress?.toLowerCase() === b.artistAddress?.toLowerCase() &&
    a.priceDot === b.priceDot &&
    a.active === b.active &&
    a.accessMode === b.accessMode &&
    a.pricePlanck === b.pricePlanck &&
    a.personhoodLevel === b.personhoodLevel
  );
}

export function withReleasePolicy(track: CatalogTrack, verified: CatalogTrack): CatalogTrack {
  if (track.id !== verified.id || track.hash !== verified.hash || track.artistAddress?.toLowerCase() !== verified.artistAddress?.toLowerCase()) return track;
  const { active, accessMode, pricePlanck, priceDot, personhoodLevel } = verified;
  return { ...track, active, accessMode, pricePlanck, priceDot, personhoodLevel };
}

// Policy is public metadata. Reading it never substitutes for canAccess, a key
// grant or payment verification. Limit a slow Host to one bounded record read.
export async function readReleasePolicy(reader: PolicyReader, track: CatalogTrack): Promise<CatalogTrack | null> {
  const runtime = runtimeAddressFromTrackId(track);
  if (!runtime || !track.artistAddress || track.id.toLowerCase() !== `${runtime}:${track.hash}`.toLowerCase()) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const record = await Promise.race([
      reader.readTrack(runtime, track.hash),
      new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), 6_000);
      })
    ]);
    if (
      !record ||
      record.artist.toLowerCase() !== track.artistAddress.toLowerCase() ||
      typeof record.active !== 'boolean' ||
      ![0, 1, 2, 3].includes(Number(record.accessMode)) ||
      typeof record.pricePlanck !== 'bigint' ||
      record.pricePlanck < 0n
    )
      return null;
    const accessMode = decodeAccessMode(Number(record.accessMode));
    if (accessMode === 'classic' && record.pricePlanck === 0n) return null;
    if (accessMode === 'human-free' && ![1, 2].includes(Number(record.requiredPersonhood))) return null;
    return {
      ...track,
      active: record.active,
      accessMode,
      pricePlanck: record.pricePlanck,
      priceDot: formatEther(record.pricePlanck),
      personhoodLevel: decodePersonhood(Number(record.requiredPersonhood))
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Keep the last direct answer for the session. Two API edges may reach the
 * same block at different times. Never mutate the map from a superseded request. */
export async function reconcilePolicies(tracks: CatalogTrack[], confirmed: ReadonlyMap<string, CatalogTrack>, reader: PolicyReader) {
  const unconfirmed = new Set<string>();
  if (!confirmed.size) return { tracks, unconfirmed };
  const reconciled = await Promise.all(
    tracks.map(async track => {
      const known = confirmed.get(track.id);
      if (!known || sameReleasePolicy(track, known)) return track;
      const verified = await readReleasePolicy(reader, track);
      // Retain the last direct answer for playback continuity without
      // presenting it as a new quote while the replicas disagree.
      if (!verified) unconfirmed.add(track.id);
      return withReleasePolicy(track, verified ?? known);
    })
  );
  return { tracks: reconciled, unconfirmed };
}

/** Retain presentation state only within one listener session. A changed
 * policy needs a new access check, even for an earlier buyer. History alone
 * cannot authorize playback. */
export function catalogAccessAfterRefresh(tracks: CatalogTrack[], previous: CatalogTrack[], access: Record<string, boolean>) {
  const prior = new Map(previous.map(track => [track.id, track]));
  return Object.fromEntries(
    tracks.map(track => {
      const before = prior.get(track.id);
      const unchanged = before && before.audioRef === track.audioRef && sameReleasePolicy(before, track);
      return [track.id, unchanged && access[track.id] !== undefined ? access[track.id] : track.accessMode === 'free'];
    })
  );
}
