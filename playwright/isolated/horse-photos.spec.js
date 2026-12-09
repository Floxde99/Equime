import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import process from 'node:process';

import { expect, test } from '@playwright/test';
import { Redis } from 'ioredis';

if (
  process.env.DATABASE_URL !==
    'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test' ||
  process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1'
)
  throw new Error('Photos : services isolés exigés');
const { prisma } = await import('../../apps/api/src/lib/prisma.js');
const { hashPassword } = await import('../../apps/api/src/lib/passwords.js');
const { resolveStoredFilePath, deleteStoredFile } =
  await import('../../apps/api/src/lib/uploads.js');
const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const paths = new Set();
let admin, horse;
test.beforeAll(async () => {
  const tag = randomUUID();
  admin = await prisma.user.create({
    data: {
      email: `horse-photo-${tag}@browser-test.local`,
      passwordHash: await hashPassword('MotDePasse123'),
      firstName: 'Admin',
      lastName: 'Synthétique',
      role: 'admin',
    },
  });
  horse = await prisma.horse.create({ data: { name: `Photo synthétique ${tag}` } });
  await prisma.horseHealthLog.create({
    data: {
      horseId: horse.id,
      authorId: admin.id,
      type: 'observation',
      notes: 'Observation fictive conservée pour la recette.',
      occurredAt: new Date(),
    },
  });
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
});
test.afterAll(async () => {
  if (horse) {
    const stored = await prisma.horse.findUnique({ where: { id: horse.id } });
    if (stored?.photoUrl) paths.add(stored.photoUrl);
    await prisma.horseHealthLog.deleteMany({ where: { horseId: horse.id } });
    await prisma.horse.deleteMany({ where: { id: horse.id } });
  }
  for (const path of paths) await deleteStoredFile(path);
  if (admin) {
    await prisma.refreshToken.deleteMany({ where: { userId: admin.id } });
    await prisma.user.deleteMany({ where: { id: admin.id } });
  }
  await prisma.$disconnect();
  redis.disconnect();
});

test('la fiche signale les erreurs photo, conserve le portrait, permet de reprendre et protège le suivi du cheval', async ({
  page,
}, testInfo) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(admin.email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Vue d'ensemble", exact: true })).toBeVisible();
  await page.goto(`/admin/cavalerie/${horse.id}`);
  await expect(page.getByRole('heading', { name: horse.name, exact: true })).toBeVisible();
  const minimum = page.getByLabel('Niveau minimum', { exact: true });
  const maximum = page.getByLabel('Niveau maximum', { exact: true });
  const maximumLoad = page.getByLabel('Charge max (heures / semaine)', { exact: true });
  const save = page.getByRole('button', { name: 'Enregistrer la fiche', exact: true });
  await maximum.selectOption('galop_2');
  await minimum.selectOption('galop_3');
  await save.click();
  await expect(minimum).toBeFocused();
  await expect(minimum).toHaveAttribute('aria-invalid', 'true');
  await expect(minimum).toHaveAccessibleDescription(
    'Le niveau minimum ne peut pas dépasser le niveau maximum'
  );
  await expect(maximum).not.toHaveAttribute('aria-invalid', 'true');

  await minimum.selectOption(horse.minLevel);
  await maximum.selectOption(horse.maxLevel);
  await maximumLoad.fill('0');
  await save.click();
  await expect(maximumLoad).toBeFocused();
  await expect(maximumLoad).toHaveAccessibleDescription(
    'Saisissez une charge supérieure à 0 et au plus égale à 40 heures.'
  );
  expect(
    (await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } })).maxWeeklyLoadHours
  ).toBe(horse.maxWeeklyLoadHours);

  await maximumLoad.fill(String(horse.maxWeeklyLoadHours));
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'Fiche enregistrée.' })).toBeVisible();
  await expect(maximumLoad).not.toHaveAttribute('aria-invalid', 'true');
  let rejectNext = true,
    releaseFailure;
  const held = new Promise((resolve) => {
    releaseFailure = resolve;
  });
  await page.route(`**/api/v1/horses/${horse.id}/photo`, async (route) => {
    if (rejectNext && route.request().method() === 'POST') {
      rejectNext = false;
      await held;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Indisponibilité synthétique des photos. Réessayez.',
          },
        }),
      });
    } else await route.continue();
  });
  const input = page.locator('input[type="file"]');
  const file = { name: 'portrait-synthetique.png', mimeType: 'image/png', buffer: image };
  await input.setInputFiles(file);
  await expect(input).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Supprimer ce cheval', exact: true })
  ).toBeDisabled();
  releaseFailure();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Indisponibilité synthétique' })
  ).toBeVisible();
  await expect(input).toBeEnabled();
  const upload = () =>
    page.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/v1/horses/${horse.id}/photo`) && res.request().method() === 'POST'
    );
  let response = upload();
  await input.setInputFiles(file);
  expect((await response).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: 'Photo enregistrée.' })).toBeVisible();
  let stored = await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } });
  const first = stored.photoUrl;
  paths.add(first);
  const portrait = page.locator('img[src^="blob:"]');
  await expect
    .poll(() => portrait.evaluate((element) => element.complete && element.naturalWidth > 0))
    .toBe(true);
  await page.reload();
  await expect(page.getByLabel('Remplacer', { exact: true })).toBeEnabled();
  await expect
    .poll(() => portrait.evaluate((element) => element.complete && element.naturalWidth > 0))
    .toBe(true);
  const oldObjectUrl = await portrait.getAttribute('src');
  response = upload();
  await input.setInputFiles(file);
  expect((await response).status()).toBe(200);
  stored = await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } });
  paths.add(stored.photoUrl);
  expect(stored.photoUrl).not.toBe(first);
  await expect(portrait).not.toHaveAttribute('src', oldObjectUrl);
  await expect
    .poll(() => portrait.evaluate((element) => element.complete && element.naturalWidth > 0))
    .toBe(true);
  const replacementObjectUrl = await portrait.getAttribute('src');
  const isObjectUrlReachable = (url) =>
    page.evaluate(
      (source) =>
        globalThis.fetch(source).then(
          (response) => response.ok,
          () => false
        ),
      url
    );
  expect(await isObjectUrlReachable(oldObjectUrl)).toBe(false);
  expect(
    await access(resolveStoredFilePath(first)).then(
      () => true,
      () => false
    )
  ).toBe(false);
  await page.getByRole('button', { name: 'Supprimer ce cheval', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('suivi conservé');
  expect(await dialog.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    await dialog.evaluate((element) => element.clientWidth)
  );
  expect(await prisma.horse.count({ where: { id: horse.id } })).toBe(1);
  expect(await prisma.horseHealthLog.count({ where: { horseId: horse.id } })).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('photo-suivi-conserve.png') });
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  const removed = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/v1/horses/${horse.id}/photo`) && res.request().method() === 'DELETE'
  );
  await page.getByRole('button', { name: 'Retirer', exact: true }).click();
  expect((await removed).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: 'Photo retirée.' })).toBeVisible();
  await expect(page.getByLabel('Ajouter une photo', { exact: true })).toBeEnabled();
  await expect(portrait).toHaveCount(0);
  expect(await isObjectUrlReachable(replacementObjectUrl)).toBe(false);
  expect((await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } })).photoUrl).toBeNull();
  for (const path of paths)
    expect(
      await access(resolveStoredFilePath(path)).then(
        () => true,
        () => false
      )
    ).toBe(false);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
});
