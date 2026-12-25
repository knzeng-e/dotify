import { pilotAccessLabel, pilotEnabled } from '../artist-month/pilot';
import { isPolicyManagedTrack, trackHasAccess } from '../access/accessPolicy';
import { parseExactEvmAmount } from '../runtime/nativePrice';
import { catalogAccessAriaLabel, catalogAccessLabel, catalogAccessShortLabel } from '../../shared/utils/format';
import type { CatalogTrack } from '../../shared/types';

export type ListeningTerms = {
  canPlay: boolean;
  paymentRecorded?: true;
  ownRelease?: true;
  status: 'known' | 'unconfirmed' | 'unavailable' | 'retry';
  short: string;
  description: string;
};

const unconfirmed: ListeningTerms = {
  canPlay: false,
  status: 'unconfirmed',
  short: 'Check terms',
  description: 'Listening terms not confirmed'
};

function hasExactPrice(track: CatalogTrack, symbol: string) {
  if (!symbol.trim()) return false;
  try {
    const amount = parseExactEvmAmount(track.priceDot);
    return amount > 0n && (track.pricePlanck === undefined || amount === track.pricePlanck);
  } catch {
    return false;
  }
}

/** Presentation only. The player still checks the current policy, account and
 * key grant on selection. Being in the audience is never a solo grant. */
export function listeningTerms(
  track: CatalogTrack,
  access: Record<string, boolean>,
  symbol: string,
  current: boolean,
  guest: boolean,
  paid = false,
  ownRelease = false
): ListeningTerms {
  if (track.active === false) return { canPlay: false, status: 'unavailable', short: 'Unavailable', description: 'Inactive release' };
  const managed = isPolicyManagedTrack(track);
  if (!['classic', 'free', 'human-free', 'subscription'].includes(track.accessMode)) return unconfirmed;
  if (!managed && (track.accessMode === 'classic' || track.accessMode === 'subscription')) return unconfirmed;
  // For the original artist, one explicit play action runs the normal
  // authorization path. Missing price data must still stay out of details.
  if (!pilotEnabled && managed && ownRelease && track.active === true) {
    return {
      canPlay: !guest,
      ownRelease: true,
      status: current && (track.accessMode !== 'classic' || hasExactPrice(track, symbol)) ? 'known' : 'retry',
      short: 'Your release',
      description: 'Your release'
    };
  }
  const granted = trackHasAccess(track, access);
  const recorded = !pilotEnabled && track.accessMode === 'classic' && paid && !granted;
  if (!pilotEnabled && ((managed && (!current || access[track.id] === undefined)) || (track.accessMode === 'classic' && !hasExactPrice(track, symbol)))) {
    return recorded ? { ...unconfirmed, paymentRecorded: true } : unconfirmed;
  }
  if (recorded) {
    return { canPlay: false, status: 'known', paymentRecorded: true, short: 'Payment recorded', description: 'Payment recorded · Access not verified' };
  }
  if (track.accessMode === 'free' && !granted) return { ...unconfirmed, status: 'retry' };
  const pilotLabel = pilotEnabled ? pilotAccessLabel(track, granted) : undefined;
  const short = pilotLabel ?? catalogAccessShortLabel(track, granted, symbol);
  return {
    canPlay: granted && !guest,
    status: 'known',
    short,
    description: guest
      ? 'Solo listening, ' + (pilotLabel ?? catalogAccessLabel(track, symbol))
      : pilotLabel
        ? (granted ? 'Access already available: ' : 'Access required: ') + pilotLabel
        : catalogAccessAriaLabel(track, granted, symbol)
  };
}

export type CatalogTerms = Readonly<Record<string, ListeningTerms>>;
