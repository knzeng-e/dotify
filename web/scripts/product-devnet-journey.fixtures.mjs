import { EXPECTED_PRODUCT_DEVNET } from './product-devnet-journey-harness.mjs';

// Synthetic inputs for the W11 and W13 decision tests.
export const ADDRESS = '0x1111111111111111111111111111111111111111';
export const RUNTIME = '0x2222222222222222222222222222222222222222';
export const PRODUCT_PUBLIC_KEY = `0x${'33'.repeat(32)}`;
export const CONTENT_HASH = `0x${'ab'.repeat(32)}`;
export const TX_HASH = `0x${'cd'.repeat(32)}`;
export const CANDIDATE_SHA = '1234567890abcdef1234567890abcdef12345678';
export const DEPLOYED_CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e';
export const OTHER_DEPLOYED_CID = 'QmYwAPJzv5CZsnAzt8auVZRnGi2C19Rhdm9zYgC5xA7a7H';
export const APP_VERSION = '[0, 1, 20]';

export function completeSmokeEvidence() {
  const capturedAt = '2026-09-13T09:59:55.000Z';
  const start = Date.parse(capturedAt);
  return {
    schemaVersion: 2,
    hostSurface: 'product-desktop',
    hostVersion: '1.2.3',
    capturedAt,
    candidate: { gitSha: CANDIDATE_SHA, productAppVersion: APP_VERSION, deployedCid: DEPLOYED_CID },
    summary: { tone: 'ok', label: 'Evidence complete', problemCount: 0 },
    context: {
      buildSha: CANDIDATE_SHA,
      productAppVersion: APP_VERSION,
      deployedCid: DEPLOYED_CID,
      productId: EXPECTED_PRODUCT_DEVNET.productId,
      publicAppUrl: EXPECTED_PRODUCT_DEVNET.publicAppUrl,
      cdmRegistry: EXPECTED_PRODUCT_DEVNET.cdmRegistry,
      productHostMode: 'required',
      productHostStatus: 'available',
      runtimeAdapterKind: 'product-cdm',
      walletMethod: 'product-host',
      listenerAddress: ADDRESS,
      substrateAddress: '5ProductAccount',
      productPublicKey: PRODUCT_PUBLIC_KEY,
      expectedChainId: EXPECTED_PRODUCT_DEVNET.chainId,
      apiConfigured: true
    },
    checks: [
      ['product-account', 'Product account'],
      ['product-cdm-adapter', 'Runtime adapter'],
      ['host-approval', 'Host approval'],
      ['native-value', 'Native value'],
      ['payment-readback', 'Payment read-back'],
      ['backend-key', 'Backend key release'],
      ['same-identity', 'Same identity']
    ].map(([id, label]) => ({ id, label, tone: 'ok', detail: `${label} ok.` })),
    events: [
      {
        kind: 'payment',
        txHash: TX_HASH,
        runtimeAddress: RUNTIME,
        contentHash: CONTENT_HASH,
        listenerAddress: ADDRESS,
        amountPlanck: '250000000000',
        hasPaid: true,
        canAccess: true,
        attempts: 2,
        ok: true,
        error: null,
        timestamp: start + 1_000
      },
      {
        kind: 'operator-observation',
        observation: 'host-approval-explicit',
        ok: true,
        timestamp: start + 1_500
      },
      {
        kind: 'key',
        phase: 'key-allowed',
        path: 'session',
        signatureScheme: 'product-sr25519-v1',
        address: ADDRESS,
        productPublicKey: PRODUCT_PUBLIC_KEY,
        chainId: EXPECTED_PRODUCT_DEVNET.chainId,
        purpose: 'individual',
        contentHash: CONTENT_HASH,
        access: 'allowed',
        playbackMode: 'full',
        runtime: RUNTIME,
        timestamp: start + 2_000
      }
    ],
    limitations: []
  };
}

export function completeRoomEvidence(overrides = {}) {
  return {
    schemaVersion: 2,
    capturedAt: '2026-09-13T10:00:00.000Z',
    candidate: { gitSha: CANDIDATE_SHA, productAppVersion: APP_VERSION, deployedCid: DEPLOYED_CID },
    hostSurface: 'product-desktop',
    hostOrigin: 'polkadot://dotify-test01.dot',
    hostVersion: '1.2.3',
    guestOrigin: 'https://muzinga.netlify.app',
    canonicalRoomUrl: `${EXPECTED_PRODUCT_DEVNET.publicAppUrl}/#/rooms/BAND42`,
    hostSharedCanonicalUrl: true,
    guestAccountConnected: false,
    guestJoined: true,
    guestHeardAudio: true,
    guestInSync: true,
    hostRoomCreated: true,
    hostStreamReady: true,
    hostPeerConnected: true,
    hostListenerCount: 1,
    ...overrides
  };
}
