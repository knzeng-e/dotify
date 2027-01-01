// The initial payment and any later read remain separate observations.
// A saved transaction alone is insufficient, even with access and a key.
export function observedRecovery(payment, events, chainId) {
  if (
    !payment ||
    payment.kind !== 'payment' ||
    payment.ok !== false ||
    !Number.isSafeInteger(chainId) ||
    chainId < 1 ||
    !Number.isSafeInteger(payment.timestamp) ||
    !/^0x[0-9a-f]{64}$/i.test(payment.txHash) ||
    /^0x0+$/i.test(payment.txHash) ||
    !Number.isSafeInteger(payment.attempts) ||
    payment.attempts < 1
  )
    return false;
  const start = events.lastIndexOf(payment);
  if (start < 0) return false;
  const later = events.slice(start + 1);
  if (later.some(event => event?.kind === 'payment')) return false;
  const read = later.reverse().find(event => event?.kind === 'access-readback' && event.recoveredTxHash !== undefined);
  const same = (left, right) => typeof left === 'string' && typeof right === 'string' && left.toLowerCase() === right.toLowerCase();
  return Boolean(
    read &&
    Number.isSafeInteger(read.timestamp) &&
    read.timestamp >= payment.timestamp &&
    read.chainId === chainId &&
    read.hasPaid === true &&
    read.canAccess === true &&
    same(read.recoveredTxHash, payment.txHash) &&
    same(read.listenerAddress, payment.listenerAddress) &&
    same(read.runtimeAddress, payment.runtimeAddress) &&
    same(read.contentHash, payment.contentHash)
  );
}
