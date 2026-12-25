import type { Page } from '@playwright/test';

// These fixture cards use Paseo prices. Keep the chain identity deterministic,
// so live-RPC latency cannot leave the initial UNIT fallback under a PAS check.
export async function mockPaseo(page: Page, chainReady?: Promise<void>) {
  await page.route('https://eth-rpc-testnet.polkadot.io/**', async route => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type'
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const input = route.request().postDataJSON();
    if (input?.method !== 'eth_chainId') return route.abort();
    if (chainReady) await chainReady;
    await route.fulfill({ json: { jsonrpc: '2.0', id: input.id, result: `0x${(420420417).toString(16)}` }, headers });
  });
}
// Keep request bodies, account IDs and content hashes out of test diagnostics.
// GET /auth/session is the capability probe, POST creates a signed session.
export function monitorListeningRequests(page: Page) {
  const attempts: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'OPTIONS' || (request.method() === 'GET' && path === '/api/auth/session')) return;
    if (/^\/api\/auth\/(nonce|session|renew)\b/.test(path)) attempts.push('authentication');
    if (/^\/api\/tracks\/(?:keys\/prepare|[^/]+\/(?:key-request|free-key))\b/.test(path)) attempts.push('content key');
    if (/^\/api\/(?:keys?|payments?|session|nonces?|contributions?)\b/.test(path)) attempts.push('payment or access');
  });
  return attempts;
}
