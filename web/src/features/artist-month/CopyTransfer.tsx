import { useId, useState, type FocusEvent, type RefObject } from 'react';
import { BadgeCheck } from 'lucide-react';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { cash, useOperation } from './controls';
import { hasProof, type BenefitReview } from './editions';
import { Sheet, tierName } from './EditionReview';
import { artistPortrait, listeners } from './pilot';
import type { Book } from './month';
import { acceptTransfer, declineTransfer, offerTransfer, type IncomingReview, type TransferTerms } from './transfers';
import { useTransferCopy } from './transferCopy';

export function CopyNumber({ id }: { id: string }) {
  const t = useArtistMonthCopy();
  return (
    <span className='copy-number'>
      <BadgeCheck size={16} aria-hidden='true' /> {t('Copy {id}', { id: id.slice(-8) })}
    </span>
  );
}

export function CopyIdentity({ copy, name }: { copy: { id: string; artist: string; title: string; kind: 'album' | 'track' }; name: string }) {
  const t = useArtistMonthCopy();
  return (
    <>
      <img alt='' src={artistPortrait(copy.artist)} />
      <div>
        <small>
          {name} · {t(copy.kind === 'album' ? 'Album' : 'Track')}
        </small>
        <h4>{copy.title}</h4>
        <CopyNumber id={copy.id} />
      </div>
    </>
  );
}

export function HolderOffer({ benefit, show }: { benefit: BenefitReview; show?: () => void }) {
  const t = useArtistMonthCopy();
  const terms = benefit.used
    ? t('Entry already used')
    : benefit.key
      ? t('Once per copy for this event')
      : t(show ? 'While you hold the copy' : 'Follows the copy');
  return (
    <div className='holder-offer'>
      <BadgeCheck size={17} aria-hidden='true' />
      <span>
        {benefit.text}
        <small>{terms}</small>
      </span>
      {show && !benefit.used && (
        <button type='button' className='secondary-action compact-action' aria-haspopup='dialog' onClick={show}>
          {t('Show copy')}
        </button>
      )}
    </div>
  );
}

export const listenerLabel = (id: string) => (id === listeners[0] ? 'Camille' : id);

export function TransferReceipts({ book }: { book: Book }) {
  const t = useTransferCopy();
  const receipts = book.transferReceipts?.filter(r => r.from === book.payer || r.to === book.payer);
  if (!receipts?.length) return null;
  return (
    <details className='transfer-receipts'>
      <summary>{t('Transfer receipts')}</summary>
      <ul>
        {receipts.map(r => (
          <li key={r.id}>
            <strong>
              {r.artist} · {r.title}
            </strong>
            <CopyNumber id={r.copyId} />
            <small>
              {r.to === book.payer ? t('Received from {name}', { name: listenerLabel(r.from) }) : t('Sent to {name}', { name: listenerLabel(r.to) })}
              {' · '}
              {t('Version {number}', { number: r.version })} · {t('No charge')}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}

function CopyTerms({ review, recipient }: { review: TransferTerms; recipient?: Book }) {
  const t = useArtistMonthCopy();
  const transfer = useTransferCopy();
  const balanceId = useId();
  const { tracks, benefit, excluded, recharge } = review;
  return (
    <>
      <div>
        <h4 className='copy-balance-title' id={balanceId}>
          {t('Downloads left')}
        </h4>
        <dl className='choice-receipt copy-balance' aria-labelledby={balanceId}>
          {tracks.map(({ id, title, left, active, proof }) => (
            <div key={id} data-active={active}>
              <dt>{title}</dt>
              <dd>
                {left} / 4 {proof ? <span className='copy-proof'>· {tierName(t, proof)}</span> : ''}
                {!active
                  ? ' · ' + t('Currently unavailable')
                  : recipient && ' · ' + (hasProof(recipient, proof) ? transfer('Can listen') : transfer('Verify to use this copy'))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {excluded.length > 0 && (
        <div className='transfer-exclusions'>
          <b>{transfer('Not included')}</b>
          {excluded.map(s => (
            <span key={s.id}>
              {s.title}
              {!s.active && ' · ' + t('Currently unavailable')}
            </span>
          ))}
        </div>
      )}
      {tracks.some(s => s.proof > 0) && (
        <p>{t(recipient ? 'Proof is personal. It never travels with the copy.' : 'The recipient must provide their own proof.')}</p>
      )}
      {benefit && <HolderOffer benefit={benefit} />}
      {tracks.some(s => s.left === 0) && <p>{transfer('Listening uses no downloads.')}</p>}
      <small>
        {recharge
          ? transfer('Optional recharge · {amount} to {recipient} for 4 more downloads per exhausted track.', {
              amount: cash(recharge.price),
              recipient: recharge.recipient
            })
          : transfer('No recharge offered.')}
      </small>
    </>
  );
}

type ReviewProps = {
  review: TransferTerms | IncomingReview;
  book: Book;
  wallet: RefObject<HTMLSelectElement>;
  close: () => void;
};

function revealDecisions({ currentTarget, target }: FocusEvent<HTMLDivElement>) {
  if (!target.matches(':focus-visible')) return;
  const dialog = currentTarget.closest('[role="dialog"]');
  if (!dialog) return;

  // Home can keep scrolling the sheet after Tab has moved focus. Keep both
  // answers in view through those frames, then yield on the very next input.
  const controller = new AbortController();
  const options = { signal: controller.signal, passive: true };
  const stop = () => controller.abort();
  const reveal = () => currentTarget.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  for (const type of ['focusout', 'keydown', 'pointerdown', 'wheel']) dialog.addEventListener(type, stop, options);
  dialog.addEventListener('scroll', reveal, options);
  reveal();
}

export function CopyTransfer({ review, book, wallet, close }: ReviewProps) {
  const t = useArtistMonthCopy();
  const transfer = useTransferCopy();
  const { run, status } = useOperation();
  const recipients = listeners.filter(id => id !== book.payer);
  const [to, setTo] = useState('');
  const incoming = 'id' in review ? review : undefined;
  if ((incoming?.to ?? review.from) !== book.payer) return null;
  const title = incoming ? transfer('Offer from {name}', { name: listenerLabel(review.from) }) : t('Transfer copy');
  const finish = (action: Parameters<typeof run>[0]) => {
    if (run(action)) close();
  };
  return (
    <Sheet title={title} fallbackFocus={wallet} close={close} dismissLabel={incoming && transfer('Decide later')}>
      <div className='copy-label'>
        <CopyIdentity copy={{ ...review, id: review.copyId }} name={review.name} />
      </div>
      {incoming ? (
        <>
          {incoming.changed && <p className='edition-notice'>{transfer('The copy or its terms have changed. Check the latest details below.')}</p>}
          <strong className='edition-summary'>{transfer('Accepting is free. Included tracks need no subscription.')}</strong>
        </>
      ) : (
        <label>
          {t('Recipient')}
          <select className='field' required value={to} onChange={e => setTo(e.target.value)}>
            <option value='' disabled>
              {transfer('Choose a recipient')}
            </option>
            {recipients.map(id => (
              <option key={id} value={id}>
                {listenerLabel(id)}
              </option>
            ))}
          </select>
        </label>
      )}
      <CopyTerms review={review} recipient={incoming && book} />
      {!incoming && (
        <>
          <p>{t('Files you saved stay on your device. Remaining downloads and available offers move to the recipient.')}</p>
          <p>{t('You keep any separate subscription or other copy.')}</p>
          {to && (
            <strong className='edition-summary'>
              {transfer('You keep this copy until {name} accepts. You can cancel the offer.', { name: listenerLabel(to) })}
            </strong>
          )}
        </>
      )}
      {status}
      {incoming ? (
        <div className='choice-buttons transfer-decisions' onFocusCapture={revealDecisions}>
          <button className='choice-action' onClick={() => finish(s => acceptTransfer(s, incoming))}>
            {transfer('Accept')}
          </button>
          <button className='choice-action choice-alternate' onClick={() => finish(s => declineTransfer(s, incoming))}>
            {transfer('Decline')}
          </button>
        </div>
      ) : to ? (
        <button className='choice-action' onClick={() => finish(s => offerTransfer(s, review, to))}>
          {transfer('Offer to {name}', { name: listenerLabel(to) })}
        </button>
      ) : null}
    </Sheet>
  );
}
