import { assertClassicPrice } from './nativePrice';
import { zeroAddress, type Address, type Hash } from 'viem';
import { assertNativeAccessPayment } from '../payments/paymentModel';
import { SupportNotSubmittedError } from '../payments/supportPayment';
import { createProductPaymentApproval, type ProductPaymentSigner } from './productPaymentApproval';
import {
  RuntimeRegistrationStopped,
  RuntimeTransactionReverted,
  MAX_ROYALTY_SPLITS,
  MAX_RUNTIME_TRACKS,
  assertBoundedCount,
  type PaymentLifecycle,
  type RuntimeAccessPolicyUpdate,
  type RuntimeDirectoryEntry,
  type RuntimeReadPort,
  type RuntimeRoyaltyPaymentLog,
  type RuntimeTrackRegistration,
  type RuntimeTrackSnapshot,
  type RuntimeWritePort
} from './runtimePorts';
import type { NativeContributionBlock } from './runtimePorts';
import type { OnchainTrackRecord } from '../../shared/types';

export type ProductCdmQueryResult<T = unknown> =
  | {
      success: true;
      value: T;
      gasRequired?: unknown;
    }
  | {
      success: false;
      value: unknown;
      gasRequired?: unknown;
    };

export type ProductCdmTxResult = {
  txHash: string;
  ok: boolean;
  dispatchError?: unknown;
  block?: { hash: string; number: number; index: number };
};

export type ProductCdmResult<T> =
  | {
      ok: true;
      value: T;
    }
  | {
      ok: false;
      error: unknown;
    };

export type ProductCdmContractMethod = {
  query?: (...args: unknown[]) => Promise<ProductCdmQueryResult>;
  tx?: (...args: unknown[]) => Promise<ProductCdmResult<ProductCdmTxResult>>;
};

// Structural mirror of @parity/product-sdk-contracts handles. Keeping this
// local lets unit tests exercise the adapter without opening a Product host.
export type ProductCdmContractHandle = Record<string, ProductCdmContractMethod | undefined>;

export type ProductCdmRuntimePackages = {
  directory: string;
  factory: string;
  runtime: string;
};

export type ProductCdmContractManagerLike = {
  getContract(packageName: string): ProductCdmContractHandle;
  getAddress?: (packageName: string) => Address;
};

export type ProductCdmRuntimeContractFactory = (runtimeAddress: Address, runtimePackage: string) => ProductCdmContractHandle;

export type ProductCdmRuntimeContractResolver = {
  hasContract?: (address: Address) => Promise<boolean>;
  getDirectoryContract(directoryAddress: Address): ProductCdmContractHandle;
  getFactoryContract(factoryAddress: Address): ProductCdmContractHandle;
  getRuntimeContract(runtimeAddress: Address): ProductCdmContractHandle;
};

export type ProductCdmRuntimeAdapterDeps = {
  contracts: ProductCdmRuntimeContractResolver;
  /** Directory contract pages support 1..100 entries; defaults to 50. */
  directoryPageSize?: bigint;
};

export type ProductCdmRuntimeWriterDeps = ProductCdmRuntimeAdapterDeps & {
  /** Native Balance precision used by Revive.call.value on the connected chain. */
  nativeTokenDecimals: number;
  readAvailableBalance?: () => Promise<bigint>;
  getPaymentSigner?: () => ProductPaymentSigner | null;
  beforeRoyaltySubmit?: () => Promise<void>;
  onRoyaltyFinalized?: (runtime: Address, hash: Hash, block?: NativeContributionBlock) => void | Promise<void>;
};

const EVM_VALUE_DECIMALS = 18;

export class ProductCdmRuntimeError extends Error {
  readonly cause: unknown;
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.cause = options?.cause;
    this.name = 'ProductCdmRuntimeError';
  }
}

export class ArtistRuntimeStorageFundsError extends ProductCdmRuntimeError {
  constructor(cause: unknown) {
    super('The artist account needs more PAS for the storage deposit.', { cause });
    this.name = 'ArtistRuntimeStorageFundsError';
  }
}

export class ProductCdmRuntimeUnsupportedOperationError extends ProductCdmRuntimeError {
  constructor(message: string) {
    super(message);
    this.name = 'ProductCdmRuntimeUnsupportedOperationError';
  }
}

export class ProductCdmNativeValueError extends ProductCdmRuntimeError {
  constructor(message: string) {
    super(message);
    this.name = 'ProductCdmNativeValueError';
  }
}

/**
 * Convert a Solidity `msg.value` amount into the native Balance units expected
 * by `pallet-revive`'s extrinsic. The pallet converts that native Balance back
 * into 18-decimal EVM value before contract execution.
 */
export function evmValueToNativeUnits(value: bigint, nativeTokenDecimals: number): bigint {
  if (!Number.isInteger(nativeTokenDecimals) || nativeTokenDecimals < 0 || nativeTokenDecimals > EVM_VALUE_DECIMALS) {
    throw new ProductCdmNativeValueError(`Product CDM cannot convert an EVM payment using invalid native token precision ${String(nativeTokenDecimals)}.`);
  }
  if (value < 0n) throw new ProductCdmNativeValueError('Product CDM payment value cannot be negative.');

  const nativeToEvmRatio = 10n ** BigInt(EVM_VALUE_DECIMALS - nativeTokenDecimals);
  if (value % nativeToEvmRatio !== 0n) {
    throw new ProductCdmNativeValueError(
      `The 18-decimal contract payment ${value.toString()} cannot be represented exactly with ${nativeTokenDecimals} native decimals. No payment was submitted.`
    );
  }
  return value / nativeToEvmRatio;
}

/** True only for Product contract failures documented to happen before submit. */
export function productCdmPaymentWasNotSubmitted(error: unknown): boolean {
  const preSubmissionNames = new Set([
    'ProductCdmNativeValueError',
    'ProductCdmStorageDepositError',
    'ContractSignerMissingError',
    'ContractInvalidOriginError',
    'ContractDryRunFailedError',
    'ContractRevertedError'
  ]);
  for (let depth = 0; error && typeof error === 'object' && depth < 8; depth += 1) {
    const item = error as { name?: string; cause?: unknown };
    if (item.name && preSubmissionNames.has(item.name)) return true;
    error = item.cause;
  }
  return false;
}

export function createProductCdmRuntimeContractResolver(input: {
  manager: ProductCdmContractManagerLike;
  packages: ProductCdmRuntimePackages;
  runtimeContractFactory?: ProductCdmRuntimeContractFactory;
  hasContract?: (address: Address) => Promise<boolean>;
}): ProductCdmRuntimeContractResolver {
  const { manager, packages, runtimeContractFactory } = input;

  return {
    async hasContract(address) {
      if (input.hasContract) return input.hasContract(address);
      return [packages.directory, packages.factory].some(packageName => {
        try {
          return sameAddress(manager.getAddress?.(packageName), address);
        } catch {
          return false;
        }
      });
    },

    getDirectoryContract(directoryAddress) {
      assertPackageAddress(manager, packages.directory, directoryAddress, 'ArtistDirectory');
      return manager.getContract(packages.directory);
    },

    getFactoryContract(factoryAddress) {
      assertPackageAddress(manager, packages.factory, factoryAddress, 'ArtistRuntimeFactory');
      return manager.getContract(packages.factory);
    },

    getRuntimeContract(runtimeAddress) {
      if (!runtimeContractFactory) {
        throw new ProductCdmRuntimeUnsupportedOperationError(
          'Product CDM runtime instance resolution is not configured. Run cdm install for the SmartRuntime ABI and pass a runtimeContractFactory that binds that ABI to the artist runtime address.'
        );
      }
      return runtimeContractFactory(runtimeAddress, packages.runtime);
    }
  };
}

export function createProductCdmRuntimeReader(deps: ProductCdmRuntimeAdapterDeps): RuntimeReadPort {
  const pageSize = deps.directoryPageSize ?? 50n;
  if (pageSize < 1n || pageSize > 100n) throw new RangeError('Directory page size must be between 1 and 100.');

  async function readTrack(runtimeAddress: Address, hash: Hash) {
    const result = await queryContract<OnchainTrackRecord | { track: OnchainTrackRecord }>(
      deps.contracts.getRuntimeContract(runtimeAddress),
      'musicRegGetTrack',
      [hash]
    );
    return 'track' in result ? result.track : result;
  }

  return {
    readTrack,
    async getNativeTokenDecimals(runtimeAddress) {
      return Number(await queryContract(deps.contracts.getRuntimeContract(runtimeAddress), 'musicRegNativeDecimals'));
    },
    async ensureContract(address) {
      return deps.contracts.hasContract ? deps.contracts.hasContract(address) : false;
    },

    async resolveArtistRuntime(directoryAddress, artistAddress) {
      const runtimeAddress = await queryContract<Address>(deps.contracts.getDirectoryContract(directoryAddress), 'runtimeOf', [artistAddress]);
      return runtimeAddress === zeroAddress ? null : runtimeAddress;
    },

    async getArtistCount(directoryAddress) {
      return toBigInt(await queryContract<bigint | number | string>(deps.contracts.getDirectoryContract(directoryAddress), 'artistCount'));
    },

    async listArtistRuntimes(directoryAddress, artistCount) {
      const directory = deps.contracts.getDirectoryContract(directoryAddress);
      const entries: RuntimeDirectoryEntry[] = [];

      for (let offset = 0n; offset < artistCount; offset += pageSize) {
        const limit = artistCount - offset > pageSize ? pageSize : artistCount - offset;
        const page = await queryContract<{ artists: Address[]; runtimes: Address[] } | [Address[], Address[]]>(directory, 'artistsPage', [offset, limit]);
        const [artists, runtimes] = Array.isArray(page) ? page : [page.artists, page.runtimes];

        for (let index = 0; index < artists.length; index += 1) {
          const artist = artists[index];
          const runtime = runtimes[index];
          if (!artist || !runtime || runtime === zeroAddress) continue;
          entries.push({ artist, runtime });
        }
      }

      return entries;
    },

    async listRuntimeTracks(runtimeAddress) {
      const runtime = deps.contracts.getRuntimeContract(runtimeAddress);
      const trackCount = toBigInt(await queryContract<bigint | number | string>(runtime, 'musicRegTrackCount'));
      const trackTotal = assertBoundedCount(trackCount, MAX_RUNTIME_TRACKS, `Runtime ${runtimeAddress}`);

      const hashes: Hash[] = [];
      for (let offset = 0; offset < trackTotal; offset += 100) {
        const limit = Math.min(100, trackTotal - offset);
        const page = await queryContract<Hash[]>(runtime, 'musicRegTrackHashesPage', [BigInt(offset), BigInt(limit)]);
        if (page.length !== limit) throw new Error('The artist catalog returned an incomplete page. Try again.');
        hashes.push(...page);
      }
      return Promise.all(
        hashes.map(async (hash): Promise<RuntimeTrackSnapshot> => {
          const record = await readTrack(runtimeAddress, hash);
          const splitCount = await queryContract<bigint | number | string>(runtime, 'musicRoySplitCount', [hash]).catch(() => 0n);
          const splitTotal = assertBoundedCount(toBigInt(splitCount), MAX_ROYALTY_SPLITS, `Track ${hash} royalty splits`);
          const royaltySplits = (
            await Promise.all(
              Array.from({ length: splitTotal }, async (_, splitIndex) => {
                try {
                  const split = await queryContract<{ recipient: Address; bps: bigint | number | string } | [Address, bigint | number | string]>(
                    runtime,
                    'musicRoySplitAt',
                    [hash, BigInt(splitIndex)]
                  );
                  const [recipient, bps] = Array.isArray(split) ? split : [split.recipient, split.bps];
                  return { recipient, bps: toNumber(bps) };
                } catch {
                  return null;
                }
              })
            )
          ).filter((split): split is { recipient: Address; bps: number } => Boolean(split));

          return { hash, record, royaltySplits };
        })
      );
    },

    canAccess(runtimeAddress, contentHash, listenerAddress) {
      return queryContract<boolean>(deps.contracts.getRuntimeContract(runtimeAddress), 'musicAccCanAccess', [contentHash, listenerAddress]);
    },

    hasPaid(runtimeAddress, contentHash, listenerAddress) {
      return queryContract<boolean>(deps.contracts.getRuntimeContract(runtimeAddress), 'musicAccHasPaid', [contentHash, listenerAddress]);
    },

    async pendingRuntimeOf(factoryAddress, artistAddress) {
      const runtimeAddress = await queryContract<Address>(deps.contracts.getFactoryContract(factoryAddress), 'pendingRuntimeOf', [artistAddress]);
      return runtimeAddress === zeroAddress ? null : runtimeAddress;
    },

    async pendingRuntimeStageOf(factoryAddress, artistAddress) {
      return toNumber(
        await queryContract<bigint | number | string>(deps.contracts.getFactoryContract(factoryAddress), 'pendingRuntimeStageOf', [artistAddress])
      );
    },

    async listRoyaltyPaymentLogs(): Promise<RuntimeRoyaltyPaymentLog[]> {
      throw new ProductCdmRuntimeUnsupportedOperationError(
        'Product CDM runtime payment history is not available through the current contract handle API. Use the catalog/read-model indexer until a Product event API or backend indexer is wired.'
      );
    },

    async getRoyaltyClaimable(runtimeAddress, recipientAddress) {
      return toBigInt(
        await queryContract<bigint | number | string>(deps.contracts.getRuntimeContract(runtimeAddress), 'musicRoyClaimable', [recipientAddress])
      );
    }
  };
}

export function createProductCdmRuntimeWriter(deps: ProductCdmRuntimeWriterDeps): RuntimeWritePort {
  const receiptWarnings = new Map<Hash, { message: string; block?: NativeContributionBlock }>();
  async function rememberFinalized(runtime: Address, hash: Hash, block?: NativeContributionBlock) {
    try {
      await deps.onRoyaltyFinalized?.(runtime, hash, block);
    } catch {
      receiptWarnings.set(hash, {
        message: 'The transaction is finalized, but its history reference could not be saved. Keep the receipt and sync history without paying again.',
        block
      });
    }
  }
  async function preflight() {
    try {
      await deps.beforeRoyaltySubmit?.();
    } catch (error) {
      throw new SupportNotSubmittedError(error);
    }
  }
  return {
    getRoyaltyReceiptWarning: hash => receiptWarnings.get(hash),
    contributionConfirmationMode: 'finalized-event',
    contributionCall(runtime, method, args, value = 0n, onFinalized, onStatus, beforeSubmit) {
      return txContract(
        deps.contracts.getRuntimeContract(runtime),
        method,
        [...args, { value: evmValueToNativeUnits(value, deps.nativeTokenDecimals), waitFor: 'finalized', ...(onStatus ? { onStatus } : {}) }],
        onFinalized,
        beforeSubmit
      );
    },
    async inspectPayment(intent) {
      assertNativeAccessPayment(intent);
      if (!deps.readAvailableBalance) return {};
      try {
        return { availableBalance: (await deps.readAvailableBalance()) * 10n ** BigInt(18 - deps.nativeTokenDecimals) };
      } catch (error) {
        return { detail: `Balance unavailable: ${formatUnknown(error)}` };
      }
    },
    createRuntime(factoryAddress) {
      return txContract(deps.contracts.getFactoryContract(factoryAddress), 'createRuntime', [{ waitFor: 'finalized' }]);
    },

    installRuntimeStep(factoryAddress) {
      return txContract(deps.contracts.getFactoryContract(factoryAddress), 'installRuntimeStep', [{ waitFor: 'finalized' }]);
    },

    async registerTrack(runtimeAddress, registration: RuntimeTrackRegistration, onSubmitting, onBroadcast) {
      const decimals = Number(await queryContract(deps.contracts.getRuntimeContract(runtimeAddress), 'musicRegNativeDecimals'));
      if (decimals !== deps.nativeTokenDecimals)
        throw new ProductCdmNativeValueError('The artist space and connected network payment precisions do not match. No transaction was submitted.');
      assertClassicPrice(registration.accessMode, registration.pricePlanck, decimals);
      const signer = deps.getPaymentSigner?.();
      if (deps.getPaymentSigner && !signer) throw new RuntimeRegistrationStopped('Connect your account before publishing');
      let changed = false;
      const check = () => {
        try {
          onSubmitting?.();
        } catch (error) {
          changed = true;
          throw error;
        }
      };
      // The SDK runs a dry run inside .tx before asking the Host. Fence the
      // visit at the prompt and again before handing a signature to the SDK.
      const approval = signer ? createProductPaymentApproval(signer, check) : null;
      let pendingBroadcast = onBroadcast;
      const onStatus = (status: PaymentLifecycle) => {
        approval?.observe(status);
        if (!pendingBroadcast || status === 'signing') return;
        // A duplicate, reordered or late delivery cannot move the timing
        // boundary past inclusion or affect the signer's replay safeguards.
        const notify = pendingBroadcast;
        pendingBroadcast = undefined;
        if (status === 'broadcasting') {
          try {
            notify();
          } catch {
            // A failed observation must never interrupt confirmation.
          }
        }
      };
      try {
        const contract = deps.contracts.getRuntimeContract(runtimeAddress);
        check();
        return await txContract(contract, 'musicRegRegister', [
          {
            contentHash: registration.contentHash,
            title: registration.title,
            artistName: registration.artistName,
            description: registration.description,
            imageRef: registration.imageRef,
            audioRef: registration.audioRef,
            metadataRef: registration.metadataRef,
            artistContractRef: registration.artistContractRef,
            accessMode: registration.accessMode,
            pricePlanck: registration.pricePlanck,
            requiredPersonhood: registration.requiredPersonhood
          },
          registration.royaltyRecipients,
          registration.royaltyShares,
          { waitFor: 'finalized', ...(approval ? { signer: approval.signer } : {}), ...(approval || onBroadcast ? { onStatus } : {}) }
        ]);
      } catch (error) {
        approval?.close();
        if (error instanceof RuntimeTransactionReverted) throw error;
        if (approval?.mayHaveSent()) {
          // A watcher cancellation can be reported as a wallet rejection
          // after broadcast. Do not treat it as permission to sign again.
          throw new ProductCdmRuntimeError('Registration confirmation is pending.');
        }
        if (changed) throw new RuntimeRegistrationStopped('Artist account changed');
        // The scoped signer is closed. Even a failed SDK dry run can no
        // longer reach it. A payment timeout has its own stricter rule.
        if (approval) throw new RuntimeRegistrationStopped('No signature was sent. Review your draft and try again.');
        throw error;
      } finally {
        pendingBroadcast = undefined;
        approval?.close();
      }
    },

    // Catalog/runtime prices are Solidity values with 18 decimals. Product's
    // contract SDK builds a native `Revive.call` extrinsic, whose `value` is a
    // chain Balance. Convert only this extrinsic field: the pallet expands it
    // back to 18 EVM decimals before `musicRoyPayAccess` sees `msg.value`.
    // Contract ABI arguments such as `pricePlanck` remain unchanged.
    updateMetadata(runtimeAddress, contentHash, title, description, metadataRef, expectedMetadataRef) {
      return txContract(deps.contracts.getRuntimeContract(runtimeAddress), 'musicRegUpdateMetadata', [
        contentHash,
        title,
        description,
        metadataRef,
        expectedMetadataRef
      ]);
    },

    payForAccess(intent, onStatus) {
      assertNativeAccessPayment(intent);
      const nativeValue = evmValueToNativeUnits(intent.amountPlanck, deps.nativeTokenDecimals);
      const signer = deps.getPaymentSigner?.();
      const approval = signer ? createProductPaymentApproval(signer) : undefined;
      let finalizedBlock: NativeContributionBlock | undefined;
      const submit = () =>
        txContract(
          deps.contracts.getRuntimeContract(intent.runtimeAddress),
          'musicRoyPayAccess',
          [
            intent.contentHash,
            {
              value: nativeValue,
              waitFor: 'finalized',
              ...(approval ? { signer: approval.signer } : {}),
              ...(approval || onStatus
                ? {
                    onStatus: (status: Parameters<NonNullable<typeof onStatus>>[0], hash?: Hash) => {
                      approval?.observe(status);
                      onStatus?.(status, hash);
                    }
                  }
                : {})
            }
          ],
          block => {
            finalizedBlock = block;
          }
        );
      const result = (deps.beforeRoyaltySubmit ? preflight().then(submit) : submit()).then(async hash => {
        await rememberFinalized(intent.runtimeAddress, hash, finalizedBlock);
        return hash;
      });
      return result
        .catch(error => {
          approval?.close();
          if (approval?.unsignedTimeout(error)) throw new SupportNotSubmittedError(error, 'approval-expired');
          throw error;
        })
        .finally(() => approval?.close());
    },

    async claimRoyalty(runtimeAddress, recipientAddress) {
      if (deps.beforeRoyaltySubmit) await preflight();
      let finalizedBlock: NativeContributionBlock | undefined;
      const hash = await txContract(deps.contracts.getRuntimeContract(runtimeAddress), 'musicRoyClaim', [recipientAddress, { waitFor: 'finalized' }], block => {
        finalizedBlock = block;
      });
      await rememberFinalized(runtimeAddress, hash, finalizedBlock);
      return hash;
    },

    async setAccessMode(runtimeAddress, update: RuntimeAccessPolicyUpdate) {
      const decimals = Number(await queryContract(deps.contracts.getRuntimeContract(runtimeAddress), 'musicRegNativeDecimals'));
      if (decimals !== deps.nativeTokenDecimals)
        throw new ProductCdmNativeValueError('The artist space and connected network payment precisions do not match. No transaction was submitted.');
      assertClassicPrice(update.accessMode, update.pricePlanck, decimals);
      return txContract(deps.contracts.getRuntimeContract(runtimeAddress), 'musicRegSetAccessMode', [
        update.contentHash,
        update.accessMode,
        update.pricePlanck,
        update.requiredPersonhood
      ]);
    },

    setReleaseActive(runtimeAddress, contentHash, active) {
      return txContract(deps.contracts.getRuntimeContract(runtimeAddress), active ? 'musicRegReactivate' : 'musicRegDeactivate', [contentHash]);
    },

    // Track registration and access payments explicitly await finalization.
    // Some other writes use the
    // SDK default inclusion boundary. This method does not submit a second tx.
    // Intentionally a no-op, and safe by construction: `.tx()` resolves at
    // best-block by default and its `TxResult` carries the including block, so
    // txContract has already awaited inclusion by the time it returns a hash.
    // That is the same point viem's waitForTransactionReceipt resolves at, so
    // a caller that writes and then re-reads (the artist console does) sees
    // post-inclusion state on both adapters. Verified against
    // @parity/product-sdk-tx `SubmitOptions.waitFor` and `TxResult`.
    async waitForTransaction() {
      return;
    }
  };
}

function assertPackageAddress(manager: ProductCdmContractManagerLike, packageName: string, requestedAddress: Address, label: string): void {
  const resolvedAddress = manager.getAddress?.(packageName);
  if (resolvedAddress && !sameAddress(resolvedAddress, requestedAddress)) {
    throw new ProductCdmRuntimeError(`${label} address ${requestedAddress} does not match CDM package ${packageName} at ${resolvedAddress}.`);
  }
}

function sameAddress(left: Address | undefined, right: Address): boolean {
  return Boolean(left && left.toLowerCase() === right.toLowerCase());
}

function getMethod(contract: ProductCdmContractHandle, methodName: string): ProductCdmContractMethod {
  const method = contract[methodName];
  if (!method) {
    throw new ProductCdmRuntimeError(`Product CDM contract method "${methodName}" is missing from the installed ABI.`);
  }
  return method;
}

async function queryContract<T>(contract: ProductCdmContractHandle, methodName: string, args: unknown[] = []): Promise<T> {
  const method = getMethod(contract, methodName);
  if (!method.query) {
    throw new ProductCdmRuntimeError(`Product CDM contract method "${methodName}" does not support query.`);
  }

  const result = await method.query(...args);
  if (!result.success) {
    throw new ProductCdmRuntimeError(`Product CDM query "${methodName}" failed: ${formatUnknown(result.value)}`);
  }
  return result.value as T;
}

async function txContract(
  contract: ProductCdmContractHandle,
  methodName: string,
  args: unknown[] = [],
  onFinalized?: (block: NativeContributionBlock) => void,
  beforeSubmit?: () => Promise<void>
): Promise<Hash> {
  const method = getMethod(contract, methodName);
  if (!method.tx) {
    throw new ProductCdmRuntimeError(`Product CDM contract method "${methodName}" does not support transactions.`);
  }

  if (beforeSubmit) await beforeSubmit();
  const result = await method.tx(...args);
  if (!result.ok) {
    if ((methodName === 'createRuntime' || methodName === 'installRuntimeStep') && isStorageFundsDryRun(result.error, methodName)) {
      throw new ArtistRuntimeStorageFundsError(result.error);
    }
    throw new ProductCdmRuntimeError(`Product CDM transaction "${methodName}" failed: ${formatUnknown(result.error)}`, { cause: result.error });
  }
  if (result.value.ok === false && methodName === 'musicRegRegister') throw new RuntimeTransactionReverted('The artist space rejected the registration.');
  if (!result.value.ok) {
    throw new ProductCdmRuntimeError(`Product CDM transaction "${methodName}" was rejected by the runtime: ${formatUnknown(result.value.dispatchError)}`);
  }
  const hash = asHash(result.value.txHash, methodName);
  if (onFinalized) {
    const block = result.value.block;
    // Block metadata is optional in SDK results. Always return the valid hash
    // so the contribution journal can retain it before receipt confirmation.
    // Unusable metadata falls back to the existing manual block locator path.
    if (
      block &&
      Number.isSafeInteger(block.number) &&
      block.number >= 0 &&
      Number.isSafeInteger(block.index) &&
      block.index >= 0 &&
      typeof block.hash === 'string' &&
      /^0x[0-9a-fA-F]{64}$/.test(block.hash)
    )
      onFinalized({ number: block.number, index: block.index, hash: block.hash as Hash });
  }
  return hash;
}

function isStorageFundsDryRun(error: unknown, methodName: string): boolean {
  const dryRun = error as {
    name?: unknown;
    methodName?: unknown;
    dispatchError?: { type?: unknown; value?: { type?: unknown; value?: { type?: unknown } } } | string;
  } | null;
  if (dryRun?.name !== 'ContractDryRunFailedError' || dryRun.methodName !== methodName) return false;
  const dispatch = dryRun.dispatchError;
  if (typeof dispatch === 'string') return dispatch === 'Revive.StorageDepositNotEnoughFunds';
  return dispatch?.type === 'Module' && dispatch.value?.type === 'Revive' && dispatch.value.value?.type === 'StorageDepositNotEnoughFunds';
}

function asHash(value: string, methodName: string): Hash {
  if (/^0x[0-9a-fA-F]{64}$/.test(value)) return value as Hash;
  throw new ProductCdmRuntimeError(`Product CDM transaction "${methodName}" returned an invalid transaction hash.`);
}

function toBigInt(value: bigint | number | string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(value);
  return BigInt(value);
}

function toNumber(value: bigint | number | string): number {
  return Number(value);
}

function formatUnknown(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
