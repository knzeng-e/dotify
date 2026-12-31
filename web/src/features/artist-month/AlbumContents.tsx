import { Play, ShieldCheck } from 'lucide-react';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { albumTrackConditions, type Album } from './editions';
import type { Offer } from './month';
import { proofLabel } from './EditionReview';

export function AlbumContents({ album, offer, play }: { album: Album; offer: Offer; play?: (id: string) => void }) {
  const t = useArtistMonthCopy();
  return (
    <ol className='edition-list'>
      {album.songs.map((song, i) => {
        const { sold, active, mode, proof } = albumTrackConditions(offer, album, song);
        return (
          <li key={song.id}>
            <span className='edition-index'>{String(i + 1).padStart(2, '0')}</span>
            <div>
              <b>{song.title}</b>
              <small>
                {!!album.price && <span className={sold ? 'edition-in' : 'edition-out'}>{t(sold ? 'Included in the purchase' : 'Outside the purchase')}</span>}
                {!active && t('Currently unavailable')}
                {active && proof !== 0 && (
                  <span className='edition-proof'>
                    <ShieldCheck size={15} aria-hidden='true' />
                    {proofLabel(t, proof)}
                  </span>
                )}
                {mode === 'free' && t('Free listening')}
                {mode === 'subscription' && t(sold ? 'Also available by subscription' : 'Listen with a subscription')}
                {!sold && mode === 'classic' && t('Single purchase')}
              </small>
            </div>
            {play && (
              <button className='secondary-action' disabled={!active} aria-label={t('Listen to {track}', { track: song.title })} onClick={() => play(song.id)}>
                <Play size={16} aria-hidden='true' />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
