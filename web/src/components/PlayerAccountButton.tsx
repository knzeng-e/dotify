import { usePlayerCopy } from '../i18n/player';
import { PaymentBadge, useReceiptLabel } from './ReceivedPayments';
import { ChevronRight, Wallet } from 'lucide-react';
import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import { useWalletContext } from '../app/providers/WalletProvider';

/** Opens the same account/disconnect sheet without leaving the listening view. */
export function PlayerAccountButton({ onSelect }: { onSelect?: () => void }) {
  const t = usePlayerCopy();
  const { walletState } = useWalletContext();
  const { openWalletModal } = useUiFeedback();
  const receiptLabel = useReceiptLabel();
  const connected = walletState.status === 'connected';
  return (
    <button
      className={onSelect ? 'room-wallet-option' : 'icon-action player-account-trigger'}
      type='button'
      data-connected={connected}
      aria-description={receiptLabel || undefined}
      aria-label={onSelect ? undefined : connected ? t('Account options for {name}', { name: walletState.wallet.label }) : t('Connect account')}
      title={connected ? t('Account & disconnect') : t('Connect account')}
      aria-haspopup='dialog'
      onClick={() => {
        onSelect?.();
        openWalletModal('account');
      }}
    >
      <Wallet size={20} aria-hidden='true' />
      {onSelect && (
        <span>
          {t('Wallet')}
          <small dir='auto'>{connected ? walletState.wallet.label : t('Connect account')}</small>
        </span>
      )}
      {connected && <PaymentBadge />}
      {onSelect && <ChevronRight size={17} aria-hidden='true' />}
    </button>
  );
}
