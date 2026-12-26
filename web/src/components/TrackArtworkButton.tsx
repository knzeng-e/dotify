import { useCatalogCopy } from '../i18n/catalog';
import { ArrowRight, Play } from 'lucide-react';
import { memo } from 'react';
import { useLibraryPlayback } from '../app/providers/LibraryPlayback';
import { CoverImage } from './CoverImage';
import type { CatalogTrack } from '../shared/types';

// Parent cards can still update for Room presence, search and access checks.
// Preserve the image work when those updates do not change the cover.
const Artwork = memo(CoverImage);

// One listening affordance for every cover. Protected releases still open their
// terms and room guests inspect details; the icon never grants access itself.
export function TrackArtworkButton({
  track,
  canPlay,
  onActivate,
  onIntent,
  target,
  accessCue
}: {
  track: CatalogTrack;
  canPlay: boolean;
  onActivate: () => void;
  onIntent?: () => void;
  target?: string;
  accessCue?: string;
}) {
  const t = useCatalogCopy();
  const { pausedTrackProgress } = useLibraryPlayback();
  const progress = canPlay && pausedTrackProgress?.trackId === track.id ? pausedTrackProgress.percent : null;
  return (
    <button
      className='track-artwork-button'
      type='button'
      onClick={onActivate}
      onPointerEnter={onIntent}
      onPointerDown={onIntent}
      onFocus={onIntent}
      data-catalog-target={target}
      data-testid='track-artwork-action'
      aria-label={[
        t(canPlay ? 'Play {title} by {artist}' : 'View listening options for {title} by {artist}', { title: track.title, artist: track.artist }),
        accessCue,
        progress !== null && t('resume paused listening')
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <Artwork className='catalogue-cover' src={track.imageRef} alt='' fallbackLabel={track.title} loading='lazy' sizes='(max-width: 520px) 42vw, 190px' />
      {progress !== null && (
        <span className='track-artwork-progress' data-testid='track-resume-progress' aria-hidden='true'>
          <span style={{ width: `${progress}%` }} />
        </span>
      )}
      <span className='track-artwork-action' aria-hidden='true'>
        {canPlay ? <Play size={24} fill='currentColor' /> : <ArrowRight size={24} />}
      </span>
    </button>
  );
}
