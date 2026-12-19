import { Disc3, ShieldCheck, X } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { access, begin, buySingle, cash, reserve, type Offer, type Release, type Terms } from './month';
import { pilotNow, type Pilot } from './pilot';
import { date, useOperation } from './controls';

export type Review = { kind: 'month'; terms: Terms } | { kind: 'single' | 'proof'; release: Release; revision: number };

export function ReviewDialog({ offer, state, review, close }: { offer: Offer; state: Pilot; review: Review; close: () => void }) {
  const { run, status } = useOperation();
  const { book } = state;
  const proof = review.kind === 'proof';
  const price = review.kind === 'month' ? review.terms.price : proof ? 0 : review.release.price;
  const missing = price - book.credit;
  const confirm = () => {
    if (
      run((s, t) => {
        const current = s.offers.find(o => o.artist === offer.artist && o.runtime === offer.runtime);
        if (!current) throw Error('This offer is no longer available.');
        if (review.kind === 'month') begin(s.book, current, review.terms, crypto.randomUUID(), t);
        else if (review.kind === 'single') buySingle(s.book, current, review.release.id, review.release.price, review.revision);
        else {
          if (current.revision !== review.revision) throw Error('Review the current verification level.');
          if (s.book.level < review.release.level) s.book.level = review.release.level;
        }
      })
    )
      close();
  };
  return (
    <Dialog labelledBy='listening-review' size='compact' className='listening-review' initialFocus='dialog' onClose={close}>
      <div className='month-line'>
        <span className='choice-caption'>{proof ? <ShieldCheck aria-hidden='true' /> : <Disc3 aria-hidden='true' />} Simulation only</span>
        <button className='library-close' aria-label='Close review' onClick={close}>
          <X size={20} aria-hidden='true' />
        </button>
      </div>
      <h3 id='listening-review'>{review.kind === 'month' ? 'One month with ' + offer.name : proof ? review.release.title : 'Keep ' + review.release.title}</h3>
      {review.kind === 'month' ? (
        <>
          <p>
            {date(review.terms.start)} – {date(review.terms.end)} · Starts on activation or after your paid month. Renew manually.
          </p>
          <p>
            {offer.releases
              .filter(r => review.terms.releases.includes(r.id))
              .map(r => r.title)
              .join(', ')}{' '}
            and new additions. Guests hear your live stream only. Withdrawn releases stop playing. If activation fails, check the same request.
          </p>
        </>
      ) : proof ? (
        <p>
          {review.release.level === 2 ? 'Extended' : 'Basic'} proof of personhood. This rehearsal uses a simulated check. No identity data or payment is
          requested.
        </p>
      ) : (
        <p>
          {access(book, offer, review.release.id, pilotNow()) && 'You can already listen this month. Your monthly plan stays unchanged. '}
          Pay once to listen solo or host a room while this release is available. You keep access after a subscription ends.
        </p>
      )}
      {!proof && (
        <dl className='choice-receipt'>
          <div>
            <dt>Recipient</dt>
            <dd>{review.kind === 'month' ? review.terms.recipient : offer.recipient}</dd>
          </div>
          <div>
            <dt>Listening credit</dt>
            <dd>{cash(book.credit)}</dd>
          </div>
          <div>
            <dt>Total · no platform fee</dt>
            <dd>{cash(price)}</dd>
          </div>
        </dl>
      )}
      {status}
      {missing > 0 ? (
        <>
          <p>
            Add {cash(missing)} to listening credit. You have {cash(book.main)} in your main purse. Reserving credit is separate from paying {offer.name}.
          </p>
          {book.main >= missing ? (
            <button
              key='reserve'
              className='choice-action'
              onClick={() => run(s => reserve(s.book, missing), 'Credit reserved. Review the amount before confirming.')}
            >
              Reserve {cash(missing)} from main purse
            </button>
          ) : (
            <p>Open You → Listening credit to top up your main purse.</p>
          )}
        </>
      ) : (
        <button key='confirm' className='choice-action' onClick={confirm}>
          {proof ? 'Simulate verification' : review.kind === 'month' ? 'Confirm simulated payment · ' + cash(price) : 'Confirm purchase · ' + cash(price)}
        </button>
      )}
      <button className='secondary-action' onClick={close}>
        Cancel
      </button>
    </Dialog>
  );
}
