import { blockscoutBaseUrl } from '../../shared/utils/explorer';
import { describe, expect, it } from 'vitest';
import {
  artistSetupState,
  buildReleasePublicationFacts,
  buildReleasePublicationRoadmap,
  buildReleaseRegistrationFailureMessage,
  buildReleaseTechnicalFacts,
  buildReleaseValueFlowRows,
  formatRoyaltyPercent,
  listeningPriceDraft,
  artistStudioLocked,
  canReviewRelease,
  nextReleaseStep,
  previousReleaseStep,
  RELEASE_STEPS,
  releaseAccessConditionLabel,
  releasePaymentAmountLabel,
  releaseRoyaltySplitPreflightError,
  royaltyBpsToPercent,
  royaltyPercentToBps,
  royaltySplitRemaining,
  royaltySplitTotal
} from './releaseForm';

describe('listening price while preparing or changing access', () => {
  it('compares equivalent decimal prices exactly and disregards an unrelated paid draft', () => {
    expect(listeningPriceDraft('classic', '4.210', 'PAS')).toEqual({ amount: 4210000000000000000n, error: '' });
    expect(listeningPriceDraft('free', '4.21', 'PAS')).toEqual({ amount: null, error: '' });
    expect(listeningPriceDraft('human-free', '', 'PAS')).toEqual({ amount: null, error: '' });
  });
  it.each(['', '0', '-1', '2e3', '0.0000000000000000001', '999999999999999999999'])('keeps %j out of a paid submission', value => {
    const draft = listeningPriceDraft('classic', value, 'PAS');
    expect(draft.amount).toBeNull();
    expect(draft.error).toBeTruthy();
  });
});

describe('release step machine', () => {
  it('advances through the steps and clamps at the end', () => {
    expect(nextReleaseStep('assets')).toBe('metadata');
    expect(nextReleaseStep('metadata')).toBe('access');
    expect(nextReleaseStep('access')).toBe('review');
    expect(nextReleaseStep('review')).toBe('review');
  });

  it('goes back through the steps and clamps at the start', () => {
    expect(previousReleaseStep('review')).toBe('access');
    expect(previousReleaseStep('assets')).toBe('assets');
  });

  it('exposes the four steps in order', () => {
    expect(RELEASE_STEPS.map(step => step.id)).toEqual(['assets', 'metadata', 'access', 'review']);
  });
});

describe('canReviewRelease', () => {
  it('requires music and contract-valid release details', () => {
    const valid = { fileHash: '0xabc', title: 'Song', artistName: 'Artist', description: 'A story', audioSource: 'blob:x' };
    expect(canReviewRelease(valid)).toBe(true);
    for (const field of ['fileHash', 'title', 'artistName', 'description'] as const) {
      expect(canReviewRelease({ ...valid, [field]: '' })).toBe(false);
    }
    expect(canReviewRelease({ ...valid, artistName: '   ' })).toBe(false);
    expect(canReviewRelease({ ...valid, audioSource: null })).toBe(false);
  });
});

describe('royalty split helpers', () => {
  it('totals the artist share and additional right holders in bps', () => {
    const splits = [{ bps: 1500 }, { bps: 500 }];
    expect(royaltySplitTotal(7000, splits)).toBe(9000);
    expect(royaltySplitRemaining(7000, splits)).toBe(1000);
  });

  it('ignores invalid or negative draft values for display totals', () => {
    const splits = [{ bps: Number.NaN }, { bps: -25 }];
    expect(royaltySplitTotal(7000, splits)).toBe(7000);
  });

  it('converts internal bps to artist-facing percentages', () => {
    expect(royaltyBpsToPercent(7000)).toBe(70);
    expect(royaltyBpsToPercent(1234)).toBe(12.34);
    expect(royaltyPercentToBps(12.34)).toBe(1234);
    expect(formatRoyaltyPercent(7000)).toBe('70%');
    expect(formatRoyaltyPercent(1234)).toBe('12.34%');
  });
});

describe('artistSetupState', () => {
  it('walks wallet -> registration -> ready', () => {
    expect(artistSetupState(false, false)).toBe('Wallet needed');
    expect(artistSetupState(true, false)).toBe('Registration needed');
    expect(artistSetupState(true, true)).toBe('Ready');
  });
});

describe('artistStudioLocked', () => {
  it('locks only when registration is available but no runtime exists', () => {
    expect(artistStudioLocked(true, false)).toBe(true);
    expect(artistStudioLocked(true, true)).toBe(false);
    expect(artistStudioLocked(false, false)).toBe(false);
  });
});

describe('release publication disclosure helpers', () => {
  it('names the access condition and actual payment asset before publication', () => {
    expect(releasePaymentAmountLabel('classic', '0.75', 'PAS')).toBe('0.75 PAS');
    expect(releasePaymentAmountLabel('free', '0.75', 'PAS')).toBe('No listener payment');
    expect(releaseAccessConditionLabel('classic', '0.75', 'PAS', 'DIM1')).toContain('0.75 PAS');
    expect(releaseAccessConditionLabel('human-free', '0.75', 'PAS', 'DIM2')).toContain('Polkadot Full');
    expect(releaseAccessConditionLabel('human-free', '', 'PAS', 'DIM1')).toContain('Polkadot Lite or Full');
  });

  it('shows listening, payment, fee, and publication boundary once in the main review', () => {
    const facts = buildReleasePublicationFacts({
      accessMode: 'classic',
      priceDot: '0.75',
      nativePaymentSymbol: 'PAS',
      personhoodLevel: 'DIM1',
      artistRecipient: '0x1111111111111111111111111111111111111111',
      runtimeAddress: '0x2222222222222222222222222222222222222222'
    });

    expect(facts.map(fact => fact.label)).toEqual(['Listening access', 'Access price', 'Network fee', 'Published when']);
    expect(facts).toContainEqual({ label: 'Access price', value: '0.75 PAS' });
    expect(facts).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Published when', value: expect.stringContaining('catalog') })]));
    expect(facts).not.toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Artist space record' })]));
  });

  it('keeps addresses and storage references in technical details', () => {
    const facts = buildReleaseTechnicalFacts({
      artistRecipient: '0x1111111111111111111111111111111111111111',
      runtimeAddress: '0x2222222222222222222222222222222222222222',
      additionalSplits: [{ id: 'producer', label: 'Producer', recipient: '0x3333333333333333333333333333333333333333', bps: 2_000 }]
    });

    expect(facts).toContainEqual({
      label: 'Artist account',
      value: '0x111111...111111',
      code: true,
      href: `${blockscoutBaseUrl}/address/0x${'11'.repeat(20)}`
    });
    expect(facts).toContainEqual({
      label: 'Artist space record',
      value: '0x222222...222222',
      code: true,
      href: `${blockscoutBaseUrl}/address/0x${'22'.repeat(20)}`
    });
    expect(facts).toContainEqual({
      label: 'Track storage',
      value: 'Encrypted audio, cover art and track details are stored separately. Your artist space records their references.'
    });
    expect(facts.map(fact => fact.label)).not.toContain('Public archive');
    expect(facts).toContainEqual({
      label: 'Producer address',
      value: '0x333333...333333',
      code: true,
      href: `${blockscoutBaseUrl}/address/0x${'33'.repeat(20)}`
    });
  });

  it('only builds explorer links for complete addresses', () => {
    const facts = buildReleaseTechnicalFacts({
      artistRecipient: '',
      runtimeAddress: null,
      additionalSplits: [{ id: 'pending', label: 'Producer', recipient: '0x333', bps: 2_000 }]
    });
    expect(facts.every(fact => fact.href === undefined)).toBe(true);
  });

  it('explains who of revenue, including the artist remainder', () => {
    const rows = buildReleaseValueFlowRows({
      accessMode: 'classic',
      artistRecipient: '0x1111111111111111111111111111111111111111',
      primaryBps: 7250,
      additionalSplits: [
        {
          id: 'producer',
          label: 'Producer',
          recipient: '0x2222222222222222222222222222222222222222',
          bps: 2000
        }
      ]
    });

    expect(rows).toEqual([
      { label: 'You receive', value: '80%' },
      { label: 'Producer', value: '20% of revenue' }
    ]);
  });

  it('shows the contribution split for free releases', () => {
    expect(
      buildReleaseValueFlowRows({
        accessMode: 'free',
        artistRecipient: '0x1111111111111111111111111111111111111111',
        primaryBps: 7250,
        additionalSplits: []
      })
    ).toEqual([{ label: 'You receive', value: '100%' }]);
  });

  it('does not synthesize a 100% artist remainder for empty paid splits', () => {
    const rows = buildReleaseValueFlowRows({
      accessMode: 'classic',
      artistRecipient: '0x1111111111111111111111111111111111111111',
      primaryBps: 0,
      additionalSplits: []
    });

    expect(rows).toEqual([
      {
        label: 'Payment split',
        value: 'Add at least 0.01% to the artist or another rights holder before publishing.'
      }
    ]);
  });

  it('preflights empty and over-limit paid royalty splits', () => {
    expect(releaseRoyaltySplitPreflightError('free', 0, [])).toBe('Add at least 0.01% to the artist or another rights holder before publishing.');
    expect(releaseRoyaltySplitPreflightError('classic', 0, [])).toBe('Add at least 0.01% to the artist or another rights holder before publishing.');
    expect(releaseRoyaltySplitPreflightError('human-free', 10_001, [])).toBe('Reduce the payment split to 100% or less before publishing.');
    expect(releaseRoyaltySplitPreflightError('classic', 7_250, [{ bps: 2_000, recipient: '0x' + '22'.repeat(20) }])).toBeNull();
  });

  it('builds a publication roadmap that does not treat tx submission as catalog visibility', () => {
    const txHash = `0x${'ab'.repeat(32)}` as const;
    const submitted = buildReleasePublicationRoadmap('registry', txHash);
    const catalog = buildReleasePublicationRoadmap('catalog', txHash);
    const complete = buildReleasePublicationRoadmap('complete', txHash);

    expect(submitted?.map(step => step.status)).toEqual(['complete', 'complete', 'submitted', 'upcoming']);
    const broadcast = buildReleasePublicationRoadmap('registry', undefined, { broadcastObserved: true });
    expect(broadcast?.map(step => step.status)).toEqual(['complete', 'complete', 'submitted', 'upcoming']);
    expect(broadcast?.every(step => step.txHash === undefined)).toBe(true);
    expect(buildReleasePublicationRoadmap('registry')?.[2].status).toBe('active');
    expect(catalog?.map(step => step.status)).toEqual(['complete', 'complete', 'complete', 'active']);
    expect(complete?.every(step => step.status === 'complete')).toBe(true);
  });

  it('does not claim music is saved before both assets complete', () => {
    expect(buildReleasePublicationRoadmap('assets')?.[0]).toMatchObject({
      label: 'Save your music',
      detail: 'Protect the audio and save the cover before publication.',
      status: 'active'
    });
    expect(buildReleasePublicationRoadmap('manifest')?.[0]).toMatchObject({ label: 'Music ready', status: 'complete' });
    const blocked = buildReleaseRegistrationFailureMessage({ error: 'The storage account needs attention before you retry.' });
    expect(blocked).not.toContain('so you can retry');
    expect(blocked).toContain('draft are still here.');
  });

  it('distinguishes recoverable draft failures from submitted transactions awaiting catalog evidence', () => {
    const draftFailure = buildReleaseRegistrationFailureMessage({ error: 'User rejected the request.' });
    const catalogFailure = buildReleaseRegistrationFailureMessage({
      error: 'The catalog read-back did not include this release yet.',
      submittedTxHash: `0x${'ab'.repeat(32)}`,
      registrationConfirmed: true
    });
    const submittedFailure = buildReleaseRegistrationFailureMessage({
      error: 'Timed out while waiting for transaction confirmation.',
      submittedTxHash: `0x${'cd'.repeat(32)}`
    });

    expect(draftFailure).toContain('No track was published');
    expect(draftFailure).toContain('draft are still here');
    expect(catalogFailure).toContain('publication approval was confirmed');
    expect(catalogFailure).toContain('will not call the track published');
    expect(catalogFailure).toContain('catalog');
    expect(submittedFailure).toContain('confirmation did not finish');
    expect(submittedFailure).toContain('check your account activity');
  });
});
