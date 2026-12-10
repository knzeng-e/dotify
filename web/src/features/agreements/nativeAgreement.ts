import { isAddressEqual, zeroHash, type Address } from 'viem';
import { musicRoyaltiesAbi } from '../../generated/contracts/musicRoyalties';
import { getPublicClient } from '../../shared/config/contracts';
import type { ContributionPolicy, ContributionReceipt } from '../donations/contributions';
import { agreementDigest, type SupportAgreement } from './supportAgreement';

/** Bind a signed allocation using the existing work-scoped campaign reference in the verified native receipt. */
export function planNativeAllocation(agreement: SupportAgreement, current: ContributionPolicy, base: readonly (readonly [Address, number])[]) {
  const { terms } = agreement;
  if (terms.asset !== 'native' || agreement.approvals.length !== 2) throw new Error('Both parties must sign a native-token allocation first.');
  const digest = agreementDigest(terms);
  const external = base.filter(([account]) => !isAddressEqual(account, terms.artist));
  // An immutable collaborator allocation and a secondary allocation round at different stages.
  // Only install shares that match for every amount, including the smallest native unit.
  if (external.length && !(external.length === 1 && isAddressEqual(external[0][0], terms.collaborator) && external[0][1] === terms.collaboratorBps))
    throw new Error('The recording already has a different collaborator split. Those existing shares must be honored.');
  if (current.hostBps || current.startsAt || current.endsAt) throw new Error('The existing host share or payment schedule is outside this agreement.');
  const inherited = external.length === 1;
  const recipients = inherited ? [] : [terms.collaborator];
  const shares = inherited ? [] : [terms.collaboratorBps];
  const matches =
    current.recipients.length === recipients.length &&
    current.shares.length === shares.length &&
    recipients.every((address, i) => isAddressEqual(address, current.recipients[i]) && shares[i] === current.shares[i]);
  if (current.campaign === digest && matches) return { status: 'active' as const, policy: current };
  const first = terms.revision === 1 && current.campaign === zeroHash;
  if (!first && (current.campaign === zeroHash || current.campaign !== terms.previous))
    throw new Error('Another campaign or agreement is active. Check the latest signed revision.');
  if (first && current.recipients.length && !matches) throw new Error('The existing payment destinations differ. Review them before activating an agreement.');
  return { status: 'ready' as const, policy: { ...current, recipients, shares, campaign: digest } };
}

export async function inspectNativeAllocation(agreement: SupportAgreement, rpcUrl: string) {
  const { terms } = agreement;
  const client = getPublicClient(rpcUrl);
  const [chain, block] = await Promise.all([client.getChainId(), client.getBlock({ blockTag: 'finalized' })]);
  if (chain !== terms.chainId) throw new Error('The payment network has changed.');
  const contract = { address: terms.runtime, abi: musicRoyaltiesAbi, blockNumber: block.number } as const;
  const [policy, count] = await Promise.all([
    client.readContract({ ...contract, functionName: 'musicGiftPolicy', args: [terms.recording] }),
    client.readContract({ ...contract, functionName: 'musicRoySplitCount', args: [terms.recording] })
  ]);
  if (count > 16n) throw new Error('The registered split exceeds the supported number of recipients.');
  const splits = await Promise.all(
    Array.from({ length: Number(count) }, (_, i) => client.readContract({ ...contract, functionName: 'musicRoySplitAt', args: [terms.recording, BigInt(i)] }))
  );
  return planNativeAllocation(agreement, policy, splits);
}

export function matchSettlement(agreement: SupportAgreement, receipt: ContributionReceipt) {
  const { terms } = agreement;
  if (
    terms.asset !== 'native' ||
    agreement.approvals.length !== 2 ||
    receipt.runtime.toLowerCase() !== terms.runtime.toLowerCase() ||
    receipt.contentHash.toLowerCase() !== terms.recording ||
    receipt.campaign !== agreementDigest(terms)
  )
    return null;
  const collaborator = (receipt.amount * BigInt(terms.collaboratorBps)) / 10000n;
  const totals = [0n, 0n];
  const received = [0n, 0n];
  for (const share of receipt.shares) {
    const index = isAddressEqual(share.recipient, terms.artist) ? 0 : isAddressEqual(share.recipient, terms.collaborator) ? 1 : -1;
    if (index < 0 || share.amount <= 0n) return { status: 'mismatch' as const };
    totals[index] += share.amount;
    if (share.paid || share.claimed) received[index] += share.amount;
  }
  if (receipt.amount <= 0n || totals[0] !== receipt.amount - collaborator || totals[1] !== collaborator) return { status: 'mismatch' as const };
  return { status: 'matched' as const, totals, received };
}
