import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:5354';

// Isolated developer fixture. Do not reuse a Studio with real services.
export default defineConfig({
  testDir: './e2e',
  testMatch: 'studio-funding.pilot.ts',
  timeout: 60000,
  use: { baseURL: origin, serviceWorkers: 'block', screenshot: 'only-on-failure' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5354 --strictPort',
    url: origin,
    reuseExistingServer: false,
    env: {
      VITE_DOTIFY_ARTIST_FUNDING_REHEARSAL: 'true',
      VITE_E2E_ARTIST_PUBLISH: 'true',
      VITE_ETH_RPC_URL: origin + '/funding-rpc',
      VITE_DOTIFY_API_URL: '',
      VITE_DOTIFY_HOST_MODE: 'off',
      VITE_SIGNAL_URL: origin
    }
  }
});
