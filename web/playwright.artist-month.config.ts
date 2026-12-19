import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'artist-month.pilot.ts',
  timeout: 60000,
  use: { baseURL: 'http://127.0.0.1:5274', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run dev:artist-month', url: 'http://127.0.0.1:5274', reuseExistingServer: !process.env.CI }
});
