import process from 'node:process';

import { defineConfig } from '@playwright/test';

const acceptance = process.env.EQUIME_ACCEPTANCE_REHEARSAL === '1';
const outputDir = acceptance ? 'test-results/acceptance-isolated' : 'test-results/seeded-isolated';

export default defineConfig({
  testDir: './playwright/e2e',
  testMatch: acceptance ? '**/acceptance-*.spec.js' : '**/*.spec.js',
  testIgnore: acceptance ? [] : ['**/acceptance-*.spec.js'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list'], ['json', { outputFile: `${outputDir}/report.json` }]],
  outputDir,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:55173',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
