import { useCatalogCopy, localizedAccessMessage, splitLabel } from '../i18n/catalog';
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Dialog } from './Dialog';
import type { AccessGate } from '../shared/types';
import { buildClassicAccessReceipt, classicAccessMessage } from '../features/access/accessPromise';
import type { DotifyNativeRuntimeAsset } from '../features/payments/paymentModel';

// A confirmed payment can coexist with a failed access check. Offer only
// the ordinary player check here. Success replaces this prompt with playback.
export function RecordedAccessCheck({ pending, onRetry }: { pending: boolean; onRetry: () => void }) {
  const t = useCatalogCopy();
  const [checked, setChecked] = useState(false);
  return (
    <div className='listening-choice'>
      <div>
        <span className='choice-caption' data-testid='locked-player-state' role='status'>
          {pending ? t('Checking access…') : checked ? t('Access still unverified. No new payment sent.') : t('Access needed to play')}
        </span>
        <strong data-testid='player-access-price'>{t('Payment recorded')}</strong>
      </div>
      <button
        type='button'
        className='choice-action'
        disabled={pending}
        onClick={() => {
          setChecked(true);
          onRetry();
        }}
      >
        {t('Check access again')}
      </button>
    </div>
  );
}

export function AccessGateOverlay({
  gate,
  termsKnown,
  onCheck,
  nativePaymentAsset,
  onDismiss,
  onPay,
  onSignIn
}: {
  gate: AccessGate;
  termsKnown: boolean;
  onCheck: () => Promise<unknown>;
  nativePaymentAsset: Pick<DotifyNativeRuntimeAsset, 'symbol'>;
  onDismiss: () => void;
  onPay?: () => void;
  onSignIn?: () => void;
}) {
  const t = useCatalogCopy();
  const [checking, setChecking] = useState(false);
  const classicAction = gate.track.accessMode === 'classic' && (gate.actionType === 'payment' || gate.actionType === 'signin') ? gate.actionType : null;
  const unconfirmed = gate.track.active !== false && gate.track.accessMode === 'classic' && !termsKnown;
  const classicReceipt = classicAction && !unconfirmed ? buildClassicAccessReceipt(gate.track, nativePaymentAsset) : null;

  const displayedPrice = classicReceipt ? t.decimal(classicReceipt.supportAmount) : '';

  // The unit can resolve while this dialog is open. Keep the original
  // action and use the receipt amount for every mention of the price.
  const message =
    t.language === 'fr'
      ? localizedAccessMessage(t, gate, classicReceipt?.supportAmount)
      : classicReceipt && classicAction
        ? classicAccessMessage(gate.track.title, classicReceipt.supportAmount, classicAction)
        : gate.message;

  return (
    <Dialog
      className='access-gate'
      size='compact'
      dataAttributes={{ action: gate.actionType, access: gate.track.accessMode, testid: 'access-warning' }}
      initialFocus='dialog'
      labelledBy='access-gate-title'
      describedBy='access-gate-message'
      onClose={onDismiss}
    >
      <div className='access-gate-header'>
        <span>
          <KeyRound size={17} aria-hidden='true' />
        </span>
        <strong id='access-gate-title'>{unconfirmed ? t('Check listening terms') : t.known(gate.title)}</strong>
      </div>
      <div className='access-gate-copy'>
        <p className='access-gate-message' id='access-gate-message'>
          {unconfirmed ? t('The price and currency for this track are not confirmed.') : message}
        </p>
        <p className='access-gate-hint'>{unconfirmed ? t('You can check again without sending a payment.') : t.known(gate.hint)}</p>
      </div>
      {classicReceipt && (
        <section className='access-gate-receipt' aria-label={t('Access payment for {title}', { title: gate.track.title })}>
          <div className='access-gate-price' aria-label={t('Access price {amount}', { amount: displayedPrice })}>
            <span>{t('Unlock this track')}</span>
            <strong>{displayedPrice}</strong>
          </div>
          <p className='access-gate-split-title'>{t('Where your payment goes')}</p>
          <dl>
            {classicReceipt.recipients.map(recipient => (
              <div key={`${recipient.label}-${recipient.account ?? recipient.value}`}>
                <dt>{splitLabel(t, recipient.label, gate.track.artist)}</dt>
                <dd>{recipient.value}</dd>
              </div>
            ))}
            <div>
              <dt>{t('Network fee')}</dt>
              <dd>{t('Additional, shown before you approve')}</dd>
            </div>
          </dl>
          <details className='access-gate-details'>
            <summary>{t('How access works')}</summary>
            <dl>
              {classicReceipt.terms.map(term => (
                <div key={term.label}>
                  <dt>{t.known(term.label)}</dt>
                  <dd>{t.known(term.value)}</dd>
                </div>
              ))}
            </dl>
            <p>{t.known(classicReceipt.settlementNote)}</p>
            {classicReceipt.recipients.some(recipient => recipient.account) && (
              <dl>
                {classicReceipt.recipients
                  .filter(recipient => recipient.account)
                  .map(recipient => (
                    <div key={`account-${recipient.label}-${recipient.account}`}>
                      <dt>{t('{recipient} account', { recipient: splitLabel(t, recipient.label, gate.track.artist) })}</dt>
                      <dd>
                        <code>{recipient.account}</code>
                      </dd>
                    </div>
                  ))}
              </dl>
            )}
          </details>
        </section>
      )}
      <div className='access-gate-actions'>
        {gate.actionType === 'payment' && onPay && classicReceipt && (
          <button
            className='primary-action access-gate-primary'
            type='button'
            data-testid='classic-unlock-button'
            onClick={onPay}
            aria-label={t('Pay {amount} to unlock {title}', { amount: displayedPrice, title: gate.track.title })}
          >
            <KeyRound size={16} aria-hidden='true' />
            {t('Pay {amount} to unlock', { amount: displayedPrice })}
          </button>
        )}
        {unconfirmed && (
          <button
            className='primary-action access-gate-primary'
            type='button'
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              try {
                await onCheck();
              } finally {
                setChecking(false);
              }
            }}
          >
            {checking ? t('Checking the artist’s terms…') : t('Check current terms')}
          </button>
        )}
        {!unconfirmed && gate.actionType === 'signin' && onSignIn && (
          <button className='primary-action access-gate-primary' type='button' onClick={onSignIn}>
            {t('Choose account')}
          </button>
        )}
        <button className='secondary-action' type='button' onClick={onDismiss}>
          {t('Not now')}
        </button>
      </div>
    </Dialog>
  );
}
