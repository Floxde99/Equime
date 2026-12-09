import request from 'supertest';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createApp } from '../app.js';
import * as mailer from '../lib/mailer.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import {
  anonymizeAccount,
  banUser,
  forgotPassword,
  resetPassword,
  unbanUser,
} from '../services/authService.js';
import { hashToken, issueTokenPair } from '../services/tokenService.js';

import { createUser, resetAuthTables, resetCoreTables, resetRateLimits } from './coreHelpers.js';

const app = createApp();
let owner, mail;
beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  owner = await createUser({ email: 'recovery-fictif@test.fr' });
  // Seule la sortie mail est interceptée : le token, les verrous et les écritures SQL sont réels.
  mail = vi.spyOn(mailer, 'sendPasswordResetEmail').mockResolvedValue(undefined);
});
afterEach(async () => {
  await redis.del(`blacklist:user:${owner.id}`);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

const tokenFromMail = () => {
  const { hash } = new URL(mail.mock.calls.at(-1)[0].resetUrl);
  return new URLSearchParams(hash.slice(1)).get('token');
};

/** Maintenir un verrou SQL réel pendant que la demande attend, sans mock du client Prisma. */
async function holdAccount() {
  let release, ready, failed;
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve, reject) => {
    ready = resolve;
    failed = reject;
  });
  const done = prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${owner.id} FOR UPDATE`;
      const [row] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
      ready({ tx, pid: row.pid });
      await wait;
    },
    { timeout: 15000 }
  );
  done.catch(failed);
  return {
    ...(await started),
    finish: async () => {
      release();
      await done;
    },
  };
}

async function waitForBlocked(pid) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const [row] = await prisma.$queryRaw`
      SELECT count(*)::int AS total FROM pg_stat_activity
      WHERE ${pid} = ANY(pg_blocking_pids(pid))`;
    if (row.total > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('La demande ne s’est pas placée derrière le verrou du compte');
}

it.each(['missing', 'banned', 'erased'])(
  'répond sans jeton et sans email pour un compte indisponible : %s',
  async (state) => {
    if (state === 'banned') await banUser(owner.id);
    if (state === 'erased') await anonymizeAccount(owner.id);
    const email =
      state === 'missing'
        ? 'absent-fictif@test.fr'
        : state === 'erased'
          ? `deleted-${owner.id}@anonymized.local`
          : owner.email;
    const result = await request(app).post('/api/v1/auth/forgot-password').send({ email });
    expect(result.status).toBe(200);
    const missing = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'absent-comparaison@test.fr' });
    expect(result.body).toEqual(missing.body);
    expect(await prisma.passwordResetToken.count()).toBe(0);
    expect(mail).not.toHaveBeenCalled();
  }
);

it('le lien réellement généré change le mot de passe et révoque les sessions antérieures', async () => {
  const session = await issueTokenPair(owner);
  await forgotPassword(owner.email);
  expect(mail).toHaveBeenCalledTimes(1);
  const token = tokenFromMail();
  const record = await prisma.passwordResetToken.findUniqueOrThrow({
    where: { tokenHash: hashToken(token) },
  });
  expect(record.userId).toBe(owner.id);
  expect(record.usedAt).toBeNull();
  expect(record.expiresAt > new Date()).toBe(true);
  await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token, password: 'NouveauMotDePasse123' })
    .expect(200);
  await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${session.accessToken}`)
    .expect(401);
  await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token, password: 'AutreMotDePasse123' })
    .expect(400);
});

it.each(['erased', 'banned', 'version'])(
  'relit l’état après le verrou et abandonne une demande devenue obsolète : %s',
  async (state) => {
    const lock = await holdAccount();
    const pending = forgotPassword(owner.email);
    // Installer immédiatement les deux handlers pour ne pas laisser une rejection non observée.
    const outcome = pending.then(
      () => null,
      (error) => error
    );
    try {
      await waitForBlocked(lock.pid);
      await lock.tx.user.update({
        where: { id: owner.id },
        data: {
          ...(state === 'erased'
            ? { anonymizedAt: new Date(), email: `deleted-${owner.id}@anonymized.local` }
            : {}),
          ...(state === 'banned' ? { banned: true } : {}),
          sessionVersion: { increment: 1 },
        },
      });
    } finally {
      await lock.finish();
      await outcome;
    }
    expect(await outcome).toBeNull();
    expect(await prisma.passwordResetToken.count()).toBe(0);
    expect(mail).not.toHaveBeenCalled();
  }
);

it('une suppression concurrente réelle ne laisse aucun jeton de récupération', async () => {
  const results = await Promise.allSettled([
    forgotPassword(owner.email),
    anonymizeAccount(owner.id),
  ]);
  expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
  expect(
    (await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).anonymizedAt
  ).not.toBeNull();
  expect(await prisma.passwordResetToken.count()).toBe(0);
});

it('une suspension annule aussi les anciens liens après réactivation', async () => {
  await forgotPassword(owner.email);
  const oldToken = tokenFromMail();
  await banUser(owner.id);
  await unbanUser(owner.id);
  await expect(
    resetPassword({ token: oldToken, password: 'NouveauMotDePasse123' })
  ).rejects.toMatchObject({ statusCode: 400 });
  await forgotPassword(owner.email);
  await expect(
    resetPassword({ token: tokenFromMail(), password: 'NouveauMotDePasse123' })
  ).resolves.toBeUndefined();
});

it('l’échec SQL de révocation annule suspension et invalidation des liens ensemble', async () => {
  await prisma.user.update({ where: { id: owner.id }, data: { sessionVersion: 2147483647 } });
  const session = await issueTokenPair(owner);
  await forgotPassword(owner.email);
  await expect(banUser(owner.id)).rejects.toThrow();
  const stored = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
  expect(stored).toMatchObject({ banned: false, bannedAt: null, sessionVersion: 2147483647 });
  expect(await prisma.passwordResetToken.count({ where: { usedAt: null } })).toBe(1);
  expect(
    (
      await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashToken(session.refreshToken) },
      })
    ).revokedAt
  ).toBeNull();
});

it('une ancienne clé Redis de suspension ne réactive pas le blocage après réactivation SQL', async () => {
  const before = await issueTokenPair(owner);
  await redis.set(`blacklist:user:${owner.id}`, '1', 'EX', 60);
  await banUser(owner.id);
  await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${before.accessToken}`)
    .expect(401);
  await unbanUser(owner.id);
  const after = await issueTokenPair(owner);
  await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${after.accessToken}`)
    .expect(200);
  await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${before.accessToken}`)
    .expect(401);
});

it.each(['ban', 'unban'])(
  'un compte effacé ne peut plus être administrativement réactivé ou suspendu : %s',
  async (operation) => {
    await anonymizeAccount(owner.id);
    await expect(
      operation === 'ban' ? banUser(owner.id) : unbanUser(owner.id)
    ).rejects.toMatchObject({ statusCode: 409 });
  }
);

it.each(['known', 'unknown'])(
  'borne les demandes d’un même email sur plusieurs IP sans conserver cet email dans la clé : %s',
  async (state) => {
    const proxyApp = createApp();
    // Un proxy de test explicite transmet des IP réservées à la documentation, sans trafic externe.
    proxyApp.set('trust proxy', 1);
    const email = state === 'known' ? owner.email : 'absent-fictif@test.fr';
    for (let index = 0; index < 5; index++) {
      await request(proxyApp)
        .post('/api/v1/auth/forgot-password')
        .set('X-Forwarded-For', `198.51.100.${index + 1}`)
        .send({ email: index % 2 === 0 ? `  ${email.toUpperCase()}  ` : email })
        .expect(200);
    }
    const refused = await request(proxyApp)
      .post('/api/v1/auth/forgot-password')
      .set('X-Forwarded-For', '198.51.100.10')
      .send({ email });
    expect(refused.status).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(mail.mock.calls.length).toBe(state === 'known' ? 5 : 0);
    expect(await prisma.passwordResetToken.count()).toBe(state === 'known' ? 5 : 0);
    const keys = await redis.keys('rl:forgot-account:*');
    expect(keys).toHaveLength(1);
    expect(keys[0].includes(email)).toBe(false);
    expect(await redis.ttl(keys[0])).toBeGreaterThan(0);
  }
);
