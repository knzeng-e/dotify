import { useArtistMonthCopy, localizedMonthStatus } from '../../i18n/artistMonth';
import { useState } from 'react';
import { ArrowUpRight, BadgeCheck, Check, ChevronRight, Plus, ShieldCheck } from 'lucide-react';
import { AlbumOffer } from './AlbumOffer';
import { listeningProof, ownedListening } from './editions';
import { useTransferCopy } from './transferCopy';
import { currentOffer } from './EditionReview';
import { ReviewDialog, type Review } from './ReviewDialog';
import { SubscriptionCoverage } from './SubscriptionCoverage';
import type { CatalogTrack } from '../../shared/types';
import { access, activate, copyOrigin, forSale, hasPurchase, periods, quote, reconcile, reviewSingle, type Offer, type Release } from './month';
import { pilotNow, usePilot, type Pilot } from './pilot';
import { cash, toggle, useOperation } from './controls';
import './month.css';

export function ArtistMonth({ artist, play }: { artist: string; play: (id: string) => void }) {
  const state = usePilot();
  const offer = state?.offers.find(o => o.artist === artist);
  return state && offer ? (
    <>
      <ArtistOffer key={artist + state.book.payer} state={state} offer={offer} />
      {offer.albums?.map(a => (
        <AlbumOffer key={a.id + state.book.payer} state={state} offer={offer} album={a} play={id => play(offer.runtime + ':' + id)} />
      ))}
    </>
  ) : null;
}

export function TrackOffer({ track }: { track: CatalogTrack }) {
  const copy = useArtistMonthCopy();
  const state = usePilot();
  const offer = state?.offers.find(o => o.artist === track.artistAddress && track.id === o.runtime + ':' + track.hash);
  const release = offer?.releases.find(r => r.id === track.hash && r.active);
  if (!state || !offer || !release) return <p role='status'>{copy('This track is unavailable.')}</p>;
  return <ArtistOffer key={state.book.payer} state={state} offer={offer} track={release} />;
}

// The player and artist page share the same review, confirmation and recovery path.
function ArtistOffer({ state, offer, track }: { state: Pilot; offer: Offer; track?: Release }) {
  const copy = useArtistMonthCopy();
  const transfer = useTransferCopy();
  const { run, status } = useOperation();
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState('');
  const { book } = state;
  const now = pilotNow();
  const last = periods(book, offer).slice(-1)[0];
  const covered = last?.status === 'active' && now < last.end;
  const following = state.following.includes(offer.artist);
  const included = offer.releases.filter(r => r.active && r.mode === 'subscription');
  const pending = last && last.status !== 'active';
  const trackProof = track && listeningProof(book, offer, track);
  const inspectMonth = () => {
    try {
      setReview({ kind: 'month', terms: quote(book, offer, pilotNow()) });
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const monthAction = pending ? (
    <button
      className='choice-action'
      onClick={() =>
        run((s, t) => {
          if (last.status === 'pending') reconcile(s.book, { ...last, finality: 'final' });
          else activate(s.book, currentOffer(s, offer), last.id, t);
        })
      }
    >
      {last.status === 'pending' ? copy('Check payment') : copy('Verify access')} <ChevronRight size={16} aria-hidden='true' />
    </button>
  ) : (
    <button
      className='choice-action'
      aria-haspopup='dialog'
      disabled={!included.length || !offer.split.accepted || (covered && last.start > now)}
      onClick={inspectMonth}
    >
      {track ? copy('One month · {price}', { price: cash(offer.price) }) : covered ? copy('Renew for one month') : copy('Subscribe for one month')}
      <ArrowUpRight size={17} aria-hidden='true' />
    </button>
  );

  const trackAction = (item: Release) => {
    const level = listeningProof(book, offer, item);
    const proof = level > 0;
    return (
      <button
        className={track && track.mode !== 'subscription' ? 'choice-action' : 'choice-action choice-alternate'}
        aria-haspopup='dialog'
        onClick={() => {
          try {
            setReview(level ? { kind: 'proof', release: item, level, payer: book.payer, revision: offer.revision } : reviewSingle(book, offer, item.id));
            setError('');
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        {proof
          ? track || item.mode !== 'human-free'
            ? copy('Verify access')
            : copy('Verify for free')
          : copy(track ? 'Buy · {price}' : 'Buy {title} · {price}', { title: item.title, price: cash(item.price) })}
        {proof ? <ShieldCheck size={17} aria-hidden='true' /> : <ArrowUpRight size={17} aria-hidden='true' />}
      </button>
    );
  };
  const paymentStatus = pending && (
    <p role='status'>
      {last.status === 'pending' ? copy('Payment pending. Check the same request.') : copy('Payment received. Verify access to start listening.')}
    </p>
  );
  const free = offer.releases.filter(r => r.active && r.mode === 'free');
  const entries = offer.releases.filter(r => r.active && (forSale(r) || hasPurchase(book, offer, r) || r.mode === 'human-free'));
  return (
    <>
      {track ? (
        <div className='listening-choice' data-testid='locked-player-state'>
          <div>
            <strong data-testid='player-access-price'>
              {trackProof
                ? copy(track.mode === 'human-free' ? 'Free with verification' : 'Verify to listen with your copy')
                : track.mode === 'classic'
                  ? copy('Keep this track')
                  : forSale(track)
                    ? copy('Choose how to listen')
                    : copy('A month with {artist}', { artist: offer.name })}
            </strong>
            <span className='choice-caption'>
              {trackProof
                ? copy('Simulate a Polkadot check to play or host this track.')
                : track.mode === 'subscription'
                  ? copy(forSale(track) ? 'Listen to {artist}’s selection or buy this track to keep it.' : 'Listen to {artist}’s selection for one month.', {
                      artist: offer.name
                    })
                  : copy('One purchase, no monthly renewal.')}
            </span>
          </div>
          {track.mode === 'subscription' && !trackProof && paymentStatus}
          <div className='choice-buttons'>
            {track.mode === 'subscription' && !trackProof && monthAction}
            {(!!trackProof || forSale(track)) && trackAction(track)}
          </div>
        </div>
      ) : (
        <section className='artist-month artist-offer'>
          <div className='plan-column'>
            <div className='month-line'>
              <p className='eyebrow'>{copy('Rehearsal · simulated funds')}</p>
              <button
                className='follow-artist'
                onClick={() =>
                  run(s => {
                    s.following = toggle(s.following, offer.artist);
                  })
                }
                aria-pressed={following}
              >
                {following ? <Check size={16} aria-hidden='true' /> : <Plus size={16} aria-hidden='true' />}
                {following ? copy('Following') : copy('Follow for free')}
              </button>
            </div>
            <h3>
              {copy('A month with')} <em>{offer.name}</em>
            </h3>
            <strong className='plan-price'>
              {cash(offer.price)} <small>{copy('/ month')}</small>
            </strong>
            <p>
              {included.length
                ? copy('Includes {titles} and new additions. Listen solo or host a room.', { titles: included.map(r => r.title).join(', ') })
                : copy('No titles available this month.')}
            </p>
            {free.length > 0 && <p>{copy('Free for everyone · {titles}', { titles: free.map(r => r.title).join(', ') })}</p>}
            <SubscriptionCoverage book={book} offer={offer} now={now} />
            {paymentStatus}
            {monthAction}
            <small>{copy('{amount} available · You → Listening credit', { amount: cash(book.credit) })}</small>
            {book.orders
              .filter(o => o.artist === offer.artist && o.runtime === offer.runtime && o.status === 'refunded')
              .map(o => (
                <p key={o.id} role='status'>
                  {copy('Selection changed before activation · {amount} returned to listening credit.', { amount: cash(o.price) })}
                </p>
              ))}
          </div>
          {!!entries.length && (
            <div className='track-column'>
              <h4>{copy('By the track')}</h4>
              {entries.map(r => {
                const origin = copyOrigin(book, offer, r);
                const proof = !!listeningProof(book, offer, r);
                // A paid month can play the track without satisfying the copy's own proof.
                const allowed =
                  origin && proof && (r.mode === 'classic' || r.mode === 'subscription') ? ownedListening(book, offer, r.id) : access(book, offer, r.id, now);
                return (
                  <div key={r.id} className='month-line offer-item'>
                    <div>
                      <strong>{r.title}</strong>
                      <p>
                        {origin
                          ? !allowed
                            ? copy('Verify to listen with your copy')
                            : origin === 'Received'
                              ? transfer('Received · listen without a subscription')
                              : copy('Purchased · yours while the track is available')
                          : proof
                            ? allowed
                              ? copy('Verified')
                              : copy('Free with verification')
                            : allowed
                              ? copy('Included this month · buy to keep listening after expiry')
                              : r.mode === 'subscription'
                                ? copy('Also included in the month')
                                : copy('Single purchase · no subscription required')}
                      </p>
                    </div>
                    {allowed && (origin || proof) ? <BadgeCheck aria-label={copy('Access confirmed')} /> : trackAction(r)}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
      {error && <p role='alert'>{localizedMonthStatus(copy, error)}</p>}
      {!review && status}
      {review && <ReviewDialog offer={offer} state={state} review={review} close={() => setReview(null)} />}
    </>
  );
}
