import { createContext, useContext } from 'react';
import type { Receipt } from './receivedPayments';

interface Receipts {
  rows: Receipt[];
  unseen: ReadonlySet<string>;
  review: (ids: readonly string[]) => void;
  symbol: string;
  delayed: boolean;
}

export const WalletReceipts = createContext<Receipts>({ rows: [], unseen: new Set(), review: () => {}, symbol: '', delayed: false });
export const useWalletReceipts = () => useContext(WalletReceipts);
