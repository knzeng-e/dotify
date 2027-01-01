import type { ReactNode, RefObject } from 'react';
import { useId } from 'react';
import { Disc3, X } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { reserve, type Book, type Offer } from './month';
import type { Pilot } from './pilot';
import { cash, useOperation } from './controls';
import './editions.css';

export function currentOffer(state: Pilot, offer: Offer) {
  const result = state.offers.find(o => o.artist === offer.artist && o.runtime === offer.runtime);
  if (!result) throw Error('This offer is no longer available.');
  return result;
}
export function Sheet({
  title,
  children,
  close,
  dismissLabel,
  fallbackFocus
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  dismissLabel?: string;
  fallbackFocus?: RefObject<HTMLElement>;
}) {
  const t = useArtistMonthCopy();
  const id = useId();
  return (
    <Dialog fallbackFocus={fallbackFocus} labelledBy={id} size='compact' className='listening-review edition-review' initialFocus='dialog' onClose={close}>
      <div className='month-line'>
        <span className='choice-caption'>
          <Disc3 aria-hidden='true' />
          {t('Simulation only')}
        </span>
        <button className='library-close' aria-label={t('Close review')} onClick={close}>
          <X size={20} aria-hidden='true' />
        </button>
      </div>
      <h3 id={id}>{title}</h3>
      {children}
      <button className='secondary-action' onClick={close}>
        {dismissLabel ?? t('Cancel')}
      </button>
    </Dialog>
  );
}
export function Payment({
  book,
  price,
  recipient,
  confirm,
  extension = false
}: {
  book: Book;
  price: number;
  recipient: string;
  confirm: () => void;
  extension?: boolean;
}) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  const missing = price - book.credit;
  return (
    <>
      <dl className='choice-receipt'>
        <div>
          <dt>{t('Recipient')}</dt>
          <dd>{recipient}</dd>
        </div>
        <div>
          <dt>{t('Listening credit')}</dt>
          <dd>{cash(book.credit)}</dd>
        </div>
        <div>
          <dt>{t('Total · no platform fee')}</dt>
          <dd>{cash(price)}</dd>
        </div>
      </dl>
      {status}
      {missing > 0 ? (
        missing > book.main ? (
          <p>{t('Open You → Listening credit to top up your main purse.')}</p>
        ) : (
          <button
            className='choice-action'
            key='reserve'
            onClick={() => run(s => reserve(s.book, missing), 'Credit reserved. Review the amount before confirming.')}
          >
            {t('Reserve {amount} from main purse', { amount: cash(missing) })}
          </button>
        )
      ) : (
        <button className='choice-action' key='confirm' onClick={confirm}>
          {t(extension ? 'Simulate extension · {amount}' : 'Simulate purchase · {amount}', { amount: cash(price) })}
        </button>
      )}
    </>
  );
}
export const tierName = (t: ReturnType<typeof useArtistMonthCopy>, level: number) => (level === 2 ? t('Full proof') : t('Lite or Full proof'));
export const proofLabel = (t: ReturnType<typeof useArtistMonthCopy>, level: 1 | 2) =>
  t(level === 2 ? 'Proof of humanity · Full' : 'Account check · Lite or Full');
export function ProofTest({ level, before, onDone }: { level: 1 | 2; before?: boolean; onDone?: () => void }) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  return (
    <>
      <button
        className='choice-action choice-alternate'
        onClick={() => {
          if (
            run(({ book }) => {
              if (book.proofOwner !== book.payer || book.level !== 2) book.level = level;
              book.proofOwner = book.payer;
            })
          )
            onDone?.();
        }}
      >
        {t(before ? 'Verify before purchase' : 'Simulate verification')}
      </button>
      {status}
    </>
  );
}
export function CopyTerms() {
  const t = useArtistMonthCopy();
  return (
    <>
      <p>{t('Each included track comes with 4 downloads. Listening uses none.')}</p>
      <p>
        {t('One copy, transferable as often as you like. Remaining downloads go with it.')} {t('After transfer, only the new holder can use this copy.')}
      </p>
    </>
  );
}
