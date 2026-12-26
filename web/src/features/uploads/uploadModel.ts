// Studio owns unpublished files. These helpers derive the suggested title
// and the upload status shown to the artist.
import { stripExtension } from '../../shared/utils/format';

/** Placeholder title for a fresh release before the artist names it. */
export const DEFAULT_TRACK_TITLE = 'Untitled jam';

/**
 * Title to use after picking an audio file: derive from the filename only while
 * the title is still the untouched placeholder, otherwise keep the artist's text.
 */
export function nextTitleFromUpload(currentTitle: string, fileName: string): string {
  return currentTitle.trim() === DEFAULT_TRACK_TITLE ? stripExtension(fileName) : currentTitle;
}

export type UploadAssetKind = 'audio' | 'cover';
export type UploadPhase = 'preparing' | 'uploading' | 'uploaded' | 'failed';

const UPLOAD_STATUS: Record<UploadAssetKind, Record<UploadPhase, string>> = {
  audio: {
    preparing: 'Hashing audio',
    uploading: 'Audio ready - saving securely...',
    uploaded: 'Audio ready - protected and saved',
    failed: 'Audio ready - secure save needs retrying when you publish'
  },
  cover: {
    preparing: 'Preparing cover image',
    uploading: 'Cover ready - saving...',
    uploaded: 'Cover ready - saved',
    failed: 'Cover ready - save needs retrying when you publish'
  }
};

/** Human-readable status for an asset upload phase (drives the rights-status line). */
export function uploadStatusMessage(kind: UploadAssetKind, phase: UploadPhase): string {
  return UPLOAD_STATUS[kind][phase];
}
