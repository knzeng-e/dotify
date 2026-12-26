import { useWalletReceipts } from '../../features/wallet/walletReceiptsContext';
import { supportReceiptId } from '../../features/artist-studio/dashboard';
import { useStudioCopy } from '../../i18n/studio';
import { useState } from 'react';
import { ChevronDown, Download, RefreshCw } from 'lucide-react';
import { formatEther, zeroHash, type Address } from 'viem';
import { useCatalogContext, useWalletContext } from '../../app/providers';
import type { ContributionReceipt } from '../../features/donations/contributions';
import { useContributionWriter } from '../../features/donations/useContributionWriter';
import { useContributionHistory, type ContributionHistoryState } from '../../features/donations/useContributionHistory';
import { nativeCurrencyForChain } from '../../shared/config/contracts';
import { paymentIcons } from '../../features/donations/paymentIcons';
import { shortenAddress } from '../../shared/utils/format';
import { getTransactionProofUrl } from '../../shared/utils/explorer';

function ContributionSplit({ row, account, symbol }: { row: ContributionReceipt; account: Address; symbol: string }) {
  const t = useStudioCopy();
  const [expanded, setExpanded] = useState(false);
  // Soft wrap points keep the full address selectable without inserting spaces.
  const address = (value: Address) => (
    <code>
      {expanded ? (
        <>
          {value.slice(0, 14)}
          <wbr />
          {value.slice(14, 28)}
          <wbr />
          {value.slice(28)}
        </>
      ) : (
        shortenAddress(value)
      )}
    </code>
  );
  const roles = [t('Artist / beneficiary'), t('Collaborator'), t('Room host')];
  function status(mine: boolean, settled: boolean, sameSender: boolean) {
    if (!settled) return mine ? t('Your share to claim') : t('Available to claim');
    if (sameSender) return t('Returned to sender');
    return mine ? t('Your share received') : t('Received');
  }

  return (
    <div className='contribution-split' data-expanded={expanded}>
      <div className='contribution-sender'>
        <span>
          {t('From')} {address(row.sender)}
        </span>
        <button type='button' aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t('Shorten addresses') : t('Full addresses')}
        </button>
      </div>
      <ul className='contribution-destinations'>
        {row.shares.map((share, i) => {
          const mine = share.recipient.toLowerCase() === account.toLowerCase();
          const sameSender = share.recipient.toLowerCase() === row.sender.toLowerCase();
          const settled = share.paid || share.claimed;
          return (
            <li key={i} data-mine={mine}>
              <span>{roles[share.role]}</span>
              <strong>
                {t.decimal(formatEther(share.amount))} {symbol}
              </strong>
              {address(share.recipient)}
              <small className='contribution-status'>{status(mine, settled, sameSender)}</small>
              {sameSender && (
                <small className='contribution-return'>
                  {settled ? t('No increase in balance. Network fees apply.') : t('Returns to the sender · no added wallet balance · network fees apply')}
                </small>
              )}
            </li>
          );
        })}
      </ul>
      {row.campaign !== zeroHash && (
        <p>
          {t('Campaign')} <code>{row.campaign}</code>
        </p>
      )}
      {row.room !== zeroHash && (
        <p>
          {t('Room host')} {address(row.host)}
        </p>
      )}
    </div>
  );
}

export function ContributionHistory({ runtime, personal = false }: { runtime?: Address | null; personal?: boolean }) {
  const history = useContributionHistory(runtime);
  return <ContributionLedger runtime={runtime} personal={personal} history={history} />;
}

export function ContributionLedger({
  runtime,
  personal = false,
  history,
  compact = false
}: {
  runtime?: Address | null;
  personal?: boolean;
  history: ContributionHistoryState;
  compact?: boolean;
}) {
  const t = useStudioCopy();
  const displayAmount = (wei: bigint) => t.decimal(formatEther(wei));
  const receipts = useWalletReceipts();
  const wallet = useWalletContext();
  const catalog = useCatalogContext();
  const writer = useContributionWriter();
  const { rows, known, updatedAt, error, busy, refresh } = history;
  const [claimError, setClaimError] = useState('');
  const [claiming, setClaiming] = useState(false);
  const account = wallet.listenerEvmAddress;
  if (!account) return null;
  const owned = rows.filter(row => runtime && row.runtime.toLowerCase() === runtime.toLowerCase());
  const total = (items: ContributionReceipt[]) => items.reduce((sum, row) => sum + row.amount, 0n);
  const mine = rows.flatMap(row => row.shares.filter(share => share.recipient.toLowerCase() === account.toLowerCase()));
  const received = mine.reduce((sum, share) => sum + (share.paid || share.claimed ? share.amount : 0n), 0n);
  const pendingTotal = mine.reduce((sum, share) => sum + (!share.paid && !share.claimed ? share.amount : 0n), 0n);
  const byWork = new Map<string, { title: string; amount: bigint }>();
  const byCampaign = new Map<string, bigint>();
  for (const row of owned) {
    if (row.contentHash !== zeroHash) {
      const key = `${row.runtime}:${row.contentHash}`.toLowerCase();
      const title = catalog.catalogTracks.find(track => track.id.toLowerCase() === key)?.title ?? row.contentHash;
      byWork.set(key, { title, amount: (byWork.get(key)?.amount ?? 0n) + row.amount });
    }
    if (row.campaign !== zeroHash) byCampaign.set(row.campaign, (byCampaign.get(row.campaign) ?? 0n) + row.amount);
  }
  const symbol = wallet.expectedChainId ? nativeCurrencyForChain(wallet.expectedChainId, wallet.ethRpcUrl).symbol : '';
  async function claim(row: ContributionReceipt) {
    setClaiming(true);
    setClaimError('');
    try {
      if (!writer.contributionCall) throw new Error('Claim unavailable for this wallet.');
      const hash = await writer.contributionCall(row.runtime, 'musicGiftClaim', [row.id]);
      await writer.waitForTransaction(hash);
      await refresh();
    } catch (error) {
      setClaimError(error instanceof Error ? error.message : 'Could not claim.');
    } finally {
      setClaiming(false);
    }
  }
  function download() {
    const blob = new Blob([JSON.stringify(rows, (_, value) => (typeof value === 'bigint' ? value.toString() : value), 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'dotify-contributions.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className='contribution-history'>
      <div className='studio-section-head'>
        <h2>{personal ? t('Your gifts & tips') : t('Gifts & tips')}</h2>
        <div>
          <button
            className='icon-action'
            title={t('Export contribution receipts')}
            aria-label={t('Export contribution receipts')}
            disabled={!known}
            onClick={download}
          >
            <Download size={18} />
          </button>
          <button
            className='icon-action'
            title={t('Refresh contributions')}
            aria-label={t('Refresh contributions')}
            disabled={busy}
            onClick={() => void refresh()}
          >
            <RefreshCw size={18} className={busy ? 'spin' : undefined} />
          </button>
        </div>
      </div>
      {!compact && (!personal || rows.length > 0) && (
        <dl className='contribution-totals'>
          {!personal && (
            <>
              <div>
                <dt>{t('Gifts generated')}</dt>
                <dd>{known ? `${displayAmount(total(owned.filter(row => row.contentHash === zeroHash)))} ${symbol}` : t('Not available')}</dd>
              </div>
              <div>
                <dt>{t('Tips generated')}</dt>
                <dd>{known ? `${displayAmount(total(owned.filter(row => row.contentHash !== zeroHash)))} ${symbol}` : t('Not available')}</dd>
              </div>
            </>
          )}
          <div>
            <dt>{t('Received by you')}</dt>
            <dd>{known ? `${displayAmount(received)} ${symbol}` : t('Not available')}</dd>
          </div>
          <div>
            <dt>{t('Available to claim')}</dt>
            <dd>{known ? `${displayAmount(pendingTotal)} ${symbol}` : t('Not available')}</dd>
          </div>
        </dl>
      )}
      {byWork.size > 0 && (
        <details className='contribution-entry contribution-group'>
          <summary>
            {t('Tips by work')}
            <ChevronDown size={16} aria-hidden='true' />
          </summary>
          <ul className='contribution-destinations'>
            {[...byWork].map(([key, row]) => (
              <li key={key}>
                <span>{row.title}</span>
                <strong>
                  {displayAmount(row.amount)} {symbol}
                </strong>
              </li>
            ))}
          </ul>
        </details>
      )}
      {byCampaign.size > 0 && (
        <details className='contribution-entry contribution-group'>
          <summary>
            {t('Contributions linked to campaigns')}
            <ChevronDown size={16} aria-hidden='true' />
          </summary>
          <p>{t('These amounts include all recipients, including collaborators and hosts. They are not a measure of funds received by a cause.')}</p>
          <ul className='contribution-destinations'>
            {[...byCampaign].map(([key, amount]) => (
              <li key={key}>
                <span>
                  <code>{key}</code>
                </span>
                <strong>
                  {displayAmount(amount)} {symbol}
                </strong>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && (
        <p role='status'>{known ? t('Update delayed. Showing the last confirmed receipts.') : t('We couldn’t load your receipts. Refresh to try again.')}</p>
      )}
      {claimError && <p role='alert'>{t.known(claimError)}</p>}
      {!rows.length && !error && (
        <p className='contribution-empty'>
          {known
            ? personal
              ? t('Gifts you send and tips you give or receive as a host will appear here.')
              : t('No gifts or tips recorded yet.')
            : t('Checking receipts…')}
        </p>
      )}
      {known && (
        <p className='contribution-freshness'>
          {updatedAt !== null && (
            <>
              {t('Checked')} {new Date(updatedAt).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' })} ·{' '}
            </>
          )}
          {history.coverage === 'verified-receipts' ? t('Includes verified receipts saved by Dotify. Earlier unsynced payments may be missing. ') : ''}
          {t('Direct transfers are excluded.')}
        </p>
      )}
      {[...rows]
        .sort((a, b) => b.timestamp - a.timestamp)
        .map(row => {
          const track = catalog.catalogTracks.find(track => track.id.toLowerCase() === `${row.runtime}:${row.contentHash}`.toLowerCase());
          const Gesture = row.contentHash === zeroHash ? paymentIcons.gift : paymentIcons.tip;
          const pending = row.shares.reduce(
            (sum, share) => (share.recipient.toLowerCase() === account.toLowerCase() && !share.paid && !share.claimed ? sum + share.amount : sum),
            0n
          );
          return (
            <details
              className='contribution-entry'
              key={`${row.runtime}:${row.id}`}
              onToggle={event => {
                if (event.currentTarget.open) receipts.review([supportReceiptId(row)]);
              }}
            >
              <summary>
                <span className='receipt-symbol' aria-hidden='true'>
                  <Gesture size={17} />
                </span>
                <span>
                  {row.contentHash === zeroHash ? t('Gift to artist') : t('Tip · {title}', { title: track?.title || t('Track') })}
                  {row.shares.every(share => share.recipient.toLowerCase() === row.sender.toLowerCase()) && <small>{t('Contribution to yourself')}</small>}
                  <small>{new Date(row.timestamp).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  {pending > 0n && (
                    <small className='contribution-claimable'>
                      {t('Your share ·')} {displayAmount(pending)} {symbol} {t('to claim')}
                    </small>
                  )}
                </span>
                <strong>
                  {displayAmount(row.amount)} {symbol}
                </strong>
                <ChevronDown size={16} aria-hidden='true' />
              </summary>
              <ContributionSplit row={row} account={account} symbol={symbol} />
              <a href={getTransactionProofUrl(row.transactionHash, row.proofKind)} target='_blank' rel='noreferrer'>
                {t('View dated receipt')}
              </a>
              {pending > 0n && (
                <button type='button' className='secondary-action' disabled={claiming} onClick={() => void claim(row)}>
                  {t('Claim your share ·')} {displayAmount(pending)} {symbol}
                </button>
              )}
            </details>
          );
        })}
    </section>
  );
}
