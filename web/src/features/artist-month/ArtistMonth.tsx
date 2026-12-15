import { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { access, activate, begin, buySingle, forSale, hasPurchase, cash, periods, quote, reconcile, type Offer, type Release, type Terms } from './month';
import { pilotNow, usePilot, type Pilot } from './pilot';
import './month.css';

import { date, label, toggle, useOperation } from './controls';

export function ArtistMonth({ artist }: { artist: string }) {
  const state = usePilot();
  const offer = state?.offers.find(o => o.artist === artist);
  return state && offer ? <ArtistOffer key={artist} state={state} offer={offer} /> : null;
}

function ArtistOffer({ state, offer }: { state: Pilot; offer: Offer }) {
  const { run, status } = useOperation();
  const [single, setSingle] = useState<(Release & { revision: number }) | null>(null);
  const [review, setReview] = useState<Terms | null>(null);
  const { book } = state;
  const now = pilotNow();
  const last = periods(book, offer).slice(-1)[0];
  const following = state.following.includes(offer.artist);
  const covered = last?.status === 'active' && now < last.end;
  const included = offer.releases.filter(r => r.active && r.mode === 'subscription');
  const excluded = offer.releases.filter(r => r.active && r.mode !== 'subscription');
  const [error, setError] = useState('');
  const pending = last && last.status !== 'active';
  const inspect = () => {
    try {
      setReview(quote(book, offer, pilotNow()));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <section className='artist-month'>
      <div className='month-line'>
        <div>
          <p className='eyebrow'>Rehearsal · simulated funds</p>
          <h3>
            A month with <em>{offer.name}</em>
          </h3>
        </div>
        <button
          className='secondary-action'
          onClick={() =>
            run(s => {
              s.following = toggle(s.following, offer.artist);
            })
          }
          aria-pressed={following}
        >
          {following ? <Check /> : <Plus />}
          {following ? 'Following' : 'Follow for free'}
        </button>
      </div>
      <p>
        {cash(offer.price)} · {included.map(r => r.title).join(', ') || 'No titles available'}. New additions included. Listen solo or host a room.
      </p>
      {excluded.length > 0 && <p>Separate access · {excluded.map(r => r.title + ' (' + label[r.mode] + ')').join(', ')}</p>}
      {covered && <p>Active until {date(last.end)} · Paid terms remain valid until expiry.</p>}
      {pending ? (
        <div className='month-line'>
          <p role='status'>{last.status === 'pending' ? 'Payment pending. Check the same request.' : 'Payment received. Access is being verified.'}</p>
          <button
            className='primary-action'
            onClick={() =>
              run((s, t) => {
                if (last.status === 'pending') reconcile(s.book, { ...last, finality: 'final' });
                else activate(s.book, offer, last.id, t);
              })
            }
          >
            {last.status === 'pending' ? 'Check payment' : 'Verify access'}
          </button>
        </div>
      ) : (
        <div className='month-line'>
          <button className='primary-action' disabled={!included.length || !offer.split.accepted || (covered && last.start > now)} onClick={inspect}>
            {covered ? 'Renew for one month' : 'Subscribe for one month'}
          </button>
          <span>{cash(book.credit)} available · You → Listening credit</span>
        </div>
      )}
      {book.orders
        .filter(o => o.artist === offer.artist && o.runtime === offer.runtime && o.status === 'refunded')
        .map(o => (
          <p key={o.id} role='status'>
            Selection withdrawn before activation · {cash(o.price)} returned to listening credit.
          </p>
        ))}
      {error && <p role='alert'>{error}</p>}
      {offer.releases
        .filter(r => r.active && (forSale(r) || hasPurchase(book, offer, r)))
        .map(r => (
          <div key={r.id} className='month-line'>
            <div>
              <strong>{r.title}</strong>
              <p>
                {hasPurchase(book, offer, r)
                  ? 'Purchased · yours while the release is available'
                  : access(book, offer, r.id, now)
                    ? 'Included this month · buy to keep listening after expiry'
                    : 'Single purchase · no subscription required'}
              </p>
            </div>
            {!hasPurchase(book, offer, r) && (
              <button className='secondary-action' onClick={() => setSingle({ ...r, revision: offer.revision })}>
                Buy {r.title} · {cash(r.price)}
              </button>
            )}
          </div>
        ))}
      {single && (
        <Dialog labelledBy='single-review' size='compact' onClose={() => setSingle(null)}>
          <div className='artist-month'>
            <h3 id='single-review'>Keep {single.title}</h3>
            <p>
              One simulated payment of {cash(single.price)} to {offer.recipient} from listening credit. Your monthly plan stays unchanged.
            </p>
            <p>
              {access(book, offer, single.id, now) && 'You can already listen this month. '}Keep playing solo and hosting after expiry while this release is
              available.
            </p>
            <button
              className='primary-action'
              onClick={() => {
                if (
                  run(s => buySingle(s.book, s.offers.find(o => o.artist === offer.artist)!, single.id, single.price, single.revision), 'Purchase confirmed.')
                )
                  setSingle(null);
              }}
            >
              Confirm purchase · {cash(single.price)}
            </button>
            <button className='secondary-action' onClick={() => setSingle(null)}>
              Cancel
            </button>
            {status}
          </div>
        </Dialog>
      )}
      {excluded
        .filter(r => r.mode === 'human-free' && !access(book, offer, r.id, now))
        .map(r => (
          <button
            key={r.id}
            className='secondary-action'
            onClick={() =>
              run(s => {
                s.book.level = r.level;
              }, 'Access verified for this rehearsal.')
            }
          >
            Simulate verification for {r.title}
          </button>
        ))}
      {!review && !single && status}
      {review && (
        <Dialog labelledBy='month-review' onClose={() => setReview(null)} size='compact'>
          <div className='artist-month'>
            <div className='month-line'>
              <h3 id='month-review'>One month with {offer.name}</h3>
              <button aria-label='Close review' onClick={() => setReview(null)}>
                <X />
              </button>
            </div>
            <p>
              Simulation · {cash(review.price)} from listening credit to {review.recipient}.
            </p>
            <p>
              {date(review.start)} – {date(review.end)} · Starts on activation or after your paid month. Renew manually.
            </p>
            <p>{included.map(r => r.title).join(', ')} and new additions. Guests hear your live stream only. Withdrawn releases stop playing.</p>
            <p>No platform fee. If activation fails, check the same request to recover access.</p>
            {review.price > book.credit ? (
              <p>Add {cash(review.price - book.credit)} in You → Listening credit.</p>
            ) : (
              <button
                className='primary-action'
                onClick={() => {
                  if (run((s, t) => begin(s.book, s.offers.find(o => o.artist === offer.artist)!, review, crypto.randomUUID(), t))) setReview(null);
                }}
              >
                Confirm simulated payment · {cash(review.price)}
              </button>
            )}
            <button className='secondary-action' onClick={() => setReview(null)}>
              Cancel
            </button>
            {status}
          </div>
        </Dialog>
      )}
    </section>
  );
}
