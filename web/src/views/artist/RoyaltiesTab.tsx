import { useWalletReceipts } from '../../features/wallet/walletReceiptsContext';
import { listeningReceiptId } from '../../features/artist-studio/dashboard';
import { trackCountLabel } from '../../i18n/trackCount';
import { useStudioCopy } from '../../i18n/studioViews';
import { formatEther } from 'viem';
import { ChevronDown, Disc3, Wallet } from 'lucide-react';
import { EndpointRow } from '../../shared/ui/EndpointRow';
import { getBlockscoutAddressUrl, getBlockscoutBlockUrl, getTransactionProofUrl } from '../../shared/utils/explorer';
import { formatPaymentDate, formatWeiAsDot, shorten } from '../../shared/utils/format';
import type { CatalogTrack, RoyaltyPayment, RoyaltyRuntimeSummary } from '../../shared/types';
import type { ReleaseEarnings } from '../../features/artist-studio/earnings';
import type { EarningsSummaryProps } from './EarningsSummary';
import { ReleaseEarningsList } from './ReleaseEarningsList';
import { NativeRoyaltyRecovery } from './NativeRoyaltyRecovery';

export type RoyaltiesTabProps = {
  royaltyPayments: RoyaltyPayment[];
  royaltyStatus: string;
  claimableRoyaltyWei: bigint;
  royaltyRuntimeSummaries: RoyaltyRuntimeSummary[];
  isClaimingRoyalties: boolean;
  artistRuntimeAddress: `0x${string}` | null;
  expandedRoyaltyPaymentId: string | null;
  earnings: EarningsSummaryProps;
  releases: ReleaseEarnings[];
  onOpenRelease: (track: CatalogTrack) => void;
  nativePaymentSymbol: string;
  onSetExpandedRoyaltyPaymentId: (id: string | null) => void;
  onClaimRoyalties: () => void;
};

export function RoyaltiesTab({
  royaltyPayments,
  royaltyStatus,
  claimableRoyaltyWei,
  royaltyRuntimeSummaries,
  isClaimingRoyalties,
  artistRuntimeAddress,
  expandedRoyaltyPaymentId,
  earnings,
  releases,
  onOpenRelease,
  nativePaymentSymbol,
  onSetExpandedRoyaltyPaymentId,
  onClaimRoyalties
}: RoyaltiesTabProps) {
  const t = useStudioCopy();
  const receipts = useWalletReceipts();
  const unavailableBalanceCount = royaltyRuntimeSummaries.filter(summary => summary.claimableWei === null).length;
  const hasRoyaltyRuntime = Boolean(artistRuntimeAddress || royaltyRuntimeSummaries.length > 0);

  function settlementLabel(payment: RoyaltyPayment): string {
    switch (payment.settlement) {
      case 'paid':
        return 'Paid';
      case 'claimable':
        return 'Claimable';
      case 'claimed':
        return 'Claimed';
      case 'legacy':
        return 'Legacy access';
    }
  }

  function eventDateLabel(payment: RoyaltyPayment): string {
    switch (payment.settlement) {
      case 'paid':
        return 'Paid at';
      case 'legacy':
        return 'Access paid at';
      default:
        return 'Accrued at';
    }
  }

  return (
    <section className='studio-earnings-page'>
      {releases.length > 0 && (
        <section>
          <div className='studio-section-head'>
            <h2>{t('By track')}</h2>
            <span>{trackCountLabel(t, releases.length)}</span>
          </div>
          <ReleaseEarningsList rows={releases} known={earnings.updatedAt !== null} symbol={nativePaymentSymbol} onOpen={onOpenRelease} />
        </section>
      )}
      <section className='royalties-panel'>
        <NativeRoyaltyRecovery key={artistRuntimeAddress ?? 'collaborations'} onSynced={earnings.onRefresh} />
        <div className='royalty-toolbar'>
          <h2>{t('Payment history')}</h2>
          {(isClaimingRoyalties || claimableRoyaltyWei > 0n || unavailableBalanceCount > 0) && (
            <div className='royalty-toolbar-actions'>
              <button className='secondary-action compact-action' type='button' onClick={onClaimRoyalties} disabled={isClaimingRoyalties}>
                {isClaimingRoyalties ? <Disc3 size={16} className='spin' /> : <Wallet size={16} />}
                {isClaimingRoyalties
                  ? t('Claiming…')
                  : unavailableBalanceCount > 0
                    ? t('Check and claim')
                    : t('Claim {amount} {symbol}', { amount: t.decimal(formatEther(claimableRoyaltyWei)), symbol: nativePaymentSymbol })}
              </button>
            </div>
          )}
        </div>

        {royaltyRuntimeSummaries.length > 0 && (
          <details className='studio-technical royalty-runtime-list'>
            <summary>{t('Balance sources and verification')}</summary>
            <p>{t.known(royaltyStatus)}</p>
            {royaltyRuntimeSummaries.map(summary => (
              <div className='royalty-runtime-row' key={summary.runtimeAddress}>
                <div>
                  <strong>{summary.artistName}</strong>
                  <span>
                    {trackCountLabel(t, summary.trackCount)} {t('- runtime')} {shorten(summary.runtimeAddress, 10)}
                  </span>
                </div>
                <a className='verify-link' href={getBlockscoutAddressUrl(summary.runtimeAddress)} target='_blank' rel='noreferrer'>
                  {summary.claimableWei === null ? t('Balance unavailable') : `${t.decimal(formatWeiAsDot(summary.claimableWei))} ${nativePaymentSymbol}`}
                </a>
              </div>
            ))}
          </details>
        )}

        <div className='royalty-ledger-list'>
          {royaltyPayments.length > 0 ? (
            royaltyPayments.map(payment => {
              const isExpanded = expandedRoyaltyPaymentId === payment.id;
              const label = settlementLabel(payment);

              return (
                <article className='royalty-entry' data-expanded={isExpanded} data-settlement={payment.settlement} key={payment.id}>
                  <button
                    className='royalty-row'
                    type='button'
                    aria-expanded={isExpanded}
                    aria-controls={`royalty-details-${payment.id}`}
                    onClick={() => {
                      if (!isExpanded) receipts.review([listeningReceiptId(payment)]);
                      onSetExpandedRoyaltyPaymentId(isExpanded ? null : payment.id);
                    }}
                  >
                    <div className='royalty-row-main'>
                      <strong>{payment.trackTitle}</strong>
                      <span>{formatPaymentDate(payment.paidAtMs)}</span>
                    </div>
                    <div className='royalty-row-side'>
                      <strong>
                        {payment.settlement === 'paid' || payment.settlement === 'claimed' ? '+' : ''}
                        {t.decimal(payment.amountDot)} {nativePaymentSymbol}
                      </strong>
                      <span>
                        {t.known(label)}
                        <ChevronDown size={15} />
                      </span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className='royalty-details' id={`royalty-details-${payment.id}`}>
                      <EndpointRow label={t.known(eventDateLabel(payment))} value={formatPaymentDate(payment.paidAtMs)} />
                      <EndpointRow label={t('Settlement')} value={t.known(label)} />
                      <EndpointRow
                        label={t('Listener wallet')}
                        value={
                          <a className='verify-link' href={getBlockscoutAddressUrl(payment.listener)} target='_blank' rel='noreferrer'>
                            {shorten(payment.listener, 14)}
                          </a>
                        }
                      />
                      <EndpointRow
                        label={t('Recipient wallet')}
                        value={
                          <a className='verify-link' href={getBlockscoutAddressUrl(payment.recipient)} target='_blank' rel='noreferrer'>
                            {shorten(payment.recipient, 14)}
                          </a>
                        }
                      />
                      {payment.settlement === 'claimable' && payment.pendingTotalWei !== undefined && (
                        <EndpointRow label={t('Pending total')} value={`${t.decimal(formatWeiAsDot(payment.pendingTotalWei))} ${nativePaymentSymbol}`} />
                      )}
                      {payment.settlement === 'claimed' && payment.claimedAtMs !== undefined && (
                        <EndpointRow label={t('Claimed at')} value={formatPaymentDate(payment.claimedAtMs)} />
                      )}
                      <EndpointRow
                        label={t('Block')}
                        value={
                          <a className='verify-link' href={getBlockscoutBlockUrl(payment.blockNumber)} target='_blank' rel='noreferrer'>
                            {payment.blockNumber.toString()}
                          </a>
                        }
                      />
                      <EndpointRow
                        label={t('Track hash')}
                        value={
                          <div className='endpoint-link-stack'>
                            <code>{shorten(payment.trackHash, 18)}</code>
                            <a
                              className='verify-link'
                              href={getTransactionProofUrl(payment.transactionHash, payment.proofKind)}
                              target='_blank'
                              rel='noreferrer'
                            >
                              {t('Source event')}
                            </a>
                          </div>
                        }
                      />
                      <EndpointRow
                        label={t('Transaction receipt')}
                        value={
                          <a className='verify-link' href={getTransactionProofUrl(payment.transactionHash, payment.proofKind)} target='_blank' rel='noreferrer'>
                            {shorten(payment.transactionHash, 14)}
                          </a>
                        }
                      />
                      <EndpointRow
                        label={t('Artist runtime')}
                        value={
                          <a className='verify-link' href={getBlockscoutAddressUrl(payment.runtimeAddress)} target='_blank' rel='noreferrer'>
                            {shorten(payment.runtimeAddress, 14)}
                          </a>
                        }
                      />
                      {payment.claimTransactionHash && (
                        <EndpointRow
                          label={t('Claim receipt')}
                          value={
                            <a
                              className='verify-link'
                              href={getTransactionProofUrl(payment.claimTransactionHash, payment.claimProofKind)}
                              target='_blank'
                              rel='noreferrer'
                            >
                              {shorten(payment.claimTransactionHash, 14)}
                            </a>
                          }
                        />
                      )}
                      <EndpointRow label={t('Log index')} value={payment.logIndex.toString()} />
                    </div>
                  )}
                </article>
              );
            })
          ) : (
            <div className='studio-empty'>
              {!hasRoyaltyRuntime
                ? t('Create an artist profile before tracking payments.')
                : earnings.updatedAt
                  ? t('No payments to this account recorded yet.')
                  : earnings.historyState === 'unavailable'
                    ? t('Payment history is unavailable. Refresh to try again.')
                    : t('Checking payment history...')}
            </div>
          )}
        </div>
      </section>

      <details className='studio-technical royalties-context-panel'>
        <summary>{t('What if a payment fails?')}</summary>
        <div className='principle-list'>
          <div>
            <strong>{t('Listening continues')}</strong>
            <span>{t('If a share cannot reach its recipient, the listener keeps access to the track.')}</span>
          </div>
          <div>
            <strong>{t('Claim your share')}</strong>
            <span>{t('Your share stays available until you successfully claim it with the receiving account.')}</span>
          </div>
          <div>
            <strong>{t('Check the receipt')}</strong>
            <span>{t('Open a payment to see its status and verify it on the network.')}</span>
          </div>
        </div>
      </details>
    </section>
  );
}
