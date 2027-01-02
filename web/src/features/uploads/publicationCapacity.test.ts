import { describe, expect, it } from 'vitest';
import { useStudioCopy } from '../../i18n/studio';
import { parsePublicationCapacity, PublicationCapacityError, publicationCapacityFeedback } from './publicationCapacity';

describe('release allowance feedback', () => {
  const release = { runtimeAddress: '0xartist', contentHash: '0xaudio' };
  const music = { account: '5'.repeat(48), genesis: '0x' + 'ab'.repeat(32) };

  it('explains an unavailable check in both languages without sharing the draft or requesting a refill', () => {
    const error = new PublicationCapacityError({ kind: 'preflight-unavailable' });
    const feedback = publicationCapacityFeedback(error, release);
    expect(feedback).toEqual({
      title: 'Dotify couldn’t check available space',
      message: 'Your audio file wasn’t sent this time. Keep this draft open and try again in a moment.'
    });
    const fr = useStudioCopy.forLanguage('fr');
    expect(fr.known(feedback.title)).toBe('Dotify n’a pas pu vérifier l’espace disponible');
    expect(fr.known(feedback.message)).toBe('Ton fichier audio n’a pas été envoyé cette fois-ci. Garde ce brouillon ouvert et réessaie dans un instant.');
  });

  it('acknowledges an earlier transfer if checking the next one fails', () => {
    const feedback = publicationCapacityFeedback(new PublicationCapacityError({ kind: 'preflight-unavailable' }), { ...release, audioSent: true });
    expect(feedback.message).toBe('A previous audio transfer started. Keep this draft open and try again in a moment.');
    expect(useStudioCopy.forLanguage('fr').known(feedback.message)).toBe(
      'Un premier envoi de l’audio a commencé. Garde ce brouillon ouvert et réessaie dans un instant.'
    );
  });

  it('never infers that audio was not sent from a capacity response alone', () => {
    expect(parsePublicationCapacity({ kind: 'preflight-unavailable', ...music })).toBeNull();
  });

  it('still identifies a confirmed temporary upload limit', () => {
    const feedback = publicationCapacityFeedback(new PublicationCapacityError({ kind: 'upload-window' }), release);
    expect(feedback.title).toBe('The upload limit has been reached');
    expect(feedback.message).toContain('The temporary upload limit will reset');
  });

  it('identifies the music writer without encouraging the artist to fund a wallet or sharing the draft', () => {
    const error = parsePublicationCapacity({ kind: 'bulletin-authorization', ...music, minimumExpiryBlock: 2300000 })!;
    const feedback = publicationCapacityFeedback(error, release);
    expect(feedback.title).toBe('Music storage needs authorization');
    expect(feedback.message).toContain('Your wallet needs no top-up');
    expect(feedback.facts).toHaveLength(1);
    const copy = feedback.facts?.[0].copyValue;
    expect(copy).toContain('Dotify Bulletin music storage request');
    expect(copy).toContain(music.account);
    expect(copy).toContain('Authorization expiry: 2300000');
    expect(copy).not.toMatch(/0xartist|0xaudio/);
    expect(feedback.technicalFacts).toContainEqual(expect.objectContaining({ label: 'Music storage account', value: music.account }));
  });

  it('does not present a shortfall on prior obligations as the cost of this track', () => {
    const error = parsePublicationCapacity({ kind: 'bulletin-quota', ...music, retainedOnly: true, transactions: 0, storageBytes: '0', renewalBytes: '4096' })!;
    const feedback = publicationCapacityFeedback(error, release);
    expect(feedback.message).toContain('earlier tracks first');
    expect(feedback.facts?.[0].copyValue).toContain('Extra renewal bytes: 4096');
    expect(feedback.facts?.[0].copyValue).not.toContain('Extra storage bytes');
  });

  it('distinguishes an exhausted artist allowance from the shared publisher limit', () => {
    const artist = parsePublicationCapacity({ kind: 'release-slots', scope: 'artist' })!;
    const global = parsePublicationCapacity({ kind: 'release-slots' })!;
    const feedback = publicationCapacityFeedback(artist, release);

    expect(feedback.title).toBe('Your artist account has reached its track limit');
    expect(feedback.message).toContain('Keep this draft');
    expect(feedback.facts?.[0]?.copyValue).toContain('Dotify artist release allowance request');
    expect(feedback.facts?.[0]?.copyValue).toContain('Audio fingerprint: 0xaudio');
    expect(publicationCapacityFeedback(global, release).title).toBe('No space for new tracks');
  });
});
