import { CopyTerms } from './EditionReview';
import { listeningProof } from './editions';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { Disc3, ShieldCheck, X } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { access, begin, buySingle, reserve, type reviewSingle, type Offer, type Release, type Terms } from './month';
import { pilotNow, type Pilot } from './pilot';
import { cash, useOperation } from './controls';
import { subscriptionDate, SubscriptionCoverage } from './SubscriptionCoverage';

export type Review =
  | { kind: 'month'; terms: Terms }
  | ReturnType<typeof reviewSingle>
  | { kind: 'proof'; release: Release; level: 1 | 2; revision: number; payer: string };

export function ReviewDialog({ offer, state, review, close }: { offer: Offer; state: Pilot; review: Review; close: () => void }) {
  const copy = useArtistMonthCopy();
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
        else if (review.kind === 'single') buySingle(s.book, current, review);
        else {
          const release = current.releases.find(r => r.active && r.id === review.release.id);
          if (!release || s.book.payer !== review.payer || current.revision !== review.revision || listeningProof(s.book, current, release) !== review.level)
            throw Error('Review the current verification level.');
          if (s.book.proofOwner !== s.book.payer || s.book.level !== 2) s.book.level = review.level;
          s.book.proofOwner = s.book.payer;
        }
      })
    )
      close();
  };
  return (
    <Dialog labelledBy='listening-review' size='compact' className='listening-review' initialFocus='dialog' onClose={close}>
      <div className='month-line'>
        <span className='choice-caption'>
          {proof ? <ShieldCheck aria-hidden='true' /> : <Disc3 aria-hidden='true' />} {copy('Simulation only')}
        </span>
        <button className='library-close' aria-label={copy('Close review')} onClick={close}>
          <X size={20} aria-hidden='true' />
        </button>
      </div>
      <h3 id='listening-review'>
        {review.kind === 'month'
          ? copy('One month with {artist}', { artist: offer.name })
          : proof
            ? review.release.title
            : copy('Keep {title}', { title: review.release.title })}
      </h3>
      {review.kind === 'month' ? (
        <>
          <p>
            {subscriptionDate(review.terms.start, copy.locale)} – {subscriptionDate(review.terms.end, copy.locale)} ·{' '}
            {copy('Starts on activation or after your paid month. Renew manually.')}
          </p>
          <p>
            {copy(
              '{titles} and new additions. Guests hear your live stream only. If the artist removes a track from the catalog, playback stops. If activation fails, check the same request.',
              {
                titles: offer.releases
                  .filter(r => review.terms.releases.includes(r.id))
                  .map(r => r.title)
                  .join(', ')
              }
            )}
          </p>
          <SubscriptionCoverage book={book} offer={offer} now={review.terms.reviewedAt} renewal={review.terms} />
        </>
      ) : proof ? (
        <p>
          {copy(review.level === 2 ? 'Polkadot Full · verified person.' : 'Polkadot Lite or Full · attested account or verified person.')}{' '}
          {copy('This rehearsal uses a simulated check. No identity data or payment is requested.')}
        </p>
      ) : (
        <p>
          {access(book, offer, review.release.id, pilotNow()) && copy('You can already listen this month. Your monthly plan stays unchanged.') + ' '}
          {copy('Use an active copy to listen beyond your subscription.')}
        </p>
      )}
      {review.kind === 'single' && <CopyTerms />}
      {review.kind === 'month' && <p>{copy('One month gives you listening access only.')}</p>}
      {!proof && (
        <dl className='choice-receipt'>
          <div>
            <dt>{copy('Recipient')}</dt>
            <dd>{review.kind === 'month' ? review.terms.recipient : review.recipient}</dd>
          </div>
          <div>
            <dt>{copy('Listening credit')}</dt>
            <dd>{cash(book.credit)}</dd>
          </div>
          <div>
            <dt>{copy('Total · no platform fee')}</dt>
            <dd>{cash(price)}</dd>
          </div>
        </dl>
      )}
      {status}
      {missing > 0 ? (
        <>
          <p>
            {copy('Add {amount} to listening credit. You have {balance} in your main purse. Reserving credit is separate from paying {artist}.', {
              amount: cash(missing),
              balance: cash(book.main),
              artist: offer.name
            })}
          </p>
          {book.main >= missing ? (
            <button
              key='reserve'
              className='choice-action'
              onClick={() => run(s => reserve(s.book, missing), 'Credit reserved. Review the amount before confirming.')}
            >
              {copy('Reserve {amount} from main purse', { amount: cash(missing) })}
            </button>
          ) : (
            <p>{copy('Open You → Listening credit to top up your main purse.')}</p>
          )}
        </>
      ) : (
        <button key='confirm' className='choice-action' onClick={confirm}>
          {proof
            ? copy('Simulate verification')
            : copy(review.kind === 'month' ? 'Confirm simulated payment · {amount}' : 'Simulate purchase · {amount}', { amount: cash(price) })}
        </button>
      )}
      <button className='secondary-action' onClick={close}>
        {copy('Cancel')}
      </button>
    </Dialog>
  );
}
