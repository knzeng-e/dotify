import { describe, expect, it } from 'vitest';
import { normalizeReleaseDetails, releaseDetailsPreflightError } from './releaseDetails';
const valid = { title: 'Signal', artistName: 'Thot Nzeng', description: 'A song to share.' };
describe('release publication text', () => {
  it('trims text for metadata and registration without inventing an artist', () => {
    expect(normalizeReleaseDetails({ title: ' Signal ', artistName: ' Thot Nzeng ', description: ' A song to share.\n' })).toEqual(valid);
    expect(normalizeReleaseDetails({ ...valid, artistName: '  ' }).artistName).toBe('');
    expect(releaseDetailsPreflightError({ ...valid, artistName: '  ' })).toBe('Add your artist name before publishing.');
  });
  it.each(['\0', '\ud800', '\udfed'])('refuses a character that cannot reach the catalog (%j)', control => {
    expect(releaseDetailsPreflightError({ ...valid, description: 'A' + control + 'B' })).toBe('A character in the track note can’t be saved. Try retyping it.');
    expect(releaseDetailsPreflightError({ ...valid, title: 'Şarkı 🎶 · 音楽', description: 'Music\non two lines' })).toBeNull();
  });
  it.each([
    ['title', 200],
    ['artistName', 200],
    ['description', 2000]
  ] as const)('keeps %s within the manifest and UTF-8 limits', (field, limit) => {
    expect(releaseDetailsPreflightError({ ...valid, [field]: 'a'.repeat(limit) })).toBeNull();
    expect(releaseDetailsPreflightError({ ...valid, [field]: 'a'.repeat(limit + 1) })).not.toBeNull();
    expect(releaseDetailsPreflightError({ ...valid, [field]: '🎶'.repeat(limit / 2) })).toBeNull();
    expect(releaseDetailsPreflightError({ ...valid, [field]: '🎶'.repeat(limit / 2) + 'é' })).not.toBeNull();
  });
});
