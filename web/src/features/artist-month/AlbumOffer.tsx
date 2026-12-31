import { useState } from 'react';
import { Check, Disc3 } from 'lucide-react';
import { useArtistMonthCopy, localizedMonthStatus } from '../../i18n/artistMonth';
import { type Offer } from './month';
import { cash, useOperation } from './controls';
import { buyAlbum, copies, hasProof, listed, proofFor, reviewAlbum, type Album } from './editions';
import { artistPortrait, type Pilot } from './pilot';
import { CopyTerms, currentOffer, Payment, ProofTest, Sheet } from './EditionReview';
import { AlbumContents } from './AlbumContents';

export function AlbumOffer({ album, offer, state, play }: { album: Album; offer: Offer; state: Pilot; play: (id: string) => void }) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  const { book } = state;
  const [review, setReview] = useState<ReturnType<typeof reviewAlbum>>();
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');
  const owned = copies(book, offer).some(c => c.edition === album.id);
  const needed = review?.tracks.reduce<0 | 1 | 2>((n, s) => (proofFor(s) > n ? proofFor(s) : n), 0) ?? 0;
  const locked = review?.tracks.filter(s => !hasProof(book, proofFor(s))) ?? [];
  function preview() {
    try {
      setAccepted(false);
      setReview(reviewAlbum(book, offer, album.id));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className='artist-month album-offer'>
      <div className='album-cover'>
        <img alt='' src={artistPortrait(offer.artist)} />
        <div>
          <p className='eyebrow'>
            <Disc3 aria-hidden='true' size={16} /> {t('Album · {count} tracks', { count: album.songs.length })}
          </p>
          <h3>{album.title}</h3>
          <p>{offer.name}</p>
        </div>
      </div>
      <div className='album-choices'>
        <AlbumContents album={album} offer={offer} play={play} />
        {!album.price ? (
          <p>{t('Listening only')}</p>
        ) : owned ? (
          <strong>
            <Check size={16} aria-hidden='true' /> {t('Owned · You → My copies')}
          </strong>
        ) : listed(offer, album) ? (
          <button className='choice-action' aria-haspopup='dialog' onClick={preview}>
            {t('Review album · {amount}', { amount: cash(album.price) })}
          </button>
        ) : (
          <p>{t('Sales paused')}</p>
        )}
        {error && <p role='alert'>{localizedMonthStatus(t, error)}</p>}
      </div>
      {review && (
        <Sheet title={review.album.title} close={() => setReview(undefined)}>
          <strong className='edition-summary'>
            {offer.name} · {cash(review.album.price)}
          </strong>
          <AlbumContents album={review.album} offer={offer} />
          {needed === 0 ? null : !locked.length ? (
            <strong>{t('Verified in this rehearsal')}</strong>
          ) : (
            <>
              <p className='edition-notice'>
                {t('To play or download {titles}, each holder needs their own proof.', {
                  titles: locked.map(s => t('“{title}”', { title: s.title })).join(', ')
                })}
              </p>
              <ProofTest before level={needed} />
              <label className='proof-later'>
                <input type='checkbox' checked={accepted} onChange={e => setAccepted(e.target.checked)} />
                {t(locked.length === 1 ? 'I’ll verify later. This track stays locked until then.' : 'I’ll verify later. These tracks stay locked until then.')}
              </label>
            </>
          )}
          {!!review.existing.length && (
            <p>
              {t('Already in your collection · {tracks}. The full price still applies.', {
                tracks: review.tracks
                  .filter(r => review.existing.includes(r.id))
                  .map(r => r.title)
                  .join(', ')
              })}
            </p>
          )}
          <CopyTerms />
          {status}
          {(hasProof(book, needed) || accepted) && (
            <Payment
              book={book}
              price={review.album.price}
              recipient={review.recipient}
              confirm={() => {
                if (run(s => buyAlbum(s.book, currentOffer(s, offer), review, accepted && locked.length > 0))) setReview(undefined);
              }}
            />
          )}
        </Sheet>
      )}
    </section>
  );
}
