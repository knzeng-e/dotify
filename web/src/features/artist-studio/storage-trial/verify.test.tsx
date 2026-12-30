import { readFileSync } from 'node:fs';
import { deriveH160, ss58Encode } from '@parity/product-sdk/address';
import { compactNumber } from 'bulletin-bindings';
import { renderToStaticMarkup } from 'react-dom/server';
import { bytesToHex } from 'viem';
import { expect, it, vi } from 'vitest';
import { expectedCall, network, trialGraph, type Item, type Operation } from './fixture';
import { hashBytes } from '../../../shared/utils/hash';
import { trialHost } from './host';
import Trial from './panel';
import { assertMetadata, signedOperation } from './verify';

const metadata = Uint8Array.from(
  readFileSync(new URL('../../../../../research/bulletin-prototype/fixtures/bulletin-devnet-2005005-v16.scale', import.meta.url))
);
const key = new Uint8Array(32).fill(93);
const account = ss58Encode(key, 42);
const graph = trialGraph('ad'.repeat(16));

const mock = vi.hoisted(() => ({ connect: vi.fn(), chain: vi.fn(), signer: vi.fn() }));
vi.mock('../../productHost/productTransactionHost', () => ({ requireProductTransactionHost: async () => {} }));
vi.mock('../../productHost/productHost', () => ({
  resolveProductHostConfig: () => ({ productId: 'dotify-test01.dot' }),
  connectProductHostIdentity: mock.connect
}));
vi.mock('../../runtime/productRuntimeSigner', () => ({ createProductSignerManager: mock.signer }));
vi.mock('@parity/product-sdk/chain', () => ({ createChainClient: mock.chain }));
vi.mock('@parity/product-sdk-descriptors/devnet-bulletin', () => ({ devnet_bulletin: {} }));
vi.mock('@parity/product-sdk-tx', () => ({ isSigningRejection: (err: unknown) => err === 'user-cancelled' }));

// Synthetic signed-format bytes. An empty signature cannot authorize an
// operation. The chain checks signatures, this guard checks the wallet's intent.
function shape(op: Operation, item: Item, { tip = 0, nonce = 6, era = [212, 0], alg = 1 } = {}) {
  const body = Uint8Array.of(
    0x84,
    0,
    ...key,
    alg,
    ...new Uint8Array(64),
    ...era,
    ...compactNumber.enc(nonce),
    ...compactNumber.enc(tip),
    0,
    ...expectedCall(op, item)
  );
  return Uint8Array.of(...compactNumber.enc(body.length), ...body);
}

it('pins the public DevNet metadata and accepts only the expected signed operation', async () => {
  await assertMetadata(metadata);
  const changed = metadata.slice();
  changed[100] ^= 1;
  await expect(assertMetadata(changed)).rejects.toThrow();
  for (const item of graph) {
    for (const op of ['store', 'enable', 'disable'] as const) {
      const intent = { op, hash: item.digest, nonce: 6, after: 100 };
      expect(() => signedOperation(metadata, shape(op, item), account, intent, item)).not.toThrow();
    }
  }
});
it('refuses another payer, fee, nonce, immortal format, signature scheme, operation, block or trailing bytes', () => {
  const item = graph[0];
  const intent = { op: 'store' as const, hash: item.digest, nonce: 6, after: 100 };
  const check = (data: Uint8Array, who = account) => signedOperation(metadata, data, who, intent, item);
  const good = shape('store', item);
  expect(() => check(good, ss58Encode(new Uint8Array(32), 42))).toThrow();
  for (const change of [{ tip: 1 }, { nonce: 5 }, { era: [0] }, { alg: 0 }]) expect(() => check(shape('store', item, change))).toThrow();
  expect(() => check(shape('enable', item))).toThrow();
  expect(() => check(shape('store', graph[1]))).toThrow();
  expect(() => check(Uint8Array.of(...good, 0))).toThrow();
});

it('offers only a read first and hides unadmitted or stale trials', () => {
  const runtime = '0x' + 'c3'.repeat(20);
  const owner = '0x' + '84'.repeat(20);
  const now = Date.now();
  function screen(available: boolean, observedAt = now) {
    const option = { available, id: '0f'.repeat(16), floor: 1, reserveBytes: 1000, reserveOperations: 10, admitUntil: now + 60000 };
    return renderToStaticMarkup(
      <Trial runtime={runtime} owner={owner} publicKey={bytesToHex(key)} projection={{ observedAt, trials: { [runtime]: option } }} />
    );
  }
  expect(screen(false)).toBe('');
  expect(screen(true, now - 600000)).toBe('');
  expect(screen(true)).toContain('Inspect without signing');
  expect(screen(true)).not.toMatch(/Write [0-9]|Prepay and renew|0xc3c3/);
});

it('inspects via the Host without a signer, rechecks the account after approval and validates the finalized body', async () => {
  const item = graph[0],
    operator = { evmAddress: deriveH160(key), productPublicKey: bytesToHex(key) };
  const scope = {
    id: 'ad'.repeat(16),
    owner: operator.evmAddress.toLowerCase(),
    runtime: '0x' + '68'.repeat(20),
    publicKey: operator.productPublicKey,
    observed: Date.now(),
    admitUntil: Date.now() + 120000,
    reserveBytes: 1000,
    reserveOperations: 10,
    floor: 80,
    available: true
  };
  const at = hashBytes(key),
    signal = new AbortController().signal;
  const intent = { op: 'store' as const, hash: item.digest, after: 100, nonce: 6 };
  const final = hashBytes(item.data);
  const encoded = shape('store', item);
  const create = vi.fn(async () => encoded);
  const submit = vi.fn(async () => ({
    ok: true,
    txHash: hashBytes(encoded),
    block: { number: 101, index: 0, hash: final },
    events: [
      { type: 'System', value: { type: 'ExtrinsicSuccess' } },
      { type: 'TransactionStorage', value: { type: 'Stored', value: { index: 1, content_hash: item.digest } } }
    ]
  }));
  const body = vi.fn(async () => [encoded]);
  const account_authorization = vi.fn(async () => ({
    transactions_allowance: 100,
    transactions_used: 1,
    bytes_allowance: 5000n,
    bytes_used: 0n,
    bytes_permanent_used: 0n,
    expires_at: 120000
  }));
  const account_nonce = vi.fn(async () => 6);
  const blank = { getValue: async () => undefined };
  const api = {
    query: {
      TransactionStorage: { RetentionPeriod: { getValue: async () => 20000 }, TransactionByContentHash: blank },
      DataRenewal: { PermanentStorageUsed: { getValue: async () => 20n }, Renewals: blank }
    },
    apis: { BulletinTransactionStorageApi: { account_authorization }, AccountNonceApi: { account_nonce } },
    constants: { DataRenewal: { MaxPermanentStorageSize: () => 7000n } },
    tx: { TransactionStorage: { store_with_cid_config: () => ({ getEncodedData: async () => expectedCall('store', item), create }) } }
  };
  const destroy = vi.fn(),
    close = vi.fn();
  mock.connect.mockResolvedValue(operator);
  mock.chain.mockResolvedValue({
    raw: {
      bulletin: {
        getChainSpecData: async () => ({ genesisHash: network }),
        getUnsafeApi: () => api,
        getFinalizedBlock: async () => ({ hash: at, number: 100 }),
        getMetadata: async () => metadata,
        submit,
        getBlockBody: body
      }
    },
    destroy
  });
  mock.signer.mockResolvedValue({ getSigner: () => ({ publicKey: key }), destroy: close });
  const port = await trialHost(scope, signal);
  expect(await port.inspect(signal)).toMatchObject({ head: 100, nonce: 6, ops: 99, shared: 6980n });
  expect(account_authorization).toHaveBeenCalledWith(account, { at, signal });
  expect(mock.signer).not.toHaveBeenCalled();
  scope.available = false;
  expect(await port.send(intent, item, signal)).toBe('not-sent');
  scope.available = true;
  const abort = new AbortController();
  abort.abort();
  expect(await port.send(intent, item, abort.signal)).toBe('not-sent');
  expect(mock.signer).not.toHaveBeenCalled();
  create.mockRejectedValueOnce('user-cancelled');
  expect(await port.send(intent, item, signal)).toBe('declined');
  create.mockImplementationOnce(async () => {
    mock.connect.mockResolvedValueOnce({ ...operator, productPublicKey: at });
    return encoded;
  });
  expect(await port.send(intent, item, signal)).toBe('not-sent');
  create.mockResolvedValueOnce(shape('store', graph[1]));
  expect(await port.send(intent, item, signal)).toBe('not-sent');
  expect(submit).not.toHaveBeenCalled();
  expect(await port.send(intent, item, signal)).toMatchObject({ tx: hashBytes(encoded), height: 101, storageIndex: 1 });
  expect(submit).toHaveBeenCalledTimes(1);
  expect(body).toHaveBeenCalledWith(final, signal);
  body.mockResolvedValueOnce([]);
  await expect(port.send(intent, item, signal)).rejects.toThrow();
  expect(close).toHaveBeenCalledTimes(5);
  port.destroy();
  expect(destroy).toHaveBeenCalledOnce();
});
