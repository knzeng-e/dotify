import { Play, ShieldCheck } from 'lucide-react';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import type { Album } from './editions';
import { tierName } from './EditionReview';

export function AlbumContents({ album, play, available }: { album: Album; play?: (id: string) => void; available?: (id: string) => boolean }) {
  const t = useArtistMonthCopy();
  return (
    <ol className='edition-list'>
      {album.songs.map((song, i) => {
        const sold = album.included.includes(song.id);
        const human = song.mode === 'human-free';
        return (
          <li key={song.id}>
            <span className='edition-index'>{String(i + 1).padStart(2, '0')}</span>
            <div>
              <b>{song.title}</b>
              <small>
                {!!album.price && <span className={sold ? 'edition-in' : 'edition-out'}>{t(sold ? 'Included in the purchase' : 'Outside the purchase')}</span>}
                {human && (
                  <span className='edition-proof'>
                    <ShieldCheck size={15} aria-hidden='true' />
                    {t('Proof required · {tier}', { tier: tierName(t, song.level) })}
                  </span>
                )}
                {song.mode === 'free' && t('Free listening')}
                {song.mode === 'subscription' && t(sold ? 'Also available by subscription' : 'Listen with a subscription')}
              </small>
            </div>
            {play && (
              <button
                className='secondary-action'
                disabled={available && !available(song.id)}
                aria-label={t('Listen to {track}', { track: song.title })}
                onClick={() => play(song.id)}
              >
                <Play size={16} aria-hidden='true' />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
