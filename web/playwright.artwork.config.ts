import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'artwork-delivery.pilot.ts',
  workers: 1,
  timeout: 30000,
  retries: 0,
  outputDir: '.data/artwork-results',
  reporter: [['list'], ['json', { outputFile: '.data/artwork-report.json' }]],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5328 --strictPort',
    url: 'http://127.0.0.1:5328',
    reuseExistingServer: false,
    env: {
      VITE_DOTIFY_API_URL: 'http://127.0.0.1:5329',
      VITE_DOTIFY_HOST_MODE: 'off',
      VITE_DOTIFY_RUNTIME_ADAPTER: 'viem',
      VITE_DOTIFY_MEDIA_EDGE_URL: '',
      VITE_PINATA_GATEWAY: 'https://second.invalid',
      VITE_IPFS_READ_GATEWAYS: 'https://first.invalid'
    }
  },
  use: { baseURL: 'http://127.0.0.1:5328', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, trace: 'retain-on-failure' },
  projects: (['chromium', 'webkit'] as const).map(browserName => ({ name: browserName, use: { browserName } }))
});
