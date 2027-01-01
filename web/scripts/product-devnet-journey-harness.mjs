#!/usr/bin/env node

// Product DevNet journey harness.
//
// This is intentionally read-only. It validates the local Product build
// contract, and it can evaluate JSON copied/downloaded from the browser-side
// Product CDM host smoke panel. It never signs, broadcasts, reads secrets, or
// treats missing live evidence as a pass.

import { observedRecovery } from '../shared/observed-recovery.mjs';
import { isProductGuestOrigin } from '../shared/product-guest-origin.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { timestamp as parseDateMs } from './lib/evidence-time.mjs';
import { normalizeIpfsCid } from './lib/ipfs-cid.mjs';
import { PRODUCT_DEPLOY_PROFILE } from './product-deploy-environment-check.mjs';

export const PRODUCT_JOURNEY_SCHEMA_VERSION = 1;
export const EXPECTED_PRODUCT_DEVNET = {
  productId: 'dotify-test01.dot',
  publicAppUrl: 'https://dotify-test01.dev-dot.li',
  chainId: 420420417,
  devnetResetAt: '2026-09-09T00:00:00.000Z',
  assetHubRpcUrls: ['https://eth-rpc-testnet.polkadot.io/', 'https://paseo-assethub-rpc.laissez-faire.trade/'],
  cdmRegistry: '0x05662b3dbd5dd9f2ff92d67630477e84b0b37c1f',
  retiredCdmRegistry: '0x59b0245778917af55224e5f8fb55f7f8d452619f',
  productSdk: '0.45.0',
  productSdkHost: '0.34.0',
  productSdkDescriptors: '0.14.0',
  productSdkStatementStore: '0.7.10',
  productSdkTx: '0.5.10',
  truapi: '0.31.0',
  productDeployCli: PRODUCT_DEPLOY_PROFILE.cliVersion
};

const PRODUCT_HOST_ORIGINS = [
  'https://dotify-test01.dev-dot.li',
  'https://dotify-test01.app.dev-dot.li',
  'https://dotify-test01.app.dot.li',
  'https://dotify-test01.dot',
  'polkadot://dotify-test01.dot',
  'polkadot://app.dotify-test01.dot'
];
const REQUIRED_PRODUCT_ORIGINS = ['https://muzinga.netlify.app', ...PRODUCT_HOST_ORIGINS];
const PRODUCT_SURFACES = ['product-desktop', 'product-web-gateway'];
const SHARED_EXPORT_FIELDS = ['schemaVersion', 'capturedAt', 'candidate', 'hostSurface', 'hostVersion', 'checks', 'limitations'];
const PAYMENT_FIELDS = new Set([...SHARED_EXPORT_FIELDS, 'context', 'events', 'summary']);
const ROOM_FIELDS = new Set([
  ...SHARED_EXPORT_FIELDS,
  'hostOrigin',
  'guestOrigin',
  'canonicalRoomUrl',
  'hostSharedCanonicalUrl',
  'guestAccountConnected',
  'guestJoined',
  'guestHeardAudio',
  'guestInSync',
  'hostRoomCreated',
  'hostStreamReady',
  'hostPeerConnected',
  'hostListenerCount'
]);

function attributedHost(evidence) {
  return (
    PRODUCT_SURFACES.includes(evidence?.hostSurface) && typeof evidence.hostVersion === 'string' && /^\d{1,4}(?:\.\d{1,4}){1,3}$/.test(evidence.hostVersion)
  );
}

const FORBIDDEN_EVIDENCE_KEYS = ['contentKey', 'signature', 'nonce', 'sessionToken', 'token'];
const FORBIDDEN_ROOM_EVIDENCE_KEYS = [
  ...FORBIDDEN_EVIDENCE_KEYS,
  'walletAddress',
  'listenerAddress',
  'substrateAddress',
  'productPublicKey',
  'sdp',
  'iceCandidate',
  'ipAddress',
  'audio'
];

export function parseEnvFile(text) {
  const env = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

export function packageLockVersion(lockfile, packageName) {
  return lockfile?.packages?.[`node_modules/${packageName}`]?.version ?? null;
}

export function extractProductAppVersion(configText) {
  const match = configText.match(/appVersion\s*:\s*\[([^\]]+)\]/m);
  if (!match) return null;
  const parts = match[1]
    .split(',')
    .map(part => Number.parseInt(part.trim(), 10))
    .filter(Number.isFinite);
  return parts.length > 0 ? parts : null;
}

function pushGate(gates, status, id, label, detail, source = 'local') {
  gates.push({ id, label, status, detail, source });
}

function pass(gates, id, label, detail, source) {
  pushGate(gates, 'pass', id, label, detail, source);
}

function fail(gates, id, label, detail, source) {
  pushGate(gates, 'fail', id, label, detail, source);
}

function blocked(gates, id, label, detail, source) {
  pushGate(gates, 'blocked', id, label, detail, source);
}

function notRun(gates, id, label, detail, source) {
  pushGate(gates, 'not-run', id, label, detail, source);
}

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizedUrl(value) {
  try {
    return new URL(value).toString();
  } catch {
    return null;
  }
}

function isExpectedProductDevnetRpcUrl(value) {
  const normalized = normalizedUrl(value);
  if (!normalized) return false;
  return EXPECTED_PRODUCT_DEVNET.assetHubRpcUrls.map(url => normalizedUrl(url)).includes(normalized);
}

function normalizeAddress(address) {
  return typeof address === 'string' ? address.toLowerCase() : '';
}

function isHexAddress(value) {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
}

function isHexHash(value) {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);
}

function isProductPublicKey(value) {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);
}

function isPositivePlanck(value) {
  return typeof value === 'string' && /^[1-9][0-9]*$/.test(value);
}

function isFullGitSha(value) {
  return typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
}

function versionText(appVersion) {
  if (Array.isArray(appVersion) && appVersion.every(part => Number.isInteger(part) && part >= 0)) return `[${appVersion.join(', ')}]`;
  if (typeof appVersion === 'string' && /^\[\d+(?:, \d+)*\]$/.test(appVersion.trim())) return appVersion.trim();
  return null;
}

function sameValue(left, right) {
  return typeof left === 'string' && typeof right === 'string' && left.toLowerCase() === right.toLowerCase();
}

function commaList(value) {
  return String(value ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

function originListFromToml(text, key) {
  const match = text.match(new RegExp(`${key}\\s*=\\s*"([^"]*)"`));
  return match ? commaList(match[1]) : [];
}

function checkPackage(gates, lockfile, packageName, expectedVersion) {
  const installed = packageLockVersion(lockfile, packageName);
  if (installed === expectedVersion) {
    pass(gates, `package:${packageName}`, packageName, `Installed ${installed}.`);
  } else {
    fail(gates, `package:${packageName}`, packageName, `Expected ${expectedVersion}.`);
  }
}

function commandPosition(script, fragment) {
  const index = script.indexOf(fragment);
  return index === -1 ? null : index;
}

function hasDeployEnvironmentPreflightBeforePublication(deployScript, deployEnvironmentCheck) {
  const preflightIndex = commandPosition(deployScript, 'npm run verify:product-deploy-environment');
  if (preflightIndex === null) return false;

  const expectedCliPackage = `${PRODUCT_DEPLOY_PROFILE.packageName}@${EXPECTED_PRODUCT_DEVNET.productDeployCli}`;
  if (!deployEnvironmentCheck.includes(expectedCliPackage)) return false;

  const firstSensitiveStep = [
    commandPosition(deployScript, 'npm run build:product-devnet:frozen'),
    commandPosition(deployScript, expectedCliPackage),
    commandPosition(deployScript, ' pad')
  ]
    .filter(index => index !== null)
    .sort((left, right) => left - right)[0];

  return firstSensitiveStep !== undefined && preflightIndex < firstSensitiveStep;
}

function checkOrigins(gates, source, label, origins) {
  const missing = REQUIRED_PRODUCT_ORIGINS.filter(origin => !origins.includes(origin));
  if (missing.length === 0) {
    pass(gates, `origins:${label}`, `${label} origins`, 'All Product and standalone origins are allowlisted.', source);
  } else {
    fail(gates, `origins:${label}`, `${label} origins`, `Missing ${missing.join(', ')}.`, source);
  }

  if (origins.includes('null') || origins.includes('*')) {
    fail(gates, `origins:${label}:unsafe`, `${label} unsafe origins`, 'Origin allowlist must not include null or *.', source);
  } else {
    pass(gates, `origins:${label}:unsafe`, `${label} unsafe origins`, 'No null or wildcard origin is present.', source);
  }
}

export function evaluateStaticProductDevnetSnapshot(snapshot) {
  const gates = [];
  const env = snapshot.env ?? {};

  checkPackage(gates, snapshot.webPackageLock, '@parity/product-sdk', EXPECTED_PRODUCT_DEVNET.productSdk);
  checkPackage(gates, snapshot.webPackageLock, '@parity/product-sdk-host', EXPECTED_PRODUCT_DEVNET.productSdkHost);
  checkPackage(gates, snapshot.webPackageLock, '@parity/product-sdk-descriptors', EXPECTED_PRODUCT_DEVNET.productSdkDescriptors);
  checkPackage(gates, snapshot.webPackageLock, '@parity/product-sdk-statement-store', EXPECTED_PRODUCT_DEVNET.productSdkStatementStore);
  checkPackage(gates, snapshot.webPackageLock, '@parity/product-sdk-tx', EXPECTED_PRODUCT_DEVNET.productSdkTx);

  const truapiOverride = snapshot.webPackageJson?.overrides?.['@parity/truapi'];
  const truapiVersion = packageLockVersion(snapshot.webPackageLock, '@parity/truapi');
  if (truapiOverride === EXPECTED_PRODUCT_DEVNET.truapi && truapiVersion === EXPECTED_PRODUCT_DEVNET.truapi) {
    pass(
      gates,
      'host-wire-compatibility',
      'Product TrUAPI dependency pin',
      `Candidate TruAPI is locked to ${EXPECTED_PRODUCT_DEVNET.truapi}; actual Host wire/signing acceptance remains separate.`,
      'web/package.json and web/package-lock.json'
    );
  } else {
    fail(
      gates,
      'host-wire-compatibility',
      'Product TrUAPI dependency pin',
      `Expected TruAPI override and lockfile resolution ${EXPECTED_PRODUCT_DEVNET.truapi}.`,
      'web/package.json and web/package-lock.json'
    );
  }

  const deployScript = snapshot.webPackageJson?.scripts?.['deploy:product-devnet'] ?? '';
  const deployEnvironmentCheck = snapshot.webPackageJson?.scripts?.['verify:product-deploy-environment'] ?? '';
  const frozenBuildScript = snapshot.webPackageJson?.scripts?.['build:product-devnet:frozen'] ?? '';
  const expectedDeployCliPackage = `${PRODUCT_DEPLOY_PROFILE.packageName}@${EXPECTED_PRODUCT_DEVNET.productDeployCli}`;
  if (deployScript.includes(expectedDeployCliPackage)) {
    pass(gates, 'deploy-cli', 'Product deploy CLI', `Pinned to ${expectedDeployCliPackage}.`, 'web/package.json');
  } else {
    fail(gates, 'deploy-cli', 'Product deploy CLI', `Expected deploy script to pin ${expectedDeployCliPackage}.`, 'web/package.json');
  }

  if (hasDeployEnvironmentPreflightBeforePublication(deployScript, deployEnvironmentCheck)) {
    pass(
      gates,
      'deploy-environment-preflight',
      'Product deploy environment',
      'The pinned CLI profile is checked against the Product host DotNS registry and content resolver before build.',
      'web/package.json'
    );
  } else {
    fail(
      gates,
      'deploy-environment-preflight',
      'Product deploy environment',
      'Run the pinned Product deploy environment preflight before building or publishing.',
      'web/package.json'
    );
  }

  if (/--mnemonic(?:=|\s)/.test(deployScript)) {
    fail(
      gates,
      'deploy-secret-boundary',
      'Product deploy signer boundary',
      'The owner mnemonic must not be expanded into process arguments.',
      'web/package.json'
    );
  } else {
    pass(
      gates,
      'deploy-secret-boundary',
      'Product deploy signer boundary',
      'The deploy CLI reads the owner mnemonic from the local child-process environment.',
      'web/package.json'
    );
  }

  const frozenBuildSkipsCatalogRefresh =
    frozenBuildScript.includes('tsc -b') && frozenBuildScript.includes('vite build') && !frozenBuildScript.includes('generate:product-catalog-bootstrap');
  if (frozenBuildSkipsCatalogRefresh && deployScript.includes('npm run build:product-devnet:frozen')) {
    pass(
      gates,
      'deploy-catalog-snapshot',
      'Product deploy catalog snapshot',
      'Candidate validation and local publication build from the committed catalog snapshot without a live refresh.',
      'web/package.json'
    );
  } else {
    fail(
      gates,
      'deploy-catalog-snapshot',
      'Product deploy catalog snapshot',
      'The frozen build must skip catalog generation and the deploy command must use that frozen build.',
      'web/package.json'
    );
  }

  if (env.VITE_DOTIFY_HOST_MODE === 'required') {
    pass(gates, 'host-mode', 'Product host mode', 'Product profile requires the host.', 'web/.env.product-devnet');
  } else {
    fail(gates, 'host-mode', 'Product host mode', 'Product host mode must be required.', 'web/.env.product-devnet');
  }

  if (env.VITE_DOTIFY_PRODUCT_ID === EXPECTED_PRODUCT_DEVNET.productId) {
    pass(gates, 'product-id', 'Product ID', env.VITE_DOTIFY_PRODUCT_ID, 'web/.env.product-devnet');
  } else {
    fail(gates, 'product-id', 'Product ID', `Expected ${EXPECTED_PRODUCT_DEVNET.productId}.`, 'web/.env.product-devnet');
  }

  if (env.VITE_PUBLIC_APP_URL === EXPECTED_PRODUCT_DEVNET.publicAppUrl) {
    pass(gates, 'public-app-url', 'Canonical room URL origin', env.VITE_PUBLIC_APP_URL, 'web/.env.product-devnet');
  } else {
    fail(gates, 'public-app-url', 'Canonical room URL origin', `Expected ${EXPECTED_PRODUCT_DEVNET.publicAppUrl}.`, 'web/.env.product-devnet');
  }

  for (const [id, key] of [
    ['api-url', 'VITE_DOTIFY_API_URL'],
    ['signal-url', 'VITE_SIGNAL_URL'],
    ['pinata-gateway', 'VITE_PINATA_GATEWAY']
  ]) {
    const value = env[key] ?? '';
    if (isProductGuestOrigin(value)) {
      pass(gates, id, key, value, 'web/.env.product-devnet');
    } else {
      fail(gates, id, key, 'Expected a public HTTPS origin without a path, credentials or port.', 'web/.env.product-devnet');
    }
  }

  const ethRpcUrl = env.VITE_ETH_RPC_URL ?? '';
  if (isExpectedProductDevnetRpcUrl(ethRpcUrl)) {
    pass(gates, 'asset-hub-rpc', 'VITE_ETH_RPC_URL', `Product DevNet Asset Hub for chain ${EXPECTED_PRODUCT_DEVNET.chainId}.`, 'web/.env.product-devnet');
  } else {
    fail(
      gates,
      'asset-hub-rpc',
      'VITE_ETH_RPC_URL',
      `Expected Product DevNet Asset Hub RPC (${EXPECTED_PRODUCT_DEVNET.assetHubRpcUrls.join(' or ')}).`,
      'web/.env.product-devnet'
    );
  }

  if (env.VITE_PINATA_JWT || env.VITE_CONTENT_SECRET) {
    fail(
      gates,
      'browser-secrets',
      'Browser-exposed secrets',
      'Product profile must keep VITE_PINATA_JWT and VITE_CONTENT_SECRET empty.',
      'web/.env.product-devnet'
    );
  } else {
    pass(gates, 'browser-secrets', 'Browser-exposed secrets', 'No browser upload token or content secret is configured.', 'web/.env.product-devnet');
  }

  const readGateways = commaList(env.VITE_IPFS_READ_GATEWAYS);
  if (env.VITE_PINATA_GATEWAY === 'https://gateway.pinata.cloud' && readGateways.includes('https://devnet-ipfs.api.polkadotcommunity.foundation')) {
    pass(gates, 'ipfs-gateways', 'Track asset gateways', 'Pinata remains primary; Product/Bulletin gateways stay fallback reads.', 'web/.env.product-devnet');
  } else {
    fail(gates, 'ipfs-gateways', 'Track asset gateways', 'Expected Pinata primary plus Product DevNet gateway fallback.', 'web/.env.product-devnet');
  }

  const runtimeAdapter = String(env.VITE_DOTIFY_RUNTIME_ADAPTER ?? '').trim() || 'viem';
  if (runtimeAdapter === 'product-cdm' && env.VITE_DOTIFY_PRODUCT_CHAIN === 'devnet') {
    pass(
      gates,
      'tracked-runtime-adapter',
      'Tracked runtime adapter',
      'Product profile preserves native Host payments through product-cdm on DevNet; physical-host acceptance remains separate.',
      'web/.env.product-devnet'
    );
  } else {
    fail(gates, 'tracked-runtime-adapter', 'Tracked runtime adapter', 'Expected product-cdm/devnet for tracked Product profile.', 'web/.env.product-devnet');
  }

  if (normalizeAddress(snapshot.contractsCdm?.registry) === EXPECTED_PRODUCT_DEVNET.cdmRegistry) {
    pass(gates, 'cdm-registry', 'CDM registry', EXPECTED_PRODUCT_DEVNET.cdmRegistry, 'contracts/evm/cdm.json');
  } else {
    fail(gates, 'cdm-registry', 'CDM registry', `Expected ${EXPECTED_PRODUCT_DEVNET.cdmRegistry}.`, 'contracts/evm/cdm.json');
  }
  if (JSON.stringify(snapshot).toLowerCase().includes(EXPECTED_PRODUCT_DEVNET.retiredCdmRegistry)) {
    fail(gates, 'retired-cdm-registry', 'Retired CDM registry', 'The pre-September registry is still present in local Product config.');
  } else {
    pass(gates, 'retired-cdm-registry', 'Retired CDM registry', 'No Product config points at the retired registry.');
  }

  const generatedContracts = snapshot.generatedCdm?.contracts ?? {};
  const generatedDirectory = normalizeAddress(generatedContracts['@dotify/artist-directory']?.address);
  const generatedFactory = normalizeAddress(generatedContracts['@dotify/artist-runtime-factory']?.address);
  if (isHexAddress(generatedDirectory) && generatedDirectory === normalizeAddress(snapshot.deployments?.directory)) {
    pass(gates, 'cdm-directory-address', 'CDM ArtistDirectory address', generatedDirectory, 'web/src/generated/contracts/cdm.json');
  } else {
    fail(
      gates,
      'cdm-directory-address',
      'CDM ArtistDirectory address',
      'Generated manifest does not match deployments.json.',
      'web/src/generated/contracts/cdm.json'
    );
  }
  if (isHexAddress(generatedFactory) && generatedFactory === normalizeAddress(snapshot.deployments?.factory)) {
    pass(gates, 'cdm-factory-address', 'CDM ArtistRuntimeFactory address', generatedFactory, 'web/src/generated/contracts/cdm.json');
  } else {
    fail(
      gates,
      'cdm-factory-address',
      'CDM ArtistRuntimeFactory address',
      'Generated manifest does not match deployments.json.',
      'web/src/generated/contracts/cdm.json'
    );
  }

  const appVersion = extractProductAppVersion(snapshot.productDeployConfigText ?? '');
  if (appVersion) {
    pass(gates, 'product-app-version', 'Product executable version', `[${appVersion.join(', ')}]`, 'web/polkadot-app-deploy.config.ts');
  } else {
    fail(gates, 'product-app-version', 'Product executable version', 'Could not read appVersion.', 'web/polkadot-app-deploy.config.ts');
  }

  if ((snapshot.productDeployConfigText ?? '').includes(`domain: '${EXPECTED_PRODUCT_DEVNET.productId}'`)) {
    pass(gates, 'deploy-domain', 'Deploy domain', EXPECTED_PRODUCT_DEVNET.productId, 'web/polkadot-app-deploy.config.ts');
  } else {
    fail(gates, 'deploy-domain', 'Deploy domain', `Expected ${EXPECTED_PRODUCT_DEVNET.productId}.`, 'web/polkadot-app-deploy.config.ts');
  }

  checkOrigins(gates, 'services/api/fly.toml', 'API', originListFromToml(snapshot.apiFlyTomlText ?? '', 'API_ORIGINS'));
  checkOrigins(gates, 'web/fly.signal.toml', 'Signal', originListFromToml(snapshot.signalFlyTomlText ?? '', 'SIGNAL_ORIGINS'));

  if ((snapshot.runtimeAdapterConfigText ?? '').includes("const PRODUCT_ENVIRONMENTS = ['devnet'] as const")) {
    pass(
      gates,
      'product-chain-env',
      'Product chain environment',
      'Only devnet is accepted by the runtime adapter config.',
      'web/src/features/runtime/runtimeAdapterConfig.ts'
    );
  } else {
    fail(
      gates,
      'product-chain-env',
      'Product chain environment',
      'Runtime adapter config must fail closed to devnet only.',
      'web/src/features/runtime/runtimeAdapterConfig.ts'
    );
  }

  return gates;
}

function containsForbiddenKey(value, path = [], forbiddenKeys = FORBIDDEN_EVIDENCE_KEYS) {
  if (!value || typeof value !== 'object') return null;
  for (const [key, child] of Object.entries(value)) {
    const nextPath = [...path, key];
    if (forbiddenKeys.includes(key)) return nextPath.join('.');
    const nested = containsForbiddenKey(child, nextPath, forbiddenKeys);
    if (nested) return nested;
  }
  return null;
}

function smokeEvents(evidence) {
  return Array.isArray(evidence?.events) ? evidence.events : [];
}

function latestPaymentEvent(events) {
  return events.filter(event => event?.kind === 'payment').at(-1) ?? null;
}

function latestAllowedKeyEvent(events, access, context) {
  if (!access) return null;
  // A denial or failure identifies the requested hash but may have no runtime.
  // Never look past the last result to find a more convenient answer.
  const key = events
    .slice(events.lastIndexOf(access) + 1)
    .findLast(
      event => event?.kind === 'key' && ['key-allowed', 'key-denied', 'key-error'].includes(event.phase) && sameValue(event.contentHash, access.contentHash)
    );
  if (
    key?.phase !== 'key-allowed' ||
    !['session', 'per-request'].includes(key.path) ||
    key.signatureScheme !== 'product-sr25519-v1' ||
    key.chainId !== EXPECTED_PRODUCT_DEVNET.chainId ||
    key.access !== 'allowed' ||
    key.playbackMode !== 'full' ||
    !sameValue(key.address, context?.listenerAddress) ||
    !sameValue(key.productPublicKey, context?.productPublicKey) ||
    !Number.isSafeInteger(key.timestamp) ||
    !Number.isSafeInteger(access.timestamp) ||
    key.timestamp < access.timestamp ||
    !sameValue(key.runtime, access.runtimeAddress) ||
    !sameValue(key.address, access.listenerAddress)
  )
    return null;
  return key;
}

function hasExplicitHostApproval(events) {
  const payment = latestPaymentEvent(events);
  const mark = events.filter(event => event?.kind === 'operator-observation' && event.observation === 'host-approval-explicit').at(-1);
  // A checkbox from an earlier attempt cannot acknowledge this transaction.
  return Boolean(
    payment &&
    mark?.ok === true &&
    events.lastIndexOf(mark) > events.lastIndexOf(payment) &&
    Number.isSafeInteger(mark.timestamp) &&
    Number.isSafeInteger(payment.timestamp) &&
    mark.timestamp >= payment.timestamp
  );
}

function allSmokeIdentitiesMatch(events, context) {
  if (!context?.listenerAddress || !context?.productPublicKey) return false;
  const identityEvents = events.filter(event => event?.kind === 'payment' || event?.kind === 'access-readback' || event?.kind === 'key');
  if (identityEvents.length === 0) return false;
  return identityEvents.every(event => {
    if (event.kind === 'payment' || event.kind === 'access-readback') return sameValue(event.listenerAddress, context.listenerAddress);
    return sameValue(event.address, context.listenerAddress) && sameValue(event.productPublicKey, context.productPublicKey);
  });
}

export function evaluateProductCdmSmokeEvidence(evidence, options = {}) {
  const gates = [];
  const expectedVersion = versionText(options.appVersion);
  const expectedCommit = typeof options.commit === 'string' && options.commit !== 'unknown' ? options.commit : null;
  const generatedAtMs = parseDateMs(options.generatedAt) ?? Date.now();
  const devnetResetAtMs = parseDateMs(EXPECTED_PRODUCT_DEVNET.devnetResetAt);

  if (!evidence) {
    blocked(
      gates,
      'product-cdm-live-unlock',
      'Product-signed Classic unlock',
      'No exported Product CDM host smoke JSON was supplied. Run the product-cdm smoke build with a funded Product account and pass --smoke-json <file>.',
      'Product host'
    );
    return gates;
  }

  const context = evidence.context ?? {};
  const candidate = evidence.candidate ?? {};
  const events = smokeEvents(evidence);
  const payment = latestPaymentEvent(events);
  const accessReadback = events.filter(event => event?.kind === 'access-readback').at(-1);
  const access = events.filter(event => event?.kind === 'payment' || event?.kind === 'access-readback').at(-1);
  const sameRelease =
    !payment ||
    (sameValue(access?.runtimeAddress, payment.runtimeAddress) &&
      sameValue(access?.contentHash, payment.contentHash) &&
      Number.isFinite(payment.timestamp) &&
      access.timestamp >= payment.timestamp);
  const allowedKey = sameRelease ? latestAllowedKeyEvent(events, access, context) : null;

  if (evidence.schemaVersion !== 2 || !Object.keys(evidence).every(key => PAYMENT_FIELDS.has(key))) {
    fail(gates, 'smoke-schema', 'Smoke evidence schema', 'Expected a schema 2 Product Host export with only supported fields.', 'Product host JSON');
  } else {
    pass(gates, 'smoke-schema', 'Smoke evidence schema', 'schemaVersion 2.', 'Product host JSON');
  }

  if (attributedHost(evidence)) {
    pass(gates, 'smoke:surface', 'Product payment surface', 'Product Desktop or Web gateway software and version recorded.', 'Product host JSON');
  } else {
    blocked(gates, 'smoke:surface', 'Product payment surface', 'Need a Host-reported Desktop or Web gateway surface and numeric version.', 'Product host JSON');
  }

  const candidateProblems = [];
  const candidateVersion = versionText(candidate.productAppVersion);
  if (!isFullGitSha(candidate.gitSha)) candidateProblems.push('candidate.gitSha must be a full 40-character git SHA');
  else if (expectedCommit && candidate.gitSha !== expectedCommit) candidateProblems.push('candidate.gitSha does not match this checkout');
  if (!candidateVersion) candidateProblems.push('candidate.productAppVersion must be a Product appVersion');
  else if (expectedVersion && candidateVersion !== expectedVersion) {
    candidateProblems.push('candidate.productAppVersion does not match this checkout');
  }
  const candidateCid = normalizeIpfsCid(candidate.deployedCid);
  if (!candidateCid) candidateProblems.push('candidate.deployedCid must be a valid IPFS CID');
  if (candidate.gitSha !== context.buildSha) candidateProblems.push('candidate.gitSha does not match context.buildSha');
  if (candidateVersion !== context.productAppVersion) candidateProblems.push('candidate.productAppVersion does not match context.productAppVersion');
  const contextCid = normalizeIpfsCid(context.deployedCid);
  if (candidateCid !== contextCid) candidateProblems.push('candidate.deployedCid does not match context.deployedCid');
  if (candidateProblems.length === 0) {
    pass(gates, 'smoke-candidate', 'Deployed candidate', `${candidate.gitSha} ${candidateVersion} deployed as ${candidateCid}.`, 'Product host JSON');
  } else {
    fail(gates, 'smoke-candidate', 'Deployed candidate', candidateProblems.join('; '), 'Product host JSON');
  }

  const capturedAtMs = parseDateMs(evidence.capturedAt);
  if (capturedAtMs === null) {
    fail(gates, 'smoke-captured-at', 'Smoke capture time', 'capturedAt must be an ISO timestamp.', 'Product host JSON');
  } else if (devnetResetAtMs !== null && capturedAtMs < devnetResetAtMs) {
    fail(
      gates,
      'smoke-captured-at',
      'Smoke capture time',
      `Evidence predates the Product DevNet reset at ${EXPECTED_PRODUCT_DEVNET.devnetResetAt}.`,
      'Product host JSON'
    );
  } else if (capturedAtMs > generatedAtMs + 5 * 60_000) {
    fail(gates, 'smoke-captured-at', 'Smoke capture time', 'capturedAt is later than the harness run.', 'Product host JSON');
  } else if (events.some(event => !Number.isSafeInteger(event?.timestamp) || event.timestamp < capturedAtMs || event.timestamp > generatedAtMs + 5 * 60_000)) {
    fail(
      gates,
      'smoke-captured-at',
      'Smoke capture time',
      'An event has no valid clock inside this capture. Bind the candidate before starting the payment.',
      'Product host JSON'
    );
  } else {
    pass(gates, 'smoke-captured-at', 'Smoke capture time', evidence.capturedAt, 'Product host JSON');
  }

  const forbidden = containsForbiddenKey(evidence);
  if (forbidden) {
    fail(gates, 'smoke-secrets', 'Smoke evidence secret hygiene', 'The evidence contains a forbidden field.', 'Product host JSON');
  } else {
    pass(gates, 'smoke-secrets', 'Smoke evidence secret hygiene', 'No content keys, signatures, nonces, or tokens are present.', 'Product host JSON');
  }

  const buildProblems = [];
  if (expectedCommit && context.buildSha !== expectedCommit) buildProblems.push('buildSha does not match the checkout');
  if (expectedVersion && context.productAppVersion !== expectedVersion) {
    buildProblems.push('productAppVersion does not match the checkout');
  }
  if (context.publicAppUrl !== EXPECTED_PRODUCT_DEVNET.publicAppUrl) {
    buildProblems.push('publicAppUrl does not match the Product DevNet profile');
  }
  if (normalizeAddress(context.cdmRegistry) !== EXPECTED_PRODUCT_DEVNET.cdmRegistry) {
    buildProblems.push('cdmRegistry does not match the Product DevNet profile');
  }
  if (buildProblems.length === 0) {
    pass(gates, 'smoke-build', 'Smoke build identity', 'Build matches the Product DevNet profile.', 'Product host JSON');
  } else {
    fail(gates, 'smoke-build', 'Smoke build identity', buildProblems.join('; '), 'Product host JSON');
  }

  if (
    context.productId === EXPECTED_PRODUCT_DEVNET.productId &&
    context.productHostMode === 'required' &&
    context.productHostStatus === 'available' &&
    context.walletMethod === 'product-host' &&
    isHexAddress(context.listenerAddress) &&
    isProductPublicKey(context.productPublicKey) &&
    context.expectedChainId === EXPECTED_PRODUCT_DEVNET.chainId &&
    context.apiConfigured === true
  ) {
    pass(gates, 'smoke:product-account', 'Product account', 'The Product listener and network match this candidate.', 'Product host JSON');
  } else {
    fail(
      gates,
      'smoke:product-account',
      'Product account',
      'Expected Product host account, available host, current product ID, Product DevNet chain, API enabled, H160 listener, and 32-byte Product public key.',
      'Product host JSON'
    );
  }

  if (context.runtimeAdapterKind === 'product-cdm') {
    pass(gates, 'smoke:product-cdm-adapter', 'Runtime adapter', 'Product CDM adapter was active.', 'Product host JSON');
  } else {
    fail(gates, 'smoke:product-cdm-adapter', 'Runtime adapter', 'Expected product-cdm.', 'Product host JSON');
  }

  if (hasExplicitHostApproval(events)) {
    pass(gates, 'smoke:host-approval', 'Host approval', 'Operator recorded an explicit Product host approval prompt.', 'Product host JSON');
  } else {
    (accessReadback && !payment ? blocked : fail)(
      gates,
      'smoke:host-approval',
      'Host approval',
      'No explicit transaction approval captured. A read-only access check does not exercise signing.',
      'Product host JSON'
    );
  }

  if (payment && isPositivePlanck(payment.amountPlanck)) {
    pass(gates, 'smoke:native-value', 'Native value', 'The payment includes a positive native amount.', 'Product host JSON');
  } else {
    (accessReadback && !payment ? blocked : fail)(
      gates,
      'smoke:native-value',
      'Native value',
      'Expected a payment event with a non-zero native amountPlanck.',
      'Product host JSON'
    );
  }

  const recovered = observedRecovery(payment, events, EXPECTED_PRODUCT_DEVNET.chainId);
  if (
    payment &&
    (recovered || (payment.ok === true && payment.hasPaid === true && payment.canAccess === true)) &&
    Number.isInteger(payment.attempts) &&
    payment.attempts > 0 &&
    isHexHash(payment.txHash) &&
    isHexAddress(payment.runtimeAddress) &&
    isHexHash(payment.contentHash) &&
    sameValue(payment.listenerAddress, context.listenerAddress)
  ) {
    pass(
      gates,
      'smoke:payment-readback',
      'Payment read-back',
      recovered ? 'The follow-up check verified the same payment without another approval.' : `Access read-back passed after ${payment.attempts} attempts.`,
      'Product host JSON'
    );
  } else {
    (accessReadback && !payment ? blocked : fail)(
      gates,
      'smoke:payment-readback',
      'Payment read-back',
      'Expected a payment and a paid, playable read for the same account, transaction and track. Check access again without repaying.',
      'Product host JSON'
    );
  }

  if (
    access &&
    access.hasPaid === true &&
    access.canAccess === true &&
    isHexAddress(access.runtimeAddress) &&
    isHexHash(access.contentHash) &&
    sameValue(access.listenerAddress, context.listenerAddress) &&
    (access.kind === 'access-readback' ? access.chainId === EXPECTED_PRODUCT_DEVNET.chainId : access.ok === true)
  ) {
    pass(
      gates,
      'smoke:access-readback',
      'Existing paid access',
      'The runtime confirms paid access. This alone proves neither a new transfer nor host approval.',
      'Product host JSON'
    );
  } else {
    fail(
      gates,
      'smoke:access-readback',
      'Existing paid access',
      'Expected paid and playable access for the connected account, network, runtime and track.',
      'Product host JSON'
    );
  }

  if (allowedKey) {
    pass(
      gates,
      'smoke:backend-key',
      'Backend key release',
      `Backend released full access through ${allowedKey.path} Product sr25519 identity.`,
      'Product host JSON'
    );
  } else {
    fail(
      gates,
      'smoke:backend-key',
      'Backend key release',
      'Expected a matching key-allowed event for the same listener, Product public key, runtime, content hash, Product DevNet chain, and full playback.',
      'Product host JSON'
    );
  }

  if (allSmokeIdentitiesMatch(events, context)) {
    pass(gates, 'smoke:same-identity', 'Same identity', 'Payment and key events use the connected Product H160/public-key identity.', 'Product host JSON');
  } else {
    fail(gates, 'smoke:same-identity', 'Same identity', 'Payment/key event identities must match the connected Product account.', 'Product host JSON');
  }

  return gates;
}

export function evaluateRoomJourneyEvidence(roomEvidence, options = {}) {
  const gates = [];
  const normalizedOptions = typeof options === 'string' ? { publicAppUrl: options } : options;
  const publicAppUrl = normalizedOptions.publicAppUrl ?? EXPECTED_PRODUCT_DEVNET.publicAppUrl;
  const expectedCommit = typeof normalizedOptions.commit === 'string' && normalizedOptions.commit !== 'unknown' ? normalizedOptions.commit : null;
  const expectedVersion = versionText(normalizedOptions.appVersion);
  const expectedCid = normalizeIpfsCid(normalizedOptions.deployedCid);
  const generatedAtMs = parseDateMs(normalizedOptions.generatedAt) ?? Date.now();
  const devnetResetAtMs = parseDateMs(EXPECTED_PRODUCT_DEVNET.devnetResetAt);
  if (!roomEvidence) {
    notRun(
      gates,
      'product-room-guest',
      'Product host room to browser guest',
      'No Product room evidence JSON was supplied. Record candidate identity, host origin, canonical room URL, guest origin, walletless join, and audible/in-sync result.',
      'manual room smoke'
    );
    return gates;
  }

  if (roomEvidence.schemaVersion !== 2 || !Object.keys(roomEvidence).every(key => ROOM_FIELDS.has(key))) {
    fail(gates, 'room-schema', 'Room evidence schema', 'Expected a schema 2 Product Room export with only supported fields.', 'room JSON');
  } else {
    pass(gates, 'room-schema', 'Room evidence schema', 'schemaVersion 2.', 'room JSON');
  }

  const candidate = roomEvidence.candidate ?? {};
  const candidateVersion = versionText(candidate.productAppVersion);
  const candidateProblems = [];
  if (!isFullGitSha(candidate.gitSha)) candidateProblems.push('candidate.gitSha must be a full 40-character git SHA');
  else if (expectedCommit && candidate.gitSha !== expectedCommit) candidateProblems.push('candidate.gitSha does not match this checkout');
  if (!candidateVersion) candidateProblems.push('candidate.productAppVersion must be a Product appVersion');
  else if (expectedVersion && candidateVersion !== expectedVersion) {
    candidateProblems.push('candidate.productAppVersion does not match this checkout');
  }
  const candidateCid = normalizeIpfsCid(candidate.deployedCid);
  if (!candidateCid) candidateProblems.push('candidate.deployedCid must be a valid IPFS CID');
  else if (expectedCid && candidateCid !== expectedCid) {
    candidateProblems.push('candidate.deployedCid does not match the payment capture');
  }
  if (candidateProblems.length === 0) {
    pass(gates, 'room-candidate', 'Room candidate', `${candidate.gitSha} ${candidateVersion} deployed as ${candidateCid}.`, 'room JSON');
  } else {
    fail(gates, 'room-candidate', 'Room candidate', candidateProblems.join('; '), 'room JSON');
  }

  const capturedAtMs = parseDateMs(roomEvidence.capturedAt);
  if (capturedAtMs === null) {
    fail(gates, 'room-captured-at', 'Room capture time', 'capturedAt must be an ISO timestamp.', 'room JSON');
  } else if (devnetResetAtMs !== null && capturedAtMs < devnetResetAtMs) {
    fail(
      gates,
      'room-captured-at',
      'Room capture time',
      `Evidence predates the Product DevNet reset at ${EXPECTED_PRODUCT_DEVNET.devnetResetAt}.`,
      'room JSON'
    );
  } else if (capturedAtMs > generatedAtMs + 5 * 60_000) {
    fail(gates, 'room-captured-at', 'Room capture time', 'capturedAt is later than the harness run.', 'room JSON');
  } else {
    pass(gates, 'room-captured-at', 'Room capture time', roomEvidence.capturedAt, 'room JSON');
  }

  const forbidden = containsForbiddenKey(roomEvidence, [], FORBIDDEN_ROOM_EVIDENCE_KEYS);
  if (forbidden) {
    fail(gates, 'room-secrets', 'Room evidence secret hygiene', 'The evidence contains a forbidden field.', 'room JSON');
  } else {
    pass(gates, 'room-secrets', 'Room evidence secret hygiene', 'No wallet, SDP, ICE, key, signature, nonce, or token field is present.', 'room JSON');
  }

  const hostSurface = roomEvidence.hostSurface;
  if (
    attributedHost(roomEvidence) &&
    PRODUCT_HOST_ORIGINS.includes(roomEvidence.hostOrigin) &&
    (hostSurface !== 'product-web-gateway' || isHttpsUrl(roomEvidence.hostOrigin)) &&
    isProductGuestOrigin(roomEvidence.guestOrigin)
  ) {
    pass(gates, 'room-surface', 'Product room surface', `${hostSurface} ${roomEvidence.hostVersion} from ${roomEvidence.hostOrigin}.`, 'room JSON');
  } else {
    fail(
      gates,
      'room-surface',
      'Product room surface',
      'Expected Product Desktop or Web gateway, a Product origin, numeric Host version and a public HTTPS guest origin without a port, path or credentials.',
      'room JSON'
    );
  }

  const prefix = `${publicAppUrl}/#/rooms/`;
  const link = roomEvidence.canonicalRoomUrl;
  const canonical =
    publicAppUrl === EXPECTED_PRODUCT_DEVNET.publicAppUrl &&
    typeof link === 'string' &&
    link.startsWith(prefix) &&
    link.length === prefix.length + 6 &&
    /^[A-HJ-NP-Z2-9]{6}$/.test(link.slice(prefix.length));
  if (canonical && roomEvidence.hostSharedCanonicalUrl === true) {
    pass(gates, 'canonical-room-link', 'Canonical room link', 'The host shared a valid room link on the expected Product origin.', 'room JSON');
  } else {
    fail(gates, 'canonical-room-link', 'Canonical room link', 'Expected the Product host to share a canonical room link for the tracked origin.', 'room JSON');
  }

  if (
    roomEvidence.hostRoomCreated === true &&
    roomEvidence.hostStreamReady === true &&
    roomEvidence.hostPeerConnected === true &&
    roomEvidence.hostListenerCount === 1
  ) {
    pass(gates, 'host-room-observed', 'Observed host transport', 'The host observed a media connection with one guest.', 'room JSON');
  } else {
    fail(
      gates,
      'host-room-observed',
      'Observed host transport',
      'Expected hostRoomCreated=true, hostStreamReady=true, hostPeerConnected=true, and exactly one guest in room telemetry.',
      'room JSON'
    );
  }

  if (
    roomEvidence.guestAccountConnected === false &&
    roomEvidence.guestJoined === true &&
    roomEvidence.guestHeardAudio === true &&
    roomEvidence.guestInSync === true
  ) {
    pass(
      gates,
      'walletless-browser-guest',
      'Walletless browser guest',
      'Guest joined, heard the Product host stream, and stayed in sync without account connection.',
      'room JSON'
    );
  } else {
    fail(
      gates,
      'walletless-browser-guest',
      'Walletless browser guest',
      'Expected guestAccountConnected=false, guestJoined=true, guestHeardAudio=true, and guestInSync=true.',
      'room JSON'
    );
  }

  return gates;
}

function gatesPassed(gates, ids) {
  return ids.every(id => gates.some(gate => gate.id === id && gate.status === 'pass'));
}

function roomEvidenceSurface(roomEvidence, roomGates) {
  if (
    !gatesPassed(roomGates, [
      'room-schema',
      'room-candidate',
      'room-captured-at',
      'room-secrets',
      'room-surface',
      'canonical-room-link',
      'host-room-observed',
      'walletless-browser-guest'
    ])
  )
    return null;
  return roomEvidence?.hostSurface ?? null;
}

export function buildSurfaceMatrix({ commit, appVersion, productSmokeEvidence, productSmokeGates, roomEvidence, roomGates }) {
  const version = appVersion ? `[${appVersion.join(', ')}]` : 'unknown';
  const productPaymentComplete = gatesPassed(productSmokeGates, [
    'smoke-schema',
    'smoke-candidate',
    'smoke-captured-at',
    'smoke-secrets',
    'smoke-build',
    'smoke:surface',
    'smoke:product-account',
    'smoke:product-cdm-adapter',
    'smoke:host-approval',
    'smoke:native-value',
    'smoke:payment-readback',
    'smoke:access-readback',
    'smoke:backend-key',
    'smoke:same-identity'
  ]);
  const roomSurface = roomEvidenceSurface(roomEvidence, roomGates);
  const paymentSurface = productPaymentComplete ? productSmokeEvidence?.hostSurface : null;
  const productDesktopPaymentComplete = paymentSurface === 'product-desktop';
  const productWebPaymentComplete = paymentSurface === 'product-web-gateway';
  const sameBuild = isFullGitSha(commit) && version !== 'unknown' && productSmokeEvidence?.hostVersion === roomEvidence?.hostVersion;
  const productDesktopRoomComplete = roomSurface === 'product-desktop' && sameBuild;
  const productWebRoomComplete = roomSurface === 'product-web-gateway' && sameBuild;

  return [
    {
      surface: 'Standalone desktop browser',
      buildSha: commit,
      appVersion: 'web build',
      status: 'not-run',
      evidence: 'Run ordinary browser Music/Rooms/Artist smoke against Netlify or local preview.'
    },
    {
      surface: 'Standalone mobile browser',
      buildSha: commit,
      appVersion: 'web build',
      status: 'not-run',
      evidence: 'Run mobile browser Free playback and room join smoke.'
    },
    {
      surface: 'Product Desktop',
      hostSurface: 'product-desktop',
      buildSha: commit,
      appVersion: version,
      status: productDesktopPaymentComplete && productDesktopRoomComplete ? 'pass' : 'blocked',
      evidence:
        productDesktopPaymentComplete && productDesktopRoomComplete
          ? 'Product CDM payment/key smoke and Product Desktop room guest evidence supplied.'
          : 'Needs payment/key and room evidence from the same Product Desktop version.'
    },
    {
      surface: 'Product Web gateway',
      hostSurface: 'product-web-gateway',
      buildSha: commit,
      appVersion: version,
      status:
        productWebPaymentComplete && productWebRoomComplete
          ? 'pass'
          : productWebPaymentComplete || roomSurface === 'product-web-gateway'
            ? 'blocked'
            : 'not-run',
      evidence:
        productWebPaymentComplete && productWebRoomComplete
          ? 'Product Web gateway payment/key and canonical room evidence supplied.'
          : 'Needs payment/key and room evidence from the same Product Web gateway version.'
    },
    {
      surface: 'Product iOS',
      buildSha: commit,
      appVersion: version,
      status: 'not-run',
      evidence: 'Only the external-browser continuation may be claimed until a real host capability smoke proves in-app WebRTC.'
    }
  ];
}

export function summarizeGates(gates) {
  const failCount = gates.filter(gate => gate.status === 'fail').length;
  const blockedCount = gates.filter(gate => gate.status === 'blocked').length;
  const notRunCount = gates.filter(gate => gate.status === 'not-run').length;
  return {
    status: failCount > 0 ? 'fail' : blockedCount > 0 ? 'blocked' : notRunCount > 0 ? 'incomplete' : 'pass',
    failCount,
    blockedCount,
    notRunCount,
    passCount: gates.filter(gate => gate.status === 'pass').length
  };
}

export function buildProductDevnetJourneyReport(input) {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const commit = isFullGitSha(input.commit) ? input.commit : 'unknown';
  const staticGates = evaluateStaticProductDevnetSnapshot(input.snapshot);
  const appVersion = extractProductAppVersion(input.snapshot.productDeployConfigText ?? '');
  const productSmokeGates = evaluateProductCdmSmokeEvidence(input.productSmokeEvidence, {
    commit,
    appVersion,
    generatedAt
  });
  const roomGates = evaluateRoomJourneyEvidence(input.roomEvidence, {
    publicAppUrl: input.snapshot.env?.VITE_PUBLIC_APP_URL,
    commit,
    appVersion,
    deployedCid: input.productSmokeEvidence?.candidate?.deployedCid,
    generatedAt
  });
  const surfaceMatrix = buildSurfaceMatrix({
    commit,
    appVersion,
    productSmokeEvidence: input.productSmokeEvidence,
    productSmokeGates,
    roomEvidence: input.roomEvidence,
    roomGates
  });
  if (
    input.productSmokeEvidence &&
    input.roomEvidence &&
    productSmokeGates.every(gate => gate.status === 'pass') &&
    roomGates.every(gate => gate.status === 'pass') &&
    !surfaceMatrix.some(row => row.hostSurface && row.status === 'pass')
  ) {
    blocked(
      roomGates,
      'matching-product-journey',
      'Product journey',
      'Supply payment, key and Room evidence from the same Product Desktop or Web gateway version.',
      'Product host JSON and room JSON'
    );
  }
  const gates = [...staticGates, ...productSmokeGates, ...roomGates];
  return {
    schemaVersion: PRODUCT_JOURNEY_SCHEMA_VERSION,
    generatedAt,
    commit,
    product: EXPECTED_PRODUCT_DEVNET,
    summary: summarizeGates(gates),
    staticGates,
    productSmokeGates,
    roomGates,
    surfaceMatrix
  };
}

export function renderProductDevnetJourneyMarkdown(report) {
  return [
    '# Product DevNet Journey Harness',
    '',
    `Generated: ${report.generatedAt}`,
    `Commit: \`${report.commit}\``,
    `Summary: **${report.summary.status}** (${report.summary.passCount} pass, ${report.summary.failCount} fail, ${report.summary.blockedCount} blocked, ${report.summary.notRunCount} not run)`,
    '',
    '## Static Gates',
    '',
    renderGateTable(report.staticGates),
    '',
    '## Product CDM Host Smoke',
    '',
    renderGateTable(report.productSmokeGates),
    '',
    '## Room Journey',
    '',
    renderGateTable(report.roomGates),
    '',
    '## Surface Matrix',
    '',
    'A Product surface requires passing payment/key and Room evidence for the same Host surface and version. Check the matrix before making a claim.',
    '',
    '| Surface | Build SHA | App version | Status | Evidence |',
    '| --- | --- | --- | --- | --- |',
    ...report.surfaceMatrix.map(row => `| ${row.surface} | \`${row.buildSha}\` | ${row.appVersion} | ${row.status} | ${escapePipes(row.evidence)} |`),
    '',
    '## Live Evidence Inputs',
    '',
    '- Supply one `--smoke-json <file>` from the exact published Product CDM build. The Host reports its surface and version when the operator binds the deployment.',
    '- Product room smoke: pass `--room-json <room-evidence.json>` exported by the debug readiness panel with the same `candidate.gitSha`, `candidate.productAppVersion`, and `candidate.deployedCid`; the harness also requires current host room/stream/peer telemetry plus explicit walletless, audible, and in-sync guest observations.',
    '- Missing live inputs are reported as blocked/not-run, never as passed.'
  ].join('\n');
}

function renderGateTable(gates) {
  return [
    '| Gate | Status | Detail | Source |',
    '| --- | --- | --- | --- |',
    ...gates.map(gate => `| ${gate.label} | ${gate.status} | ${escapePipes(gate.detail)} | ${gate.source} |`)
  ].join('\n');
}

function escapePipes(value) {
  return String(value ?? '')
    .replaceAll('|', '\\|')
    .replace(/\s+/g, ' ')
    .trim();
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readOptionalJson(path) {
  if (!path) return null;
  return readJson(path);
}

export function gitCommit(repoRoot) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'rev-parse', '--verify', 'HEAD^{commit}'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return 'unknown';
  }
}

export function readProductDevnetSnapshot(repoRoot) {
  return {
    env: parseEnvFile(readFileSync(resolve(repoRoot, 'web/.env.product-devnet'), 'utf8')),
    webPackageJson: readJson(resolve(repoRoot, 'web/package.json')),
    webPackageLock: readJson(resolve(repoRoot, 'web/package-lock.json')),
    deployments: readJson(resolve(repoRoot, 'deployments.json')),
    contractsCdm: readJson(resolve(repoRoot, 'contracts/evm/cdm.json')),
    generatedCdm: readJson(resolve(repoRoot, 'web/src/generated/contracts/cdm.json')),
    productDeployConfigText: readFileSync(resolve(repoRoot, 'web/polkadot-app-deploy.config.ts'), 'utf8'),
    runtimeAdapterConfigText: readFileSync(resolve(repoRoot, 'web/src/features/runtime/runtimeAdapterConfig.ts'), 'utf8'),
    apiFlyTomlText: readFileSync(resolve(repoRoot, 'services/api/fly.toml'), 'utf8'),
    signalFlyTomlText: readFileSync(resolve(repoRoot, 'web/fly.signal.toml'), 'utf8')
  };
}

export function parseArgs(argv) {
  const seen = new Set();
  const args = {
    repoRoot: resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
    smokeJson: null,
    roomJson: null,
    jsonOut: null,
    mdOut: null
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (seen.has(value)) throw new Error('Supply only one value per option.');
    seen.add(value);
    const next = argv[index + 1]?.startsWith('--') ? undefined : argv[index + 1];
    if (value === '--repo-root' && next) {
      args.repoRoot = resolve(next);
      index += 1;
    } else if (value === '--smoke-json' && next) {
      args.smokeJson = resolve(next);
      index += 1;
    } else if (value === '--room-json' && next) {
      args.roomJson = resolve(next);
      index += 1;
    } else if (value === '--json-out' && next) {
      args.jsonOut = resolve(next);
      index += 1;
    } else if (value === '--md-out' && next) {
      args.mdOut = resolve(next);
      index += 1;
    } else if (value === '--help') {
      args.help = true;
    } else {
      throw new Error('Unknown or incomplete argument.');
    }
  }

  return args;
}

function help() {
  return `Usage: npm run smoke:product-journey -- [--smoke-json <file>] [--room-json <file>] [--json-out <file>] [--md-out <file>]

Validates the browser-safe Product DevNet build profile and optionally evaluates
one payment/key export and one Room export from the same Host surface and version.
The command is read-only. Missing live evidence is reported as blocked/not-run.`;
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(help());
    return 0;
  }

  const snapshot = readProductDevnetSnapshot(args.repoRoot);
  const report = buildProductDevnetJourneyReport({
    snapshot,
    productSmokeEvidence: readOptionalJson(args.smokeJson),
    roomEvidence: readOptionalJson(args.roomJson),
    commit: gitCommit(args.repoRoot)
  });
  const markdown = renderProductDevnetJourneyMarkdown(report);

  if (args.jsonOut) writeFileSync(args.jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  if (args.mdOut) writeFileSync(args.mdOut, `${markdown}\n`);

  console.log(markdown);
  return report.summary.failCount > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then(code => {
      process.exitCode = code;
    })
    .catch(() => {
      console.error('Could not complete the Product review. Check the options, input JSON and output paths with --help.');
      process.exitCode = 1;
    });
}
