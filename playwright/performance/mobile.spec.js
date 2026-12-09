import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { URL } from 'node:url';

import { expect, test } from '../e2e/fixtures.js';

const network = {
  offline: false,
  latency: 150,
  downloadThroughput: 200_000,
  uploadThroughput: 93_750,
};

async function measure(page, ready, action, includeDocument = false) {
  await page.evaluate(() => performance.clearResourceTimings());
  const started = performance.now();
  await action();
  await expect(ready).toBeVisible({ timeout: 20_000 });
  const visibleMs = Math.round(performance.now() - started);
  await page.waitForLoadState('networkidle');
  const resources = await page.evaluate((documentRequest) => {
    const entries = performance.getEntriesByType('resource');
    if (documentRequest) entries.push(...performance.getEntriesByType('navigation'));
    const resources = entries.reduce(
      (totals, entry) => {
        const url = new globalThis.URL(entry.name);
        if (url.origin !== globalThis.location.origin) return totals;
        const kind = url.pathname.endsWith('.js')
          ? 'js'
          : url.pathname.startsWith('/api/')
            ? 'api'
            : 'other';
        totals.requests++;
        totals.transferBytes += entry.transferSize;
        totals.bytesByKind[kind] += entry.transferSize;
        if (entry.transferSize === 0 && entry.decodedBodySize > 0) totals.cacheHits++;
        if (url.pathname.startsWith('/assets/') && entry.transferSize > 0) {
          totals.largestAssets.push({ path: url.pathname, transferBytes: entry.transferSize });
        }
        return totals;
      },
      {
        requests: 0,
        transferBytes: 0,
        cacheHits: 0,
        bytesByKind: { js: 0, api: 0, other: 0 },
        largestAssets: [],
      }
    );
    resources.largestAssets.sort((a, b) => b.transferBytes - a.transferBytes);
    resources.largestAssets = resources.largestAssets.slice(0, 5);
    return resources;
  }, includeDocument);
  return { visibleMs, ...resources };
}

test('mesure la vitrine et le planning de la famille sur un réseau mobile simulé', async ({
  page,
  context,
  browser,
}, testInfo) => {
  expect(new URL(testInfo.project.use.baseURL).hostname).toBe('127.0.0.1');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', network);
  const home = page.getByRole('heading', { level: 1 });
  const coldPublic = await measure(page, home, () => page.goto('/'), true);
  const warmPublic = await measure(page, home, () => page.reload(), true);

  await page.goto('/login');
  await page.getByLabel('Email').fill('lina@equime.local');
  await page.getByLabel('Mot de passe').fill('Equime!2026');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Bonjour, Lina/ })).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForLoadState('networkidle');
  const openNavigation = () => page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  const link = (name) =>
    page
      .getByRole('navigation', { name: 'Navigation famille' })
      .getByRole('link', { name, exact: true });
  const calendar = page.getByRole('group', { name: 'Filtre du planning' });
  await openNavigation();
  const firstPlanning = await measure(page, calendar, () => link('Réservations').click());
  await openNavigation();
  await link('Accueil').click();
  await expect(page.getByRole('heading', { name: /Bonjour, Lina/ })).toBeVisible();
  await openNavigation();
  const repeatPlanning = await measure(page, calendar, () => link('Réservations').click());

  expect(coldPublic.transferBytes).toBeGreaterThan(0);
  expect(firstPlanning.bytesByKind.js).toBeGreaterThan(0);
  await writeFile(
    testInfo.outputPath('mobile-measurement.json'),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        chromium: browser.version(),
        viewport: page.viewportSize(),
        network,
        coldPublic,
        warmPublic,
        firstPlanning,
        repeatPlanning,
      },
      null,
      2
    ) + '\n'
  );
});
