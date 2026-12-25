import { useCatalogCopy } from '../i18n/catalog';
import { ArrowRight, Play, Trash2 } from 'lucide-react';
import { CoverImage } from './CoverImage';
import type { CatalogTerms } from '../features/catalog/listeningTerms';
import type { CatalogTrack } from '../shared/types';

export function RecentListening({
  tracks,
  terms,
  onPlay,
  onOpen,
  onClear
}: {
  tracks: CatalogTrack[];
  terms: CatalogTerms;
  onPlay: (track: CatalogTrack) => void;
  onOpen: (track: CatalogTrack) => void;
  onClear: () => void;
}) {
  const t = useCatalogCopy();
  if (!tracks.length) return null;
  return (
    <section className='recent-listening' aria-labelledby='recent-listening-title'>
      <div className='section-heading'>
        <h2 id='recent-listening-title'>{t('Recently played')}</h2>
        <button className='icon-action' type='button' onClick={onClear} aria-label={t('Clear recent listening')} title={t('Clear recent listening')}>
          <Trash2 size={18} />
        </button>
      </div>
      <div className='recent-listening-rail' role='region' aria-label={t('Recent listening')} tabIndex={0}>
        {tracks.map(track => (
          <button
            key={track.id}
            className='recent-listening-track'
            type='button'
            aria-label={[
              t(terms[track.id].canPlay ? 'Replay {title} by {artist}' : 'View listening options for {title} by {artist}', {
                title: track.title,
                artist: track.artist
              }),
              terms[track.id].ownRelease && t('Your release')
            ]
              .filter(Boolean)
              .join(', ')}
            onClick={() => {
              if (terms[track.id].canPlay) onPlay(track);
              else onOpen(track);
            }}
          >
            <span className='recent-listening-art'>
              <CoverImage src={track.imageRef} alt='' fallbackLabel={track.title} />
              {terms[track.id].canPlay ? <Play size={24} fill='currentColor' /> : <ArrowRight size={24} />}
            </span>
            <strong>{track.title}</strong>
            <span>{track.artist}</span>
            {terms[track.id].ownRelease && (
              <small className='catalogue-card-access' data-access='open'>
                {t('Your release')}
              </small>
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
