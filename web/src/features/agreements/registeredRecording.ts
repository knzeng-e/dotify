import { isAddressEqual } from 'viem';
import { artistDirectoryAbi } from '../../generated/contracts/artistDirectory';
import { musicRegistryAbi } from '../../generated/contracts/musicRegistry';
import { getPublicClient } from '../../shared/config/contracts';
import { deployments } from '../../shared/config/deployments';
import type { SupportTerms } from './supportAgreement';

export async function registeredRecording(terms: SupportTerms, rpcUrl: string) {
  const client = getPublicClient(rpcUrl);
  const [chain, block] = await Promise.all([client.getChainId(), client.getBlock({ blockTag: 'finalized' })]);
  if (chain !== terms.chainId || !deployments.directory) throw new Error('Connect to the network for this recording.');
  const runtime = await client.readContract({
    address: deployments.directory,
    abi: artistDirectoryAbi,
    functionName: 'runtimeOf',
    args: [terms.artist],
    blockNumber: block.number
  });
  if (!isAddressEqual(runtime, terms.runtime)) throw new Error('The artist registry could not confirm this recording space.');
  const record = await client.readContract({
    address: runtime,
    abi: musicRegistryAbi,
    functionName: 'musicRegGetTrack',
    args: [terms.recording],
    blockNumber: block.number
  });
  if (!record.active || !isAddressEqual(record.artist, terms.artist)) throw new Error('This recording is inactive or its artist has changed.');
  return { title: record.title, artist: record.artistName };
}
