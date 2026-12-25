import { useWalletReceipts } from '../../features/wallet/walletReceiptsContext';
import { useStudioCopy } from '../../i18n/studioViews';
import { ArrowUpRight } from 'lucide-react';
import { paymentIcons } from '../../features/donations/paymentIcons';
import type { ArtistActivity } from '../../features/artist-studio/dashboard';
import { receiptDays } from '../../features/artist-studio/dashboard';
import { formatPaymentDate, formatWeiAsDot } from '../../shared/utils/format';
import { getTransactionProofUrl } from '../../shared/utils/explorer';

export function DashboardActivity({
  activity,
  symbol,
  known,
  incomplete,
  onDetails
}: {
  activity: ArtistActivity[];
  symbol: string;
  known: boolean;
  incomplete: boolean;
  onDetails: () => void;
}) {
  const t = useStudioCopy();
  const receipts = useWalletReceipts();
  const days = receiptDays(activity);
  const maximum = days.reduce((max, day) => (day.amount > max ? day.amount : max), 0n);
  const total = days.reduce((sum, day) => sum + day.amount, 0n);
  const date = (value: number) => new Date(value).toLocaleDateString(t.locale, { day: 'numeric', month: 'short' });
  return (
    <div className='dashboard-activity-column'>
      {known && (
        <section className='dashboard-rhythm' aria-label={t('Recent receipts')}>
          <div className='studio-section-head'>
            <div>
              <p className='dashboard-eyebrow'>{t('Last 14 days')}</p>
              <h2>{t('Your music, supported')}</h2>
            </div>
            <span className='dashboard-rhythm-total'>
              {t.decimal(formatWeiAsDot(total))} {symbol}
            </span>
          </div>
          <div
            className='dashboard-chart'
            role='img'
            aria-label={t('{amount} {symbol} received in the last 14 days. Daily amounts available below.', {
              amount: t.decimal(formatWeiAsDot(total)),
              symbol
            })}
          >
            {days.map(day => (
              <span key={day.start} className='dashboard-chart-column'>
                <span style={{ height: `${maximum > 0n ? Number((day.amount * 10000n) / maximum) / 100 : 0}%` }} data-value={day.amount > 0n} />
              </span>
            ))}
          </div>
          <div className='dashboard-chart-axis'>
            <span>{date(days[0].start)}</span>
            <span>{date(days[13].start)}</span>
          </div>
          {maximum === 0n && <p className='dashboard-chart-empty'>{t('Your next receipt will light up this view.')}</p>}
          <details className='earnings-definition'>
            <summary>{t('Daily receipt amounts')}</summary>
            <ul className='dashboard-daily-values'>
              {days.map(day => (
                <li key={day.start}>
                  <span>{date(day.start)}</span>
                  <strong>
                    {t.decimal(formatWeiAsDot(day.amount))} {symbol}
                  </strong>
                </li>
              ))}
            </ul>
            <p>{t('Verified received shares, dated by their contribution or listening payment. Later claims remain attached to the original payment date.')}</p>
          </details>
        </section>
      )}
      <section className='dashboard-recent' aria-label={t('Recent activity')}>
        <div className='studio-section-head'>
          <h2>{t('Recent activity')}</h2>
          <button className='text-action' onClick={onDetails}>
            {t('View all')} <ArrowUpRight size={16} />
          </button>
        </div>
        {incomplete && (
          <p className='studio-empty'>
            {activity.length ? t('Only confirmed receipts are shown. Some payments may be missing.') : t('Refresh your earnings to check recent payments.')}
          </p>
        )}
        {!incomplete && !activity.length && (
          <p className='studio-empty'>{known ? t('Your next listening payment, gift or tip will appear here.') : t('Checking your payment records…')}</p>
        )}
        {activity.slice(0, 5).map(row => {
          const title = row.kind === 'gift' ? t('Gift to your artist space') : row.missingTrackTitle ? t('Track tip') : row.title;
          const Icon = paymentIcons[row.kind];
          return (
            <a
              className='dashboard-activity-row'
              onClick={() => receipts.review([row.id])}
              data-unread={receipts.unseen.has(row.id)}
              key={row.id}
              href={getTransactionProofUrl(row.hash, row.proofKind)}
              target='_blank'
              rel='noreferrer'
              aria-label={t('{kind} · {title} · View receipt', {
                kind: row.kind === 'tip' ? t('Tip') : row.kind === 'gift' ? t('Gift') : t('Listening'),
                title
              })}
            >
              <span className='dashboard-activity-icon' data-kind={row.kind}>
                <Icon size={17} aria-hidden='true' />
              </span>
              <span className='dashboard-activity-copy'>
                <span className='dashboard-activity-kind'>
                  {row.kind === 'tip' ? t('Track tip') : row.kind === 'gift' ? t('Artist gift') : t('Listening payment')}
                </span>
                <strong>{title}</strong>
                <small>{formatPaymentDate(row.timestamp)}</small>
              </span>
              <span className='dashboard-activity-value'>
                <strong>
                  {t.decimal(formatWeiAsDot(row.receivedWei || row.pendingWei || row.grossWei))} {symbol}
                </strong>
                <small>{row.pendingWei > 0n ? t('To claim') : row.receivedWei > 0n ? t('Received by you') : t('Distributed')}</small>
              </span>
            </a>
          );
        })}
      </section>
    </div>
  );
}
