import { useId, useLayoutEffect, useRef, useState } from 'react';
import { recentLimit, recentReceipts, type Receipt } from '../features/wallet/receivedPayments';
import { getTransactionProofUrl } from '../shared/utils/explorer';
import { TransactionFactValue } from './TransactionFactValue';
import { ArrowDownLeft, ChevronDown, Gift, Heart, Music2 } from 'lucide-react';
import { formatEther } from 'viem';
import { useWalletReceipts } from '../features/wallet/walletReceiptsContext';
import { formatPaymentDate } from '../shared/utils/format';
import { useWalletCopy } from '../i18n/wallet';

export function useReceiptLabel() {
  const t = useWalletCopy();
  const { unseen } = useWalletReceipts();
  return unseen.size === 1 ? t('Unread payment') : unseen.size ? t('{count} unread payments', { count: unseen.size }) : '';
}

export function PaymentBadge() {
  const { unseen } = useWalletReceipts();
  if (!unseen.size) return null;
  return (
    <b className='receipt-badge' aria-hidden='true'>
      {unseen.size > 99 ? '99+' : unseen.size}
    </b>
  );
}

function ReceiptItem({ row, expanded, select }: { row: Receipt; expanded: boolean; select: (id: string | null) => void }) {
  const t = useWalletCopy();
  const { unseen, review, symbol } = useWalletReceipts();
  const id = useId();
  const item = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    // Bring the detail into view inside the inbox only. A partial row at the
    // bottom can open without moving the wallet or the page behind it.
    const target = item.current;
    const scroll = target?.closest<HTMLElement>('.receipt-scroll');
    if (!expanded || !scroll || !target) return;
    const { top, bottom } = target.getBoundingClientRect();
    const bounds = scroll.getBoundingClientRect();
    if (bottom > bounds.bottom || top < bounds.top) scroll.scrollTop += Math.min(top - bounds.top, Math.max(0, bottom - bounds.bottom));
  }, [expanded]);
  const unread = unseen.has(row.id);
  const Icon = row.kind === 'gift' ? Gift : row.kind === 'tip' ? Heart : Music2;
  const kind = t(row.kind === 'gift' ? 'Gift' : row.kind === 'tip' ? 'Tip' : 'Listening payment');
  const note = t(
    row.kind === 'gift' ? 'A gesture of support for the artist.' : row.kind === 'tip' ? 'A little thanks for this track.' : 'A listener unlocked this track.'
  );
  const value = formatEther(row.amount);
  const amount = t.language === 'fr' ? value.replace('.', ',') : value;
  function toggle() {
    select(expanded ? null : row.id);
    if (!expanded && unread) review([row.id]);
  }
  return (
    <li ref={item} data-unread={unread}>
      <button className='receipt-preview' type='button' aria-expanded={expanded} aria-controls={id} onClick={toggle}>
        <span className='receipt-symbol'>
          <Icon size={17} aria-hidden='true' />
        </span>
        <span className='receipt-copy'>
          {unread && <span className='sr-only'>{t('Unread payment')} · </span>}
          <strong dir='auto'>{row.title || kind}</strong>
          <small>
            {row.title && kind + ' · '}
            {formatPaymentDate(row.timestamp).replace(/ (?=[AP]M$)/, '\u00a0')}
          </small>
        </span>
        <b dir='ltr'>
          {symbol ? (
            <>
              <span className='sr-only'>{t('Your share')} </span>+{amount} {symbol}
            </>
          ) : (
            t('Checking currency…')
          )}
        </b>
        <ChevronDown className='receipt-expand' size={16} aria-hidden='true' />
      </button>
      <div className='receipt-detail' id={id} hidden={!expanded}>
        <span>{note}</span>
        <TransactionFactValue fact={{ label: 'Receipt', value: t('View receipt'), href: getTransactionProofUrl(row.hash, row.proofKind) }} />
      </div>
    </li>
  );
}

const pageSize = 20;

// Reading is intentional. Opening the wallet or scrolling the list never
// dismisses a notification. Studio keeps the full earnings history.
export function ReceivedPayments() {
  const t = useWalletCopy();
  const { rows, unseen, review, delayed } = useWalletReceipts();
  const label = useReceiptLabel();
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<string | null>(null);
  const summary = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(pageSize);
  const nextRow = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = nextRow.current;
    if (index === null) return;
    nextRow.current = null;
    const target = list.current?.querySelectorAll<HTMLButtonElement>('.receipt-preview')[index];
    (target || list.current)?.focus();
  }, [limit]);
  if (!rows.length) return null;
  const recent = open ? recentReceipts(rows, unseen, selected) : [];
  return (
    <details
      className='received-payments'
      onToggle={event => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) {
          select(null);
          setLimit(pageSize);
        }
      }}
    >
      <summary ref={summary}>
        <ArrowDownLeft size={20} aria-hidden='true' />
        <strong>{t('Payments received')}</strong>
        {!open && (
          <>
            <PaymentBadge />
            <span className='sr-only'>{label}</span>
          </>
        )}
        <ChevronDown size={17} aria-hidden='true' />
      </summary>
      {open && (
        <>
          {delayed && <small role='status'>{t('Showing the last confirmed receipts.')}</small>}
          <div className='receipt-actions'>
            <span role='status'>{label || t('All caught up')}</span>
            {!!unseen.size && (
              <button
                className='text-action'
                type='button'
                onClick={() => {
                  select(null);
                  setLimit(pageSize);
                  list.current?.scrollTo(0, 0);
                  review([...unseen]);
                  summary.current?.focus();
                }}
              >
                {t('Mark all as read')}
              </button>
            )}
          </div>
          <div className='receipt-scroll' ref={list} tabIndex={0} role='group' aria-label={t('Payments received')}>
            <ol aria-label={t('Payments received')}>
              {recent.slice(0, limit).map(row => (
                <ReceiptItem
                  key={row.id}
                  row={row}
                  expanded={selected === row.id}
                  select={id => {
                    if (id === null && !recentReceipts(rows, unseen, null).includes(row)) list.current?.focus();
                    select(id);
                  }}
                />
              ))}
            </ol>
            {recent.length > limit && (
              <button
                className='text-action receipt-older'
                type='button'
                onClick={() => {
                  nextRow.current = limit;
                  setLimit(limit + pageSize);
                }}
              >
                {t('Earlier payments')} <ChevronDown size={16} aria-hidden='true' />
              </button>
            )}
          </div>
          {recent.length <= limit && recent.length < rows.length && (
            <small className='receipt-window'>
              {t(unseen.size ? 'Unread payments and the last {count} you’ve read.' : 'Recent payments · up to {count}', { count: recentLimit })}
            </small>
          )}
        </>
      )}
    </details>
  );
}
