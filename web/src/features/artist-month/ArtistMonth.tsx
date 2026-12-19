import { useState } from 'react';
import { ArrowUpRight, BadgeCheck, Check, ChevronRight, Plus, ShieldCheck } from 'lucide-react';
import { ReviewDialog, type Review } from './ReviewDialog';
import type { CatalogTrack } from '../../shared/types';
import { access, activate, cash, forSale, hasPurchase, periods, quote, reconcile, type Offer, type Release } from './month';
import { pilotNow, usePilot, type Pilot } from './pilot';
import { date, toggle, useOperation } from './controls';
import './month.css';

export function ArtistMonth({ artist }: { artist: string }) {
  const state = usePilot();
  const offer = state?.offers.find(o => o.artist === artist);
  return state && offer ? <ArtistOffer key={artist} state={state} offer={offer} /> : null;
}

export function TrackOffer({ track }: { track: CatalogTrack }) {
  const state = usePilot();
  const offer = state?.offers.find(o => o.artist === track.artistAddress && track.id === o.runtime + ':' + track.hash);
  const release = offer?.releases.find(r => r.id === track.hash && r.active);
  if (!state || !offer || !release) return <p role='status'>This release is unavailable.</p>;
  return <ArtistOffer state={state} offer={offer} track={release} />;
}

// The player and artist page share the same review, confirmation and recovery path.
function ArtistOffer({ state, offer, track }: { state: Pilot; offer: Offer; track?: Release }) {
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
          else activate(s.book, offer, last.id, t);
        })
      }
    >
      {last.status === 'pending' ? 'Check payment' : 'Verify access'} <ChevronRight size={16} aria-hidden='true' />
    </button>
  ) : (
    <button
      className='choice-action'
      aria-haspopup='dialog'
      disabled={!included.length || !offer.split.accepted || (covered && last.start > now)}
      onClick={inspectMonth}
    >
      {track ? 'One month · ' + cash(offer.price) : covered ? 'Renew for one month' : 'Subscribe for one month'}
      <ArrowUpRight size={17} aria-hidden='true' />
    </button>
  );

  const trackAction = (item: Release) => {
    const proof = item.mode === 'human-free';
    return (
      <button
        className={track && track.mode !== 'subscription' ? 'choice-action' : 'choice-action choice-alternate'}
        aria-haspopup='dialog'
        onClick={() => setReview({ kind: proof ? 'proof' : 'single', release: item, revision: offer.revision })}
      >
        {proof ? (track ? 'Verify access' : 'Verify for free') : 'Buy' + (track ? '' : ' ' + item.title) + ' · ' + cash(item.price)}
        {proof ? <ShieldCheck size={17} aria-hidden='true' /> : <ArrowUpRight size={17} aria-hidden='true' />}
      </button>
    );
  };
  const paymentStatus = pending && (
    <p role='status'>{last.status === 'pending' ? 'Payment pending. Check the same request.' : 'Payment received. Verify access to start listening.'}</p>
  );
  const free = offer.releases.filter(r => r.active && r.mode === 'free');
  const entries = offer.releases.filter(r => r.active && (forSale(r) || hasPurchase(book, offer, r) || r.mode === 'human-free'));
  return (
    <>
      {track ? (
        <div className='listening-choice' data-testid='locked-player-state'>
          <div>
            <strong data-testid='player-access-price'>
              {track.mode === 'human-free'
                ? 'Free with verification'
                : track.mode === 'classic'
                  ? 'Keep this track'
                  : forSale(track)
                    ? 'Choose how to listen'
                    : 'A month with ' + offer.name}
            </strong>
            <span className='choice-caption'>
              {track.mode === 'human-free'
                ? 'Confirm you’re human to listen or host a room.'
                : track.mode === 'subscription'
                  ? 'Listen to ' + offer.name + '’s selection' + (forSale(track) ? ' or buy this track to keep it.' : ' for one month.')
                  : 'One purchase, no monthly renewal.'}
            </span>
          </div>
          {track.mode === 'subscription' && paymentStatus}
          <div className='choice-buttons'>
            {track.mode === 'subscription' && monthAction}
            {(track.mode === 'human-free' || forSale(track)) && trackAction(track)}
          </div>
        </div>
      ) : (
        <section className='artist-month artist-offer'>
          <div className='plan-column'>
            <div className='month-line'>
              <p className='eyebrow'>Rehearsal · simulated funds</p>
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
                {following ? 'Following' : 'Follow for free'}
              </button>
            </div>
            <h3>
              A month with <em>{offer.name}</em>
            </h3>
            <strong className='plan-price'>
              {cash(offer.price)} <small>/ month</small>
            </strong>
            <p>
              {included.length
                ? 'Includes ' + included.map(r => r.title).join(', ') + ' and new additions. Listen solo or host a room.'
                : 'No titles available this month.'}
            </p>
            {free.length > 0 && <p>Free for everyone · {free.map(r => r.title).join(', ')}</p>}
            {covered && <p>Active until {date(last.end)} · Your paid selection stays included.</p>}
            {paymentStatus}
            {monthAction}
            <small>{cash(book.credit)} available · You → Listening credit</small>
            {book.orders
              .filter(o => o.artist === offer.artist && o.runtime === offer.runtime && o.status === 'refunded')
              .map(o => (
                <p key={o.id} role='status'>
                  Selection withdrawn before activation · {cash(o.price)} returned to listening credit.
                </p>
              ))}
          </div>
          {!!entries.length && (
            <div className='track-column'>
              <h4>By the track</h4>
              {entries.map(r => {
                const purchased = hasPurchase(book, offer, r);
                const allowed = access(book, offer, r.id, now);
                const proof = r.mode === 'human-free';
                return (
                  <div key={r.id} className='month-line offer-item'>
                    <div>
                      <strong>{r.title}</strong>
                      <p>
                        {purchased
                          ? 'Purchased · yours while the release is available'
                          : proof
                            ? allowed
                              ? book.level >= r.level
                                ? 'Verified'
                                : 'Included this month'
                              : 'Free with verification'
                            : allowed
                              ? 'Included this month · buy to keep listening after expiry'
                              : r.mode === 'subscription'
                                ? 'Also included in the month'
                                : 'Single purchase · no subscription required'}
                      </p>
                    </div>
                    {purchased || (proof && allowed) ? <BadgeCheck aria-label='Access confirmed' /> : trackAction(r)}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
      {error && <p role='alert'>{error}</p>}
      {!review && status}
      {review && <ReviewDialog offer={offer} state={state} review={review} close={() => setReview(null)} />}
    </>
  );
}
