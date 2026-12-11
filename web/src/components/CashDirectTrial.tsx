import { useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import { openCashTrial, readCashTrial, type CashTrialObservation, type CashTrialPlan } from '../features/payments/directCashTrial';
import './CashDirectTrial.css';

const outcome = {
  processing: 'The Host is processing the request.',
  'host-complete': 'The Host reported full delivery. Confirm the amount with the recipient.',
  partial: 'The Host reported partial delivery. Check the recipient’s receipt.',
  unresolved: 'The Host could not confirm the result. Check the same payment again.'
};

export function CashDirectTrial({ digest, product }: { digest: string; product: string }) {
  const operation = useRef<AbortController>();
  const [plan, setPlan] = useState<CashTrialPlan>();
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState('');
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
      if (action === 'approve' && plan && !locked) {
        setLocked(true);
        // Even a rejected or interrupted request can leave an outstanding record.
        try {
          await session.request(plan, signal);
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
        <h3 id='cash-trial-title'>Direct CASH trial</h3>
        <p>Send one approved test payment to a named receiving account and check its status on this device.</p>
      </header>
      {!locked && (
        <label className='cash-trial-upload'>
          <span>Open your approved trial file</span>
          <input type='file' accept='.json,application/json' disabled={busy} onChange={event => void importPlan(event)} />
        </label>
      )}
      {plan && !locked && (
        <div className='cash-trial-review'>
          <dl>
            <div>
              <dt>Expected amount</dt>
              <dd>{plan.expectedCash} CASH</dd>
            </div>
            <div>
              <dt>Recipient account</dt>
              <dd>
                <code>{plan.destination}</code>
              </dd>
            </div>
          </dl>
          <p>Approve in Polkadot only if the amount and receiving account match.</p>
          <button type='button' className='primary-action' disabled={busy} onClick={() => void runHostAction('approve')}>
            Review in Polkadot
          </button>
        </div>
      )}
      <button type='button' className='secondary-action' disabled={busy} onClick={() => void runHostAction('check')}>
        Check saved payment
      </button>
      <p className='cash-trial-status' role='status'>
        {result ? outcome[result.status] : message}
        {result?.reportedUnits !== undefined && <> The Host recorded {result.reportedUnits} units received.</>}
      </p>
    </section>
  );
}
