import { createFakeHost } from '@parity/product-sdk-host/testing';
import { deriveH160 } from '@parity/product-sdk/address';
import { ResultAsync } from 'neverthrow';

// Test-only entry. Exercises the installed SDK host adapter, without a signing
// device or a production fallback signer. No source file imports this fixture.
declare global {
  interface Window {
    identityFixture: {
      requests: number;
      accountRequests: number;
      hostInfoRequests: number;
      merchantQueries: number;
      merchantPurse: number | null;
      setHostInfoDelay: (delayed: boolean) => void;
      resolveHostInfo: () => void;
      locationRequests: number;
      locationGranted: boolean;
      roomRequests: string[];
      roomPermission: 'deny' | 'deny-remote' | 'wait' | 'grant';
      allowPendingAudio: () => void;
      setProfile: (name: string, key?: number, delayed?: boolean, denied?: boolean) => void;
      resolveName: () => void;
      addressForKey: (key: number) => string;
      emitExtension: (event: string, value?: unknown) => void;
    };
  }
}
const extensionEvents = new Map<string, Set<(...args: unknown[]) => void>>();
Object.assign(window, {
  ethereum: {
    request: async ({ method }: { method: string }) => (method === 'eth_chainId' ? '0x1' : ['0x' + '11'.repeat(20)]),
    on: (event: string, callback: (...args: unknown[]) => void) => {
      if (!extensionEvents.has(event)) extensionEvents.set(event, new Set());
      extensionEvents.get(event)!.add(callback);
    },
    removeListener: (event: string, callback: (...args: unknown[]) => void) => extensionEvents.get(event)?.delete(callback)
  }
});
let finishName = () => {};
let delayHostInfo = false;
let finishHostInfo = () => {};
window.identityFixture = {
  requests: 0,
  accountRequests: 0,
  hostInfoRequests: 0,
  merchantQueries: 0,
  merchantPurse: null,
  setHostInfoDelay: delayed => {
    delayHostInfo = delayed;
  },
  resolveHostInfo: () => finishHostInfo(),
  locationRequests: 0,
  locationGranted: new URLSearchParams(location.search).get('location') !== 'denied',
  roomRequests: [],
  roomPermission: 'deny',
  allowPendingAudio: () => {
    throw new Error('No audio permission request is waiting');
  },
  setProfile(name, key = 17, delayed = false, denied = false) {
    const host = createFakeHost({ primaryUsername: name, publicKey: new Uint8Array(32).fill(key) });
    const merchantProbe = new URLSearchParams(location.search).get('merchantProbe') === 'on';
    host.client.permissions.requestRemotePermission = ({ permission }) => {
      if (permission.tag !== 'WebRtc' && permission.tag !== 'Remote') throw new Error('Unexpected remote permission in fixture');
      const fixture = window.identityFixture;
      fixture.roomRequests.push(permission.tag === 'Remote' ? permission.value.domains.join(',') : 'WebRtc');
      if (permission.tag === 'WebRtc' && fixture.roomPermission === 'wait') {
        return ResultAsync.fromSafePromise(
          new Promise<{ granted: boolean }>(resolve => {
            fixture.allowPendingAudio = () => resolve({ granted: true });
          })
        );
      }
      const granted = fixture.roomPermission === 'grant' || (fixture.roomPermission === 'deny-remote' && permission.tag === 'WebRtc');
      return ResultAsync.fromSafePromise(Promise.resolve({ granted }));
    };
    host.client.permissions.requestDevicePermission = permission => {
      if (permission !== 'Location') throw new Error('Unexpected device permission in fixture');
      window.identityFixture.locationRequests++;
      return ResultAsync.fromSafePromise(Promise.resolve({ granted: window.identityFixture.locationGranted }));
    };
    host.client.system.info = () => {
      window.identityFixture.hostInfoRequests++;
      const data = {
        platform: 'Desktop' as const,
        name: 'Polkadot Desktop Dev',
        version: '0.1.4-rc.3',
        account: 'PRIVATE-UNRELATED-FIELD',
        ...(merchantProbe && { runtimeVersion: '0.31.0' })
      };
      const wait = delayHostInfo
        ? new Promise<void>(resolve => {
            finishHostInfo = resolve;
          })
        : Promise.resolve();
      return ResultAsync.fromSafePromise(wait.then(() => data));
    };
    if (merchantProbe) {
      host.client.coinPayment.queryPurse = request => {
        window.identityFixture.merchantQueries++;
        window.identityFixture.merchantPurse = request.purse;
        return ResultAsync.fromPromise(Promise.reject(), () => ({ tag: 'Domain', value: { tag: 'V1', value: 'PurseNotFound' } }) as const);
      };
    }
    const originalAccount = host.client.account.getAccount.bind(host.client.account);
    host.client.account.getAccount = request => {
      window.identityFixture.accountRequests++;
      return originalAccount(request);
    };
    const original = host.client.account.getUserId.bind(host.client.account);
    host.client.account.getUserId = () => {
      window.identityFixture.requests++;
      if (denied) return ResultAsync.fromPromise(Promise.reject(new Error('PermissionDenied')), () => ({ tag: 'PermissionDenied' }) as never);
      if (!delayed) return original();
      return ResultAsync.fromPromise(
        new Promise<void>(resolve => {
          finishName = resolve;
        }),
        () => ({ tag: 'Unknown' }) as never
      ).andThen(() => original());
    };
  },
  resolveName: () => finishName(),
  addressForKey: key => deriveH160(new Uint8Array(32).fill(key)),
  emitExtension: (event, value) => extensionEvents.get(event)?.forEach(callback => callback(value))
};
window.identityFixture.setProfile('gaby.dot');
await import('../../src/main');
