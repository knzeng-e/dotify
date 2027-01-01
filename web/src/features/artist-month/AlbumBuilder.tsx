import { useState } from 'react';
import { ArrowDown, ArrowUp, Disc3 } from 'lucide-react';
import { useArtistMonthCopy, localizedMonthStatus } from '../../i18n/artistMonth';
import { amount, type Offer } from './month';
import { cash, useOperation, toggle } from './controls';
import { albumEligible, compose, publishAlbum, type Album } from './editions';
import { currentOffer, proofLabel, Sheet } from './EditionReview';
import { AlbumContents } from './AlbumContents';

function Options({ offer }: { offer: Offer }) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  const [price, setPrice] = useState(offer.extensionPrice ? (offer.extensionPrice / 100).toFixed(2) : '');
  const [benefit, setBenefit] = useState(offer.holderOffer ?? '');
  const [event, setEvent] = useState(offer.holderUse === 'event');
  const [nextEvent, setNextEvent] = useState(false);
  return (
    <details className='release-terms'>
      <summary>{t('Holder offers')}</summary>
      <div className='month-line'>
        <label>
          {t('Offer for all your copies')}
          <input
            className='field'
            maxLength={120}
            placeholder={t('Example · a special concert price')}
            value={benefit}
            onChange={e => setBenefit(e.target.value)}
          />
        </label>
        <label>
          {t('Extension price per track in CASH')}
          <input className='field' autoComplete='off' inputMode='decimal' value={price} onChange={e => setPrice(e.target.value)} />
        </label>
      </div>
      <small>{t('Leave blank to turn off extensions.')}</small>
      {benefit.trim() && (
        <>
          <label>
            {t('When can it be used?')}
            <select
              className='field'
              value={event ? 'event' : 'standing'}
              onChange={e => {
                setEvent(e.target.value === 'event');
                setNextEvent(false);
              }}
            >
              <option value='standing'>{t('While you hold the copy')}</option>
              <option value='event'>{t('Once per copy for this event')}</option>
            </select>
          </label>
          {event && !!offer.holderEvent && (
            <label className='benefit-reset'>
              <input type='checkbox' checked={nextEvent} onChange={e => setNextEvent(e.target.checked)} />
              {t('New event · give each copy one fresh entry')}
            </label>
          )}
        </>
      )}
      <div>
        <button
          className='secondary-action'
          onClick={() => {
            if (
              run(s => {
                const current = currentOffer(s, offer);
                if (current.revision !== offer.revision) throw Error('Check this offer again.');
                if (price.trim() && !amount(price)) throw Error('Check the extension price.');
                current.extensionPrice = amount(price);
                current.holderOffer = benefit.trim();
                if (benefit.trim()) {
                  current.holderUse = event ? 'event' : 'standing';
                  if (event && (!current.holderEvent || nextEvent)) current.holderEvent = (current.holderEvent ?? 0) + 1;
                }
                current.revision++;
              }, 'Holder options saved.')
            )
              setNextEvent(false);
          }}
        >
          {t('Save holder options')}
        </button>
      </div>
      {status}
    </details>
  );
}
export function AlbumBuilder({ offer }: { offer: Offer }) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [sold, setSold] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [review, setReview] = useState<Album>();
  // A track can become free or be withdrawn while the album stays open.
  // Never send a hidden selection to the preview or revive it on a later edit.
  const available = sold.filter(id => offer.releases.some(r => r.id === id && r.active && albumEligible(r)));
  if (sold.length !== available.length) setSold(available);
  const ordered = [...ids.map(id => offer.releases.find(r => r.id === id)!), ...offer.releases.filter(r => !ids.includes(r.id) && r.active)].filter(Boolean);
  function move(i: number, by: number) {
    const next = ids.slice();
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setIds(next);
  }
  function preview() {
    try {
      if (price.trim() && !amount(price)) throw Error('Check the album price.');
      setReview(compose(offer, name, ids, amount(price), amount(price) ? sold : []));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <details className='release-terms album-builder'>
        <summary>
          <span>
            <Disc3 size={18} aria-hidden='true' /> {t('Build an album')}
          </span>
        </summary>
        <p>{t('Choose the running order, then what the purchase includes.')}</p>
        <div className='month-line'>
          <label>
            {t('Album title')}
            <input className='field' maxLength={120} value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label>
            {t('Album price in CASH')}
            <input
              className='field'
              inputMode='decimal'
              value={price}
              onChange={e => {
                const next = e.target.value;
                if (!next.trim()) setSold([]);
                setPrice(next);
                setError('');
              }}
            />
          </label>
        </div>
        <small>{t(amount(price) ? 'Choose which tracks buyers can download.' : 'Albums without a price are for listening only.')}</small>
        {ordered.map((r, i) => {
          const chosen = ids.includes(r.id);
          return (
            <div key={r.id} className='album-song'>
              <div>
                <label>
                  <input
                    type='checkbox'
                    checked={chosen}
                    aria-label={t('Add {track} to the album', { track: r.title })}
                    disabled={!chosen && !r.active}
                    onChange={() => {
                      setIds(toggle(ids, r.id));
                      if (chosen) setSold(sold.filter(id => id !== r.id));
                      setError('');
                    }}
                  />
                  {chosen && <span className='edition-index'>{i + 1}</span>}
                  {r.title}
                </label>
                {chosen && r.active && !!amount(price) && albumEligible(r) && (
                  <label className='album-check'>
                    <input
                      type='checkbox'
                      checked={sold.includes(r.id)}
                      aria-label={t('Include {track} in the purchase', { track: r.title })}
                      onChange={() => {
                        setSold(toggle(sold, r.id));
                        setError('');
                      }}
                    />
                    {t('Include in purchase')}
                  </label>
                )}
                {chosen && (
                  <small>
                    {!r.active
                      ? t('Currently unavailable')
                      : r.mode === 'human-free'
                        ? proofLabel(t, r.level)
                        : r.mode === 'free'
                          ? t('Free listening')
                          : r.mode === 'subscription'
                            ? t('Listen with a subscription')
                            : ''}
                  </small>
                )}
              </div>
              {chosen && (
                <span className='order-buttons'>
                  {[-1, 1].map(by => {
                    const Arrow = by < 0 ? ArrowUp : ArrowDown;
                    return (
                      <button
                        key={by}
                        className='secondary-action'
                        disabled={i + by < 0 || i + by >= ids.length}
                        aria-label={t(by < 0 ? 'Move {track} up' : 'Move {track} down', { track: r.title })}
                        onClick={() => move(i, by)}
                      >
                        <Arrow size={16} aria-hidden='true' />
                      </button>
                    );
                  })}
                </span>
              )}
            </div>
          );
        })}
        <button className='choice-action' aria-haspopup='dialog' onClick={preview}>
          {t('Preview album')}
        </button>
        {error && <p role='alert'>{localizedMonthStatus(t, error)}</p>}
        {review ? (
          <Sheet title={review.title} close={() => setReview(undefined)}>
            <strong className='edition-summary'>
              {offer.name} · {review.price ? cash(review.price) : t('Listening only')}
            </strong>
            <AlbumContents album={review} offer={offer} />
            {review.price > 0 && <p>{t('Each copy allows 4 downloads per included track. The balance follows the copy.')}</p>}
            {status}
            <button
              className='choice-action'
              onClick={() => {
                if (run(s => publishAlbum(currentOffer(s, offer), review), 'Album published in the rehearsal.')) {
                  setName('');
                  setIds([]);
                  setSold([]);
                  setPrice('');
                  setReview(undefined);
                }
              }}
            >
              {t('Publish this album')}
            </button>
          </Sheet>
        ) : (
          status
        )}
      </details>
      {offer.albums?.map(a => (
        <p key={a.id}>
          {a.title} · {t('Album · {count} tracks', { count: a.songs.length })} · {a.price ? cash(a.price) : t('Listening only')}
        </p>
      ))}
      <Options offer={offer} />
    </>
  );
}
