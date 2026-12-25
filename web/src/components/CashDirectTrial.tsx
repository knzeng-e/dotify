import { useCatalogCopy, localizedCatalogDiagnostic } from '../i18n/catalog';
import { useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  openCashTrial,
  readCashTrial,
  type CashTrialObservation,
  type CashTrialPlan,
  type CashTrialRequestOutcome,
  type CashTrialStatus
} from '../features/payments/directCashTrial';
import './CashDirectTrial.css';

const requestDescriptions: Record<CashTrialRequestOutcome, string> = {
  accepted: 'The Host acknowledged the payment request.',
  rejected: 'Polkadot declined the payment request.',
  denied: 'The Host denied the payment request.',
  unsupported: 'This Host does not support payment requests.',
  'balance-low': 'The Host reports insufficient CASH for the request.',
  'invalid-amount': 'The Host rejected the amount in the request.',
  'already-exists': 'The Host reports that this payment reference already exists.',
  unconfirmed: 'The Host could not confirm what happened to the payment request.'
};

const statusDescriptions: Record<CashTrialStatus, string> = {
  processing: 'The Host is processing the request.',
  'host-complete': 'The Host reported full delivery. Confirm the amount with the recipient.',
  partial: 'The Host reported partial delivery. Check the recipient’s receipt.',
  'host-failed': 'The Host marked the payment as failed. Check with the recipient before planning another test.',
  'unknown-reference': 'The Host could not find this reference. Check with the recipient if you approved the payment.',
  denied: 'The Host denied this status check.',
  unsupported: 'This Host does not support payment status checks.',
  timeout: 'The Host did not reply in time. You can check the same payment again.',
  unresolved: 'The Host returned an inconclusive status. You can check the same payment again.'
};

export function CashDirectTrial({ digest, product }: { digest: string; product: string }) {
  const t = useCatalogCopy();
  const operation = useRef<AbortController>();
  const [plan, setPlan] = useState<CashTrialPlan>();
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState('');
  const [requestOutcome, setRequestOutcome] = useState<CashTrialRequestOutcome>();
  const [result, setResult] = useState<CashTrialObservation>();

  useLayoutEffect(() => () => operation.current?.abort(), []);

  async function importPlan(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || operation.current) return;
    setPlan(undefined);
    setResult(undefined);
    setMessage('');
    setBusy(true);
    const controller = new AbortController();
    operation.current = controller;
    try {
      if (file.size > 4096) throw new Error('Choose a trial file up to 4 KiB.');
      const reviewed = await readCashTrial(await file.arrayBuffer(), digest, product);
      if (Date.now() >= reviewed.expiresAt) throw new Error('This approval has expired.');
      if (!controller.signal.aborted) setPlan(reviewed);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'The trial file could not be opened.');
    } finally {
      operation.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function runHostAction(action: 'approve' | 'check') {
    if (operation.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setBusy(true);
    setResult(undefined);
    setMessage(action === 'approve' ? 'Opening the Polkadot approval…' : 'Checking for a saved payment…');
    function release() {
      operation.current = undefined;
      if (!signal.aborted) setBusy(false);
    }
    try {
      const session = await openCashTrial(digest);
      if (signal.aborted) return release();
      let submittedOutcome: CashTrialRequestOutcome | undefined;
      if (action === 'approve' && plan && !locked) {
        setLocked(true);
        // Even a rejected or interrupted request can leave an outstanding record.
        try {
          submittedOutcome = await session.request(plan, signal);
        } catch {
          if (!signal.aborted) setMessage('Checking whether the Host received the request…');
        }
      }
      const saved = await session.restore();
      if (signal.aborted) return release();
      if (!saved) {
        setMessage('This device has no saved payment for the trial.');
        return release();
      }
      setLocked(true);
      setRequestOutcome(saved.requestOutcome ?? submittedOutcome);
      setMessage('');
      session.observe(
        saved,
        observation => {
          if (signal.aborted) return;
          setResult(observation);
          if (observation.status !== 'processing') release();
        },
        signal
      );
    } catch {
      if (!signal.aborted) setMessage('The Host could not check this trial. Reopen this panel and check again.');
      release();
    }
  }

  return (
    <section className='cash-direct-trial' aria-labelledby='cash-trial-title'>
      <header>
        <span>Devnet</span>
        <h3 id='cash-trial-title'>{t('Direct CASH trial')}</h3>
        <p>{t('Send one approved test payment to a named receiving account and check its status on this device.')}</p>
      </header>
      {!locked && (
        <label className='cash-trial-upload'>
          <span>{t('Open your approved trial file')}</span>
          <input type='file' accept='.json,application/json' disabled={busy} onChange={event => void importPlan(event)} />
        </label>
      )}
      {plan && !locked && (
        <div className='cash-trial-review'>
          <dl>
            <div>
              <dt>{t('Expected amount')}</dt>
              <dd>{plan.expectedCash} CASH (pUSD)</dd>
            </div>
            <div>
              <dt>{t('Recipient account')}</dt>
              <dd>
                <code>{plan.destination}</code>
              </dd>
            </div>
          </dl>
          <p>{t('Approve in Polkadot only if the amount and receiving account match.')}</p>
          <button type='button' className='primary-action' disabled={busy} onClick={() => void runHostAction('approve')}>
            {t('Review in Polkadot')}
          </button>
        </div>
      )}
      <button type='button' className='secondary-action' disabled={busy} onClick={() => void runHostAction('check')}>
        {t('Check saved payment')}
      </button>
      <div className='cash-trial-feedback' role='status'>
        {requestOutcome && <p>{t.known(requestDescriptions[requestOutcome])}</p>}
        {(result || message) && (
          <p>
            {result ? t.known(statusDescriptions[result.status]) : localizedCatalogDiagnostic(t, message)}
            {result?.reportedUnits !== undefined && <> {t('The Host recorded {units} units received.', { units: result.reportedUnits })}</>}
          </p>
        )}
      </div>
    </section>
  );
}
