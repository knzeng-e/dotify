import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  EXPECTED_PRODUCT_DEVNET,
  buildProductDevnetJourneyReport,
  renderProductDevnetJourneyMarkdown,
  evaluateProductCdmSmokeEvidence,
  extractProductAppVersion,
  gitCommit,
  parseArgs,
  parseEnvFile,
  readProductDevnetSnapshot
} from './product-devnet-journey-harness.mjs';

import {
  ADDRESS,
  RUNTIME,
  PRODUCT_PUBLIC_KEY,
  CONTENT_HASH,
  TX_HASH,
  CANDIDATE_SHA,
  DEPLOYED_CID,
  OTHER_DEPLOYED_CID,
  APP_VERSION,
  completeSmokeEvidence,
  completeRoomEvidence
} from './product-devnet-journey.fixtures.mjs';

function lockfile() {
  return {
    packages: {
      'node_modules/@parity/product-sdk': { version: EXPECTED_PRODUCT_DEVNET.productSdk },
      'node_modules/@parity/product-sdk-host': { version: EXPECTED_PRODUCT_DEVNET.productSdkHost },
      'node_modules/@parity/product-sdk-descriptors': { version: EXPECTED_PRODUCT_DEVNET.productSdkDescriptors },
      'node_modules/@parity/product-sdk-statement-store': { version: EXPECTED_PRODUCT_DEVNET.productSdkStatementStore },
      'node_modules/@parity/product-sdk-tx': { version: EXPECTED_PRODUCT_DEVNET.productSdkTx },
      'node_modules/@parity/truapi': {
        version: EXPECTED_PRODUCT_DEVNET.truapi
      }
    }
  };
}

function staticSnapshot(patch = {}) {
  return {
    env: {
      VITE_DOTIFY_DEPLOYMENT: 'production',
      VITE_DOTIFY_HOST_MODE: 'required',
      VITE_DOTIFY_PRODUCT_ID: EXPECTED_PRODUCT_DEVNET.productId,
      VITE_DOTIFY_RUNTIME_ADAPTER: 'product-cdm',
      VITE_DOTIFY_PRODUCT_CHAIN: 'devnet',
      VITE_PUBLIC_APP_URL: EXPECTED_PRODUCT_DEVNET.publicAppUrl,
      VITE_SIGNAL_URL: 'https://dotify-signal.fly.dev',
      VITE_DOTIFY_API_URL: 'https://dotify-api.fly.dev',
      VITE_ETH_RPC_URL: 'https://eth-rpc-testnet.polkadot.io/',
      VITE_PINATA_GATEWAY: 'https://gateway.pinata.cloud',
      VITE_IPFS_READ_GATEWAYS: 'https://ipfs.io,https://devnet-ipfs.api.polkadotcommunity.foundation',
      VITE_PINATA_JWT: '',
      VITE_CONTENT_SECRET: ''
    },
    webPackageJson: {
      overrides: {
        '@parity/truapi': EXPECTED_PRODUCT_DEVNET.truapi
      },
      scripts: {
        'build:product-devnet': 'npm run generate:product-catalog-bootstrap && tsc -b && vite build',
        'build:product-devnet:frozen': 'tsc -b && vite build',
        'verify:product-deploy-environment': `npm exec --yes --package @parity/polkadot-app-deploy@${EXPECTED_PRODUCT_DEVNET.productDeployCli} -- node scripts/product-deploy-environment-check.mjs`,
        'deploy:product-devnet': `npm run verify:product-deploy-environment && npm run build:product-devnet:frozen && npx --yes --package @parity/polkadot-app-deploy@${EXPECTED_PRODUCT_DEVNET.productDeployCli} pad`
      }
    },
    webPackageLock: lockfile(),
    deployments: {
      directory: '0x4e883827d61e573094c7b777bae323070ea9f954',
      factory: '0x835a626a9a6965b197d079ae56b1ec94033c2699'
    },
    contractsCdm: { registry: EXPECTED_PRODUCT_DEVNET.cdmRegistry },
    generatedCdm: {
      contracts: {
        '@dotify/artist-directory': { address: '0x4e883827D61e573094C7b777bAe323070Ea9f954' },
        '@dotify/artist-runtime-factory': { address: '0x835A626A9a6965b197D079aE56b1eC94033C2699' }
      }
    },
    productDeployConfigText: "export default { domain: 'dotify-test01.dot', executables: [{ appVersion: [0, 1, 20] }] };",
    runtimeAdapterConfigText: "const PRODUCT_ENVIRONMENTS = ['devnet'] as const;",
    apiFlyTomlText:
      'API_ORIGINS = "https://muzinga.netlify.app,https://dotify-test01.dev-dot.li,https://dotify-test01.app.dev-dot.li,https://dotify-test01.app.dot.li,https://dotify-test01.dot,polkadot://dotify-test01.dot,polkadot://app.dotify-test01.dot"',
    signalFlyTomlText:
      'SIGNAL_ORIGINS = "https://muzinga.netlify.app,https://dotify-test01.dev-dot.li,https://dotify-test01.app.dev-dot.li,https://dotify-test01.app.dot.li,https://dotify-test01.dot,polkadot://dotify-test01.dot,polkadot://app.dotify-test01.dot"',
    ...patch
  };
}

test('existing entitlement and matching key are useful evidence but cannot certify a new Product write', () => {
  const evidence = completeSmokeEvidence();
  evidence.events = [
    {
      kind: 'access-readback',
      runtimeAddress: RUNTIME,
      contentHash: CONTENT_HASH,
      listenerAddress: ADDRESS,
      chainId: EXPECTED_PRODUCT_DEVNET.chainId,
      hasPaid: true,
      canAccess: true,
      timestamp: Date.parse(evidence.capturedAt) + 1_000
    },
    evidence.events[2]
  ];
  const gates = evaluateProductCdmSmokeEvidence(evidence);
  for (const id of ['smoke:access-readback', 'smoke:backend-key', 'smoke:same-identity']) {
    assert.equal(gates.find(gate => gate.id === id)?.status, 'pass', id);
  }
  for (const id of ['smoke:host-approval', 'smoke:native-value', 'smoke:payment-readback']) {
    assert.equal(gates.find(gate => gate.id === id)?.status, 'blocked', id);
  }
});

test('a different network or unpaid access does not satisfy the entitlement gate', () => {
  for (const patch of [{ chainId: 1 }, { hasPaid: false }, { canAccess: false }, { hasPaid: null }, { listenerAddress: RUNTIME }]) {
    const evidence = completeSmokeEvidence();
    evidence.events.unshift({
      kind: 'access-readback',
      runtimeAddress: RUNTIME,
      contentHash: CONTENT_HASH,
      listenerAddress: ADDRESS,
      chainId: EXPECTED_PRODUCT_DEVNET.chainId,
      hasPaid: true,
      canAccess: true,
      timestamp: Date.parse(evidence.capturedAt) + 1_000,
      ...patch
    });
    evidence.events = evidence.events.filter(event => event.kind !== 'payment');
    assert.equal(evaluateProductCdmSmokeEvidence(evidence).find(gate => gate.id === 'smoke:access-readback')?.status, 'fail');
  }
});

test('an old key or later denial cannot certify the selected entitlement', () => {
  for (const patch of [{ timestamp: completeSmokeEvidence().events[0].timestamp - 500 }, { runtime: ADDRESS }, { contentHash: TX_HASH }, { chainId: 1 }]) {
    const evidence = completeSmokeEvidence();
    Object.assign(evidence.events[2], patch);
    assert.equal(evaluateProductCdmSmokeEvidence(evidence).find(gate => gate.id === 'smoke:backend-key')?.status, 'fail');
  }
  const evidence = completeSmokeEvidence();
  evidence.events.push({ ...evidence.events[2], phase: 'key-denied', timestamp: Date.parse(evidence.capturedAt) + 3_000 });
  assert.equal(evaluateProductCdmSmokeEvidence(evidence).find(gate => gate.id === 'smoke:backend-key')?.status, 'fail');
});

test('payment verification may recover on an explicit same-receipt read without replacing the original observation', () => {
  const recover = patch => {
    const evidence = completeSmokeEvidence();
    const [payment, , key] = evidence.events;
    Object.assign(payment, { ok: false, canAccess: false, error: 'Timed out.' });
    const read = {
      kind: 'access-readback',
      runtimeAddress: RUNTIME,
      contentHash: CONTENT_HASH,
      listenerAddress: ADDRESS,
      chainId: key.chainId,
      hasPaid: true,
      canAccess: true,
      timestamp: key.timestamp - 1
    };
    evidence.events.splice(2, 0, { ...read, recoveredTxHash: payment.txHash, ...patch }, read);
    return evidence;
  };
  const ok = recover({});
  const status = (evidence, id = 'smoke:payment-readback') => evaluateProductCdmSmokeEvidence(evidence).find(item => item.id === id)?.status;
  assert.equal(status(ok), 'pass');
  assert.equal(ok.events[0].ok, false);
  for (const patch of [
    { listenerAddress: RUNTIME },
    { chainId: 1 },
    { contentHash: TX_HASH },
    { runtimeAddress: ADDRESS },
    { recoveredTxHash: undefined },
    { recoveredTxHash: CONTENT_HASH },
    { timestamp: ok.events[0].timestamp - 1 },
    { hasPaid: false },
    { canAccess: null }
  ]) {
    assert.equal(status(recover(patch)), 'fail', JSON.stringify(Object.keys(patch)));
  }
  const denied = recover({});
  denied.events.push({ ...denied.events.at(-1), phase: 'key-denied' });
  assert.equal(status(denied, 'smoke:backend-key'), 'fail');
  const next = recover({});
  next.events.splice(3, 0, { ...next.events[0], txHash: CONTENT_HASH });
  assert.equal(status(next), 'fail');
});

test('a later read and key for a different track cannot certify the payment', () => {
  const evidence = completeSmokeEvidence();
  const key = evidence.events[2];
  key.contentHash = TX_HASH;
  evidence.events.splice(2, 0, {
    ...evidence.events[0],
    kind: 'access-readback',
    contentHash: TX_HASH,
    chainId: EXPECTED_PRODUCT_DEVNET.chainId,
    timestamp: Date.parse(evidence.capturedAt) + 1_500
  });
  const gates = evaluateProductCdmSmokeEvidence(evidence);
  assert.equal(gates.find(gate => gate.id === 'smoke:access-readback')?.status, 'pass');
  assert.equal(gates.find(gate => gate.id === 'smoke:backend-key')?.status, 'fail');
});

test('parseEnvFile ignores comments and preserves empty values', () => {
  assert.deepEqual(
    parseEnvFile(`
# comment
VITE_DOTIFY_PRODUCT_ID=dotify-test01.dot
VITE_CONTENT_SECRET=
`),
    {
      VITE_DOTIFY_PRODUCT_ID: 'dotify-test01.dot',
      VITE_CONTENT_SECRET: ''
    }
  );
});

test('extractProductAppVersion reads the Product executable tuple', () => {
  assert.deepEqual(extractProductAppVersion('export default { executables: [{ appVersion: [0, 1, 20] }] };'), [0, 1, 20]);
  assert.equal(extractProductAppVersion('export default {}'), null);
});

test('local static gates can pass while missing live host evidence remains blocked', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.failCount, 0);
  assert.equal(report.summary.blockedCount, 1);
  assert.equal(report.summary.notRunCount, 1);
  assert.equal(report.summary.status, 'blocked');
  assert.equal(
    report.staticGates.every(gate => gate.status === 'pass'),
    true
  );
  assert.equal(report.productSmokeGates[0].id, 'product-cdm-live-unlock');
  assert.equal(report.productSmokeGates[0].status, 'blocked');
});

test('the committed SDK candidate passes static qualification without inventing live Host evidence', () => {
  const snapshot = readProductDevnetSnapshot(fileURLToPath(new URL('../../', import.meta.url)));
  const report = buildProductDevnetJourneyReport({ snapshot, productSmokeEvidence: null, roomEvidence: null, commit: CANDIDATE_SHA });
  assert.deepEqual(
    report.staticGates.filter(gate => gate.status !== 'pass'),
    []
  );
  assert.equal(report.summary.status, 'blocked');
  assert.equal(report.productSmokeGates[0].status, 'blocked');
  assert.equal(report.roomGates[0].status, 'not-run');
  assert.match(report.staticGates.find(gate => gate.id === 'host-wire-compatibility').detail, /acceptance remains separate/);
});

test('the abandoned SDK dependency family cannot qualify as the 0.45 candidate', () => {
  const snapshot = staticSnapshot();
  const oldVersions = {
    '@parity/product-sdk': '0.39.0',
    '@parity/product-sdk-host': '0.28.0',
    '@parity/product-sdk-statement-store': '0.7.3',
    '@parity/product-sdk-tx': '0.5.3',
    '@parity/truapi': '0.25.0'
  };
  for (const [name, version] of Object.entries(oldVersions)) snapshot.webPackageLock.packages[`node_modules/${name}`].version = version;
  snapshot.webPackageJson.overrides['@parity/truapi'] = '0.25.0';
  const report = buildProductDevnetJourneyReport({ snapshot, productSmokeEvidence: null, roomEvidence: null, commit: CANDIDATE_SHA });
  assert.equal(report.summary.status, 'fail');
  assert.deepEqual(
    report.staticGates
      .filter(gate => gate.status === 'fail')
      .map(gate => gate.id)
      .sort(),
    [
      'host-wire-compatibility',
      ...Object.keys(oldVersions)
        .filter(name => name !== '@parity/truapi')
        .map(name => `package:${name}`)
    ].sort()
  );
});

test('static gates reject a mnemonic expanded into Product deploy arguments', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot({
      webPackageJson: {
        scripts: {
          'build:product-devnet': 'npm run generate:product-catalog-bootstrap && tsc -b && vite build',
          'build:product-devnet:frozen': 'tsc -b && vite build',
          'deploy:product-devnet': `npm run build:product-devnet:frozen && npx --yes --package @parity/polkadot-app-deploy@${EXPECTED_PRODUCT_DEVNET.productDeployCli} pad --mnemonic "$MNEMONIC"`
        }
      }
    }),
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  const boundary = report.staticGates.find(gate => gate.id === 'deploy-secret-boundary');
  assert.equal(boundary?.status, 'fail');
  assert.match(boundary?.detail ?? '', /must not be expanded/);
});

test('static gates reject Product deploys that skip DotNS environment alignment', () => {
  const snapshot = staticSnapshot();
  snapshot.webPackageJson.scripts['deploy:product-devnet'] =
    `npm run build:product-devnet:frozen && npx --yes --package ` + `@parity/polkadot-app-deploy@${EXPECTED_PRODUCT_DEVNET.productDeployCli} pad`;

  const report = buildProductDevnetJourneyReport({
    snapshot,
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  const preflight = report.staticGates.find(gate => gate.id === 'deploy-environment-preflight');
  assert.equal(preflight?.status, 'fail');
  assert.match(preflight?.detail ?? '', /preflight/);
});

test('static gates reject Product deploys that run DotNS environment alignment after publication', () => {
  const snapshot = staticSnapshot();
  snapshot.webPackageJson.scripts['deploy:product-devnet'] =
    `npm run build:product-devnet:frozen && npx --yes --package ` +
    `@parity/polkadot-app-deploy@${EXPECTED_PRODUCT_DEVNET.productDeployCli} pad && ` +
    'npm run verify:product-deploy-environment';

  const report = buildProductDevnetJourneyReport({
    snapshot,
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  const preflight = report.staticGates.find(gate => gate.id === 'deploy-environment-preflight');
  assert.equal(preflight?.status, 'fail');
  assert.match(preflight?.detail ?? '', /preflight before building or publishing/);
});

test('static gates reject Product deploys that refresh the live catalog', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot({
      webPackageJson: {
        scripts: {
          'build:product-devnet': 'npm run generate:product-catalog-bootstrap && tsc -b && vite build',
          'build:product-devnet:frozen': 'tsc -b && vite build',
          'deploy:product-devnet': `npm run build:product-devnet && npx --yes --package @parity/polkadot-app-deploy@${EXPECTED_PRODUCT_DEVNET.productDeployCli} pad`
        }
      }
    }),
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  const snapshotGate = report.staticGates.find(gate => gate.id === 'deploy-catalog-snapshot');
  assert.equal(snapshotGate?.status, 'fail');
  assert.match(snapshotGate?.detail ?? '', /frozen build/);
});

test('complete Product smoke and room evidence satisfy the live journey gates', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: completeSmokeEvidence(),
    roomEvidence: completeRoomEvidence(),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'pass');
  assert.equal(report.summary.failCount, 0);
  assert.equal(report.summary.blockedCount, 0);
  assert.equal(
    report.productSmokeGates.every(gate => gate.status === 'pass'),
    true
  );
  assert.equal(
    report.roomGates.every(gate => gate.status === 'pass'),
    true
  );
});

test('ok-toned Product smoke checks fail when underlying facts do not match Product DevNet', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: {
      schemaVersion: 2,
      capturedAt: '2026-09-01T10:00:00.000Z',
      candidate: { gitSha: 'old-build', productAppVersion: APP_VERSION, deployedCid: DEPLOYED_CID },
      summary: { tone: 'ok', label: 'Evidence complete', problemCount: 0 },
      context: {
        buildSha: 'old-build',
        productAppVersion: APP_VERSION,
        deployedCid: DEPLOYED_CID,
        productId: 'other-product.dot',
        publicAppUrl: 'https://other-product.dev-dot.li',
        cdmRegistry: EXPECTED_PRODUCT_DEVNET.retiredCdmRegistry,
        productHostMode: 'required',
        productHostStatus: 'unavailable',
        runtimeAdapterKind: 'product-cdm',
        walletMethod: 'product-host',
        listenerAddress: ADDRESS,
        substrateAddress: '5ProductAccount',
        productPublicKey: PRODUCT_PUBLIC_KEY,
        expectedChainId: 1,
        apiConfigured: true
      },
      checks: ['product-account', 'product-cdm-adapter', 'host-approval', 'native-value', 'payment-readback', 'backend-key', 'same-identity'].map(id => ({
        id,
        label: id,
        tone: 'ok',
        detail: 'ok'
      })),
      events: [],
      limitations: []
    },
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.productSmokeGates.find(gate => gate.id === 'smoke-captured-at')?.status, 'fail');
  assert.equal(report.productSmokeGates.find(gate => gate.id === 'smoke-build')?.status, 'fail');
  assert.equal(report.productSmokeGates.find(gate => gate.id === 'smoke:product-account')?.status, 'fail');
  assert.equal(report.productSmokeGates.find(gate => gate.id === 'smoke:payment-readback')?.status, 'fail');
});

test('unsafe Product smoke evidence fails instead of persisting secrets', () => {
  const gates = evaluateProductCdmSmokeEvidence({
    ...completeSmokeEvidence(),
    events: [{ ...completeSmokeEvidence().events[0], signature: `0x${'44'.repeat(64)}` }]
  });

  assert.equal(gates.find(gate => gate.id === 'smoke-secrets')?.status, 'fail');
});

test('static gates fail when the tracked Product profile points at the retired CDM registry', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot({ contractsCdm: { registry: EXPECTED_PRODUCT_DEVNET.retiredCdmRegistry } }),
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.staticGates.find(gate => gate.id === 'cdm-registry')?.status, 'fail');
});

test('static gates fail when the Product transport can resolve an unvalidated wire codec', () => {
  const snapshot = staticSnapshot();
  delete snapshot.webPackageJson.overrides['@parity/truapi'];
  snapshot.webPackageLock.packages['node_modules/@parity/truapi'].version = '0.24.0';

  const report = buildProductDevnetJourneyReport({
    snapshot,
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-10-09T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.staticGates.find(gate => gate.id === 'host-wire-compatibility')?.status, 'fail');
});

test('static gates fail when the configured HTTPS RPC is not the Product DevNet Asset Hub endpoint', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot({
      env: {
        ...staticSnapshot().env,
        VITE_ETH_RPC_URL: 'https://ethereum-rpc.publicnode.com'
      }
    }),
    productSmokeEvidence: null,
    roomEvidence: null,
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.staticGates.find(gate => gate.id === 'asset-hub-rpc')?.status, 'fail');
});

test('Product evidence rejects a CID-shaped string that is not a valid CID', () => {
  const evidence = completeSmokeEvidence();
  evidence.candidate.deployedCid = 'bafy0000000000000000';
  evidence.context.deployedCid = 'bafy0000000000000000';
  const gates = evaluateProductCdmSmokeEvidence(evidence, {
    commit: CANDIDATE_SHA,
    appVersion: [0, 1, 20],
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(gates.find(gate => gate.id === 'smoke-candidate')?.status, 'fail');
});

test('room evidence fails when its deployed CID differs from the Product payment evidence', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: completeSmokeEvidence(),
    roomEvidence: completeRoomEvidence({
      candidate: { gitSha: CANDIDATE_SHA, productAppVersion: APP_VERSION, deployedCid: OTHER_DEPLOYED_CID }
    }),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.roomGates.find(gate => gate.id === 'room-candidate')?.status, 'fail');
});

test('Product Desktop room evidence does not satisfy the separate Product Web gateway surface', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: completeSmokeEvidence(),
    roomEvidence: completeRoomEvidence(),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Desktop')?.status, 'pass');
  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Web gateway')?.status, 'not-run');
});

test('Product Web payment and Product Desktop room cannot jointly certify either surface', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: { ...completeSmokeEvidence(), hostSurface: 'product-web-gateway' },
    roomEvidence: completeRoomEvidence(),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'blocked');
  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Desktop')?.status, 'blocked');
  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Web gateway')?.status, 'blocked');
});

test('one reviewed Host version and a real Product origin are required for surface attribution', () => {
  for (const [payment, room] of [
    [{ hostVersion: null }, {}],
    [{ hostVersion: '1.2.4' }, {}],
    [{ hostSurface: 'product-ios' }, {}],
    [{ hostVersion: 'synthetic' }, { hostVersion: 'synthetic' }],
    [{}, { hostOrigin: 'https://muzinga.netlify.app' }],
    [{}, { hostOrigin: 'https://example.test' }],
    [{ hostSurface: 'product-web-gateway' }, { hostSurface: 'product-web-gateway' }]
  ]) {
    const report = buildProductDevnetJourneyReport({
      snapshot: staticSnapshot(),
      productSmokeEvidence: { ...completeSmokeEvidence(), ...payment },
      roomEvidence: completeRoomEvidence(room),
      commit: CANDIDATE_SHA
    });
    assert.notEqual(report.summary.status, 'pass');
    assert.ok(report.surfaceMatrix.every(row => row.status !== 'pass'));
  }
});

test('the most recent Host approval must be recorded after this payment, even at the same clock tick', () => {
  const payment = completeSmokeEvidence();
  const [send, approval, key] = payment.events;
  const status = events => evaluateProductCdmSmokeEvidence({ ...payment, events }).find(g => g.id === 'smoke:host-approval')?.status;
  assert.equal(status([approval, send, key]), 'fail');
  assert.equal(status([send, { ...approval, timestamp: send.timestamp - 1 }, key]), 'fail');
  assert.equal(status([send, { ...approval, timestamp: send.timestamp }, key]), 'pass');
  assert.equal(status([...payment.events, { ...send, timestamp: key.timestamp }]), 'fail');
});

test('older, future and malformed event clocks do not belong to this capture', () => {
  const generatedAt = '2026-09-13T10:00:00.000Z';
  for (const stamp of [Date.parse(completeSmokeEvidence().capturedAt) - 1, Date.parse(generatedAt) + 300001, Date.parse(generatedAt) + 0.01, null, undefined]) {
    const payment = completeSmokeEvidence();
    payment.events[1].timestamp = stamp;
    assert.equal(evaluateProductCdmSmokeEvidence(payment, { generatedAt }).find(g => g.id === 'smoke-captured-at')?.status, 'fail');
  }
  for (const stamp of ['2026-09-13', '2026-09-31T09:59:55.000Z']) {
    const report = buildProductDevnetJourneyReport({
      snapshot: staticSnapshot(),
      productSmokeEvidence: { ...completeSmokeEvidence(), capturedAt: stamp },
      roomEvidence: completeRoomEvidence({ capturedAt: stamp }),
      commit: CANDIDATE_SHA
    });
    assert.equal(report.productSmokeGates.find(g => g.id === 'smoke-captured-at')?.status, 'fail');
    assert.equal(report.roomGates.find(g => g.id === 'room-captured-at')?.status, 'fail');
  }
});

test('the key must follow the last entitlement in the captured sequence', () => {
  const payment = completeSmokeEvidence();
  const [send, approval, key] = payment.events;
  const evidence = { ...payment, events: [key, send, approval] };
  assert.equal(evaluateProductCdmSmokeEvidence(evidence).find(g => g.id === 'smoke:backend-key')?.status, 'fail');
});

test('only an exact canonical room link and a credential-free HTTPS guest origin can qualify', () => {
  const good = completeRoomEvidence();
  const prefixes = ['', '123456', 'BAND42/', 'BAND42?join=true', 'BAND42\n', 'BAND42#x', 'BANd42', 'BA0D42', 'BAND4O', 'BAND4I'];
  const rooms = [
    ...prefixes.map(code => ({ ...good, canonicalRoomUrl: good.canonicalRoomUrl.slice(0, -6) + code })),
    ...['https://user@example.com', 'https://example.com/join', 'https://example.com?q=1', 'https://example.com#room', 'http://example.com'].map(
      guestOrigin => ({ ...good, guestOrigin })
    )
  ];
  for (const roomEvidence of rooms) {
    const report = buildProductDevnetJourneyReport({
      snapshot: staticSnapshot(),
      productSmokeEvidence: completeSmokeEvidence(),
      roomEvidence,
      commit: CANDIDATE_SHA
    });
    assert.equal(report.summary.status, 'fail');
    assert.ok(report.surfaceMatrix.every(row => row.status !== 'pass'));
  }
});

test('an operator clearing approval invalidates an earlier positive answer', () => {
  const payment = completeSmokeEvidence();
  payment.events.push({ ...payment.events[1], timestamp: Date.parse(payment.capturedAt) + 3_000, ok: false });
  assert.equal(evaluateProductCdmSmokeEvidence(payment).find(g => g.id === 'smoke:host-approval')?.status, 'fail');
});

test('the journey CLI cannot silently replace a smoke or room file', () => {
  for (const flag of ['--smoke-json', '--room-json']) {
    assert.throws(() => parseArgs([flag, 'first.json', flag, 'replacement.json']), /only one/);
    assert.throws(() => parseArgs([flag, '--room-json']));
  }
});

test('missing payment surface attribution cannot certify a Product surface', () => {
  const evidence = completeSmokeEvidence();
  delete evidence.hostSurface;
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: evidence,
    roomEvidence: completeRoomEvidence(),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Desktop')?.status, 'blocked');
  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Web gateway')?.status, 'not-run');
});

test('matching Product Web payment and room evidence certifies only Product Web', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: { ...completeSmokeEvidence(), hostSurface: 'product-web-gateway' },
    roomEvidence: completeRoomEvidence({ hostSurface: 'product-web-gateway', hostOrigin: EXPECTED_PRODUCT_DEVNET.publicAppUrl }),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Desktop')?.status, 'blocked');
  assert.equal(report.surfaceMatrix.find(row => row.surface === 'Product Web gateway')?.status, 'pass');
});

test('room evidence must name the Product host surface before it can pass', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: completeSmokeEvidence(),
    roomEvidence: completeRoomEvidence({ hostSurface: undefined, hostOrigin: undefined, hostVersion: undefined, guestOrigin: undefined }),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.roomGates.find(gate => gate.id === 'room-surface')?.status, 'fail');
});

test('room evidence requires timestamped host transport facts and guest sync observation', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: completeSmokeEvidence(),
    roomEvidence: completeRoomEvidence({
      capturedAt: undefined,
      guestInSync: false,
      hostStreamReady: false,
      hostPeerConnected: false,
      hostListenerCount: 0
    }),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.roomGates.find(gate => gate.id === 'room-captured-at')?.status, 'fail');
  assert.equal(report.roomGates.find(gate => gate.id === 'host-room-observed')?.status, 'fail');
  assert.equal(report.roomGates.find(gate => gate.id === 'walletless-browser-guest')?.status, 'fail');
});

test('a guest observation needs exactly one connected guest', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: completeSmokeEvidence(),
    roomEvidence: completeRoomEvidence({ hostListenerCount: 2 }),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });
  assert.equal(report.roomGates.find(gate => gate.id === 'host-room-observed')?.status, 'fail');
  assert.equal(report.summary.status, 'fail');
});

test('room evidence rejects secret-bearing fields', () => {
  const report = buildProductDevnetJourneyReport({
    snapshot: staticSnapshot(),
    productSmokeEvidence: completeSmokeEvidence(),
    roomEvidence: completeRoomEvidence({ sessionToken: 'should-never-be-exported' }),
    commit: CANDIDATE_SHA,
    generatedAt: '2026-09-13T10:00:00.000Z'
  });

  assert.equal(report.summary.status, 'fail');
  assert.equal(report.roomGates.find(gate => gate.id === 'room-secrets')?.status, 'fail');
});

test('gitCommit resolves HEAD from linked Git worktrees', () => {
  // Reuse a real object through read-only Git metadata. No branch, commit,
  // registration or checkout is needed in the developer's repository.
  const repo = fileURLToPath(new URL('../../', import.meta.url));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  const commit = git('show', '-s', '--format=%H', 'HEAD');
  const root = mkdtempSync(join(tmpdir(), 'dotify-w11-git-'));
  try {
    const metadata = join(root, 'metadata');
    const worktree = join(root, 'linked-worktree');
    mkdirSync(metadata);
    mkdirSync(worktree);
    writeFileSync(join(worktree, '.git'), `gitdir: ${metadata}\n`);
    writeFileSync(join(metadata, 'commondir'), `${common}\n`);
    writeFileSync(join(metadata, 'gitdir'), `${join(worktree, '.git')}\n`);
    writeFileSync(join(metadata, 'HEAD'), `${commit}\n`);
    assert.equal(gitCommit(worktree), commit);
    writeFileSync(join(metadata, 'HEAD'), `${CANDIDATE_SHA}\n`);
    assert.equal(gitCommit(worktree), 'unknown');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('only the last terminal key result for the paid track can complete a journey', () => {
  for (const phase of ['key-denied', 'key-error', 'key-allowed']) {
    const e = completeSmokeEvidence(),
      key = e.events[2];
    e.events.push(
      { ...key, phase, runtime: undefined, contentHash: '0x' + key.contentHash.slice(2).toUpperCase() },
      { ...key, phase: 'session-created', contentHash: undefined },
      { ...key, contentHash: TX_HASH }
    );
    const result = () => evaluateProductCdmSmokeEvidence(e).find(g => g.id === 'smoke:backend-key').status;
    assert.equal(result(), 'fail');
    e.events.push({ ...key, path: 'per-request' });
    assert.equal(result(), 'pass');
  }
});

test('rejects credentials, non-public guest origins and invalid paths without echoing private fields', () => {
  const marker = 'PRIVATEW11';
  for (const guestOrigin of [
    'https://192.0.2.1',
    'https://[::1]',
    'https://127.1',
    'https://user:' + marker + '@example.com',
    'https://internal.local',
    'https://localhost',
    'https://example.com:8443'
  ]) {
    const productSmokeEvidence = completeSmokeEvidence();
    productSmokeEvidence.events[2].path = 'https://user:' + marker + '@example.com';
    const roomEvidence = completeRoomEvidence({ guestOrigin });
    const report = buildProductDevnetJourneyReport({ snapshot: staticSnapshot(), productSmokeEvidence, roomEvidence, commit: CANDIDATE_SHA });
    assert.equal(report.productSmokeGates.find(g => g.id === 'smoke:backend-key').status, 'fail');
    assert.equal(report.roomGates.find(g => g.id === 'room-surface').status, 'fail');
    assert.equal(JSON.stringify(report).includes(marker), false);
    assert.equal(renderProductDevnetJourneyMarkdown(report).includes(marker), false);
  }
});

test('review reports do not repeat rejected inputs, submitted identifiers or private invitations', () => {
  const marker = 'SYNTHETIC_W11';
  const review = (snapshot, productSmokeEvidence, roomEvidence) => {
    const report = buildProductDevnetJourneyReport({ snapshot, productSmokeEvidence, roomEvidence, commit: CANDIDATE_SHA });
    for (const text of [JSON.stringify(report), renderProductDevnetJourneyMarkdown(report)]) {
      for (const value of [marker, ADDRESS, roomEvidence.canonicalRoomUrl, productSmokeEvidence.events[0].amountPlanck])
        assert.equal(text.includes(value), false);
    }
    return report;
  };
  assert.equal(review(staticSnapshot(), completeSmokeEvidence(), completeRoomEvidence()).summary.status, 'pass');
  const snapshot = staticSnapshot();
  const invalid = 'https://guest:' + marker + '@example.com';
  for (const key of Object.keys(snapshot.env)) snapshot.env[key] = invalid;
  snapshot.webPackageJson.overrides['@parity/truapi'] = marker;
  snapshot.generatedCdm.contracts['@dotify/artist-directory'].address = marker;
  snapshot.deployments.directory = marker;
  const payment = completeSmokeEvidence();
  for (const key of ['buildSha', 'productAppVersion', 'publicAppUrl', 'runtimeAdapterKind', 'cdmRegistry']) payment.context[key] = invalid;
  payment.context[marker] = { signature: marker };
  const room = completeRoomEvidence({ canonicalRoomUrl: invalid + '/#/rooms/ABC234' });
  room.candidate.deployedCid = invalid;
  room.candidate.gitSha = invalid;
  const report = review(snapshot, payment, room);
  for (const id of ['api-url', 'signal-url', 'cdm-directory-address']) assert.equal(report.staticGates.find(g => g.id === id).status, 'fail');
  assert.equal(report.roomGates.find(g => g.id === 'canonical-room-link').status, 'fail');
});

test('unsafe duplicate options or malformed private inputs never disclose their contents', () => {
  for (const key of ['--repo-root', '--md-out', '--json-out']) assert.throws(() => parseArgs([key, 'a', key, 'b']), /only one/);
  const marker = 'W11SENTINEL';
  assert.throws(
    () => parseArgs(['--' + marker]),
    error => !String(error).includes(marker)
  );
  const root = mkdtempSync(join(tmpdir(), 'dotify-local-journey-'));
  try {
    const path = join(root, marker + '.json');
    writeFileSync(path, marker + ' invalid');
    assert.throws(
      () =>
        execFileSync(process.execPath, [fileURLToPath(new URL('./product-devnet-journey-harness.mjs', import.meta.url)), '--room-json', path], {
          encoding: 'utf8',
          stdio: 'pipe'
        }),
      err => err.status === 1 && !err.stderr.includes(marker) && !err.stdout.includes(marker) && err.stderr.includes('Could not')
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
