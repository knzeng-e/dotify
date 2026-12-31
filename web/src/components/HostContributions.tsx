import { useCatalogCopy, localizedCatalogDiagnostic } from '../i18n/catalog';
import { CircleCheck, RefreshCw } from 'lucide-react';
import { useWalletContext, useSessionContext, useUiFeedback } from '../app/providers';

export function HostContributions() {
  const t = useCatalogCopy();
  const wallet = useWalletContext();
  const session = useSessionContext();
  const { openWalletModal } = useUiFeedback();
  if (session.mode !== 'host' || !session.roomId) return null;
  const { status, message, retry } = session.hostTipBinding;
  const retryRemoval = status === 'release-unconfirmed';
  return (
    <div className='host-contributions' role='status'>
      {status === 'ready' ? (
        <p>
          <CircleCheck size={16} aria-hidden='true' /> {t('Host tips connected.')} {localizedCatalogDiagnostic(t, message)}
        </p>
      ) : (
        <>
          <p>{localizedCatalogDiagnostic(t, message) || t('Connecting your host account…')}</p>
          {status !== 'connecting' && (
            <button
              type='button'
              className='secondary-action compact-action'
              onClick={() => (wallet.connectedWallet || retryRemoval ? retry() : openWalletModal('support'))}
            >
              <RefreshCw size={16} aria-hidden='true' />{' '}
              {retryRemoval
                ? wallet.connectedWallet
                  ? t('Retry account change')
                  : t('Unlink previous account')
                : wallet.connectedWallet
                  ? t('Retry connection')
                  : t('Connect for host tips')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
