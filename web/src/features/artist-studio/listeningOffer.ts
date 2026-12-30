import { isLoopbackRpcUrl } from '../../shared/config/deploymentSafety';
import type { AccessMode } from '../../shared/types';

// Only the development chain can rehearse the policy. A connected Host,
// a responding precompile or an injected wallet cannot establish Full.
export function canRehearsePersonhood(chainId: number | null, rpcUrl: string) {
  return import.meta.env.DEV && chainId === 31337 && isLoopbackRpcUrl(rpcUrl);
}

// This restricts new Studio offers, never the reader or an existing buyer's rights.
export function listeningOfferIssue(mode: AccessMode | null, rehearsal: boolean) {
  if (mode === 'free' || mode === 'classic' || (mode === 'human-free' && rehearsal)) return null;
  if (mode === 'subscription') {
    return {
      title: 'Subscription rehearsal only',
      message: 'Subscription tracks need verified payments and access. No change was submitted.'
    } as const;
  }
  if (mode === 'human-free') {
    return {
      title: 'Polkadot verification',
      message: 'Verification is on hold for new offers. Existing access stays in place.'
    } as const;
  }
  return {
    title: 'Listening access',
    message: 'Choose who can listen before publishing.'
  } as const;
}
