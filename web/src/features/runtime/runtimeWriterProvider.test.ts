import { afterEach, describe, expect, it, vi } from 'vitest';
import { DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET, createNativeRuntimeAccessPaymentIntent } from '../payments/paymentModel';
import type { RuntimeWritePort } from './runtimePorts';

const txHash = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const factory = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const;
const runtime = '0xcccccccccccccccccccccccccccccccccccccccc' as const;
const hash = '0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd' as const;
const productPublicKey = `0x${'11'.repeat(32)}` as const;
const differentProductPublicKey = `0x${'22'.repeat(32)}` as const;
const productH160Address = '0x9999999999999999999999999999999999999999' as const;
const differentProductH160Address = '0x8888888888888888888888888888888888888888' as const;
const nativeReceiptApi = vi.hoisted(() => vi.fn(async () => []));
vi.mock('./nativeContributionReceiptApi', () => ({ readNativeContributionReceiptApi: nativeReceiptApi }));
const transactionHost = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../productHost/productTransactionHost', () => ({ requireProductTransactionHost: transactionHost }));

const viemWriter = {
  createRuntime: vi.fn(async () => txHash),
  installRuntimeStep: vi.fn(async () => txHash),
  registerTrack: vi.fn(async () => txHash),
  payForAccess: vi.fn(async () => txHash),
  claimRoyalty: vi.fn(async () => txHash),
  setAccessMode: vi.fn(async () => txHash),
  setReleaseActive: vi.fn(async () => txHash),
  waitForTransaction: vi.fn(async () => undefined)
};

const productWriter = {
  getRoyaltyReceiptWarning: vi.fn<NonNullable<RuntimeWritePort['getRoyaltyReceiptWarning']>>(),
  contributionCall: vi.fn<NonNullable<RuntimeWritePort['contributionCall']>>(async () => txHash),
  createRuntime: vi.fn(async () => txHash),
  installRuntimeStep: vi.fn(async () => txHash),
  registerTrack: vi.fn<RuntimeWritePort['registerTrack']>(async () => txHash),
  payForAccess: vi.fn(async () => txHash),
  claimRoyalty: vi.fn(async () => txHash),
  setAccessMode: vi.fn(async () => txHash),
  setReleaseActive: vi.fn(async () => txHash),
  waitForTransaction: vi.fn(async () => undefined)
};

vi.mock('./viemRuntimeAdapter', () => ({
  createViemRuntimeWriter: vi.fn(() => viemWriter),
  waitForViemPublication: vi.fn(async () => {})
}));

vi.mock('./productCdmRuntimeAdapter', () => ({
  createProductCdmRuntimeWriter: vi.fn(() => productWriter),
  productCdmPaymentWasNotSubmitted: vi.fn((error: unknown) => (error as { name?: string })?.name === 'ContractDryRunFailedError')
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock('./productCdmContracts');
  vi.doUnmock('@parity/product-sdk/wallet');
  vi.doUnmock('@parity/product-sdk/address');
});

async function loadProvider() {
  return (await import('./runtimeWriterProvider')).createRuntimeWriter;
}

function productAccount(publicKey = productPublicKey, h160Address = h160ForPublicKey(publicKey)) {
  return {
    publicKey: Uint8Array.from(
      publicKey
        .slice(2)
        .match(/.{2}/g)!
        .map(byte => Number.parseInt(byte, 16))
    ),
    address: '5ProductAccount',
    h160Address
  };
}

function mockProductSigner(selectedAccount = productAccount()) {
  const signerManagerOptions: unknown[] = [];
  const signerManager = {
    connect: vi.fn(async () => ({ ok: true as const, value: [selectedAccount] })),
    getState: vi.fn(() => ({ selectedAccount })),
    destroy: vi.fn()
  };
  const SignerManager = vi.fn(function (options?: unknown) {
    signerManagerOptions.push(options);
    return signerManager;
  });
  const HostProvider = vi.fn(function () {
    return { type: 'host' };
  });
  const deriveH160 = vi.fn((publicKey: Uint8Array) => h160ForPublicKey(hexFromBytes(publicKey)));
  vi.doMock('@parity/product-sdk/wallet', () => ({ SignerManager, HostProvider }));
  vi.doMock('@parity/product-sdk/address', () => ({ deriveH160 }));
  return { signerManager, signerManagerOptions, SignerManager, HostProvider, deriveH160 };
}

function accessIntent(amountPlanck: bigint) {
  return createNativeRuntimeAccessPaymentIntent({
    runtimeAddress: runtime,
    contentHash: hash,
    amountPlanck,
    asset: DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET
  });
}

const registration = {
  contentHash: hash,
  title: 'Track',
  artistName: 'Artist',
  description: 'Note',
  imageRef: 'cover',
  audioRef: 'encrypted',
  metadataRef: 'metadata',
  artistContractRef: 'artist',
  accessMode: 2,
  pricePlanck: 0n,
  requiredPersonhood: 0,
  royaltyRecipients: [productH160Address],
  royaltyShares: [10000]
};

describe('createRuntimeWriter', () => {
  it('refuses an incompatible Host before creating or connecting its transaction signer', async () => {
    const { SignerManager } = mockProductSigner();
    transactionHost.mockRejectedValueOnce(new Error('Runtime 0.31.x required'));
    const { createProductSignerManager } = await import('./runtimeWriterProvider');
    await expect(createProductSignerManager()).rejects.toThrow('Runtime 0.31.x');
    expect(SignerManager).not.toHaveBeenCalled();
  });
  it.each(['purchase', 'royalty-claim'])('preserves the Runtime gate before %s setup after receipt integration', async operation => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const { SignerManager, signerManager } = mockProductSigner();
    transactionHost.mockRejectedValueOnce(new Error('Runtime 0.31.x required'));
    const createProductCdmContracts = vi.fn();
    vi.doMock('./productCdmContracts', () => ({ createProductCdmContracts }));
    const getViemWalletClient = vi.fn();
    const createRuntimeWriter = await loadProvider();
    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient,
      config: { kind: 'product-cdm', productEnvironment: 'devnet' }
    });
    const request = operation === 'purchase' ? writer.payForAccess(accessIntent(42n)) : writer.claimRoyalty(runtime, productH160Address);
    await expect(request).rejects.toThrow('Runtime 0.31.x');
    expect(SignerManager).not.toHaveBeenCalled();
    expect(signerManager.connect).not.toHaveBeenCalled();
    expect(createProductCdmContracts).not.toHaveBeenCalled();
    expect(productWriter.payForAccess).not.toHaveBeenCalled();
    expect(productWriter.claimRoyalty).not.toHaveBeenCalled();
    expect(getViemWalletClient).not.toHaveBeenCalled();
  });
  it('checks native receipts through the API without creating a host chain connection or signer', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const { SignerManager, signerManager } = mockProductSigner();
    const createProductCdmContracts = vi.fn();
    vi.doMock('./productCdmContracts', () => ({ createProductCdmContracts }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();
    const getViemWalletClient = vi.fn();
    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient,
      nativeReceiptApiUrl: 'https://api.dotify.example',
      config: { kind: 'product-cdm', productEnvironment: 'devnet' }
    });
    await expect(writer.readFinalizedContributionLogs!(txHash, { number: 123 })).resolves.toEqual([]);
    expect(nativeReceiptApi).toHaveBeenCalledWith({ apiUrl: 'https://api.dotify.example', hash: txHash, block: { number: 123 } });
    expect(createProductCdmContracts).not.toHaveBeenCalled();
    expect(SignerManager).not.toHaveBeenCalled();
    expect(signerManager.connect).not.toHaveBeenCalled();
    expect(getViemWalletClient).not.toHaveBeenCalled();
  });
  it('uses the viem writer by default and resolves the active wallet per write', async () => {
    const createRuntimeWriter = await loadProvider();
    const walletClient = { writeContract: vi.fn() };
    const getViemWalletClient = vi.fn(async () => walletClient as never);

    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient,
      config: { kind: 'viem', productEnvironment: 'devnet' }
    });

    const intent = accessIntent(42n);
    await expect(writer.payForAccess(intent)).resolves.toBe(txHash);
    await expect(writer.claimRoyalty(runtime, productH160Address)).resolves.toBe(txHash);

    await expect(writer.waitForTransaction(txHash, 'publication')).resolves.toBeUndefined();

    const { createViemRuntimeWriter, waitForViemPublication } = await import('./viemRuntimeAdapter');
    expect(waitForViemPublication).toHaveBeenCalledWith({ ethRpcUrl: 'https://rpc.example' }, txHash);
    expect(createViemRuntimeWriter).toHaveBeenCalledTimes(2);
    expect(createViemRuntimeWriter).toHaveBeenCalledWith({ ethRpcUrl: 'https://rpc.example', walletClient });
    expect(getViemWalletClient).toHaveBeenCalledTimes(2);
    await expect(writer.waitForTransaction(txHash)).resolves.toBeUndefined();
    expect(viemWriter.waitForTransaction).toHaveBeenCalledWith(txHash);
    expect(getViemWalletClient).toHaveBeenCalledTimes(3);
    expect(viemWriter.payForAccess).toHaveBeenCalledWith(intent);
    expect(viemWriter.claimRoyalty).toHaveBeenCalledWith(runtime, productH160Address);
    const checkVisit = vi.fn();
    await expect(writer.registerTrack(runtime, registration, checkVisit)).resolves.toBe(txHash);
    expect(viemWriter.registerTrack).toHaveBeenCalledExactlyOnceWith(runtime, registration, checkVisit);
  });

  it('explains that Product writes are absent when the build did not opt in', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'viem');
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();

    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient: vi.fn(async () => ({}) as never),
      config: { kind: 'product-cdm', productEnvironment: 'devnet' }
    });

    await expect(writer.payForAccess(accessIntent(1n))).rejects.toThrow(/Product contract write adapter is not bundled/);
  });

  it('routes Product writes through CDM setup without falling back to viem', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const { signerManager, signerManagerOptions, SignerManager, HostProvider, deriveH160 } = mockProductSigner();
    const verifyDeployment = vi.fn(async () => undefined);
    const resolver = { getRuntimeContract: vi.fn() };
    vi.doMock('./productCdmContracts', () => ({
      createProductCdmContracts: vi.fn(async () => ({
        resolver,
        nativeTokenDecimals: 10,
        verifyDeployment,
        destroy: vi.fn()
      }))
    }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();

    const getViemWalletClient = vi.fn(async () => ({}) as never);
    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient,
      config: { kind: 'product-cdm', productEnvironment: 'devnet' },
      productAccount: { productId: 'dotify-test01.dot', evmAddress: productH160Address, publicKey: productPublicKey }
    });

    await expect(writer.createRuntime(factory)).resolves.toBe(txHash);
    const intent = accessIntent(7n);
    await expect(writer.payForAccess(intent)).resolves.toBe(txHash);
    await expect(writer.claimRoyalty(runtime, productH160Address)).resolves.toBe(txHash);

    const { createProductCdmContracts } = await import('./productCdmContracts');
    const { createProductCdmRuntimeWriter } = await import('./productCdmRuntimeAdapter');
    const { createViemRuntimeWriter } = await import('./viemRuntimeAdapter');
    const signerOptions = signerManagerOptions[0] as { dappName?: string; persistence?: unknown; createProvider?: (providerType: string) => unknown };
    expect(SignerManager).toHaveBeenCalledTimes(1);
    expect(signerOptions).toMatchObject({ dappName: 'dotify-test01.dot', persistence: null });
    expect(signerOptions.createProvider?.('host')).toEqual({ type: 'host' });
    expect(HostProvider).toHaveBeenCalledWith({
      productAccount: {
        dotNsIdentifier: 'dotify-test01.dot',
        derivationIndex: 0,
        requestName: false
      }
    });
    expect(signerManager.connect).toHaveBeenCalledWith('host');
    expect(deriveH160).toHaveBeenCalledWith(productAccount().publicKey);
    expect(createProductCdmContracts).toHaveBeenCalledTimes(1);
    expect(createProductCdmContracts).toHaveBeenCalledWith({ environment: 'devnet', signerManager });
    expect(verifyDeployment).toHaveBeenCalledTimes(1);
    expect(createProductCdmRuntimeWriter).toHaveBeenCalledTimes(1);
    expect(createProductCdmRuntimeWriter).toHaveBeenCalledWith({
      contracts: resolver,
      nativeTokenDecimals: 10,
      getPaymentSigner: expect.any(Function),
      onRoyaltyFinalized: expect.any(Function)
    });
    expect(productWriter.createRuntime).toHaveBeenCalledWith(factory);
    expect(productWriter.payForAccess).toHaveBeenCalledWith(intent);
    expect(productWriter.claimRoyalty).toHaveBeenCalledWith(runtime, productH160Address);
    const checkVisit = vi.fn();
    const onBroadcast = vi.fn();
    productWriter.registerTrack.mockImplementationOnce(async (_runtime, _registration, check, broadcast) => {
      check?.();
      broadcast?.();
      return txHash;
    });
    await expect(writer.registerTrack(runtime, registration, checkVisit, onBroadcast)).resolves.toBe(txHash);
    expect(productWriter.registerTrack).toHaveBeenCalledExactlyOnceWith(runtime, registration, checkVisit, onBroadcast);
    expect(checkVisit).toHaveBeenCalledBefore(onBroadcast);
    expect(onBroadcast).toHaveBeenCalledExactlyOnceWith();
    const onFinalized = vi.fn();
    const onStatus = vi.fn();
    const beforeSubmit = vi.fn(async () => {});
    productWriter.contributionCall.mockImplementationOnce(async (_runtime, _method, _args, _value, finalized, status, guard) => {
      await guard?.();
      status?.('broadcasting');
      expect(onStatus).toHaveBeenCalledWith('broadcasting');
      finalized?.({ number: 123 });
      return txHash;
    });
    await expect(writer.contributionCall!(runtime, 'musicGiftContribute', [hash], 7n, onFinalized, onStatus, beforeSubmit)).resolves.toBe(txHash);
    expect(productWriter.contributionCall).toHaveBeenCalledWith(runtime, 'musicGiftContribute', [hash], 7n, onFinalized, onStatus, beforeSubmit);
    expect(onFinalized).toHaveBeenCalledWith({ number: 123 });
    expect(beforeSubmit).toHaveBeenCalledOnce();
    expect(writer.contributionConfirmationMode).toBe('finalized-event');
    expect(createViemRuntimeWriter).not.toHaveBeenCalled();
    expect(getViemWalletClient).not.toHaveBeenCalled();
  });

  it('wires receipt-storage preflight and preserves the Product writer history warning', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const stored = new Map<string, string>();
    const setItem = vi.fn((key: string, value: string) => {
      stored.set(key, value);
    });
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem });
    mockProductSigner();
    vi.doMock('./productCdmContracts', () => ({
      createProductCdmContracts: vi.fn(async () => ({ resolver: {}, nativeTokenDecimals: 10, verifyDeployment: vi.fn(async () => undefined) }))
    }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();
    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient: vi.fn(),
      nativeReceiptApiUrl: 'https://receipt-preflight.example',
      config: { kind: 'product-cdm', productEnvironment: 'devnet' }
    });
    await writer.createRuntime(factory);
    const { createProductCdmRuntimeWriter } = await import('./productCdmRuntimeAdapter');
    const deps = vi.mocked(createProductCdmRuntimeWriter).mock.calls[0][0];
    await deps.beforeRoyaltySubmit?.();
    expect(setItem).toHaveBeenCalledOnce();
    setItem.mockImplementationOnce(() => {
      throw new Error('quota');
    });
    await expect(deps.beforeRoyaltySubmit?.()).rejects.toThrow('quota');
    const warning = { message: 'History not saved', block: { number: 123 } };
    productWriter.getRoyaltyReceiptWarning.mockReturnValueOnce(warning);
    expect(writer.getRoyaltyReceiptWarning?.(txHash)).toEqual(warning);
  });

  it('marks a Product contract dry-run failure as not submitted', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    mockProductSigner();
    const resolver = {};
    vi.doMock('./productCdmContracts', () => ({
      createProductCdmContracts: vi.fn(async () => ({ resolver, nativeTokenDecimals: 10, verifyDeployment: vi.fn(async () => undefined) }))
    }));
    productWriter.payForAccess.mockRejectedValueOnce(Object.assign(new Error('insufficient balance'), { name: 'ContractDryRunFailedError' }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();
    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient: vi.fn(async () => ({}) as never),
      config: { kind: 'product-cdm', productEnvironment: 'devnet' }
    });

    await expect(writer.payForAccess(accessIntent(4_200_000_000_000_000_000n))).rejects.toMatchObject({
      name: 'SupportNotSubmittedError'
    });
  });

  it('reconnects after an initial host setup failure without caching a rejected writer forever', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const { signerManager } = mockProductSigner();
    signerManager.connect.mockRejectedValueOnce(new Error('Host unavailable'));
    const resolver = {};
    vi.doMock('./productCdmContracts', () => ({
      createProductCdmContracts: vi.fn(async () => ({ resolver, nativeTokenDecimals: 10, verifyDeployment: vi.fn(async () => undefined) }))
    }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();
    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient: vi.fn(async () => ({}) as never),
      config: { kind: 'product-cdm', productEnvironment: 'devnet' }
    });
    await expect(writer.payForAccess(accessIntent(1n))).rejects.toMatchObject({ name: 'SupportNotSubmittedError' });
    expect(productWriter.payForAccess).not.toHaveBeenCalled();
    expect(signerManager.destroy).toHaveBeenCalledTimes(1);
    await expect(writer.payForAccess(accessIntent(1n))).resolves.toBe(txHash);
    expect(signerManager.connect).toHaveBeenCalledTimes(2);
    expect(productWriter.payForAccess).toHaveBeenCalledTimes(1);
  });

  it('rejects Product writes when the host signer is not the connected Product account', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const { signerManager } = mockProductSigner(productAccount(differentProductPublicKey));
    const createProductCdmContracts = vi.fn();
    vi.doMock('./productCdmContracts', () => ({ createProductCdmContracts }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();

    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient: vi.fn(async () => ({}) as never),
      config: { kind: 'product-cdm', productEnvironment: 'devnet' },
      productAccount: { productId: 'dotify-test01.dot', publicKey: productPublicKey }
    });

    await expect(writer.payForAccess(accessIntent(1n))).rejects.toThrow(/Product CDM signer mismatch/);
    expect(signerManager.destroy).toHaveBeenCalledTimes(1);
    expect(createProductCdmContracts).not.toHaveBeenCalled();
  });

  it('rejects Product writes when the host signer maps to a different pallet-revive H160 address', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const { signerManager } = mockProductSigner(productAccount(productPublicKey, productH160Address));
    const createProductCdmContracts = vi.fn();
    vi.doMock('./productCdmContracts', () => ({ createProductCdmContracts }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();

    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient: vi.fn(async () => ({}) as never),
      config: { kind: 'product-cdm', productEnvironment: 'devnet' },
      productAccount: { productId: 'dotify-test01.dot', evmAddress: differentProductH160Address, publicKey: productPublicKey }
    });

    await expect(writer.payForAccess(accessIntent(1n))).rejects.toThrow(/maps to/);
    expect(signerManager.destroy).toHaveBeenCalledTimes(1);
    expect(createProductCdmContracts).not.toHaveBeenCalled();
  });

  it('rejects Product writes when the signer-reported H160 disagrees with the derived public-key mapping', async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const { signerManager } = mockProductSigner(productAccount(productPublicKey, differentProductH160Address));
    const createProductCdmContracts = vi.fn();
    vi.doMock('./productCdmContracts', () => ({ createProductCdmContracts }));
    vi.resetModules();
    const createRuntimeWriter = await loadProvider();

    const writer = createRuntimeWriter({
      ethRpcUrl: 'https://rpc.example',
      getViemWalletClient: vi.fn(async () => ({}) as never),
      config: { kind: 'product-cdm', productEnvironment: 'devnet' },
      productAccount: { productId: 'dotify-test01.dot', evmAddress: productH160Address, publicKey: productPublicKey }
    });

    await expect(writer.payForAccess(accessIntent(1n))).rejects.toThrow(/account mapping mismatch/);
    expect(signerManager.destroy).toHaveBeenCalledTimes(1);
    expect(createProductCdmContracts).not.toHaveBeenCalled();
  });
});

function hexFromBytes(bytes: Uint8Array): `0x${string}` {
  return `0x${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}` as `0x${string}`;
}

function h160ForPublicKey(publicKey: `0x${string}`): `0x${string}` {
  return publicKey === productPublicKey ? productH160Address : differentProductH160Address;
}
