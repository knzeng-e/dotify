// UI feedback provider - owns the two app-wide overlay states that any surface
// can trigger: the transaction feedback modal and the wallet modal visibility.
// Extracted from App.tsx so the shell no longer threads setTransactionFeedback /
// setShowWalletModal down through hooks and views. Fail closed: the accessor
// throws outside the provider rather than returning a silent no-op.

import { createContext, useCallback, useContext, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { TransactionFeedback, UiNotice } from '../../shared/types';

export type WalletModalReason = 'account' | 'support' | 'artist';

type UiFeedbackValue = {
  transactionFeedback: TransactionFeedback | null;
  setTransactionFeedback: Dispatch<SetStateAction<TransactionFeedback | null>>;
  dismissedPublications: ReadonlySet<string>;
  setPublicationDismissed: (id: string, dismissed: boolean) => void;
  notices: UiNotice[];
  pushNotice: (notice: Omit<UiNotice, 'id'>) => void;
  dismissNotice: (id: string) => void;
  showWalletModal: boolean;
  setShowWalletModal: Dispatch<SetStateAction<boolean>>;
  walletModalReason: WalletModalReason;
  openWalletModal: (reason?: WalletModalReason) => void;
};

const UiFeedbackContext = createContext<UiFeedbackValue | null>(null);

export function UiFeedbackProvider({ children }: { children: ReactNode }) {
  const [transactionFeedback, setTransactionFeedback] = useState<TransactionFeedback | null>(null);
  // Both shells mount their own dialog. Share publication dismissal across them
  // when the artist browses Music and returns to Studio.
  const [dismissedPublications, setDismissedPublications] = useState<ReadonlySet<string>>(() => new Set());
  const setPublicationDismissed = useCallback((id: string, dismissed: boolean) => {
    setDismissedPublications(previous => {
      const next = new Set(previous);
      if (dismissed) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const [notices, setNotices] = useState<UiNotice[]>([]);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [walletModalReason, setWalletModalReason] = useState<WalletModalReason>('account');

  const pushNotice = useCallback((notice: Omit<UiNotice, 'id'>) => {
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    setNotices(previous => [...previous.slice(-2), { id, ...notice }]);
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setNotices(previous => previous.filter(notice => notice.id !== id));
  }, []);

  const openWalletModal = useCallback((reason: WalletModalReason = 'account') => {
    setWalletModalReason(reason);
    setShowWalletModal(true);
  }, []);

  const value = useMemo<UiFeedbackValue>(
    () => ({
      transactionFeedback,
      setTransactionFeedback,
      dismissedPublications,
      setPublicationDismissed,
      notices,
      pushNotice,
      dismissNotice,
      showWalletModal,
      setShowWalletModal,
      walletModalReason,
      openWalletModal
    }),
    [
      transactionFeedback,
      dismissedPublications,
      setPublicationDismissed,
      notices,
      pushNotice,
      dismissNotice,
      showWalletModal,
      walletModalReason,
      openWalletModal
    ]
  );

  return <UiFeedbackContext.Provider value={value}>{children}</UiFeedbackContext.Provider>;
}

export function useUiFeedback(): UiFeedbackValue {
  const value = useContext(UiFeedbackContext);
  if (!value) throw new Error('useUiFeedback must be used within a UiFeedbackProvider.');
  return value;
}
