import { useEffect, useRef, useState } from 'react';
import { cashProbeDescriptions, probeCashStatus } from '../features/productHost/cashStatusProbe';

export function CashStatusCheck() {
  const ongoing = useRef<AbortController>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => ongoing.current?.abort(), []);
  async function check() {
    if (ongoing.current) return;
    const controller = new AbortController();
    ongoing.current = controller;
    setBusy(true);
    setMessage('');
    const result = await probeCashStatus(controller.signal);
    if (!controller.signal.aborted) {
      setBusy(false);
      setMessage(cashProbeDescriptions[result]);
    }
    ongoing.current = undefined;
  }
  return (
    <section className='about-dotify-support' aria-label='CASH compatibility'>
      <h3>CASH compatibility</h3>
      <p>Ask this Host to look up an unused payment reference. The check uses no account balance and sends no funds.</p>
      <button className='secondary-action' type='button' disabled={busy} onClick={() => void check()}>
        {busy ? 'Checking Host…' : 'Check payment status support'}
      </button>
      <p role='status' className='about-dotify-note'>
        {message}
      </p>
    </section>
  );
}
