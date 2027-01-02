import type { Address, Hash } from 'viem';
import type { ExecutableTrackAccessPaymentIntent, PaymentAccountState } from '../payments/paymentModel';
import type { OnchainTrackRecord, RoyaltySplit } from '../../shared/types';

export type RuntimeDirectoryEntry = {
  artist: Address;
  runtime: Address;
};

export type RuntimeTrackSnapshot = {
  hash: Hash;
  record: OnchainTrackRecord;
  royaltySplits: Array<Pick<RoyaltySplit, 'recipient' | 'bps'>>;
};

export type RuntimeRoyaltySettlementState = 'paid' | 'claimable' | 'claimed' | 'legacy';

export type RuntimeRoyaltyPaymentLog = {
  runtimeAddress: Address;
  trackHash: Hash;
  listener: Address;
  recipient: Address;
  amountWei: bigint;
  settlement: RuntimeRoyaltySettlementState;
  pendingTotalWei?: bigint;
  claimedAtMs?: number | null;
  claimTransactionHash?: Hash;
  proofKind?: 'evm-transaction' | 'substrate-extrinsic';
  claimProofKind?: 'evm-transaction' | 'substrate-extrinsic';
  paidAtMs: number | null;
  transactionHash: Hash;
  blockNumber: bigint;
  logIndex: number;
};

export type RuntimeTrackRegistration = {
  contentHash: Hash;
  title: string;
  artistName: string;
  description: string;
  imageRef: string;
  audioRef: string;
  metadataRef: string;
  artistContractRef: string;
  accessMode: number;
  pricePlanck: bigint;
  requiredPersonhood: number;
  royaltyRecipients: Address[];
  royaltyShares: number[];
};

export type RuntimeAccessPolicyUpdate = {
  contentHash: Hash;
  accessMode: number;
  pricePlanck: bigint;
  requiredPersonhood: number;
};

/**
 * Track and split counts are read from contract storage, and the artist
 * directory enumerates runtimes Dotify does not control. `Array.from({ length:
 * Number(count) })` allocates before any later check can reject the value, so a
 * malformed or hostile count has to be refused before it is materialised.
 *
 * Exceeding a bound throws rather than truncating: a silent cap would present a
 * partial catalog as complete. The catalog loader already isolates per-runtime
 * failures, so one bad runtime degrades to a missing artist, not a dead
 * catalog.
 */
export const MAX_RUNTIME_TRACKS = 2_000;
export const MAX_ROYALTY_SPLITS = 16;

export function assertBoundedCount(count: bigint, max: number, label: string): number {
  if (count < 0n || count > BigInt(max)) {
    throw new Error(`${label} reports ${count} entries, above the supported maximum of ${max}.`);
  }
  return Number(count);
}

export class RuntimeTransactionReverted extends Error {}
/** No signature left the original visit. A stale prompt cannot be reused. */
export class RuntimeRegistrationStopped extends Error {}

export interface RuntimeReadPort {
  getNativeTokenDecimals(runtimeAddress: Address): Promise<number>;
  ensureContract(address: Address): Promise<boolean>;
  resolveArtistRuntime(directoryAddress: Address, artistAddress: Address): Promise<Address | null>;
  getArtistCount(directoryAddress: Address): Promise<bigint>;
  listArtistRuntimes(directoryAddress: Address, artistCount: bigint): Promise<RuntimeDirectoryEntry[]>;
  readTrack(runtimeAddress: Address, contentHash: Hash): Promise<OnchainTrackRecord>;
  listRuntimeTracks(runtimeAddress: Address): Promise<RuntimeTrackSnapshot[]>;
  canAccess(runtimeAddress: Address, contentHash: Hash, listenerAddress: Address): Promise<boolean>;
  hasPaid(runtimeAddress: Address, contentHash: Hash, listenerAddress: Address): Promise<boolean>;
  pendingRuntimeOf(factoryAddress: Address, artistAddress: Address): Promise<Address | null>;
  pendingRuntimeStageOf(factoryAddress: Address, artistAddress: Address): Promise<number>;
  listRoyaltyPaymentLogs(runtimeAddress: Address, recipientAddress?: Address): Promise<RuntimeRoyaltyPaymentLog[]>;
  getRoyaltyClaimable(runtimeAddress: Address, recipientAddress: Address): Promise<bigint>;
}

export type PaymentLifecycle = 'signing' | 'broadcasting' | 'in-block' | 'finalized' | 'error';
export type PaymentObserver = (status: PaymentLifecycle, txHash?: Hash) => void;
export type ContributionConfirmationMode = 'evm-receipt' | 'finalized-event';
export type NativeContributionBlock = { number: number; hash?: Hash; index?: number };
export type NativeContributionLog = { address: Address; data: Hash; topics: Hash[]; transactionHash: Hash; logIndex: number };

export type RoyaltyReceiptWarning = {
  message: string;
  block?: NativeContributionBlock;
};

export interface RuntimeWritePort {
  /**
   * Product CDM returns a native extrinsic hash after finalization. It must be
   * confirmed from native Revive events in the finalized block. The EVM log
   * index does not expose native calls. Viem uses the EVM receipt path.
   */
  contributionConfirmationMode: ContributionConfirmationMode;
  contributionCall?(
    runtime: Address,
    method: 'musicGiftContribute' | 'musicGiftSetPolicy' | 'musicGiftClaim',
    args: readonly unknown[],
    value?: bigint,
    onFinalized?: (block: NativeContributionBlock) => void,
    onStatus?: PaymentObserver,
    /** Recheck this visit and reserve the payment after setup, immediately before handing it to the wallet. */
    beforeSubmit?: () => Promise<void>
  ): Promise<Hash>;
  readFinalizedContributionLogs?(hash: Hash, block: NativeContributionBlock): Promise<NativeContributionLog[]>;
  createRuntime(factoryAddress: Address): Promise<Hash>;
  installRuntimeStep(factoryAddress: Address): Promise<Hash>;
  registerTrack(
    runtimeAddress: Address,
    registration: RuntimeTrackRegistration,
    /** Recheck this visit before a request can reach the signer. May stop submission. */
    onSubmitting?: () => void,
    /** First observed Product broadcast only. Informational, without any receipt or authority to retry. */
    onBroadcast?: () => void
  ): Promise<Hash>;
  updateMetadata?(
    runtimeAddress: Address,
    contentHash: Hash,
    title: string,
    description: string,
    metadataRef: string,
    expectedMetadataRef: string
  ): Promise<Hash>;
  inspectPayment?(intent: ExecutableTrackAccessPaymentIntent): Promise<PaymentAccountState>;
  payForAccess(intent: ExecutableTrackAccessPaymentIntent, onStatus?: PaymentObserver): Promise<Hash>;
  claimRoyalty(runtimeAddress: Address, recipientAddress: Address): Promise<Hash>;
  /** History failures do not invalidate an already finalized transaction. */
  getRoyaltyReceiptWarning?(hash: Hash): RoyaltyReceiptWarning | undefined;
  setAccessMode(runtimeAddress: Address, update: RuntimeAccessPolicyUpdate): Promise<Hash>;
  setReleaseActive(runtimeAddress: Address, contentHash: Hash, active: boolean): Promise<Hash>;
  waitForTransaction(txHash: Hash, purpose?: 'publication'): Promise<void>;
}
