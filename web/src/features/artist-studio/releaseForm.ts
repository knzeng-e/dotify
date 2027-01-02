// Artist studio - release-form step machine and studio-state derivations.
//
// Pure rules pulled out of App.tsx (and de-duplicated with NewReleaseTab's local
// step list) so the wizard navigation and gating are testable in isolation.

import { currentLanguage, decimalLabel } from '../../i18n/language';
import { studioLabel, studioText } from '../../i18n/studio';
import type { AccessMode, PersonhoodLevel, ReleaseRoyaltySplitDraft, ReleaseStep, TransactionFeedback, TransactionFeedbackFact } from '../../shared/types';
import { releaseDetailsPreflightError, type ReleaseDetails } from './releaseDetails';
import { paymentRecipientError } from './paymentRecipient';
import { MAX_REGISTRY_PRICE, parseExactEvmAmount } from '../runtime/nativePrice';
import { shortenAddress } from '../../shared/utils/format';
import { getBlockscoutAddressUrl } from '../../shared/utils/explorer';
import { isAddress } from 'viem';

export const ROYALTY_BPS_DENOMINATOR = 10_000;

/** Check the entered amount without rounding it. The writer still verifies
 * the actual artist runtime's native precision before a submission. */
export function listeningPriceDraft(mode: AccessMode | null, price: string, symbol: string) {
  if (mode !== 'classic') return { amount: null, error: '' };
  try {
    const amount = parseExactEvmAmount(price);
    if (amount <= 0n) return { amount: null, error: studioText('Enter a price above 0 {symbol} or choose free listening.', { symbol }) };
    if (amount > MAX_REGISTRY_PRICE) return { amount: null, error: studioText('This price is too high. Enter a smaller amount.') };
    return { amount, error: '' };
  } catch {
    return { amount: null, error: studioText('Enter a decimal price, such as 0.50 {symbol}, with at most 18 decimal places.', { symbol }) };
  }
}

/** Ordered release wizard steps. Labels match what the studio renders. */
export const RELEASE_STEPS: Array<{ id: ReleaseStep; label: string }> = [
  { id: 'assets', label: 'Music' },
  { id: 'metadata', label: 'Details' },
  { id: 'access', label: 'Listening' },
  { id: 'review', label: 'Review' }
];

const PUBLICATION_ROADMAP_STEPS = [
  {
    id: 'assets',
    label: 'Music ready',
    detail: 'Your audio is encrypted. Cover art is public.'
  },
  {
    id: 'manifest',
    label: 'Track details',
    detail: 'The track title, listening access, and revenue split are saved together.'
  },
  {
    id: 'registry',
    label: 'Publication approval',
    detail: 'Your connected artist account approves publication.'
  },
  {
    id: 'catalog',
    label: 'Visible in Dotify',
    detail: 'Dotify checks the catalog before showing the track as published.'
  }
] as const;

export type ReleasePublicationStage = (typeof PUBLICATION_ROADMAP_STEPS)[number]['id'] | 'complete';

export type ReleaseValueFlowRow = {
  label: string;
  value: string;
};

function stepIndex(step: ReleaseStep): number {
  const index = RELEASE_STEPS.findIndex(entry => entry.id === step);
  return index === -1 ? 0 : index;
}

/** The next step, clamped at the final step. */
export function nextReleaseStep(current: ReleaseStep): ReleaseStep {
  const next = RELEASE_STEPS[Math.min(RELEASE_STEPS.length - 1, stepIndex(current) + 1)];
  return next.id;
}

/** The previous step, clamped at the first step. */
export function previousReleaseStep(current: ReleaseStep): ReleaseStep {
  const previous = RELEASE_STEPS[Math.max(0, stepIndex(current) - 1)];
  return previous.id;
}

/** Review may be visited freely; publishing requires complete release details. */
export function canReviewRelease(input: ReleaseDetails & { fileHash: string; audioSource: string | null }): boolean {
  return Boolean(input.fileHash && input.audioSource && !releaseDetailsPreflightError(input));
}

/** Total configured royalty basis points, including the artist's primary share. */
export function royaltySplitTotal(primaryBps: number, additionalSplits: Pick<ReleaseRoyaltySplitDraft, 'bps'>[]): number {
  return [primaryBps, ...additionalSplits.map(split => split.bps)].reduce((total, bps) => total + (Number.isFinite(bps) ? Math.max(0, Math.trunc(bps)) : 0), 0);
}

/** Remaining room before the on-chain royalty split reaches 100%. */
export function royaltySplitRemaining(primaryBps: number, additionalSplits: Pick<ReleaseRoyaltySplitDraft, 'bps'>[]): number {
  return ROYALTY_BPS_DENOMINATOR - royaltySplitTotal(primaryBps, additionalSplits);
}

export function releaseRoyaltySplitPreflightError(
  _accessMode: AccessMode | null,
  primaryBps: number,
  additionalSplits: Pick<ReleaseRoyaltySplitDraft, 'bps' | 'recipient'>[],
  runtime?: string | null,
  artist?: string | null
): string | null {
  const totalBps = royaltySplitTotal(primaryBps, additionalSplits);
  if (totalBps <= 0) return 'Add at least 0.01% to the artist or another rights holder before publishing.';
  if (totalBps > ROYALTY_BPS_DENOMINATOR) return 'Reduce the payment split to 100% or less before publishing.';
  if (!Number.isInteger(primaryBps) || primaryBps < 0) return 'Enter a positive share for each recipient or remove the row.';
  if (primaryBps > 0 && artist) {
    const issue = paymentRecipientError(artist, runtime);
    if (issue) return issue;
  }
  let count = primaryBps > 0 ? 1 : 0;
  for (const { recipient, bps } of additionalSplits) {
    const address = recipient.trim();
    const issue = paymentRecipientError(address, runtime);
    if (issue) return issue;
    if (!Number.isInteger(bps) || bps <= 0) return 'Enter a positive share for each recipient or remove the row.';
    count++;
  }
  if (count > 16) return 'Payments for a track can be shared by up to 16 recipients, including the artist.';
  return null;
}

/** Convert on-chain basis points to the percentage users configure. */
export function royaltyBpsToPercent(bps: number): number {
  return Number.isFinite(bps) ? Math.max(0, Math.trunc(bps)) / 100 : 0;
}

/** Convert a user-entered percentage to the on-chain basis-point integer. */
export function royaltyPercentToBps(percent: number): number {
  return Number.isFinite(percent) ? Math.round(Math.max(0, percent) * 100) : 0;
}

export function formatRoyaltyPercent(bps: number): string {
  const percent = royaltyBpsToPercent(bps);
  return `${percent.toFixed(2).replace(/\.?0+$/, '')}%`;
}

export function releasePaymentAmountLabel(accessMode: AccessMode, priceDot: string, nativePaymentSymbol: string): string {
  if (accessMode === 'subscription') return 'Artist subscription';
  return accessMode === 'classic' ? `${decimalLabel(priceDot.trim() || '0', currentLanguage())} ${nativePaymentSymbol}` : 'No listener payment';
}

export function releaseAccessConditionLabel(accessMode: AccessMode, priceDot: string, nativePaymentSymbol: string, personhoodLevel: PersonhoodLevel): string {
  if (accessMode === 'subscription') return 'Included in the artist’s monthly selection.';
  if (accessMode === 'free') return 'Free for everyone; no payment or wallet check is required.';
  if (accessMode === 'human-free') {
    return personhoodLevel === 'DIM2' ? 'Free with Polkadot Full' : 'Free with Polkadot Lite or Full';
  }
  return studioText('{amount} before protected audio opens.', { amount: releasePaymentAmountLabel(accessMode, priceDot, nativePaymentSymbol) });
}

export function buildReleaseValueFlowRows(input: {
  accessMode: AccessMode | null;
  artistRecipient: string;
  primaryBps: number;
  additionalSplits: ReleaseRoyaltySplitDraft[];
}): ReleaseValueFlowRow[] {
  const totalBps = royaltySplitTotal(input.primaryBps, input.additionalSplits);
  if (totalBps <= 0) {
    return [
      {
        label: studioText('Payment split'),
        value: 'Add at least 0.01% to the artist or another rights holder before publishing.'
      }
    ];
  }
  const remainderBps = ROYALTY_BPS_DENOMINATOR - totalBps;
  const rows: ReleaseValueFlowRow[] = [];
  const artistEffectiveBps = input.primaryBps + Math.max(0, remainderBps);
  if (artistEffectiveBps > 0) {
    rows.push({
      label: studioText('You receive'),
      value: formatRoyaltyPercent(artistEffectiveBps)
    });
  }
  for (const split of input.additionalSplits) {
    const hasDraft = split.label.trim() || split.recipient.trim() || split.bps > 0;
    if (!hasDraft) continue;
    rows.push({
      label: split.label.trim() || studioText('Rights holder'),
      value: split.bps > 0 ? studioText('{share} of revenue', { share: formatRoyaltyPercent(split.bps) }) : 'Add a share before publishing'
    });
  }
  if (totalBps > ROYALTY_BPS_DENOMINATOR) {
    rows.push({
      label: studioText('Split issue'),
      value: 'Reduce shares to 100% or less before publishing.'
    });
  }

  return rows.length > 0
    ? rows
    : [
        {
          label: studioText('Payment split'),
          value: 'Add at least one positive share before publishing.'
        }
      ];
}

export function buildReleasePublicationFacts(input: {
  accessMode: AccessMode;
  priceDot: string;
  nativePaymentSymbol: string;
  personhoodLevel: PersonhoodLevel;
  artistRecipient: string;
  runtimeAddress: string | null;
}): TransactionFeedbackFact[] {
  return [
    {
      label: 'Listening access',
      value: releaseAccessConditionLabel(input.accessMode, input.priceDot, input.nativePaymentSymbol, input.personhoodLevel)
    },
    {
      label: 'Access price',
      value: releasePaymentAmountLabel(input.accessMode, input.priceDot, input.nativePaymentSymbol)
    },
    {
      label: 'Network fee',
      value: 'Shown on your confirmation screen before approval.'
    },
    {
      label: 'Published when',
      value: 'Your approval is confirmed and Dotify can see the track in the catalog.'
    }
  ];
}

export function buildArtistAddressFact(label: string, address: string | null, unavailable: string): TransactionFeedbackFact {
  if (!address) return { label, value: unavailable };
  return {
    label,
    value: shortenAddress(address),
    code: true,
    ...(isAddress(address, { strict: false }) ? { href: getBlockscoutAddressUrl(address) } : {})
  };
}

export function buildReleaseTechnicalFacts(input: {
  artistRecipient: string;
  runtimeAddress: string | null;
  additionalSplits?: ReleaseRoyaltySplitDraft[];
}): TransactionFeedbackFact[] {
  const facts: TransactionFeedbackFact[] = [
    buildArtistAddressFact('Artist account', input.artistRecipient, 'Connect the artist account'),
    buildArtistAddressFact('Artist space record', input.runtimeAddress, 'Required before publication'),
    {
      label: 'Track storage',
      value: 'Encrypted audio, cover art and track details are stored separately. Your artist space records their references.'
    }
  ];

  for (const split of input.additionalSplits ?? []) {
    const recipient = split.recipient.trim();
    if (!recipient) continue;
    facts.push(buildArtistAddressFact(studioText('{name} address', { name: split.label.trim() || studioText('Rights holder') }), recipient, ''));
  }

  return facts;
}

export function buildReleasePublicationRoadmap(
  stage: ReleasePublicationStage,
  txHash?: `0x${string}`,
  options?: { broadcastObserved: boolean }
): TransactionFeedback['steps'] {
  const activeIndex = stage === 'complete' ? PUBLICATION_ROADMAP_STEPS.length : PUBLICATION_ROADMAP_STEPS.findIndex(step => step.id === stage);
  const boundedIndex = activeIndex < 0 ? 0 : activeIndex;

  return PUBLICATION_ROADMAP_STEPS.map((step, index) => {
    const isComplete = stage === 'complete' || index < boundedIndex;
    const isActive = index === boundedIndex;
    const status = isComplete
      ? 'complete'
      : isActive && step.id === 'registry' && (txHash || options?.broadcastObserved)
        ? 'submitted'
        : isActive
          ? 'active'
          : 'upcoming';

    return {
      label: step.id === 'assets' && !isComplete ? 'Save your music' : step.label,
      detail: step.id === 'assets' && !isComplete ? 'Protect the audio and save the cover before publication.' : step.detail,
      status,
      txHash: step.id === 'registry' && (isComplete || status === 'submitted') ? txHash : undefined
    };
  });
}

// The upload client forwards the server's message. Only known image validation
// failures call for replacing the cover. Storage and approval errors stay separate.
export function coverUploadIssue(error: string) {
  switch (error) {
    case 'Animated covers are not supported. Save the frame you want to share as a still image.':
      return studioText('This cover is animated. Save one frame as a JPEG or PNG and replace just the cover in Music.');
    case 'Choose a still WebP or GIF up to 6 megapixels, or export the cover as a JPEG or PNG.':
      return studioText('In Music, choose a still WebP or GIF up to 6 megapixels, or export the cover as a JPEG or PNG.');
    case 'Choose a cover up to 16 megapixels, or export it as a standard JPEG or 8-bit PNG.':
      return studioText('In Music, choose a cover up to 16 megapixels, or export it as a standard JPEG or 8-bit PNG.');
    case 'Choose a valid still JPEG or PNG up to 40 megapixels, or a still WebP or GIF up to 6 megapixels.':
      return studioText('In Music, try a standard JPEG or 8-bit PNG up to 40 megapixels, or a still WebP or GIF up to 6 megapixels.');
    case 'The prepared cover exceeds 5 MiB. Choose a smaller image and try again.':
      return studioText('The prepared cover exceeds 5 MiB. Choose a smaller image in Music.');
    case 'A cover preview exceeds 1 MiB. Choose a smaller image and try again.':
    case 'Cover image exceeds its authorized byte budget.':
    case 'Choose a cover up to 5 MiB.':
      return studioText('The cover is too large. Choose a smaller image in Music.');
    case 'Received bytes are not a supported cover image.':
      return studioText('Dotify couldn’t read this cover. Choose a still JPEG or PNG in Music.');
    default:
      return null;
  }
}

export function buildReleaseRegistrationFailureMessage(input: { error: string; submittedTxHash?: `0x${string}`; registrationConfirmed?: boolean }): string {
  if (input.submittedTxHash && input.registrationConfirmed) {
    return studioText(
      'Your publication approval was confirmed, but Dotify cannot see the track in the catalog yet: {reason} Keep the proof reference and refresh before retrying. Dotify will not call the track published until it appears in the catalog.',
      { reason: studioLabel(input.error) }
    );
  }
  if (input.submittedTxHash) {
    return studioText(
      'Your publication approval was submitted, but confirmation did not finish: {reason} Keep the proof reference and check your account activity before retrying. Dotify will not submit another track automatically.',
      { reason: studioLabel(input.error) }
    );
  }
  return studioText('No track was published. Your music and draft are still here. {reason}', {
    reason: coverUploadIssue(input.error) ?? studioLabel(input.error)
  });
}

export type ArtistSetupState = 'Ready' | 'Registration needed' | 'Wallet needed';

/** Artist onboarding state: needs a wallet, then a runtime, then ready. */
export function artistSetupState(hasWallet: boolean, hasRuntime: boolean): ArtistSetupState {
  if (!hasWallet) return 'Wallet needed';
  return hasRuntime ? 'Ready' : 'Registration needed';
}

/**
 * The studio is locked (publishing disabled) when registration is available but
 * the connected wallet has no artist runtime yet.
 */
export function artistStudioLocked(registrationAvailable: boolean, hasRuntime: boolean): boolean {
  return registrationAvailable && !hasRuntime;
}
