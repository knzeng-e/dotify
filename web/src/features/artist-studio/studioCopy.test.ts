import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n/language';
import { trackCountLabel } from '../../i18n/trackCount';
import { useStudioCopy } from '../../i18n/studioViews';
import { publicationTiming } from './PublicationClock';
import { buildReleasePublicationRoadmap, buildReleaseRegistrationFailureMessage, buildReleaseValueFlowRows, listeningPriceDraft } from './releaseForm';
import { publicationCapacityFeedback, PublicationCapacityError } from '../uploads/publicationCapacity';
import { AUDIO_PREPARATION_LABELS } from '../uploads/streamingPreparation';
import { uploadStatusMessage } from '../uploads/uploadModel';

const fr = useStudioCopy.forLanguage('fr');
const en = useStudioCopy.forLanguage('en');

afterEach(() => setLanguage('en'));

describe('Studio language', () => {
  it('uses the selected language for an empty catalog too', () => {
    expect([0, 1, 2].map(count => trackCountLabel(fr, count))).toEqual(['0 titre', '1 titre', '2 titres']);
    expect([0, 1, 2].map(count => trackCountLabel(en, count))).toEqual(['0 tracks', '1 track', '2 tracks']);
  });

  it('names the recording separately from its original release and its publication status', () => {
    expect(fr('Tracks')).toBe('Titres');
    expect(fr('Publish a track')).toBe('Publier un titre');
    expect(fr('Original release date')).toBe('Date de sortie d’origine');
    expect(fr('Album track')).toBe('Titre d’album');
    expect(fr('Track published')).toBe('Titre publié');
    expect(fr('Your track')).toBe('Ton titre');
  });

  it('translates the next read, never the time of release', () => {
    const check = { approvedAt: 0, next: 15_000 };
    expect(publicationTiming(check, 5_000, fr)).toEqual({ elapsed: '0:05', label: 'Vérification dans 10 s' });
    expect(publicationTiming(check, 5_000, en)).toEqual({ elapsed: '0:05', label: 'Next check in 10s' });
    expect(fr('View publication status: {title}', { title: fr('Publication approved') })).toBe('Suivre la publication · Publication approuvée');
    expect(fr('Tip · {title}', { title: 'Music {title}' })).toBe('Pourboire · Music {title}');
  });

  it('preserves artist labels and exact prices in either language', () => {
    const entry = {
      accessMode: 'classic' as const,
      artistRecipient: '0x1111111111111111111111111111111111111111',
      primaryBps: 7500,
      additionalSplits: [{ id: 'producer', label: 'Music', recipient: '0x2222222222222222222222222222222222222222', bps: 2500 }]
    };
    const price = listeningPriceDraft('classic', '0.123456789012345678', 'PAS');
    expect(price.amount).toBe(123456789012345678n);
    setLanguage('fr');
    expect(buildReleaseValueFlowRows(entry)).toEqual([
      { label: 'Tu reçois', value: '75%' },
      { label: 'Music', value: '25% des revenus' }
    ]);
    expect(listeningPriceDraft('classic', '0.123456789012345678', 'PAS')).toEqual(price);
    expect(listeningPriceDraft('classic', '0', 'PAS').error).toContain('Indique un prix supérieur à 0 PAS');
    setLanguage('en');
    expect(buildReleaseValueFlowRows(entry)[1]).toEqual({ label: 'Music', value: '25% of revenue' });
  });

  it('covers the full preparation and publication checklist', () => {
    const labels = [
      ...Object.values(AUDIO_PREPARATION_LABELS),
      ...(['audio', 'cover'] as const).flatMap(kind =>
        (['preparing', 'uploading', 'uploaded', 'failed'] as const).map(phase => uploadStatusMessage(kind, phase))
      ),
      ...(['assets', 'complete'] as const).flatMap(stage => (buildReleasePublicationRoadmap(stage) ?? []).flatMap(step => [step.label, step.detail]))
    ];
    for (const label of labels) expect(fr.known(label), label).not.toBe(label);
  });

  it('explains a paused publication in French and preserves technical values for the operator', () => {
    setLanguage('fr');
    const failed = buildReleaseRegistrationFailureMessage({
      error: 'Publishing is not enabled for this audio yet. Your draft is safe. Please contact the Dotify operator before trying again.'
    });
    expect(failed).toContain('Ton brouillon est conservé');
    const details = publicationCapacityFeedback(new PublicationCapacityError({ kind: 'release-slots', scope: 'artist' }), {
      runtimeAddress: '0xartist',
      contentHash: '0xtrack'
    });
    expect(fr.known(details.title)).toContain('Limite de titres');
    expect(fr.known(details.message)).toContain('compte artiste');
    expect(details.facts?.[0].copyValue).toContain('Artist space: 0xartist');
    expect(details.facts?.[0].copyValue).toContain('Audio fingerprint: 0xtrack');
  });
});
