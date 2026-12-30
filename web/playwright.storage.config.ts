import { defineConfig } from '@playwright/test';
import base from './playwright.compact.config';

const servers = base.webServer;
if (!Array.isArray(servers) || servers.length !== 3) throw Error('The local compact test servers are required');
export default defineConfig({
  ...base,
  testMatch: 'storage-comparison.pilot.ts',
  reporter: [['list'], ['json', { outputFile: '.data/storage-comparison.json' }]],
  outputDir: './.data/storage-comparison-results',
  webServer: [{ ...servers[0], command: servers[0].command + ' --compare-storage' }, ...servers.slice(1)]
});
