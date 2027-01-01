import type { Hash, TransactionReceipt } from 'viem';
import { getPublicClient } from '../../shared/config/contracts';

// viem may resolve waitForTransactionReceipt with a successful *replacement*,
// even a cancellation. A receipt can settle only the exact submitted hash.
export function receiptOutcome(hash: Hash, receipt: Pick<TransactionReceipt, 'transactionHash' | 'blockHash' | 'status' | 'blockNumber'>) {
  if (
    !/^0x[\da-f]{64}$/i.test(hash) ||
    /^0x0+$/i.test(hash) ||
    typeof receipt?.transactionHash !== 'string' ||
    receipt.transactionHash.toLowerCase() !== hash.toLowerCase() ||
    typeof receipt.blockNumber !== 'bigint' ||
    receipt.blockNumber <= 0n ||
    !/^0x[\da-f]{64}$/i.test(receipt.blockHash) ||
    /^0x0+$/i.test(receipt.blockHash)
  )
    return 'unknown';
  if (receipt.status === 'success') return 'confirmed';
  if (receipt.status === 'reverted') return 'reverted';
  return 'unknown';
}

// A manual check never opens a wallet, waits for a new signature or
// looks up a different transaction. The catalog is verified separately.
export async function readPublicationReceipt(ethRpcUrl: string, hash: Hash) {
  try {
    const receipt = await getPublicClient(ethRpcUrl).getTransactionReceipt({ hash });
    return receiptOutcome(hash, receipt);
  } catch {
    // A missing receipt is compatible with a transaction still in flight.
  }
  return 'unknown';
}
