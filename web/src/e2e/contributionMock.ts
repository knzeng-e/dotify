import { encodeAbiParameters, keccak256, parseAbiParameters, zeroAddress, zeroHash, type Address, type Hash } from 'viem';
import type { ContributionContext, ContributionPolicy, ContributionQuote, ContributionReceipt } from '../features/donations/contributions';
import { contributionId, emptyPolicy } from '../features/donations/contributions';
import type { NativeContributionBlock, PaymentObserver } from '../features/runtime/runtimePorts';
import { E2E_CLASSIC_HASH, E2E_CLASSIC_LISTENER, E2E_CLASSIC_RUNTIME, E2E_CLASSIC_TX_HASH } from './classicUnlockMock';

export const contributionE2e = import.meta.env.DEV && import.meta.env.VITE_E2E_CLASSIC_UNLOCK === 'true';
export type ContributionTestState = {
  sends: number;
  confirmed: boolean;
  quotedDigest?: Hash;
  submission?: { runtime: Address; method: string; args: readonly unknown[]; value?: bigint };
  finalizedReads?: number;
  pendingReads?: number;
  receipt?: ContributionReceipt;
  receipts?: ContributionReceipt[];
  historyError?: string;
  complete?: () => void;
};
let state: ContributionTestState | undefined;
const policies = new Map<string, ContributionPolicy>();
function current() {
  state ??= { sends: 0, confirmed: false };
  Reflect.set(window, '__DOTIFY_E2E_DONATION__', state);
  return state;
}
function policyFor(runtime: Address, scope: Hash): ContributionPolicy {
  const saved = policies.get(`${runtime}:${scope}`);
  if (saved) return saved;
  if (contributionE2e && runtime === E2E_CLASSIC_RUNTIME && scope === E2E_CLASSIC_HASH && new URLSearchParams(location.search).get('e2eRoomTip') === 'split')
    return { ...emptyPolicy, version: 1n, hostBps: 1000, roomAttestor: '0x000000000000000000000000000000000000aaaa' };
  return emptyPolicy;
}

// Model only the fixture's single artist and optional Room host. Mirror
// musicGiftQuote's host-first allocation and digest for that synthetic split.
function testQuote(runtime: Address, context: ContributionContext, amount: bigint): ContributionQuote {
  const artist = '0x0000000000000000000000000000000000000a71';
  if (context.room === zeroHash) return { digest: zeroHash, campaign: zeroHash, attestor: zeroAddress, recipients: [artist], amounts: [amount], roles: [0] };
  const policy = policyFor(runtime, context.contentHash);
  if (!policy.hostBps || policy.roomAttestor === zeroAddress || context.host === zeroAddress) throw new Error('Missing test host policy');
  const hostShare = (amount * BigInt(policy.hostBps)) / 10000n;
  const recipients: Address[] = [context.host, artist];
  const amounts = [hostShare, amount - hostShare];
  const roles = [2, 0];
  const digest = keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        'uint256, address, (bytes32 contentHash, bytes32 intentId, address host, bytes32 room, uint64 expiresAt), uint256, uint64, bool, bytes32, address, address[], uint256[], uint8[]'
      ),
      [420420417n, runtime, context, amount, policy.version, true, policy.campaign, policy.roomAttestor, recipients, amounts, roles]
    )
  );
  return { digest, campaign: policy.campaign, attestor: policy.roomAttestor, recipients, amounts, roles };
}

let prepared: { context: ContributionContext; amount: bigint; runtime: Address; quote: ContributionQuote } | undefined;
export const contributionTestReader = {
  client: { getChainId: async () => 420420417 },
  policy: async (runtime: Address, scope: Hash) => policyFor(runtime, scope),
  quote: async (runtime: Address, context: ContributionContext, amount: bigint): Promise<ContributionQuote> => {
    const quote = testQuote(runtime, context, amount);
    current().quotedDigest = quote.digest;
    prepared = { runtime, context, amount, quote };
    return quote;
  },
  async receipt() {
    const s = current();
    const scenario = new URLSearchParams(location.search).get('e2eGift');
    if (scenario === 'pending' && !s.confirmed)
      await new Promise<void>(resolve => {
        s.complete = () => {
          s.confirmed = true;
          resolve();
        };
      });
    if ((scenario === 'delayed' || scenario === 'timeout') && !s.confirmed)
      throw new Error(
        scenario === 'timeout'
          ? `Timed out while waiting for transaction "${E2E_CLASSIC_TX_HASH}" to be confirmed. Version: viem@2.55.19`
          : 'Confirmation was interrupted. Check the status before sending again.'
      );
    s.confirmed = true;
    if (!s.receipt) throw new Error('No contribution');
    return s.receipt;
  },
  async pending(runtime: Address, id: Hash, recipient: Address) {
    const store = current();
    store.pendingReads = (store.pendingReads ?? 0) + 1;
    const row = (await this.history(runtime)).find(row => row.id === id);
    const share = row?.shares.find(share => share.recipient.toLowerCase() === recipient.toLowerCase());
    return share && !share.paid && !share.claimed ? share.amount : 0n;
  },
  async history(runtime: Address): Promise<ContributionReceipt[]> {
    const s = current();
    if (new URLSearchParams(location.search).get('e2eGift') === 'history-error') throw new Error('Receipt source unavailable');
    if (s.historyError) throw new Error(s.historyError);
    if (s.receipts) return s.receipts.filter(row => row.runtime.toLowerCase() === runtime.toLowerCase());
    return s.confirmed && s.receipt?.runtime.toLowerCase() === runtime.toLowerCase() ? [s.receipt] : [];
  },
  async finalizedReceipt(runtime: Address, expectedId: Hash): Promise<ContributionReceipt | undefined> {
    const s = current();
    s.finalizedReads = (s.finalizedReads ?? 0) + 1;
    return (await contributionTestReader.history(runtime)).find(row => row.id === expectedId);
  }
};
export async function contributionTestWrite(
  runtime: Address,
  method: string,
  args: readonly unknown[],
  value?: bigint,
  _onFinalized?: (block: NativeContributionBlock) => void,
  _onStatus?: PaymentObserver,
  beforeSubmit?: () => Promise<void>
) {
  const s = current();
  const reviewed = prepared;
  if (beforeSubmit) await beforeSubmit();
  if (method === 'musicGiftSetPolicy') {
    const p = args[1] as ContributionPolicy;
    policies.set(`${runtime}:${args[0]}`, { ...p, version: p.version + 1n });
    return E2E_CLASSIC_TX_HASH;
  }
  s.sends++;
  s.submission = { runtime, method, args, value };
  if (new URLSearchParams(location.search).get('e2eGift') === 'reject')
    throw Object.assign(new Error('User rejected the signature. No contribution was sent.'), { code: 4001 });
  if (!reviewed) throw new Error('No quote');
  const { context, amount, quote } = reviewed;
  s.receipt = {
    id: contributionId(E2E_CLASSIC_LISTENER, context.intentId),
    runtime,
    contentHash: context.contentHash,
    sender: E2E_CLASSIC_LISTENER,
    amount,
    host: context.host,
    room: context.room,
    campaign: quote.campaign,
    timestamp: Date.now(),
    transactionHash: E2E_CLASSIC_TX_HASH,
    shares: quote.recipients.map((recipient, i) => ({ recipient, amount: quote.amounts[i], role: quote.roles[i], paid: true, claimed: false }))
  };
  if (new URLSearchParams(location.search).get('e2eGift') === 'native-recovery') s.confirmed = true;
  if (new URLSearchParams(location.search).get('e2eGift') === 'host-timeout')
    throw new Error('Transaction timed out after 300s. The transaction may still be processing on-chain.');
  return E2E_CLASSIC_TX_HASH;
}
