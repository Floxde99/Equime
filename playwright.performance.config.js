import process from 'node:process';

import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './playwright/performance',
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: 'list',
  outputDir: 'test-results/performance',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  },
});
