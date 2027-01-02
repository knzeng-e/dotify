import type { Book, Snapshot } from './session';

// The operator's strict v1 format is independent of the live inspection.
export function inspectionRecord(account: string, blocks: string[], book: Book, read: Snapshot) {
  const { at, genesis, head, publicKey, nonce, grantEnd, ops, store, renew, shared, inventory } = read;
  const snapshot = { at, genesis, head, publicKey, nonce, grantEnd, ops, store, renew, shared, inventory };
  return JSON.stringify({ network: genesis, account, blocks, book, snapshot }, (_, value) => (typeof value === 'bigint' ? value.toString() : value), 2);
}
