import { WalletModal } from './WalletModal';
import { useCatalogContext, useNavigation, useUiFeedback } from '../app/providers';

export function AccountWalletModal() {
  const { collection } = useCatalogContext();
  const { navigateToView } = useNavigation();
  const { setShowWalletModal } = useUiFeedback();

  return (
    <WalletModal
      collection={collection}
      onOpenAccountDetails={() => {
        setShowWalletModal(false);
        navigateToView('you');
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            const title = document.getElementById('account-dashboard-title');
            title?.focus({ preventScroll: true });
            title?.scrollIntoView({ block: 'start', behavior: 'instant' });
          });
        });
      }}
    />
  );
}
