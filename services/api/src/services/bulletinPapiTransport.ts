// Explicit PAPI 3 composition for the prepared server adapter. Caller transfers
// ownership of a dedicated client; abort/close destroys it. No network defaults,
// environment signer, wallet selection, auto-renewal or retry.
import assert from 'node:assert/strict';
import { createBulletinRpcTransport } from './bulletinTransport.js';
import { verifyBulletinBlock, BULLETIN_GRAPH_MAX } from './bulletinGraph.js';
import { BULLETIN_FINALITY_MS } from './bulletinLimits.js';
import { watchFinalized } from './bulletinFinality.js';
import { timedBulletinTransport, type PublicationTimings } from './bulletinTiming.js';
import { requireBulletinAuthorization, requireBulletinQuota } from './publicationAdmission.js';
import { serializeStoreAdmission, StaleStoreAuthorization } from './bulletinStoreAdmission.js';
import { createBulletinReadLane } from './bulletinReadLane.js';

import type { PolkadotClient } from 'polkadot-api';
import type { BulletinTransactionCreator } from './bulletinFinality.js';
import type { BulletinRpc } from './bulletinTransport.js';
import type { BulletinMediaTransport, BulletinStoreIdentity } from './bulletinMedia.js';
export type BulletinSigner = { account: string; createTransaction: BulletinTransactionCreator; dispose(): void };
export type BulletinReserve = { transactions: number; bytes: number; storageBytes?: number };

function checkedReserve(value: BulletinReserve) {
  const floor = { ...value };
  assert.ok(
    Number.isSafeInteger(floor.transactions) &&
      floor.transactions >= 0 &&
      Number.isSafeInteger(floor.bytes) &&
      floor.bytes >= 0 &&
      Number.isSafeInteger(floor.storageBytes ?? 0) &&
      (floor.storageBytes ?? 0) >= 0,
    'Invalid renewal reserve'
  );
  return floor;
}

export function createPapiMediaTransport({
  client,
  identity,
  signer = null,
  budget,
  reserved = { transactions: 0, bytes: 0 },
  currentReserve,
  timings
}: {
  client: Pick<PolkadotClient, '_request' | 'destroy' | 'getUnsafeApi'>;
  identity: BulletinStoreIdentity;
  signer?: Pick<BulletinSigner, 'account' | 'createTransaction'> | null;
  budget: { maxBytes: number; maxTransactions: number; minimumLifetimeBlocks?: number };
  reserved?: BulletinReserve;
  currentReserve?: () => Promise<BulletinReserve>;
  timings?: PublicationTimings;
}) {
  identity = { ...identity };
  signer = signer === null ? null : { ...signer };
  assert.ok(client && typeof client._request === 'function' && typeof client.destroy === 'function', 'Dedicated PAPI client required');
  assert.ok(
    signer === null || (signer.account === identity.account && typeof signer.createTransaction === 'function'),
    'Explicit matching transaction creator required'
  );
  assert.ok(
    budget &&
      Number.isSafeInteger(budget.maxBytes) &&
      budget.maxBytes > 0 &&
      budget.maxBytes <= 2 * BULLETIN_GRAPH_MAX &&
      Number.isSafeInteger(budget.maxTransactions) &&
      budget.maxTransactions > 0 &&
      budget.maxTransactions <= 8192,
    'Explicit bounded session allowance required'
  );
  const allowance = { ...budget },
    issued = new Map<number, { bytes: number; block: number | null }>();
  const rpcReads = createBulletinReadLane(4);
  let closed = false,
    attempts = 0,
    bytes = 0;
  const checking = new Set<number>();
  const reserve = serializeStoreAdmission();
  const close = () => {
    if (!closed) {
      closed = true;
      rpcReads.close();
      client.destroy();
    }
  };
  const request: BulletinRpc = async (method, params, signal) => {
    signal.throwIfAborted();
    assert.ok(!closed, 'Bulletin client is closed; create a new transport for reconciliation');
    let abort: () => void = () => undefined;
    try {
      return await rpcReads.run(signal, () =>
        Promise.race([
          Promise.resolve().then(() => {
            signal.throwIfAborted();
            return client._request(method, params);
          }),
          new Promise<never>((_, reject) => {
            abort = () => {
              close();
              reject(signal.reason);
            };
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) abort();
          })
        ])
      );
    } finally {
      signal.removeEventListener('abort', abort);
    }
  };
  const submit: Parameters<typeof createBulletinRpcTransport>[0]['submit'] = signer
    ? async (block, intent, signal) => {
        const { nonce, afterBlock } = intent;
        const held = { transactions: 0, storageBytes: 0, renewalBytes: 0, ...intent.reserve };
        assert.ok(
          Object.values(held).every(n => Number.isSafeInteger(n) && n >= 0),
          'Invalid job reserve'
        );
        // Check before joining the lane. A latched refusal skips the check
        // inside it and must never certify a duplicate nonce as unsent.
        assert.ok(!checking.has(nonce) && !issued.has(nonce), 'Duplicate reservation or already issued nonce');
        checking.add(nonce);
        try {
          await reserve(intent, async () => {
            signal.throwIfAborted();
            assert.ok(!closed, 'Closed transport');
            assert.ok(attempts < allowance.maxTransactions && bytes + block.bytes.length <= allowance.maxBytes, 'Bulletin live session allowance exhausted');
            const status = await transport.status(signal);
            signal.throwIfAborted();
            assert.ok(!closed, 'Closed transport');
            if (status.head < Math.max(afterBlock, base.latestFinalizedHead())) throw new StaleStoreAuthorization();
            const outstanding = [...issued.values()].filter(entry => entry.block === null || entry.block > status.head);
            requireBulletinAuthorization(identity, status.authorization.expiresAt, status.head + minimumLifetimeBlocks + 1);
            requireBulletinQuota(
              identity,
              outstanding.length + 1 + held.transactions - status.authorization.remainingTransactions,
              BigInt(block.bytes.length + outstanding.reduce((sum, entry) => sum + entry.bytes, 0)) +
                BigInt(held.storageBytes) -
                BigInt(status.authorization.remainingBytes),
              BigInt(held.renewalBytes) - BigInt(status.authorization.remainingRenewBytes)
            );
            issued.set(nonce, { bytes: block.bytes.length, block: null });
            attempts++;
            bytes += block.bytes.length;
          });
        } finally {
          checking.delete(nonce);
        }
        const abort = () => close();
        signal.addEventListener('abort', abort, { once: true });
        try {
          signal.throwIfAborted();
          assert.ok(!closed, 'Closed transport');
          const cid = verifyBulletinBlock(block.cid, block.bytes);
          const tx = client.getUnsafeApi().tx.TransactionStorage.store_with_cid_config({
            data: block.bytes,
            cid: { codec: BigInt(cid.code), hashing: { type: 'Blake2b256', value: undefined } }
          });
          const milestone = timings?.transaction();
          const wait = () =>
            watchFinalized(tx, signer.createTransaction, nonce, {
              timeoutMs: BULLETIN_FINALITY_MS,
              signal,
              onFinalizedHead: base.observeFinalizedHead,
              ...(milestone
                ? { onMilestone: (stage: 'created' | 'broadcasted' | 'inBestBlock') => milestone(stage === 'inBestBlock' ? 'firstInclusion' : stage) }
                : {})
            });
          const position = await (timings ? timings.measure('submitAndFinalize', wait) : wait());
          issued.get(nonce)!.block = position.block;
          const receipt = await transport.lookup(block.cid, signal);
          assert.ok(receipt && receipt.block === position.block && receipt.index === position.index, 'Finalized store differs from CID readback');
          return { ...receipt, account: identity.account, nonce };
        } finally {
          signal.removeEventListener('abort', abort);
        }
      }
    : undefined;
  const minimumLifetimeBlocks = Math.max(100, budget.minimumLifetimeBlocks ?? 100);
  const base = createBulletinRpcTransport({ identity, request, minimumLifetimeBlocks, ...(submit ? { submit } : {}) });
  const raw = timings ? timedBulletinTransport(base, timings) : base;
  const initialReserve = checkedReserve(reserved);
  const transport: BulletinMediaTransport = {
    ...raw,
    async status(signal) {
      const status = await raw.status(signal);
      // Include registrations made while the grant was in flight. Replace the
      // initial floor, never debit both snapshots against the same grant.
      const floor = currentReserve ? checkedReserve(await currentReserve()) : initialReserve;
      signal.throwIfAborted();
      assert.ok(!closed, 'Closed transport');
      requireBulletinAuthorization(identity, status.authorization.expiresAt, status.head + minimumLifetimeBlocks + 1);
      const tx = status.authorization.remainingTransactions - floor.transactions;
      const bytes = BigInt(status.authorization.remainingRenewBytes) - BigInt(floor.bytes);
      const storage = BigInt(status.authorization.remainingBytes) - BigInt(floor.storageBytes ?? 0);
      requireBulletinQuota(identity, -tx, -storage, -bytes, floor.storageBytes === undefined ? { retainedOnly: true } : undefined);
      return {
        ...status,
        authorization: {
          ...status.authorization,
          remainingTransactions: tx,
          remainingRenewBytes: bytes,
          ...(floor.storageBytes !== undefined && { remainingBytes: storage })
        }
      };
    }
  };
  return {
    transport,
    close,
    get attemptedTransactions() {
      return attempts;
    }
  };
}
