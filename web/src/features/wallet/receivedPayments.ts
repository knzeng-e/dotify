import { keccak256, stringToHex, zeroAddress } from 'viem';
import { artistActivity } from '../artist-studio/dashboard';
import type { ContributionReceipt } from '../donations/contributions';
import type { CatalogTrack, RoyaltyPayment } from '../../shared/types';

export type Receipt = {
  id: string;
  kind: 'listening' | 'gift' | 'tip';
  amount: bigint;
  hash: `0x${string}`;
  proofKind?: ContributionReceipt['proofKind'];
  title: string | null;
  timestamp: number | null;
};

// Use the same split aggregation and receipt identities as Studio. The inbox
// is a read model only. It cannot authorize a purchase, claim or key request.
export function receivedPayments(account: string, royalties: RoyaltyPayment[], contributions: ContributionReceipt[], tracks: CatalogTrack[]): Receipt[] {
  const address = account.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address) || address === zeroAddress) return [];
  const rows = artistActivity(
    royalties.filter(
      payment => payment.listener.toLowerCase() !== address && payment.amountWei > 0n && (payment.settlement === 'paid' || payment.settlement === 'claimed')
    ),
    contributions.filter(row => row.sender.toLowerCase() !== address && row.amount > 0n),
    tracks,
    address
  );
  return rows
    .filter(row => row.receivedWei > 0n && row.receivedWei <= row.grossWei)
    .map(row => ({
      id: row.id,
      kind: row.kind,
      amount: row.receivedWei,
      title: row.kind === 'gift' || row.missingTrackTitle ? null : row.title,
      hash: row.hash,
      proofKind: row.proofKind,
      timestamp: row.timestamp
    }));
}

// A passive scan has less information than the finalized read in Studio.
// Keep already proven receipts while this account stays connected. Never feed
// this presentation-only list back into earnings, claims or access decisions.
export function mergeReceiptInbox(previous: Receipt[], incoming: Receipt[]) {
  const receipts = new Map(previous.map(row => [row.id, row]));
  let changed = false;
  for (const row of incoming) {
    const prior = receipts.get(row.id);
    if (
      prior &&
      prior.hash === row.hash &&
      (prior.amount > row.amount ||
        (prior.amount === row.amount && prior.title === row.title && prior.timestamp === row.timestamp && prior.proofKind === row.proofKind))
    )
      continue;
    receipts.set(row.id, row);
    changed = true;
  }
  return changed ? [...receipts.values()].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0) || a.id.localeCompare(b.id)) : previous;
}

export const recentLimit = 10;

// Keep the list in receipt order while a listener opens an item. An older
// unread receipt stays on screen through its first read until it is closed.
export function recentReceipts(rows: readonly Receipt[], unseen: ReadonlySet<string>, expanded: string | null) {
  let read = 0;
  return rows.filter(row => unseen.has(row.id) || ++read <= recentLimit || row.id === expanded);
}

// Device-local review markers. No payer, title, amount, wallet or transaction
// hash is written verbatim. An opaque fingerprint is not a secret.
export function receiptScope(chain: number, account: string) {
  return 'dotify.receipts.v1.' + keccak256(stringToHex(chain + ':' + account.toLowerCase()));
}
export function marker(scope: string, id: string) {
  return keccak256(stringToHex(scope + ':' + id.toLowerCase()));
}
export function readMarkers(scope: string): Set<string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(scope) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter(id => typeof id === 'string' && /^0x[0-9a-f]{64}$/.test(id)) : []);
  } catch {
    return new Set();
  }
}

export function saveMarkers(scope: string, markers: ReadonlySet<string>): Set<string> {
  const next = readMarkers(scope);
  for (const item of markers) next.add(item);
  try {
    localStorage.setItem(scope, JSON.stringify([...next]));
  } catch {
    // A storage quota or private browsing mode must not block the wallet.
  }
  return next;
}
