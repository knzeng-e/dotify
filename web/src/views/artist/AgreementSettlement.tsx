import { useStudioCopy } from '../../i18n/studioViews';
import { useLayoutEffect, useRef, useState } from 'react';
import { formatEther, type Hash } from 'viem';
import { getTransactionProofUrl } from '../../shared/utils/explorer';
import { useWalletContext } from '../../app/providers';
import { useContributionWriter } from '../../features/donations/useContributionWriter';
import type { ContributionHistoryState } from '../../features/donations/useContributionHistory';
import { inspectNativeAllocation, matchSettlement } from '../../features/agreements/nativeAgreement';
import { registeredRecording } from '../../features/agreements/registeredRecording';
import type { SupportAgreement } from '../../features/agreements/supportAgreement';

export function AgreementSettlement({ agreement, history, symbol }: { agreement: SupportAgreement; history: ContributionHistoryState; symbol: string }) {
  const t = useStudioCopy();
  const wallet = useWalletContext();
  const writer = useContributionWriter();
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof inspectNativeAllocation>>>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const active = useRef(true);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const lock = useRef(false);
  const [submitted, setSubmitted] = useState<Hash>();
  const artist = wallet.connectedWallet?.evmAddress.toLowerCase() === agreement.terms.artist.toLowerCase();
  async function check(activate: boolean) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setStatus('');
    setPlan(undefined);
    try {
      await registeredRecording(agreement.terms, wallet.ethRpcUrl);
      const next = await inspectNativeAllocation(agreement, wallet.ethRpcUrl);
      if (!active.current) return;
      if (activate && next.status === 'ready') {
        if (!artist || !writer.contributionCall || !plan || plan.status !== 'ready' || next.policy.version !== plan.policy.version)
          throw new Error('Payment settings changed. Check them again before approving.');
        const hash = await writer.contributionCall(agreement.terms.runtime, 'musicGiftSetPolicy', [agreement.terms.recording, next.policy]);
        setSubmitted(hash);
        await writer.waitForTransaction(hash);
        const result = await inspectNativeAllocation(agreement, wallet.ethRpcUrl);
        if (result.status !== 'active') throw new Error('Waiting for finalized payment settings. Check the rule again.');
        setPlan(result);
      } else setPlan(next);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Payment settings could not be verified.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const rows = history.rows.flatMap(row => {
    const result = matchSettlement(agreement, row);
    return result ? [{ row, result }] : [];
  });
  const index = artist ? 0 : 1;
  const party = artist || wallet.connectedWallet?.evmAddress.toLowerCase() === agreement.terms.collaborator.toLowerCase();
  return (
    <section className='worksheet-preview' aria-label={t('Native settlement')}>
      <h3>{t('Payment rule')}</h3>
      <p>
        {plan?.status === 'active'
          ? t('This revision is active at a finalized block.')
          : t('Check the signed shares against the artist runtime. Activation applies to future track tips, including Room tips.')}
      </p>
      <button type='button' className='secondary-action' disabled={busy} onClick={() => void check(false)}>
        {t('Check active rule')}
      </button>
      {artist && plan?.status === 'ready' && !submitted && (
        <>
          <p>{t('Activation publishes the agreement reference and payment destinations on the network. The signed file stays with the parties.')}</p>
          <button type='button' className='primary-action' disabled={busy} onClick={() => void check(true)}>
            {t('Activate signed split')}
          </button>
        </>
      )}
      {submitted && (
        <p>
          {t('Submitted transaction')} <code>{submitted}</code>
        </p>
      )}
      <p role='status'>{busy ? t('Checking the runtime…') : t.known(status)}</p>
      {party && (
        <>
          <h3>{t('Your settlements')}</h3>
          {history.error && <p role='status'>{t('History refresh is delayed. Showing the last available receipts.')}</p>}
          {!rows.length && <p>{history.known ? t('No receipts for this revision in the available history.') : t('Receipt history is unavailable.')}</p>}
          {rows.map(({ row, result }) => (
            <p key={row.id}>
              {result.status === 'mismatch'
                ? t('Receipt needs review. Its amounts differ from the signed split.')
                : t('{paid} {symbol} received · {amount} {symbol} claimable', {
                    paid: t.decimal(formatEther(result.received[index])),
                    symbol,
                    amount: t.decimal(formatEther(result.totals[index] - result.received[index]))
                  })}{' '}
              <a className='verify-link' href={getTransactionProofUrl(row.transactionHash, row.proofKind)} target='_blank' rel='noreferrer'>
                {t('View receipt')}
              </a>
            </p>
          ))}
        </>
      )}
    </section>
  );
}
