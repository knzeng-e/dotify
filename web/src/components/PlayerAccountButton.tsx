import { usePlayerCopy } from '../i18n/player';
import { PaymentBadge, useReceiptLabel } from './ReceivedPayments';
import { Wallet } from 'lucide-react';
import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import { useWalletContext } from '../app/providers/WalletProvider';

/** Opens the same account/disconnect sheet without leaving the listening view. */
export function PlayerAccountButton() {
  const t = usePlayerCopy();
  const { walletState } = useWalletContext();
  const { openWalletModal } = useUiFeedback();
  const receiptLabel = useReceiptLabel();
  const connected = walletState.status === 'connected';
  return (
    <button
      className='icon-action player-account-trigger'
      type='button'
      data-connected={connected}
      aria-description={receiptLabel || undefined}
      aria-label={connected ? t('Account options for {name}', { name: walletState.wallet.label }) : t('Connect account')}
      title={connected ? t('Account & disconnect') : t('Connect account')}
      onClick={() => openWalletModal('account')}
    >
      <Wallet size={20} aria-hidden='true' />
      {connected && <PaymentBadge />}
    </button>
  );
}
