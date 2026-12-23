import { useMemo } from 'react';
import { WalletModal } from './WalletModal';
import { useCatalogContext, useNavigation, useUiFeedback } from '../app/providers';
import { deriveSupportSummary } from '../features/wallet/supportSummary';

export function AccountWalletModal() {
  const { catalogTracks, catalogPaidAccessByTrackId } = useCatalogContext();
  const { navigateToView } = useNavigation();
  const { setShowWalletModal } = useUiFeedback();
  const collection = useMemo(() => deriveSupportSummary(catalogTracks, catalogPaidAccessByTrackId), [catalogTracks, catalogPaidAccessByTrackId]);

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
            title?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
          });
        });
      }}
    />
  );
}
