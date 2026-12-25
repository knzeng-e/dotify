import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACK_TITLE, nextTitleFromUpload, uploadStatusMessage } from './uploadModel';

describe('nextTitleFromUpload', () => {
  it('derives the title from the filename while still the placeholder', () => {
    expect(nextTitleFromUpload(DEFAULT_TRACK_TITLE, 'My Song.wav')).toBe('My Song');
  });

  it('keeps an artist-provided title', () => {
    expect(nextTitleFromUpload('Real Title', 'My Song.wav')).toBe('Real Title');
  });
});

describe('uploadStatusMessage', () => {
  it('returns audio phase messages', () => {
    expect(uploadStatusMessage('audio', 'preparing')).toBe('Hashing audio');
    expect(uploadStatusMessage('audio', 'uploaded')).toBe('Audio ready - protected and saved');
    expect(uploadStatusMessage('audio', 'failed')).toBe('Audio ready - secure save needs retrying when you publish');
  });

  it('returns cover phase messages', () => {
    expect(uploadStatusMessage('cover', 'preparing')).toBe('Preparing cover image');
    expect(uploadStatusMessage('cover', 'uploaded')).toBe('Cover ready - saved');
  });
});
