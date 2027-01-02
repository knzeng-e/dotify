import { readFileSync } from 'node:fs';
import { deriveH160, ss58Encode } from '@parity/product-sdk/address';
import { compactNumber } from 'bulletin-bindings';
import { renderToStaticMarkup } from 'react-dom/server';
import { bytesToHex } from 'viem';
import { afterEach, expect, it, vi } from 'vitest';
import { expectedCall, network, trialGraph, type Item, type Operation } from './fixture';
import { hashBytes } from '../../../shared/utils/hash';
import { trialHost } from './host';
import { keyFor, readTrial, receiptChoice, runTrial, saveTrial } from './session';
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

function hostError(tag: string) {
  return Object.assign(Error('createTransaction failed: ' + tag), { cause: { tag: 'Domain', value: { tag: 'V2', value: { tag } } } });
}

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

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

async function openHost() {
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
  const final = hashBytes(item.data);
  const encoded = shape('store', item);
  const create = vi.fn<(sign: PreparedCall, opts: unknown) => Promise<Uint8Array>>(async () => encoded);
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
  const grant = {
    transactions_allowance: 100,
    transactions_used: 1,
    bytes_allowance: 5000n,
    bytes_used: 0n,
    bytes_permanent_used: 0n,
    expires_at: 120000
  };
  const account_authorization = vi.fn(async () => grant);
  const account_nonce = vi.fn(async (_account: string, _opts: { at: string }) => 6);
  const getFinalizedBlock = vi.fn(async () => ({ hash: at, number: 100 }));
  const retention = vi.fn(async () => 20000);
  const used = vi.fn(async () => 20n);
  const position = vi.fn(async (_digest: string): Promise<number[] | undefined> => undefined);
  const registration = vi.fn(async (_digest: string): Promise<object | undefined> => undefined);
  const held = new Set<string>();
  const hodlBlock = vi.fn((hash: string) => {
    held.add(hash);
    return () => held.delete(hash);
  });
  const row = { cid_codec: BigInt(item.codec), size: item.data.length, content_hash: item.digest, hashing: { type: 'Blake2b256' } };
  const blockHash = vi.fn(async (_height: number) => at);
  const events = vi.fn(
    async (): Promise<unknown[]> => [
      { phase: { type: 'ApplyExtrinsic', value: 0 }, event: { type: 'System', value: { type: 'ExtrinsicSuccess' } } },
      {
        phase: { type: 'ApplyExtrinsic', value: 0 },
        event: { type: 'TransactionStorage', value: { type: 'Stored', value: { index: 1, content_hash: item.digest } } }
      }
    ]
  );
  const getMetadata = vi.fn(async () => metadata);
  const getBlockHeader = vi.fn(async () => ({ number: 101, parentHash: at }));
  const api = {
    query: {
      System: { BlockHash: { getValue: blockHash }, Events: { getValue: events } },
      TransactionStorage: {
        RetentionPeriod: { getValue: retention },
        TransactionByContentHash: { getValue: position },
        Transactions: { getValue: async () => [{}, row] }
      },
      DataRenewal: { PermanentStorageUsed: { getValue: used }, Renewals: { getValue: registration } }
    },
    apis: { BulletinTransactionStorageApi: { account_authorization, can_renew: async () => true }, AccountNonceApi: { account_nonce } },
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
        hodlBlock,
        getFinalizedBlock,
        getMetadata,
        getBlockHeader,
        submit,
        getBlockBody: body
      }
    },
    destroy
  });
  mock.signer.mockResolvedValue({ getSigner: () => ({ publicKey: key }), destroy: close });
  const port = await trialHost(scope, signal);
  let data: string | null = null;
  const storage = {
    getItem: () => data,
    setItem: (_key: string, value: string) => {
      data = value;
    }
  };
  const run = (choice: Parameters<typeof runTrial>[3] = 'read', request = signal) => runTrial(scope, port, storage, choice, request);
  const { book, read, approval } = await run();
  if (!book || !read || !approval) throw Error('Expected a pending review');
  const review = { book, read, choice: approval, onSubmitting: vi.fn() };
  const send = (request = signal) => port.send(review, request);
  return {
    read,
    run,
    choice: approval,
    send,
    book: () => readTrial(scope, storage),
    storage,
    held,
    hodlBlock,
    blockHash,
    events,
    getMetadata,
    getBlockHeader,
    port,
    scope,
    operator,
    signal,
    at,
    final,
    encoded,
    account_authorization,
    grant,
    account_nonce,
    used,
    retention,
    position,
    registration,
    getFinalizedBlock,
    close,
    create,
    submit,
    body,
    destroy
  };
}

it('inspects via the Host without a signer, rechecks the account after approval and validates the finalized body', async () => {
  const { read, send, port, scope, operator, signal, at, final, encoded, account_authorization, close, create, submit, body, destroy } = await openHost();
  expect(read).toMatchObject({ head: 100, nonce: 6, ops: 99, shared: 6980n });
  expect(account_authorization).toHaveBeenCalledWith(account, { at, signal });
  expect(mock.signer).not.toHaveBeenCalled();
  scope.available = false;
  expect(await send()).toBe('not-sent');
  scope.available = true;
  const abort = new AbortController();
  abort.abort();
  expect(await send(abort.signal)).toBe('not-sent');
  expect(mock.signer).not.toHaveBeenCalled();
  create.mockRejectedValueOnce(hostError('Rejected'));
  expect(await send()).toBe('declined');
  create.mockImplementationOnce(async () => {
    mock.connect.mockResolvedValueOnce({ ...operator, productPublicKey: at });
    return encoded;
  });
  expect(await send()).toBe('not-sent');
  create.mockResolvedValueOnce(shape('store', graph[1]));
  expect(await send()).toBe('not-sent');
  expect(submit).not.toHaveBeenCalled();
  expect(await send()).toMatchObject({ tx: hashBytes(encoded), height: 101, storageIndex: 1 });
  expect(submit).toHaveBeenCalledTimes(1);
  expect(body).toHaveBeenCalledWith(final, signal);
  body.mockResolvedValueOnce([]);
  await expect(send()).rejects.toThrow();
  expect(close).toHaveBeenCalledTimes(5);
  port.destroy();
  expect(destroy).toHaveBeenCalledOnce();
});

it.each([hostError('PermissionDenied'), hostError('ChainUnavailable'), Error('rejected by gateway')])(
  'treats a failed Host request as unsent, regardless of its wording (%s)',
  async problem => {
    const h = await openHost();
    h.create.mockRejectedValueOnce(problem);
    expect(await h.run(h.choice)).toEqual({ action: { kind: 'not-sent' }, book: null, read: null, approval: null });
    expect(h.book().pending).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    expect(h.close).toHaveBeenCalledOnce();
    h.port.destroy();
  }
);

type PreparedCall = (data: unknown, options: unknown, bindings: unknown, mock: boolean) => Promise<unknown>;
function invoke(sign: PreparedCall, opts: unknown, change = '') {
  const block = hashBytes(key);
  return sign(
    {
      version: 1,
      signer: null,
      extensions: [],
      txExtVersion: null,
      callData: bytesToHex(expectedCall('store', graph[change === 'call' ? 1 : 0])),
      context: {
        metadata: change === 'metadata' ? '0x00' : bytesToHex(metadata),
        genesisHash: change === 'genesis' ? block : network,
        bestBlockHash: change === 'fork' ? network : block,
        bestBlockHeight: change === 'out of range' ? 111 : 100,
        token: null
      }
    },
    opts,
    {},
    false
  );
}

it.each(['call', 'metadata', 'genesis', 'fork', 'out of range'])('stops a re-encoded request before prompting for a different %s', async change => {
  const h = await openHost();
  const prompt = Object.assign(
    vi.fn(async () => h.encoded),
    { publicKey: key }
  );
  mock.signer.mockResolvedValueOnce({ getSigner: () => prompt, destroy: h.close });
  h.create.mockImplementationOnce(async (sign, opts) => {
    await invoke(sign, opts, change);
    return h.encoded;
  });
  expect(await h.send()).toBe('not-sent');
  expect(h.close).toHaveBeenCalledOnce();
  expect(prompt).not.toHaveBeenCalled();
  expect(h.submit).not.toHaveBeenCalled();
  h.port.destroy();
});

it('allows just one active request even if the creator retains the signer', async () => {
  const h = await openHost();
  const prompt = Object.assign(
    vi.fn(async () => h.encoded),
    { publicKey: key }
  );
  mock.signer.mockResolvedValueOnce({ getSigner: () => prompt, destroy: h.close });
  let retained!: () => Promise<unknown>;
  h.create.mockImplementationOnce(async (sign, opts) => {
    retained = () => invoke(sign, opts);
    await retained();
    await expect(Promise.resolve().then(() => retained())).rejects.toThrow();
    return h.encoded;
  });
  expect(await h.send()).toMatchObject({ tx: hashBytes(h.encoded) });
  await expect(Promise.resolve().then(() => retained())).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(h.submit).toHaveBeenCalledOnce();
  expect(h.close).toHaveBeenCalledOnce();
  h.port.destroy();
});
it.each(['disconnect', 'expiry'])('retires the wait on %s and prevents a delayed creator from asking for a signature', async cause => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const h = await openHost();
  const owner = new AbortController();
  let waiting!: (sign: () => Promise<unknown>) => void;
  const started = new Promise<() => Promise<unknown>>(resolve => {
    waiting = resolve;
  });
  const prompt = Object.assign(
    vi.fn(async () => h.encoded),
    { publicKey: key }
  );
  mock.signer.mockResolvedValueOnce({ getSigner: () => prompt, destroy: h.close });
  let release!: () => void;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  h.create.mockImplementationOnce(async (sign, opts) => {
    waiting(() => invoke(sign, opts));
    await held;
    return h.encoded;
  });
  const response = h.run(h.choice, owner.signal);
  const delayed = await started;
  expect(h.book().pending).toEqual(h.choice.intent);
  if (cause === 'expiry') await vi.advanceTimersByTimeAsync(h.choice.expires - Date.now());
  else owner.abort();
  try {
    expect((await response).action.kind).toBe('not-sent');
    expect(h.close).toHaveBeenCalledOnce();
    expect(h.book().pending).toBeNull();
    await expect(Promise.resolve().then(() => delayed())).rejects.toThrow();
    expect(prompt).not.toHaveBeenCalled();
  } finally {
    release();
  }
  await Promise.resolve();
  expect(h.submit).not.toHaveBeenCalled();
  h.port.destroy();
});

type Host = Awaited<ReturnType<typeof openHost>>;
it('withholds the prior account and journal on a decline, including when a different account returns', async () => {
  const h = await openHost();
  h.create.mockRejectedValueOnce(hostError('Rejected'));
  expect(await h.run(h.choice)).toEqual({ action: { kind: 'declined' }, book: null, read: null, approval: null });
  const { approval } = await h.run();
  h.create.mockImplementationOnce(async () => {
    mock.connect.mockResolvedValueOnce({ ...h.operator, productPublicKey: h.at });
    return Promise.reject(hostError('Rejected'));
  });
  expect(await h.run(approval!)).toEqual({ action: { kind: 'not-sent' }, book: null, read: null, approval: null });
  expect(h.book().pending).toBeNull();
  expect(h.submit).not.toHaveBeenCalled();
  expect((await h.run()).read?.publicKey).toBe(h.scope.publicKey);
  h.port.destroy();
});

it('requires a fresh review when the head moves while the final identity check is waiting', async () => {
  const h = await openHost();
  let release!: () => void;
  const identity = new Promise<void>(resolve => {
    release = resolve;
  });
  const lookup = vi.fn(async () => {
    await identity;
    return h.operator;
  });
  h.create.mockImplementationOnce(async () => {
    h.registration.mockImplementationOnce(async () => {
      mock.connect.mockImplementationOnce(lookup);
      return undefined;
    });
    return h.encoded;
  });
  const pending = h.run(h.choice);
  try {
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledOnce());
    expect(h.book().pending).toEqual(h.choice.intent);
    h.getFinalizedBlock.mockResolvedValue({ number: 101, hash: h.final });
  } finally {
    release();
  }
  expect(await pending).toEqual({ action: { kind: 'not-sent' }, book: null, read: null, approval: null });
  expect(h.book().pending).toBeNull();
  const { approval } = await h.run();
  expect(approval?.intent).toEqual({ ...h.choice.intent, after: 101 });
  expect(h.create).toHaveBeenCalledOnce();
  expect(h.submit).not.toHaveBeenCalled();
  h.port.destroy();
});

it('skips the wallet prompt when the account changes as the call is prepared', async () => {
  const h = await openHost();
  h.account_nonce.mockImplementationOnce(async () => {
    mock.connect.mockResolvedValueOnce({ ...h.operator, productPublicKey: h.at });
    return h.read.nonce;
  });
  expect(await h.send()).toBe('not-sent');
  expect(h.create).not.toHaveBeenCalled();
  expect(h.submit).not.toHaveBeenCalled();
  expect(h.close).toHaveBeenCalledOnce();
  h.port.destroy();
});

const changes: [string, (host: Host) => void][] = [
  [
    'a renewal spent reserved operations',
    h => {
      h.grant.transactions_used = 80;
    }
  ],
  [
    'storage headroom fell',
    h => {
      h.grant.bytes_used = 3900n;
    }
  ],
  [
    'renewal headroom fell',
    h => {
      h.grant.bytes_permanent_used = 3900n;
    }
  ],
  [
    'another payer consumed shared capacity',
    h => {
      h.used.mockResolvedValue(5900n);
    }
  ],
  [
    'the grant is expiring',
    h => {
      h.grant.expires_at = 20101;
    }
  ],
  [
    'the grant read failed',
    h => {
      h.account_authorization.mockRejectedValueOnce(Error('unavailable'));
    }
  ],
  [
    'the retention window changed',
    h => {
      h.retention.mockResolvedValue(15000);
    }
  ],
  [
    'the same block has appeared',
    h => {
      h.position.mockResolvedValueOnce([101, 1]);
    }
  ],
  [
    'the payer changed mid-read',
    h => {
      h.registration.mockImplementationOnce(async () => {
        mock.connect.mockResolvedValueOnce({ ...h.operator, productPublicKey: h.at });
        return undefined;
      });
    }
  ],
  [
    'the account disconnected mid-read',
    h => {
      h.registration.mockImplementationOnce(async () => {
        mock.connect.mockRejectedValueOnce(Error('disconnected'));
        return undefined;
      });
    }
  ],
  [
    'the approval expired mid-read',
    h => {
      h.registration.mockImplementationOnce(async () => {
        vi.setSystemTime(h.choice.expires);
        return undefined;
      });
    }
  ],
  [
    'the finalized view advanced during the read',
    h => {
      h.getFinalizedBlock.mockResolvedValueOnce({ number: 101, hash: h.final }).mockResolvedValue({ number: 102, hash: h.at });
    }
  ]
];

it.each(changes)('does not submit even at the same nonce when %s while approving', async (_label, change) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const h = await openHost();
  h.create.mockImplementationOnce(async () => {
    h.getFinalizedBlock.mockResolvedValue({ number: 101, hash: h.final });
    change(h);
    return h.encoded;
  });
  const result = await h.run(h.choice);
  expect(result.action.kind).toBe('not-sent');
  expect(result.book).toBeNull();
  expect(result.read).toBeNull();
  expect(result.approval).toBeNull();
  expect(h.book()).toMatchObject({ pending: null, confirmed: null, receipts: [] });
  expect(h.create).toHaveBeenCalledOnce();
  expect(h.account_authorization).toHaveBeenLastCalledWith(account, { at: h.final, signal: h.signal });
  expect(h.account_nonce).toHaveBeenLastCalledWith(account, { at: h.final, signal: h.signal });
  expect(h.submit).not.toHaveBeenCalled();
  expect(h.close).toHaveBeenCalledOnce();
  h.port.destroy();
});

it('keeps the original deadline and block window through the wallet, including abort and late responses', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const h = await openHost();
  const controller = new AbortController();
  h.create.mockImplementationOnce(async () => {
    controller.abort();
    return h.encoded;
  });
  expect((await h.run(h.choice, controller.signal)).action.kind).toBe('not-sent');
  h.getFinalizedBlock.mockResolvedValue({ number: 109, hash: h.final });
  h.create.mockImplementationOnce(async () => {
    h.getFinalizedBlock.mockResolvedValue({ number: 111, hash: h.at });
    return h.encoded;
  });
  expect((await h.run(h.choice)).action.kind).toBe('not-sent');
  const { approval } = await h.run();
  vi.setSystemTime(approval!.expires - 1);
  h.create.mockImplementationOnce(async () => {
    vi.setSystemTime(approval!.expires);
    return h.encoded;
  });
  expect((await h.run(approval!)).action.kind).toBe('not-sent');
  expect(h.create).toHaveBeenCalledTimes(3);
  expect(h.submit).not.toHaveBeenCalled();
  expect(h.book().pending).toBeNull();
  h.port.destroy();
});

it('re-inspects after a shortfall and only submits on a new explicit review', async () => {
  const h = await openHost();
  h.create.mockImplementationOnce(async () => {
    h.used.mockResolvedValue(6999n);
    return h.encoded;
  });
  expect((await h.run(h.choice)).action.kind).toBe('not-sent');
  expect((await h.run()).action.kind).toBe('shortfall');
  h.used.mockResolvedValue(100n);
  const { approval } = await h.run();
  expect(approval).toBeTruthy();
  expect(h.submit).not.toHaveBeenCalled();
  const original = h.submit.getMockImplementation()!;
  h.submit.mockImplementationOnce(async () => {
    h.getFinalizedBlock.mockResolvedValue({ number: 101, hash: h.final });
    h.account_nonce.mockResolvedValue(7);
    h.position.mockImplementation(async digest => (digest === graph[0].digest ? [101, 1] : undefined));
    return original();
  });
  const result = await h.run(approval!);
  expect(h.submit).toHaveBeenCalledOnce();
  expect(result.book?.receipts).toHaveLength(1);
  expect(result.book?.pending).toBeNull();
  expect(result.approval?.intent.hash).toBe(graph[1].digest);
  h.port.destroy();
});

it('allows a new finalized view inside the original bounds only if it still authorizes the same action and signer nonce', async () => {
  const h = await openHost();
  h.create.mockImplementationOnce(async () => {
    h.account_nonce.mockResolvedValue(7);
    return h.encoded;
  });
  expect((await h.run(h.choice)).action.kind).toBe('not-sent');
  expect(h.submit).not.toHaveBeenCalled();
  h.account_nonce.mockResolvedValue(6);
  const { approval } = await h.run();
  const later = hashBytes(graph[1].data);
  h.create.mockImplementationOnce(async () => {
    h.getFinalizedBlock.mockResolvedValue({ number: 110, hash: later });
    h.grant.transactions_used += 1;
    return h.encoded;
  });
  const original = h.submit.getMockImplementation()!;
  h.submit.mockImplementationOnce(async () => {
    h.getFinalizedBlock.mockResolvedValue({ number: 111, hash: h.final });
    h.account_nonce.mockResolvedValue(7);
    h.position.mockImplementation(async digest => (digest === graph[0].digest ? [111, 1] : undefined));
    const receipt = await original();
    return { ...receipt, block: { ...receipt.block, number: 111 } };
  });
  expect((await h.run(approval!)).book?.receipts[0].height).toBe(111);
  expect(h.account_authorization).toHaveBeenCalledWith(account, { at: later, signal: h.signal });
  expect(h.submit).toHaveBeenCalledOnce();
  h.port.destroy();
});

it('keeps a replayed receipt from the pre-submission head pending for reconciliation', async () => {
  const h = await openHost();
  h.create.mockImplementationOnce(async () => {
    h.getFinalizedBlock.mockResolvedValue({ number: 101, hash: h.final });
    return h.encoded;
  });
  await expect(h.run(h.choice)).rejects.toThrow();
  expect(h.book().pending).toEqual(h.choice.intent);
  expect(h.book().confirmed).toBeNull();
  expect(h.submit).toHaveBeenCalledOnce();
  expect(h.body).not.toHaveBeenCalled();
  h.port.destroy();
});

it('retains the pending approval when the Host loses the response after submission', async () => {
  const h = await openHost();
  h.submit.mockRejectedValueOnce(Error('lost'));
  await expect(h.run(h.choice)).rejects.toThrow('lost');
  expect(h.book().pending).toEqual(h.choice.intent);
  expect((await h.run()).action.kind).toBe('uncertain');
  await expect(h.run(h.choice)).rejects.toThrow();
  expect(h.create).toHaveBeenCalledOnce();
  expect(h.submit).toHaveBeenCalledOnce();
  h.port.destroy();
});

async function interruptedStore() {
  const h = await openHost();
  h.submit.mockImplementationOnce(async () => {
    expect(h.book().submission).toEqual({ tx: hashBytes(h.encoded), at: h.at, head: 100 });
    throw Error('reply lost');
  });
  await expect(h.run(h.choice)).rejects.toThrow('reply lost');
  expect(h.book().pending).toEqual(h.choice.intent);
  h.getFinalizedBlock.mockResolvedValue({ number: 101, hash: h.final });
  h.account_nonce.mockImplementation(async (_, opts) => (opts.at === h.at ? 6 : 7));
  h.position.mockImplementation(async digest => (digest === graph[0].digest ? [101, 1] : undefined));
  expect((await h.run()).action.kind).toBe('uncertain');
  expect(h.events).not.toHaveBeenCalled();
  return h;
}

it('recovers the exact receipt after a lost reply on a later visit without another prompt or submission', async () => {
  const h = await interruptedStore();
  h.port.destroy();
  const next = await trialHost(h.scope, h.signal);
  mock.signer.mockClear();
  const check = receiptChoice(h.book())!;
  const found = await runTrial(h.scope, next, h.storage, check, h.signal);
  expect(found.approval).toBeNull();
  expect(h.book()).toMatchObject({ pending: null, confirmed: null, receipts: [{ tx: hashBytes(h.encoded), at: h.final, storageIndex: 1 }] });
  expect(h.book()).not.toHaveProperty('submission');
  expect(h.events).toHaveBeenCalledWith({ at: h.final, signal: h.signal });
  expect(h.body).toHaveBeenCalledExactlyOnceWith(h.final, h.signal);
  expect(h.blockHash).toHaveBeenCalledWith(100, { at: h.final, signal: h.signal });
  await expect(runTrial(h.scope, next, h.storage, check, h.signal)).rejects.toThrow();
  expect((await runTrial(h.scope, next, h.storage, 'read', h.signal)).approval?.intent.nonce).toBe(7);
  expect(mock.signer).not.toHaveBeenCalled();
  expect(h.submit).toHaveBeenCalledOnce();
  expect(h.create).toHaveBeenCalledOnce();
  next.destroy();
});

function replacePending(h: Host) {
  const other = { ...h.book(), stage: 'closing' as const };
  h.storage.setItem(keyFor(h.scope), JSON.stringify(other));
  return other;
}

it.each(['signed', 'declined'])('leaves newer device evidence intact when a %s response arrives late', async outcome => {
  const h = await openHost();
  let other;
  h.create.mockImplementationOnce(async () => {
    other = replacePending(h);
    if (outcome === 'declined') throw 'user-cancelled';
    return h.encoded;
  });
  await expect(h.run(h.choice)).rejects.toThrow();
  expect(h.book()).toEqual(other);
  expect(h.create).toHaveBeenCalledOnce();
  expect(h.submit).not.toHaveBeenCalled();
  h.port.destroy();
});

it('does not send if the transaction digest cannot be retained on the device', async () => {
  const h = await openHost();
  const write = h.storage.setItem;
  h.storage.setItem = (key, value) => {
    if (JSON.parse(value).submission) throw Error('Storage unavailable');
    write(key, value);
  };
  expect((await h.run(h.choice)).action.kind).toBe('not-sent');
  expect(h.book().pending).toBeNull();
  expect(h.book()).not.toHaveProperty('submission');
  expect(h.create).toHaveBeenCalledOnce();
  expect(h.submit).not.toHaveBeenCalled();
  h.port.destroy();
});

it('inspects only the attempt the artist chose and never looks up an older pending journal without a digest', async () => {
  const h = await interruptedStore();
  const a = h.book(),
    pick = receiptChoice(a)!;
  const b = { ...a, submission: { ...a.submission!, tx: h.final } };
  h.storage.setItem(keyFor(h.scope), JSON.stringify(b));
  await expect(h.run(pick)).rejects.toThrow();
  expect(h.book()).toEqual(b);
  delete a.submission;
  h.storage.setItem(keyFor(h.scope), JSON.stringify(a));
  expect((await h.run()).action.kind).toBe('uncertain');
  expect(receiptChoice(h.book())).toBeNull();
  await expect(h.run(pick)).rejects.toThrow();
  expect(h.book()).toEqual(a);
  expect(h.blockHash).not.toHaveBeenCalled();
  expect(h.body).not.toHaveBeenCalled();
  expect(h.events).not.toHaveBeenCalled();
  expect(h.submit).toHaveBeenCalledOnce();
  h.port.destroy();
});

const unmatched: [string, (h: Host) => void][] = [
  [
    'another nonce was also spent',
    h => {
      h.account_nonce.mockResolvedValue(8);
    }
  ],
  [
    'the checkpoint changed',
    h => {
      h.blockHash.mockResolvedValue(h.final);
    }
  ],
  [
    'the history is unavailable',
    h => {
      h.blockHash.mockRejectedValue(Error('history unavailable'));
    }
  ],
  [
    'the parent does not match',
    h => {
      h.getBlockHeader.mockResolvedValue({ number: 101, parentHash: h.final });
    }
  ],
  [
    'the runtime changed during inclusion',
    h => {
      h.getMetadata.mockResolvedValueOnce(metadata).mockResolvedValueOnce(metadata.slice(1));
    }
  ],
  [
    'the body has only another operation',
    h => {
      h.body.mockResolvedValue([shape('store', graph[1])]);
    }
  ],
  [
    'the body repeats the operation',
    h => {
      h.body.mockResolvedValue([h.encoded, h.encoded]);
    }
  ],
  [
    'the storage event belongs to another operation',
    h => {
      h.body.mockResolvedValue([shape('store', graph[1]), h.encoded]);
    }
  ],
  [
    'a failed dispatch contradicts the success event',
    h => {
      const log = h.events.getMockImplementation()!;
      h.events.mockImplementationOnce(async () => [
        ...(await log()),
        { phase: { type: 'ApplyExtrinsic', value: 0 }, event: { type: 'System', value: { type: 'ExtrinsicFailed' } } }
      ]);
    }
  ],
  [
    'the storage position is absent',
    h => {
      h.position.mockResolvedValue(undefined);
    }
  ],
  [
    'the active artist changed',
    h => {
      mock.connect.mockResolvedValue({ ...h.operator, productPublicKey: bytesToHex(new Uint8Array(32)) });
    }
  ],
  [
    'the second account reading changed',
    h => {
      const log = h.events.getMockImplementation()!;
      h.events.mockImplementationOnce(async () => {
        h.account_nonce.mockResolvedValue(8);
        return log();
      });
    }
  ]
];

it.each(unmatched)('leaves the operation pending when %s', async (_case, change) => {
  const h = await interruptedStore();
  const before = h.book();
  change(h);
  mock.signer.mockClear();
  await expect(h.run(receiptChoice(before)!)).rejects.toThrow();
  expect(h.book()).toEqual(before);
  expect(mock.signer).not.toHaveBeenCalled();
  expect(h.submit).toHaveBeenCalledOnce();
  expect(h.create).toHaveBeenCalledOnce();
  h.port.destroy();
});

it.each([64, 65])('bounds the search and final check through block +%i', async distance => {
  const h = await interruptedStore();
  const before = h.book();
  const at = (n: number) => (n === 100 ? h.at : n === 101 ? h.final : hashBytes(Uint8Array.of(n)));
  h.getFinalizedBlock.mockResolvedValueOnce({ number: 164, hash: at(164) }).mockResolvedValue({ number: 100 + distance, hash: at(100 + distance) });
  h.blockHash.mockImplementation(async n => at(n));
  const visit = h.run(receiptChoice(before)!);
  if (distance === 64) {
    expect((await visit).approval).toBeNull();
    expect(h.book().receipts[0].height).toBe(101);
  } else {
    await expect(visit).rejects.toThrow();
    expect(h.book()).toEqual(before);
  }
  expect(h.blockHash).toHaveBeenCalledTimes(7);
  expect(h.body).toHaveBeenCalledExactlyOnceWith(h.final, h.signal);
  expect(h.events).toHaveBeenCalledOnce();
  expect(h.submit).toHaveBeenCalledOnce();
  h.port.destroy();
});

it.each(['enable', 'disable'] as const)('checks a lost %s reply against the artist, operation index and resulting registration', async op => {
  const h = await openHost();
  const item = graph[0],
    hash = item.digest,
    encoded = shape(op, item),
    tx = hashBytes(encoded);
  const book = h.book();
  book.receipts.push({
    op: 'store',
    hash,
    nonce: 4,
    after: 96,
    height: 97,
    index: 0,
    storageIndex: 1,
    tx: hashBytes(h.encoded),
    at: hashBytes(Uint8Array.of(97))
  });
  if (op === 'disable') {
    book.stage = 'closing';
    book.receipts.push({
      op: 'enable',
      hash,
      nonce: 5,
      after: 98,
      height: 99,
      index: 0,
      tx: hashBytes(shape('enable', item, { nonce: 5 })),
      at: hashBytes(Uint8Array.of(99))
    });
  }
  book.pending = { op, hash, nonce: 6, after: 100 };
  book.submission = { tx, at: h.at, head: 100 };
  h.storage.setItem(keyFor(h.scope), JSON.stringify(book));
  h.getFinalizedBlock.mockResolvedValue({ number: 101, hash: h.final });
  h.account_nonce.mockImplementation(async (_, opts) => (opts.at === h.at ? 6 : 7));
  h.position.mockImplementation(async digest => (digest === hash ? [97, 1] : undefined));
  const renewed = { account, paid: true, recurring: true };
  h.body.mockResolvedValue([h.encoded, encoded]);
  const events = (who: string) => [
    { phase: { type: 'Initialization' }, event: { type: 'System', value: { type: 'ExtrinsicSuccess' } } },
    { phase: { type: 'ApplyExtrinsic', value: 0 }, event: { type: 'System', value: { type: 'ExtrinsicFailed' } } },
    {
      phase: { type: 'ApplyExtrinsic', value: 1 },
      event: {
        type: 'DataRenewal',
        value: { type: op === 'enable' ? 'RenewalEnabled' : 'AutoRenewalDisabled', value: { who, content_hash: hash, recurring: true } }
      }
    },
    { phase: { type: 'ApplyExtrinsic', value: 1 }, event: { type: 'System', value: { type: 'ExtrinsicSuccess' } } }
  ];
  h.events.mockResolvedValueOnce(events('different artist')).mockResolvedValue(events(account));
  h.registration.mockImplementation(async digest => (digest === hash && op === 'disable' ? renewed : undefined));
  const choice = receiptChoice(book)!;
  await expect(h.run(choice)).rejects.toThrow();
  expect(h.book()).toEqual(book);
  await expect(h.run(choice)).rejects.toThrow();
  expect(h.book()).toEqual(book);
  h.registration.mockImplementation(async digest => (digest === hash && op === 'enable' ? renewed : undefined));
  if (op === 'disable') {
    const truncated = { ...book, receipts: book.receipts.slice(0, 1) };
    const raw = JSON.stringify(truncated);
    h.storage.setItem(keyFor(h.scope), raw);
    await expect(h.run(receiptChoice(truncated)!)).rejects.toThrow();
    expect(h.storage.getItem()).toBe(raw);
    h.storage.setItem(keyFor(h.scope), JSON.stringify(book));
  }
  const recovered = await h.run(choice);
  expect(recovered.approval).toBeNull();
  const { receipts } = h.book();
  expect(receipts[receipts.length - 1]).toMatchObject({ op, hash, tx, height: 101, index: 1 });
  expect(h.book().pending).toBeNull();
  expect(mock.signer).not.toHaveBeenCalled();
  expect(h.submit).not.toHaveBeenCalled();
  h.port.destroy();
});

it('does not replace a newer journal during history lookup even if the earlier receipt is valid', async () => {
  const h = await interruptedStore();
  const log = h.events.getMockImplementation()!;
  let other;
  h.events.mockImplementationOnce(async () => {
    other = replacePending(h);
    return log();
  });
  await expect(h.run(receiptChoice(h.book())!)).rejects.toThrow();
  expect(h.book()).toEqual(other);
  expect(h.submit).toHaveBeenCalledOnce();
  h.port.destroy();
});

it('checks replacement evidence before overwriting a pending device record', async () => {
  const h = await interruptedStore();
  const original = h.storage.getItem();
  expect(() => saveTrial(h.scope, { ...h.book(), binding: h.at }, h.storage)).toThrow();
  expect(h.storage.getItem()).toBe(original);
  h.port.destroy();
});

it('preserves the record if the artist closes the panel while history loads', async () => {
  const h = await interruptedStore(),
    control = new AbortController();
  const before = h.book();
  h.body.mockImplementationOnce(async () => {
    control.abort();
    return [h.encoded];
  });
  await expect(h.run(receiptChoice(before)!, control.signal)).rejects.toThrow();
  expect(h.book()).toEqual(before);
  expect(h.events).not.toHaveBeenCalled();
  expect(h.submit).toHaveBeenCalledOnce();
  h.port.destroy();
});

it('does not request more runtime data after the artist closes the panel during verification', async () => {
  const h = await interruptedStore(),
    control = new AbortController();
  const before = h.book();
  h.getMetadata
    .mockClear()
    .mockResolvedValueOnce(metadata)
    .mockImplementationOnce(async () => {
      control.abort();
      return metadata;
    });
  await expect(h.run(receiptChoice(before)!, control.signal)).rejects.toThrow();
  expect(h.getMetadata).toHaveBeenCalledTimes(2);
  expect(h.body).not.toHaveBeenCalled();
  expect(h.book()).toEqual(before);
  h.port.destroy();
});

it('keeps the digest and makes no follow-up read if a send returns after closure', async () => {
  const h = await openHost(),
    control = new AbortController();
  const send = h.submit.getMockImplementation()!;
  h.submit.mockImplementationOnce(async () => {
    control.abort();
    return send();
  });
  await expect(h.run(h.choice, control.signal)).rejects.toThrow();
  expect(h.submit).toHaveBeenCalledOnce();
  expect(h.body).not.toHaveBeenCalled();
  expect(h.book().submission).toEqual({ tx: hashBytes(h.encoded), at: h.at, head: 100 });
  h.port.destroy();
});

it.each(['match', 'unavailable', 'aborted'])('retains the finalized search path during slow Host reads and releases it after %s', async outcome => {
  const h = await interruptedStore(),
    control = new AbortController();
  const before = h.book(),
    tip = hashBytes(Uint8Array.of(103));
  h.getFinalizedBlock.mockResolvedValue({ number: 103, hash: tip });
  h.blockHash.mockImplementation(async height => (height === 100 ? h.at : h.final));
  const unsupported = new Set<string>();
  const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  // Once a nonce call completes, the installed client can drop the older
  // block before the next request. The Host has no archive fallback.
  h.account_nonce.mockImplementation(async (_, { at }) => {
    if (at !== tip)
      setTimeout(() => {
        if (!h.held.has(at)) unsupported.add(at);
      }, 0);
    return at === h.at ? 6 : 7;
  });
  h.getBlockHeader.mockImplementation(async () => {
    await tick();
    if (unsupported.size) throw Error('Older block unavailable');
    return { parentHash: h.at, number: 101 };
  });
  h.body.mockImplementation(async () => {
    if (outcome === 'unavailable') throw Error('No body');
    if (outcome === 'aborted') control.abort();
    mock.connect.mockImplementationOnce(async () => {
      expect(h.held.size).toBe(0);
      return h.operator;
    });
    return [h.encoded];
  });
  const result = h.run(receiptChoice(before)!, control.signal);
  if (outcome === 'match') expect((await result).approval).toBeNull();
  else {
    await expect(result).rejects.toThrow();
    expect(h.book()).toEqual(before);
  }
  expect(h.body).toHaveBeenCalledOnce();
  expect(h.hodlBlock.mock.calls.map(([hash]) => hash).sort()).toEqual([h.at, h.final, tip].sort());
  expect(h.held.size).toBe(0);
  expect(h.submit).toHaveBeenCalledOnce();
  h.port.destroy();
});
