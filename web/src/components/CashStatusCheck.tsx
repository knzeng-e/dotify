import { useCatalogCopy } from '../i18n/catalog';
import { useEffect, useRef, useState } from 'react';
import { cashProbeDescriptions, probeCashStatus } from '../features/productHost/cashStatusProbe';
import { coinPaymentProbeDescriptions, probeCoinPayment } from '../features/productHost/coinPaymentProbe';

export function CashStatusCheck() {
  const t = useCatalogCopy();
  const ongoing = useRef<AbortController>();
  const [message, setMessage] = useState('');
  const [merchantMessage, setMerchantMessage] = useState('');
  const [busy, setBusy] = useState<'status' | 'merchant' | null>(null);
  useEffect(() => () => ongoing.current?.abort(), []);
  async function check(kind: 'status' | 'merchant') {
    if (ongoing.current) return;
    const controller = new AbortController();
    ongoing.current = controller;
    setBusy(kind);
    const show = kind === 'status' ? setMessage : setMerchantMessage;
    show('');
    const description =
      kind === 'status'
        ? cashProbeDescriptions[await probeCashStatus(controller.signal)]
        : coinPaymentProbeDescriptions[await probeCoinPayment(controller.signal)];
    if (!controller.signal.aborted) {
      setBusy(null);
      show(description);
    }
    ongoing.current = undefined;
  }
  return (
    <section className='about-dotify-support' aria-label={t('CASH compatibility')}>
      <h3>{t('CASH compatibility')}</h3>
      <p>{t('Ask this Host to look up an unused payment reference. The check uses no account balance and sends no funds.')}</p>
      <button className='secondary-action' type='button' disabled={Boolean(busy)} onClick={() => void check('status')}>
        {busy === 'status' ? t('Checking Host…') : t('Check payment status support')}
      </button>
      <p role='status' className='about-dotify-note'>
        {t.known(message)}
      </p>
      <p>
        {t(
          'For artist subscriptions, check the merchant payment interface with a high-numbered test purse identifier. Any returned balance or metadata is discarded.'
        )}
      </p>
      <button className='secondary-action' type='button' disabled={Boolean(busy)} onClick={() => void check('merchant')}>
        {busy === 'merchant' ? t('Checking Host…') : t('Check merchant payment support')}
      </button>
      <p role='status' className='about-dotify-note'>
        {t.known(merchantMessage)}
      </p>
    </section>
  );
}
