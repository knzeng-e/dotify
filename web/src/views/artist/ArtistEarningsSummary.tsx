import { useStudioCopy } from '../../i18n/studioViews';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { useWalletContext } from '../../app/providers';
import { combineEarningsSources, earningsHistoryStatus, summarizeContributionEarnings } from '../../features/artist-studio/earnings';
import type { ContributionHistoryState } from '../../features/donations/useContributionHistory';
import { formatWeiAsDot } from '../../shared/utils/format';
import type { EarningsSummaryProps } from './EarningsSummary';
import { PayoutAccount } from './PayoutAccount';

export type EarningsDetail = 'listening' | 'contributions';

export function ArtistEarningsSummary({
  earnings: access,
  history,
  runtime,
  onDetails,
  onReview
}: {
  earnings: EarningsSummaryProps;
  history: ContributionHistoryState;
  runtime?: string | null;
  onDetails?: () => void;
  onReview?: (source: EarningsDetail) => void;
}) {
  const t = useStudioCopy();
  const wallet = useWalletContext();
  const known = access.updatedAt !== null;
  const contributions = summarizeContributionEarnings(history.rows, runtime, wallet.listenerEvmAddress ?? '');
  const totals = combineEarningsSources(
    {
      generatedWei: known ? access.generatedWei : null,
      receivedWei: known ? access.receivedWei : null,
      claimableWei: access.claimableKnown ? access.claimableWei : null
    },
    history.known ? contributions : null
  );
  const status = earningsHistoryStatus(access, history);
  const unavailable = status === 'unavailable';
  const delayed = status === 'stale';
  const busy = access.refreshing || history.busy;
  const missingBalance = known && !access.claimableKnown;
  const hasListening = access.claimableKnown && access.claimableWei > 0n;
  const hasSupport = history.known && contributions.claimableWei > 0n;
  const checked = access.updatedAt !== null && history.updatedAt !== null ? Math.min(access.updatedAt, history.updatedAt) : null;
  const amount = (value: bigint | null) =>
    value === null ? (unavailable ? t('Unavailable') : t('Checking…')) : `${t.decimal(formatWeiAsDot(value))} ${access.symbol}`;
  const sources = [
    { id: 'listening', label: 'Listening', value: known ? access.receivedWei : null, gross: known ? access.generatedWei : null },
    {
      id: 'gifts',
      label: 'Gifts',
      value: history.known ? contributions.giftsReceivedWei : null,
      gross: history.known ? contributions.giftsGeneratedWei : null
    },
    { id: 'tips', label: 'Tips', value: history.known ? contributions.tipsReceivedWei : null, gross: history.known ? contributions.tipsGeneratedWei : null }
  ];
  const total = (value: bigint | null) =>
    value === null ? (
      <>
        <span aria-hidden='true'>—</span>
        <span className='sr-only'>{unavailable ? t('Unavailable') : t('Checking…')}</span>
      </>
    ) : (
      amount(value)
    );
  return (
    <section className='earnings-overview dashboard-finances' aria-label={t('All earnings')}>
      <div className='studio-section-head'>
        <div>
          {!onDetails && <p className='dashboard-eyebrow'>{t('Recorded to date')}</p>}
          <h2>{t('Your earnings')}</h2>
        </div>
        <div className='earnings-freshness'>
          <span role='status'>
            {unavailable
              ? t('History unavailable')
              : delayed
                ? t('Update delayed')
                : busy
                  ? t('Checking sources…')
                  : checked
                    ? t('Updated {time}', { time: new Date(checked).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' }) })
                    : t('Checking sources…')}
          </span>
          <button
            className='icon-button'
            type='button'
            aria-label={t('Refresh all earnings')}
            title={t('Refresh all earnings')}
            disabled={busy}
            onClick={() => {
              access.onRefresh();
              void history.refresh();
            }}
          >
            <RefreshCw size={17} className={busy ? 'spin' : undefined} />
          </button>
        </div>
      </div>
      <dl className='earnings-totals dashboard-metrics'>
        <div data-metric='received'>
          <dt>{t('Received by you')}</dt>
          <dd>{total(totals.receivedWei)}</dd>
          <dd className='earnings-total-note'>{t('Your share, already paid')}</dd>
        </div>
        <div data-metric='generated'>
          <dt>{t('Total generated')}</dt>
          <dd>{total(totals.generatedWei)}</dd>
          <dd className='earnings-total-note'>{t('Across all recipients')}</dd>
        </div>
        <div data-metric='claimable'>
          <dt>{t('Available to claim')}</dt>
          <dd>{missingBalance ? t('Unavailable') : total(totals.claimableWei)}</dd>
          {missingBalance && <dd className='earnings-total-note'>{t('We couldn’t confirm every listening balance.')}</dd>}
          {hasListening || hasSupport ? (
            <dd className='earnings-actions'>
              {onDetails && (
                <button type='button' className='text-action' onClick={onDetails}>
                  {t('Review claims')} <ArrowUpRight size={16} />
                </button>
              )}
              {onReview && hasListening && (
                <button type='button' className='text-action' aria-label={t('Review listening payments')} onClick={() => onReview('listening')}>
                  {t('Listening')} <ArrowUpRight size={16} />
                </button>
              )}
              {onReview && hasSupport && (
                <button type='button' className='text-action' aria-label={t('Review gifts & tips')} onClick={() => onReview('contributions')}>
                  {t('Gifts & tips')} <ArrowUpRight size={16} />
                </button>
              )}
            </dd>
          ) : (
            !missingBalance && totals.claimableWei === 0n && <dd className='earnings-total-note'>{t('No pending payments')}</dd>
          )}
        </div>
      </dl>
      <PayoutAccount />
      <div className='dashboard-source-heading' data-summary={Boolean(onDetails)}>
        {!onDetails && <h3>{t('Where your income comes from')}</h3>}
        {onDetails && (
          <button className='text-action' onClick={onDetails}>
            {t('View earnings')} <ArrowUpRight size={16} />
          </button>
        )}
      </div>
      {(!onDetails || unavailable) && (
        <div className='dashboard-sources'>
          {sources.map(source => (
            <div key={source.id} data-source={source.id} className='dashboard-source'>
              <span className='source-dot' aria-hidden='true' />
              <span>{t.known(source.label)}</span>
              <strong>{amount(source.value)}</strong>
              {source.gross !== null && (
                <small>
                  {amount(source.gross)} {t('generated')}
                </small>
              )}
            </div>
          ))}
        </div>
      )}
      {!onDetails && (
        <details className='earnings-definition'>
          <summary>{t('What these figures include')}</summary>
          <p>
            {t(
              'Received is your settled share, including collaborations and host tips. Total generated also includes amounts distributed to collaborators, hosts and other beneficiaries. Transfers back to the sender count here even though they do not increase their balance. Network fees still apply. Check your wallet for your current balance.'
            )}
          </p>
          <p>
            {t(
              'Listening, gifts and tips are checked every 15 seconds while this space is visible. Delayed updates retain the last reading. An unavailable source is never counted as zero.'
            )}
          </p>
          {history.coverage === 'verified-receipts' && (
            <p>
              {t(
                'Product listening payments, claims and support include receipts verified and saved by Dotify. Earlier unsynced payments may be missing. Network fees and older direct transfers are excluded.'
              )}
            </p>
          )}
        </details>
      )}
    </section>
  );
}
