import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './playwright/isolated',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 30000,
  reporter: [['list'], ['json', { outputFile: 'test-results/isolated/report.json' }]],
  outputDir: 'test-results/isolated',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:55173',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    screenshot: 'only-on-failure',
    // Conserver DOM/réseau/sources sans enregistrer continuellement le film JPEG.
    // Les captures explicites et celles d'échec restent disponibles.
    trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true },
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    {
      name: 'mobile',
      use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    },
  ],
});
