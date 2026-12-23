import { formatEther } from 'viem';
import type { AccessGate, CatalogTrack, TransactionFeedback, TransactionFeedbackFact } from '../../shared/types';
import { shortenAddress } from '../../shared/utils/format';
import { classicTrackPaymentAmountPlanck, nativeRuntimeAmountLabel, type DotifyNativeRuntimeAsset } from '../payments/paymentModel';

type RuntimeAssetShape = Pick<DotifyNativeRuntimeAsset, 'symbol'>;
type ClassicSupportStatus = 'pending' | 'confirmed' | 'included-unverified' | 'failed' | 'canceled';

export type ClassicReceiptRow = {
  label: string;
  value: string;
  /** Shortened payout account, shown only under the technical disclosure. */
  account?: string;
};

export type ClassicAccessReceipt = {
  supportAmount: string;
  terms: ClassicReceiptRow[];
  recipients: ClassicReceiptRow[];
  settlementNote: string;
};

function royaltyPercentLabel(bps: number): string {
  return `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}

export function buildClassicAccessReceipt(track: CatalogTrack, nativePaymentAsset: RuntimeAssetShape): ClassicAccessReceipt {
  const artistAccount = track.artistAddress?.toLowerCase();
  // A split paid to the artist's own account is the artist's share: show one
  // named row instead of a generic label next to a "remainder".
  const collaboratorSplits = track.royaltySplits.filter(split => !artistAccount || split.recipient.toLowerCase() !== artistAccount);
  const collaboratorBps = collaboratorSplits.reduce((total, split) => total + split.bps, 0);
  const artistBps = Math.max(0, 10_000 - collaboratorBps);
  const recipients: ClassicReceiptRow[] = collaboratorSplits.map((split, index) => ({
    label: split.label || `Collaborator ${index + 1}`,
    value: royaltyPercentLabel(split.bps),
    account: shortenAddress(split.recipient)
  }));

  if (artistBps > 0) {
    recipients.unshift({
      label: track.artist || 'Artist',
      value: royaltyPercentLabel(artistBps),
      account: track.artistAddress ? shortenAddress(track.artistAddress) : undefined
    });
  }

  return {
    supportAmount: nativeRuntimeAmountLabel(track.pricePlanck === undefined ? track.priceDot : formatEther(track.pricePlanck), nativePaymentAsset),
    terms: [
      {
        label: 'You receive',
        value: 'A listening access record for this account'
      },
      {
        label: 'Playback condition',
        value: 'Full listening opens after payment is confirmed and the access check passes'
      },
      {
        label: 'Access after changes',
        value: 'Your paid access stays valid through access-setting changes while this release is active'
      },
      {
        label: 'Availability',
        value: 'The access record has no fixed expiry, but the artist may later withdraw the release'
      }
    ],
    recipients,
    settlementNote: 'Your payment follows this split when confirmation completes.'
  };
}

export function buildClassicSupportFacts(
  track: CatalogTrack,
  nativePaymentAsset: RuntimeAssetShape,
  status: ClassicSupportStatus = 'pending'
): TransactionFeedbackFact[] {
  const receipt = buildClassicAccessReceipt(track, nativePaymentAsset);
  const recipients =
    receipt.recipients.map(row => `${row.label}: ${row.value}${row.account ? ` to ${row.account}` : ''}`).join('; ') || 'Artist’s published recipient list';
  const accessValue =
    status === 'confirmed'
      ? 'Listening access is verified for this account while the release remains active, including after access-setting changes.'
      : status === 'included-unverified'
        ? 'Protected audio stays closed until the access check passes.'
        : 'Full listening opens only after the access check passes.';
  const settlementValue =
    status === 'confirmed'
      ? 'Payment was accepted; each share is settled now or available for its recipient to claim.'
      : status === 'included-unverified'
        ? 'Payment may be recorded, but Dotify has not confirmed playable access.'
        : status === 'canceled'
          ? 'No access payment was completed from this attempt.'
          : status === 'failed'
            ? 'No completed access payment is recorded by Dotify from this attempt.'
            : 'Pending until the transaction is included and verified.';

  return [
    { label: 'Amount', value: receipt.supportAmount },
    { label: 'Access', value: accessValue },
    { label: 'Recipients', value: recipients },
    { label: 'Settlement', value: settlementValue },
    { label: 'Confirmation fee', value: 'Shown before you approve.' }
  ];
}

export function classicAccessMessage(title: string, supportAmount: string, action: 'payment' | 'signin'): string {
  return action === 'signin'
    ? `Unlocking "${title}" costs ${supportAmount}. See who receives it, then connect the account you want to pay with.`
    : `Unlocking "${title}" costs ${supportAmount}. Full playback opens after payment and access verification.`;
}

export function buildAccessGate(input: { track: CatalogTrack; connected: boolean; nativePaymentAsset: RuntimeAssetShape }): AccessGate {
  const { track, connected, nativePaymentAsset } = input;
  const supportAmount = nativeRuntimeAmountLabel(track.pricePlanck === undefined ? track.priceDot : formatEther(track.pricePlanck), nativePaymentAsset);

  if (track.active === false) {
    return {
      track,
      title: 'Release unavailable',
      message: `"${track.title}" is currently unavailable. A previous access payment does not guarantee that a release remains online forever.`,
      hint: 'No payment will be sent. If the artist brings it back, Dotify can check your access again.',
      actionType: 'none'
    };
  }

  if (track.accessMode === 'free' || (track.accessMode === 'classic' && classicTrackPaymentAmountPlanck(track) <= 0n)) {
    return {
      track,
      title: 'Checking listening access',
      message: `The current listening conditions for “${track.title}” could not be confirmed.`,
      hint: 'Try opening the track again. No payment is needed for this check.',
      actionType: 'none'
    };
  }

  if (track.accessMode === 'subscription') {
    return {
      track,
      title: 'Artist subscription',
      message: 'This release is included in the artist’s monthly selection. Previous buyers keep access while the release is available.',
      hint: 'New subscriptions are in rehearsal only. No payment will be sent.',
      actionType: connected ? 'none' : 'signin'
    };
  }

  if (!connected) {
    if (track.accessMode === 'classic') {
      return {
        track,
        title: 'Unlock listening',
        message: classicAccessMessage(track.title, supportAmount, 'signin'),
        hint: 'Nothing is sent until you confirm.',
        actionType: 'signin'
      };
    }
    return {
      track,
      title: 'Verification needed',
      message: `"${track.title}" is free for verified humans. Connect to check your access, including any previous purchase.`,
      hint: 'No payment is required for this check.',
      actionType: 'signin'
    };
  }

  if (track.accessMode === 'human-free') {
    return {
      track,
      title: 'Verification needed',
      message: `"${track.title}" is free for verified humans while the release remains active.`,
      hint: 'Previous buyers can use the account they paid with. No new payment is required.',
      actionType: 'personhood'
    };
  }

  return {
    track,
    title: 'Unlock listening',
    message: classicAccessMessage(track.title, supportAmount, 'payment'),
    hint: 'Nothing is sent until you confirm.',
    actionType: 'payment'
  };
}

export function buildClassicAccessVerifiedFeedback(
  track: CatalogTrack,
  txHash: `0x${string}` | undefined,
  nativePaymentAsset: RuntimeAssetShape = { symbol: 'native token' }
): TransactionFeedback {
  return {
    tone: 'success',
    title: 'Access verified',
    message: `Payment confirmed. Full listening for "${track.title}" is available to this account while the release remains available. Your paid access is kept when access settings change.`,
    txHash,
    facts: buildClassicSupportFacts(track, nativePaymentAsset, 'confirmed')
  };
}

export function buildIncludedPaymentUnverifiedMessage(input: { attempts: number; error: string; productCdm: boolean }): string {
  const base = `The payment was included, but Dotify could not verify listening access after ${input.attempts} checks: ${input.error} Your payment record may still exist, but protected audio stays closed until access is confirmed.`;
  if (!input.productCdm) return base;
  return `${base} Check your account activity in Polkadot app before trying again.`;
}

export function isUserRejectedSupportError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /\b4001\b|user rejected|request rejected|denied|cancelled|canceled/i.test(message);
}
