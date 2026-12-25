import { describe, expect, it } from 'vitest';
import { parsePublicationCapacity, publicationCapacityFeedback } from './publicationCapacity';

describe('release allowance feedback', () => {
  const release = { runtimeAddress: '0xartist', contentHash: '0xaudio' };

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
