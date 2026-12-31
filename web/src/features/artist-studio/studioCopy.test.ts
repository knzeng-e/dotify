import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n/language';
import { trackCountLabel } from '../../i18n/trackCount';
import { useStudioCopy } from '../../i18n/studioViews';
import { publicationTiming } from './PublicationClock';
import {
  buildReleasePublicationRoadmap,
  buildReleaseRegistrationFailureMessage,
  buildReleaseValueFlowRows,
  coverUploadIssue,
  listeningPriceDraft
} from './releaseForm';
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

  it('distinguishes the public cover from encrypted audio', () => {
    const detail = buildReleasePublicationRoadmap('manifest')?.[0].detail ?? '';
    expect(en.known(detail)).toBe('Your audio is encrypted. Cover art is public.');
    expect(fr.known(detail)).toBe('Ton son est chiffré. La pochette est publique.');
  });

  it('explains which details become public before an approval or a correction', () => {
    expect(fr('Dotify makes the track details and full cover public before you approve the track.')).toBe(
      'Dotify rend publics les détails du titre et la pochette entière avant ta validation.'
    );
    expect(fr('Dotify makes the track details public before you approve the track.')).toBe('Dotify rend publics les détails du titre avant ta validation.');
    expect(fr('Saving makes your corrections public before you approve the catalog update.')).toBe(
      'Tes corrections deviennent publiques dès l’envoi, avant que tu valides la mise à jour du catalogue.'
    );
    setLanguage('fr');
    const storage = 'Storage could not confirm this asset. Your draft is safe. Please contact the Dotify operator before retrying.';
    expect(buildReleaseRegistrationFailureMessage({ error: storage })).toContain('sans envoyer le fichier original');
    expect(coverUploadIssue(storage)).toBeNull();
  });

  it('keeps a reserved cover separate from replaceable input errors', () => {
    const error = 'This cover doesn’t match the one already reserved for this track. Keep your draft and contact Dotify before trying again.';
    expect(coverUploadIssue(error)).toBeNull();
    expect(buildReleaseRegistrationFailureMessage({ error })).toContain('contact Dotify');
    setLanguage('fr');
    expect(buildReleaseRegistrationFailureMessage({ error })).toContain('Garde ton brouillon et contacte Dotify');
    expect(coverUploadIssue(error)).toBeNull();
  });

  it('guides an artist back to the cover alone when the server rejects an animation', () => {
    const error = 'Animated covers are not supported. Save the frame you want to share as a still image.';
    expect(buildReleaseRegistrationFailureMessage({ error })).toContain('Save one frame as a JPEG or PNG and replace just the cover in Music.');
    setLanguage('fr');
    const message = buildReleaseRegistrationFailureMessage({ error });
    expect(message).toContain('Ta musique et ton brouillon sont conservés.');
    expect(message).toContain('Cette pochette est animée.');
    expect(message).toContain('JPEG ou PNG');
    expect(message).toContain('remplace seulement la pochette dans Musique');
    expect(message).toContain(coverUploadIssue(error));
    expect(fr('Replace cover')).toBe('Remplacer la pochette');
  });

  it.each([
    ['Choose a still WebP or GIF up to 6 megapixels, or export the cover as a JPEG or PNG.', '6 mégapixels'],
    ['Choose a cover up to 16 megapixels, or export it as a standard JPEG or 8-bit PNG.', '16 mégapixels'],
    ['Choose a valid still JPEG or PNG up to 40 megapixels, or a still WebP or GIF up to 6 megapixels.', '40 mégapixels'],
    ['The prepared cover exceeds 5 MiB. Choose a smaller image and try again.', 'Après préparation, la pochette dépasse 5 Mio'],
    ['A cover preview exceeds 1 MiB. Choose a smaller image and try again.', 'image plus petite'],
    ['Received bytes are not a supported cover image.', 'image fixe JPEG ou PNG']
  ])('explains a cover rejection in the selected language for %s', (error, reason) => {
    expect(coverUploadIssue(error)).toContain('Music');
    setLanguage('fr');
    expect(coverUploadIssue(error)).toContain(reason);
    expect(coverUploadIssue(error)).toContain('Musique');
  });

  it('does not ask for a different cover on unrelated service failures', () => {
    expect(coverUploadIssue('The cover could not be saved because storage is unavailable. Your draft is safe; try again later.')).toBeNull();
    expect(coverUploadIssue('User rejected the request.')).toBeNull();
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
