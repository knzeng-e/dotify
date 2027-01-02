import { useStudioCopy } from '../i18n/studio';
import { localizedPaymentFeedback } from '../i18n/transactions';
import { CircleAlert, CircleCheckBig, Clock3, Copy, Disc3, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Dialog } from './Dialog';
import { TransactionFactValue } from './TransactionFactValue';
import { getTransactionProofUrl } from '../shared/utils/explorer';
import { shorten } from '../shared/utils/format';
import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import { PublicationClock } from '../features/artist-studio/PublicationClock';
import type { TransactionFeedback } from '../shared/types';

export function TransactionModal({ inStudio = false }: { inStudio?: boolean }) {
  const t = useStudioCopy();
  const { transactionFeedback: sourceFeedback, setTransactionFeedback, dismissedPublications, setPublicationDismissed } = useUiFeedback();
  const feedback = useMemo(() => sourceFeedback && localizedPaymentFeedback(sourceFeedback, t.language), [sourceFeedback, t.language]);
  // Reviewing a different payment must not reopen a background publication.
  const [dismissedTask, setDismissedTask] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [removalReview, setRemovalReview] = useState<TransactionFeedback | null>(null);

  useEffect(() => {
    setCopyStatus(null);
    setRemovalReview(null);
  }, [feedback]);

  if (!feedback) return null;

  const isPublication = feedback.operationKind === 'publication';
  const operation = feedback.operationId;
  const returned = isPublication && feedback.resumeMinimized;
  const minimized = operation && (isPublication ? returned || dismissedPublications.has(operation) : dismissedTask === operation);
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
  const recovery = feedback.recoveryAction;
  const canCheckPreparation = isPublication && recovery?.checkPreparation && !feedback.txHash;
  const showRecovery = recovery?.confirmPreparationRemoval
    ? inStudio &&
      isPublication &&
      feedback.tone === 'error' &&
      !recovery.checkPreparation &&
      !feedback.txHash &&
      !stepsContainTxHash &&
      !feedback.steps?.some(step => step.status === 'submitted') &&
      !feedback.publicationVisibility &&
      !feedback.publicationCheck
    : feedback.tone !== 'pending' || canCheckPreparation || unconfirmed || catalogPending || (isReleaseUpdate && feedback.txHash);

  // A new error can belong to the same operation. Only review the exact failure the artist opened.
  if (recovery?.confirmPreparationRemoval && showRecovery && !recovery.disabled && removalReview === feedback) {
    const finishReview = () => {
      setRemovalReview(null);
      if (minimized) setMinimized(false);
      // The artist or draft may have changed. Retire a declined action without erasing a newer status.
      setTransactionFeedback(current => (current === feedback ? null : current));
    };
    const confirm = () => {
      recovery.run();
      finishReview();
    };
    return <PreparationRemovalReview title={recovery.confirmPreparationRemoval.title} onCancel={finishReview} onConfirm={confirm} />;
  }

  if (minimized && (!isPublication || feedback.tone !== 'error' || returned)) {
    return (
      <button
        className='payment-status-resume'
        data-publication={isPublication || undefined}
        type='button'
        onClick={() => {
          if (returned) setTransactionFeedback(current => (current && current === sourceFeedback ? { ...current, resumeMinimized: undefined } : current));
          setMinimized(false);
        }}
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
          {recovery?.confirmPreparationRemoval && !inStudio
            ? t('Preparation stopped. Return to your draft in Studio to review it.')
            : t.known(feedback.message)}
        </p>
        {schedule && <PublicationClock schedule={schedule} />}
        {feedback.tone === 'pending' &&
          feedback.operationId &&
          !isReleaseUpdate &&
          !unconfirmed &&
          !feedback.removingPreparation &&
          !feedback.checkingPreparation && (
            <p>
              {isPublication
                ? canCheckPreparation
                  ? t('Keep Dotify open to return to this draft.')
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
        <div className={recovery?.confirmPreparationRemoval && showRecovery ? 'modal-actions preparation-removal-actions' : 'modal-actions'}>
          {recovery && showRecovery && (
            <button
              className='modal-action'
              type='button'
              onClick={recovery.confirmPreparationRemoval ? () => setRemovalReview(feedback) : recovery.run}
              disabled={recovery.disabled}
              data-optional-check={schedule && schedule.next !== 'paused' ? true : undefined}
            >
              {t.known(recovery.label)}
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

function PreparationRemovalReview({ title, onCancel, onConfirm }: { title: string; onCancel: () => void; onConfirm: () => void }) {
  const t = useStudioCopy();
  const keepFiles = useRef<HTMLButtonElement>(null);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  // Consume the decision before a second tap or a delayed event can reuse it.
  function decide(action: () => void) {
    if (!active.current) return;
    active.current = false;
    action();
  }
  const cancel = () => decide(onCancel);
  return (
    <Dialog
      labelledBy='preparation-removal-title'
      describedBy='preparation-removal-track preparation-removal-description'
      historyDismiss
      initialFocus={keepFiles}
      className='payment-feedback'
      tone='error'
      onClose={cancel}
    >
      <div className='modal-header'>
        <div className='modal-icon' data-tone='error'>
          <CircleAlert size={20} />
        </div>
        <button className='modal-close' type='button' onClick={cancel} aria-label={t('Close transaction feedback')}>
          <X size={16} />
        </button>
      </div>
      <div className='modal-copy'>
        <h2 id='preparation-removal-title'>{t('Delete this preparation?')}</h2>
        <bdi id='preparation-removal-track'>{title}</bdi>
        <p id='preparation-removal-description'>
          {t('Dotify will remove this preparation’s files from the queue. Your Studio draft and the original on your device stay intact.')}
        </p>
      </div>
      <div
        className='modal-actions preparation-removal-actions'
        onKeyDownCapture={event => {
          // Holding Enter to open the review must leave the decision with the artist.
          if (event.key === 'Enter' && event.repeat) event.preventDefault();
        }}
      >
        <button className='modal-action' type='button' ref={keepFiles} onClick={cancel}>
          {t('Keep files')}
        </button>
        <button className='modal-action preparation-removal-confirm' type='button' onClick={() => decide(onConfirm)}>
          {t('Delete preparation')}
        </button>
      </div>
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
