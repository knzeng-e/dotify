import type { Address } from 'viem';
import type { CatalogTrack } from '../../shared/types';
import { runtimeAddressFromTrackId } from '../catalog/trackModel';

// A personal history includes gifts sent to other artists and past collaborations.
// Passive listening only needs public receipts from the artist's known sources.
export function receiptRuntimes(
  tracks: ReadonlyArray<Pick<CatalogTrack, 'id' | 'source' | 'royaltySplits'>>,
  own: Address | null,
  recipient: string | undefined,
  released: ReadonlySet<string>,
  passive: boolean
): Address[] {
  if (!recipient) return [];
  const account = recipient.toLowerCase();
  const sources = new Set<string>();
  if (own) sources.add(own.toLowerCase());
  for (const track of tracks) {
    const runtime = runtimeAddressFromTrackId(track);
    if (!runtime) continue;
    if (passive && !released.has(track.id) && !track.royaltySplits.some(split => split.recipient.toLowerCase() === account)) continue;
    sources.add(runtime.toLowerCase());
  }
  return [...sources].sort().filter(value => /^0x[\da-f]{40}$/.test(value)) as Address[];
}
