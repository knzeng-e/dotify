import { describe, expect, it } from 'vitest';
import { parsePublicationCapacity, publicationCapacityFeedback } from './publicationCapacity';

describe('release allowance feedback', () => {
  const release = { runtimeAddress: '0xartist', contentHash: '0xaudio' };
  const music = { account: '5'.repeat(48), genesis: '0x' + 'ab'.repeat(32) };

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
