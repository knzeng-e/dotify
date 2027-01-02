import { useStudioCopy } from '../i18n/studio';
import { localizedPaymentFeedback } from '../i18n/transactions';
import { CircleAlert, CircleCheckBig, Clock3, Copy, Disc3, X } from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Dialog } from './Dialog';
import { TransactionFactValue } from './TransactionFactValue';
import { getTransactionProofUrl } from '../shared/utils/explorer';
import { shorten } from '../shared/utils/format';
import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import { PublicationClock } from '../features/artist-studio/PublicationClock';
import type { TransactionFeedback } from '../shared/types';

export function TransactionModal() {
  const t = useStudioCopy();
  const { transactionFeedback: sourceFeedback, setTransactionFeedback, dismissedPublications, setPublicationDismissed } = useUiFeedback();
  const feedback = useMemo(() => sourceFeedback && localizedPaymentFeedback(sourceFeedback, t.language), [sourceFeedback, t.language]);
  // Reviewing a different payment must not reopen a background publication.
  const [dismissedTask, setDismissedTask] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    setCopyStatus(null);
  }, [feedback]);

  if (!feedback) return null;

  const isPublication = feedback.operationKind === 'publication';
  const operation = feedback.operationId;
  const minimized = operation && (isPublication ? dismissedPublications.has(operation) : dismissedTask === operation);
  const setMinimized = (value: boolean) => {
    if (!operation) return;
    if (isPublication) setPublicationDismissed(operation, value);
    else setDismissedTask(value ? operation : null);
  };
  const roadmapProgress = feedback.steps ? getRoadmapProgress(feedback.steps) : 0;
  const roadmapStyle = {
    '--roadmap-progress-ratio': roadmapProgress / 100
  } as CSSProperties;
  const dismissible = feedback.tone !== 'pending' || Boolean(feedback.operationId);
  const stepsContainTxHash = feedback.steps?.some(step => Boolean(step.txHash)) ?? false;
  const technicalProofs = feedback.technicalFacts?.length ? collectTechnicalProofs(feedback) : [];
  const proofKind = feedback.proofKind ?? 'evm-transaction';
  const onClose = () => {
    if (feedback.operationId && feedback.tone === 'pending') setMinimized(true);
    else if (feedback.tone !== 'pending') {
      if (minimized) setMinimized(false);
      setTransactionFeedback(null);
    }
  };
  const unconfirmed = feedback.operationKind === 'publication' && feedback.publicationVisibility === 'unconfirmed';
  const catalogPending = !unconfirmed && feedback.operationKind === 'publication' && feedback.tone === 'pending' && Boolean(feedback.publicationVisibility);
  const schedule = catalogPending && feedback.publicationCheck;
  const Icon = unconfirmed ? Clock3 : catalogPending || feedback.tone === 'success' ? CircleCheckBig : feedback.tone === 'pending' ? Disc3 : CircleAlert;

  async function copyFactValue(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus({ tone: 'success', message: t('{label} copied.', { label: t.known(label) }) });
    } catch {
      setCopyStatus({ tone: 'error', message: 'Copy failed. The browser blocked clipboard access.' });
    }
  }

  const isReleaseUpdate = feedback.operationKind === 'release-update';
  const canCheckPreparation = isPublication && feedback.recoveryAction?.checkPreparation && !feedback.txHash;
  if (minimized && (!isPublication || feedback.tone !== 'error')) {
    return (
      <button
        className='payment-status-resume'
        data-publication={isPublication || undefined}
        type='button'
        onClick={() => setMinimized(false)}
        aria-label={schedule ? t('View publication status: {title}', { title: t.known(feedback.title) }) : undefined}
      >
        <Icon size={16} />
        {schedule ? (
          <span>
            {t.known(feedback.title)}
            <PublicationClock schedule={schedule} compact />
          </span>
        ) : (
          <span>
            {t(isReleaseUpdate ? 'View track update status: {title}' : isPublication ? 'View publication status: {title}' : 'View payment status: {title}', {
              title: t.known(feedback.title)
            })}
          </span>
        )}
      </button>
    );
  }

  return (
    <Dialog
      labelledBy='transaction-modal-title'
      className={feedback.operationId ? 'payment-feedback' : undefined}
      dataAttributes={{ testid: 'unlock-transaction-status', 'catalog-pending': catalogPending || undefined }}
      dismissible={dismissible}
      tone={feedback.tone}
      onClose={onClose}
    >
      <div className='modal-header'>
        <div className='modal-icon' data-tone={catalogPending ? 'success' : feedback.tone}>
          <Icon size={20} className={feedback.tone === 'pending' && !catalogPending && !unconfirmed ? 'spin' : undefined} />
        </div>
        {catalogPending && <p className='modal-eyebrow'>{t('Final step')}</p>}
        {dismissible && (
          <button className='modal-close' type='button' onClick={onClose} aria-label={t('Close transaction feedback')}>
            <X size={16} />
          </button>
        )}
      </div>
      <div className='modal-copy'>
        {!catalogPending && (
          <p className='modal-eyebrow'>{feedback.tone === 'pending' ? t('In progress') : feedback.tone === 'success' ? t('Confirmed') : t('Attention')}</p>
        )}
        <h2 id='transaction-modal-title'>{t.known(feedback.title)}</h2>
        <p role={feedback.operationKind === 'payment' || ((isReleaseUpdate || isPublication) && feedback.tone === 'pending') ? 'status' : undefined}>
          {t.known(feedback.message)}
        </p>
        {schedule && <PublicationClock schedule={schedule} />}
        {feedback.tone === 'pending' && feedback.operationId && !isReleaseUpdate && !unconfirmed && (
          <p>
            {isPublication
              ? canCheckPreparation
                ? t('Your draft is saved. Return to check preparation before approving publication.')
                : catalogPending
                  ? schedule && schedule.next === 'paused'
                    ? t('Choose Check visibility to resume automatic checks. Your approval stays valid.')
                    : t('Keep browsing. Checks run automatically and no further approval is needed.')
                  : t('You can close this window and keep the app open. Preparation and publication checks will continue.')
              : t('Closing this window does not cancel the payment. You can return to check access without paying again.')}
          </p>
        )}
      </div>
      {feedback.facts && feedback.facts.length > 0 && (
        <dl className='transaction-facts' aria-label={t('Transaction facts')}>
          {feedback.facts.map(fact => (
            <div key={`${fact.label}-${fact.value}`} data-fact={fact.presentation}>
              <dt>{t.known(fact.label)}</dt>
              <dd>
                <TransactionFactValue fact={fact} />
                {fact.copyValue && (
                  <button
                    className='transaction-fact-copy'
                    type='button'
                    onClick={() => void copyFactValue(fact.label, fact.copyValue!)}
                    aria-label={fact.copyLabel ? t.known(fact.copyLabel) : t('Copy {label}', { label: t.known(fact.label) })}
                  >
                    <Copy size={13} />
                    <span>{t('Copy')}</span>
                  </button>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {feedback.technicalFacts && feedback.technicalFacts.length > 0 && (
        <details className='transaction-technical'>
          <summary>{t('Technical details')}</summary>
          <dl className='transaction-facts' aria-label={t('Technical transaction details')}>
            {feedback.technicalFacts.map(fact => (
              <div key={`${fact.label}-${fact.value}`} data-fact={fact.presentation}>
                <dt>{t.known(fact.label)}</dt>
                <dd>
                  <TransactionFactValue fact={fact} />
                  {fact.copyValue && (
                    <button
                      className='transaction-fact-copy'
                      type='button'
                      onClick={() => void copyFactValue(fact.label, fact.copyValue!)}
                      aria-label={fact.copyLabel ? t.known(fact.copyLabel) : t('Copy {label}', { label: t.known(fact.label) })}
                    >
                      <Copy size={13} />
                      <span>{t('Copy')}</span>
                    </button>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {technicalProofs.length > 0 && (
            <div className='transaction-proof-list' aria-label={t('Technical proof references')}>
              {technicalProofs.map(proof => (
                <div className='modal-hash' key={proof.txHash}>
                  <span>{t.known(proof.label)}</span>
                  <code>{shorten(proof.txHash, 12)}</code>
                  <button
                    className='transaction-fact-copy'
                    type='button'
                    onClick={() => void copyFactValue(proof.label, proof.txHash)}
                    aria-label={t('Copy {label}', { label: t.known(proof.label) })}
                  >
                    <Copy size={13} />
                    <span>{t('Copy')}</span>
                  </button>
                  <a className='modal-link' href={getTransactionProofUrl(proof.txHash, proofKind)} target='_blank' rel='noreferrer'>
                    {proofKind === 'substrate-extrinsic' ? t('View extrinsic') : unconfirmed ? t('View transaction') : t('View proof')}
                  </a>
                </div>
              ))}
            </div>
          )}
        </details>
      )}
      {copyStatus && (
        <p className='transaction-copy-status' data-tone={copyStatus.tone} role='status' aria-live='polite'>
          {t.known(copyStatus.message)}
        </p>
      )}
      {feedback.steps && feedback.steps.length > 0 && (
        <ol className='transaction-roadmap' style={roadmapStyle} aria-label={t('Transaction approval roadmap')}>
          {feedback.steps.map((step, index) => (
            <li key={`${step.label}-${index}`} data-status={step.status}>
              <span className='transaction-roadmap-marker' aria-hidden='true'>
                {step.status === 'complete' ? (
                  <CircleCheckBig size={14} />
                ) : step.status === 'active' || step.status === 'submitted' ? (
                  <Disc3 size={14} className='spin' />
                ) : (
                  index + 1
                )}
              </span>
              <span className='transaction-roadmap-copy'>
                <strong>{t.known(step.label)}</strong>
                {(!catalogPending || step.status !== 'complete') && <small>{t.known(step.detail)}</small>}
                {step.txHash && !feedback.technicalFacts?.length && (
                  <a href={getTransactionProofUrl(step.txHash, proofKind)} target='_blank' rel='noreferrer'>
                    {shorten(step.txHash, 10)}
                  </a>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {feedback.txHash && !stepsContainTxHash && !feedback.technicalFacts?.length && (
        <div className='modal-hash'>
          <span>{t('Proof reference')}</span>
          <code>{shorten(feedback.txHash, 12)}</code>
          <button
            className='transaction-fact-copy'
            type='button'
            onClick={() => void copyFactValue('Proof reference', feedback.txHash!)}
            aria-label={t('Copy proof reference')}
          >
            <Copy size={13} />
            <span>{t('Copy')}</span>
          </button>
          <a className='modal-link' href={getTransactionProofUrl(feedback.txHash, proofKind)} target='_blank' rel='noreferrer'>
            {proofKind === 'substrate-extrinsic' ? t('View extrinsic') : t('View proof')}
          </a>
        </div>
      )}
      {dismissible && (
        <div className='modal-actions'>
          {feedback.recoveryAction &&
            (feedback.tone !== 'pending' || canCheckPreparation || unconfirmed || catalogPending || (isReleaseUpdate && feedback.txHash)) && (
              <button
                className='modal-action'
                type='button'
                onClick={feedback.recoveryAction.run}
                disabled={feedback.recoveryAction.disabled}
                data-optional-check={schedule && schedule.next !== 'paused' ? true : undefined}
              >
                {t.known(feedback.recoveryAction.label)}
              </button>
            )}
          <button className='modal-action' type='button' onClick={onClose}>
            {t('Close')}
          </button>
        </div>
      )}
    </Dialog>
  );
}

function getRoadmapProgress(steps: TransactionFeedback['steps']) {
  if (!steps || steps.length <= 1) return 0;
  const lastCompleteIndex = steps.reduce((lastIndex, step, index) => (step.status === 'complete' ? index : lastIndex), -1);
  if (lastCompleteIndex <= 0) return 0;
  return (lastCompleteIndex / (steps.length - 1)) * 100;
}

export function collectTechnicalProofs(feedback: TransactionFeedback): Array<{ label: string; txHash: `0x${string}` }> {
  const proofs: Array<{ label: string; txHash: `0x${string}` }> = [];
  const seen = new Set<string>();

  for (const step of feedback.steps ?? []) {
    if (!step.txHash || seen.has(step.txHash)) continue;
    seen.add(step.txHash);
    proofs.push({ label: feedback.publicationVisibility === 'unconfirmed' ? 'Transaction reference' : step.label, txHash: step.txHash });
  }

  if (feedback.txHash && !seen.has(feedback.txHash)) {
    proofs.push({ label: 'Proof reference', txHash: feedback.txHash });
  }

  return proofs;
}
