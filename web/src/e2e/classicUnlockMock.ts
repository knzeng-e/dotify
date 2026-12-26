import { createWalletClient, http, type Address, type Hash } from 'viem';
import type { Chain } from 'viem';
import type { RuntimeReadPort, RuntimeWritePort } from '../features/runtime/runtimePorts';
import { KeyServiceError } from '../services/keyService';
import { SupportNotSubmittedError } from '../features/payments/supportPayment';
import type { ConnectedWallet } from '../hooks/useWallet';
import type { CatalogTrack } from '../shared/types';

export const isClassicUnlockE2e = import.meta.env.VITE_E2E_CLASSIC_UNLOCK === 'true';

export const E2E_CLASSIC_RUNTIME = '0x0000000000000000000000000000000000000e2e' as const;
export const E2E_CLASSIC_LISTENER = '0x0000000000000000000000000000000000001001' as const;
export const E2E_CLASSIC_HASH = '0x1111111111111111111111111111111111111111111111111111111111111111' as const;
export const E2E_CLASSIC_TX_HASH = '0x2222222222222222222222222222222222222222222222222222222222222222' as const;
export const E2E_CLASSIC_AUDIO_URL = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

// Match a catalogued Bulletin track: a streaming identity, no direct URL.
export function classicUnlockE2eScenario(): string {
  return typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('e2eClassic') ?? '');
}
const bulletinSourceScenario = isClassicUnlockE2e && classicUnlockE2eScenario().startsWith('bulletin-');
const originalArtist = isClassicUnlockE2e && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('e2eAuthor') : null;

export const E2E_CLASSIC_TRACK: CatalogTrack = {
  id: `${E2E_CLASSIC_RUNTIME}:${E2E_CLASSIC_HASH}`,
  zone: 'E2E',
  title: 'Deterministic Classic Unlock',
  artist: 'Dotify Test Artist',
  artistAddress:
    originalArtist === 'first'
      ? E2E_CLASSIC_LISTENER
      : originalArtist === 'second'
        ? '0x0000000000000000000000000000000000001002'
        : '0x0000000000000000000000000000000000000a71',
  audioRef: bulletinSourceScenario
    ? 'dotify:enc:v3:key-v2:ipfs://bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw'
    : 'dotify:enc:v3:key-v2:ipfs://Qm5xzsjUGVDnGMtfq5NAwBBGxVEJnkiYjMtHPTtv9qz855',
  imageRef:
    classicUnlockE2eScenario() === 'bulletin-generated-cover'
      ? `dotify:cover:${E2E_CLASSIC_HASH}`
      : classicUnlockE2eScenario() === 'bulletin-delayed-cover'
        ? 'ipfs://QmQEkYGFqbS7AV58HrTgqfwPpSeQJMh4MeeSY1RwWRtVhu/cover/640.webp'
        : 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%20640%20640%22%3E%3Crect%20width%3D%22640%22%20height%3D%22640%22%20fill%3D%22%23071326%22/%3E%3Ccircle%20cx%3D%22480%22%20cy%3D%22140%22%20r%3D%22220%22%20fill%3D%22%2300E5A0%22%20opacity%3D%22.58%22/%3E%3Ccircle%20cx%3D%22160%22%20cy%3D%22510%22%20r%3D%22200%22%20fill%3D%22%23B8F012%22%20opacity%3D%22.54%22/%3E%3C/svg%3E',
  priceDot: '0.5',
  pricePlanck: 500_000_000_000_000_000n,
  active: true,
  localUrl: bulletinSourceScenario ? undefined : E2E_CLASSIC_AUDIO_URL,
  duration: 42,
  hash: E2E_CLASSIC_HASH,
  description: 'A deterministic Classic track used only by the e2e unlock flow.',
  bulletinRef: '',
  metadataRef: 'e2e:classic-unlock',
  royaltyBps: 7000,
  durationLabel: '0:42',
  accessMode: classicUnlockE2eScenario() === 'bulletin-free' ? 'free' : 'classic',
  source: 'artist',
  royaltySplits: [
    {
      label: 'Primary recipient',
      recipient: '0x0000000000000000000000000000000000000a71',
      bps: 7000
    }
  ],
  personhoodLevel: 'DIM1',
  encrypted: true,
  registeredAtBlock: 1
};

export type ClassicUnlockE2eState = {
  fullKeyRequests: number;
  deniedFullKeyRequests: number;
  paid: boolean;
  accessGranted: boolean;
  paymentAttempts?: number;
  completedKeyRequests?: number;
};

declare global {
  interface Window {
    __DOTIFY_E2E_CLASSIC_UNLOCK__?: ClassicUnlockE2eState;
  }
}

export function getClassicUnlockE2eState(): ClassicUnlockE2eState {
  if (typeof window === 'undefined') {
    return { fullKeyRequests: 0, deniedFullKeyRequests: 0, paid: false, accessGranted: false };
  }
  window.__DOTIFY_E2E_CLASSIC_UNLOCK__ ??= { fullKeyRequests: 0, deniedFullKeyRequests: 0, paid: false, accessGranted: false };
  return window.__DOTIFY_E2E_CLASSIC_UNLOCK__;
}

export function classicUnlockE2eHasAccess(listener: string | null): boolean {
  if (originalArtist && listener?.toLowerCase() === E2E_CLASSIC_TRACK.artistAddress) return classicUnlockE2eScenario() !== 'bulletin-artist-denied';
  return listener?.toLowerCase() === E2E_CLASSIC_LISTENER.toLowerCase() && getClassicUnlockE2eState().accessGranted;
}

export function classicUnlockE2eHasPaid(listener: string | null): boolean {
  return listener?.toLowerCase() === E2E_CLASSIC_LISTENER.toLowerCase() && getClassicUnlockE2eState().paid;
}

export function shouldDenyClassicUnlockAfterPaymentReadback(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('e2eClassic') === 'paid-without-access';
}

export function shouldAllowClassicUnlockAccountLoss(): boolean {
  if (typeof window === 'undefined') return false;
  const scenario = new URLSearchParams(window.location.search).get('e2eClassic');
  return scenario === 'account-loss' || scenario === 'intent-account-loss' || Boolean(scenario?.startsWith('bulletin-'));
}

export function recordClassicUnlockFullKeyRequest(authorized: boolean) {
  const state = getClassicUnlockE2eState();
  state.fullKeyRequests += 1;
  if (!authorized) state.deniedFullKeyRequests += 1;
}

// Controlled key-service faults; never selected without the build-time E2E flag.
export async function requestClassicUnlockE2eKey(authorized: boolean): Promise<Uint8Array | null> {
  recordClassicUnlockFullKeyRequest(authorized);
  if (classicUnlockE2eScenario() === 'bulletin-key-denied') throw new KeyServiceError('Access denied', 'LISTENER_ACCESS_REQUIRED');
  if (classicUnlockE2eScenario() === 'bulletin-key-pending') {
    await new Promise<void>(resolve => window.addEventListener('dotify:e2e:release-key', () => resolve(), { once: true }));
  }
  const state = getClassicUnlockE2eState();
  state.completedKeyRequests = (state.completedKeyRequests ?? 0) + 1;
  return authorized ? new Uint8Array(32).fill(7) : null;
}

export function createClassicUnlockE2eWallet(address: `0x${string}` = E2E_CLASSIC_LISTENER): ConnectedWallet {
  return {
    method: 'extension',
    label: address === E2E_CLASSIC_LISTENER ? 'E2E wallet' : 'E2E other account',
    evmAddress: address,
    chainId: 420420417,
    createEvmClient: (chain: Chain, rpcUrl: string) =>
      createWalletClient({
        account: address,
        chain,
        transport: http(rpcUrl)
      })
  };
}

// Only selected by the build-time E2E flag and the exact fixture track. These
// ports exercise the production support coordinator, rather than faking its UI.
export const classicPolicyFixture = {
  async readTrack(runtime: Address, hash: Hash) {
    if (!isClassicUnlockE2e || runtime !== E2E_CLASSIC_RUNTIME || hash !== E2E_CLASSIC_HASH) throw new Error('Missing Classic fixture.');
    return {
      artist: E2E_CLASSIC_TRACK.artistAddress!,
      active: true,
      requiredPersonhood: 0,
      accessMode: 1,
      pricePlanck: classicUnlockE2eScenario() === 'changed-price' ? 4_210_000_000_000_000_000n : E2E_CLASSIC_TRACK.pricePlanck!
    };
  }
};

export function classicSupportE2ePorts(reader: RuntimeReadPort, writer: RuntimeWritePort) {
  return {
    reader: {
      ...reader,
      hasPaid: async (_runtime: Address, _hash: Hash, listener: Address) => classicUnlockE2eHasPaid(listener),
      canAccess: async (_runtime: Address, _hash: Hash, listener: Address) => classicUnlockE2eHasAccess(listener)
    },
    writer: {
      ...writer,
      inspectPayment: async () => ({ availableBalance: 2_000_000_000_000_000_000n, estimatedFee: 10_000_000_000_000_000n }),
      payForAccess: async () => {
        const state = getClassicUnlockE2eState();
        state.paymentAttempts = (state.paymentAttempts ?? 0) + 1;
        if (new URLSearchParams(location.search).get('e2eClassic') === 'reject-payment' && state.paymentAttempts === 1) {
          throw Object.assign(new Error('User rejected the request'), { code: 4001 });
        }
        if (new URLSearchParams(location.search).get('e2eClassic') === 'funding-required') {
          throw new SupportNotSubmittedError(
            Object.assign(new Error('Dry-run failed: Revive.TransferFailed'), {
              name: 'ContractDryRunFailedError'
            })
          );
        }
        if (new URLSearchParams(location.search).get('e2eClassic') === 'approval-expired' && state.paymentAttempts === 1) {
          throw new SupportNotSubmittedError(new Error('Unsigned Product approval expired'), 'approval-expired');
        }
        state.paid = true;
        return E2E_CLASSIC_TX_HASH;
      },
      waitForTransaction: async () => {
        if (new URLSearchParams(location.search).get('e2eClassic') === 'pending-dismiss') {
          await new Promise<void>(resolve => window.addEventListener('dotify:e2e:confirm-payment', () => resolve(), { once: true }));
        }
        if (new URLSearchParams(location.search).get('e2eClassic') === 'confirmation-delayed') throw new Error('Confirmation timed out');
        getClassicUnlockE2eState().accessGranted = !shouldDenyClassicUnlockAfterPaymentReadback();
      }
    }
  };
}
