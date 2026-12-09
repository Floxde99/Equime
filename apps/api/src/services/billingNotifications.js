import { NOTIFICATION_TYPES } from '@equime/shared';

import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { buildSimpleNotificationEmail, sendTransactionalEmailOrThrow } from '../lib/mailer.js';
import { prisma } from '../lib/prisma.js';

const { INVOICE_CREATED, INVOICE_REMINDER, PAYMENT_CONFIRMED } = NOTIFICATION_TYPES;
const TITLES = {
  [INVOICE_CREATED]: 'Nouvelle facture disponible',
  [INVOICE_REMINDER]: 'Relance de facture',
  [PAYMENT_CONFIRMED]: 'Paiement confirmé',
};
const MAX_ATTEMPTS = 8;
const CLAIM_MS = 120_000;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export async function lockInvoiceRecipient(tx, invoiceId, expectedUserId = null) {
  await tx.$queryRaw`
    SELECT recipient.id FROM "invoices" invoice
    JOIN "families" family ON family.id = invoice."familyId"
    JOIN "users" recipient ON recipient.id = family."userId"
    WHERE invoice.id = ${invoiceId} AND (${expectedUserId}::text IS NULL OR recipient.id = ${expectedUserId})
    FOR KEY SHARE OF recipient`;
}

export async function lockNotificationRecipient(tx, userId) {
  const [recipient] = await tx.$queryRaw`
    SELECT id FROM "users" WHERE id = ${userId} AND "anonymizedAt" IS NULL FOR KEY SHARE`;
  return Boolean(recipient);
}

export async function recordBillingNotification(tx, { invoiceId, userId, type, body }) {
  if (!(await lockNotificationRecipient(tx, userId))) return;
  const preference = await tx.notificationPreference.findUnique({
    where: { userId_type: { userId, type } },
    select: { inAppEnabled: true, emailEnabled: true },
  });
  if (preference?.inAppEnabled !== false) {
    await tx.notification.create({
      data: { userId, type, title: TITLES[type], body, linkUrl: '/app/factures' },
    });
  }
  if (preference?.emailEnabled !== false) {
    await tx.billingEmail.create({ data: { invoiceId, userId, type, body } });
  }
}

function buildBillingEmail({ type, body, number, totalCents, email, firstName }) {
  const subject = {
    [INVOICE_CREATED]: `Facture ${number} disponible`,
    [INVOICE_REMINDER]: `Relance facture ${number}`,
    [PAYMENT_CONFIRMED]: `Paiement confirmé ${number}`,
  }[type];
  const paragraphs = {
    [INVOICE_CREATED]: [
      `La facture ${number} est disponible dans votre espace Equime.`,
      `Montant : ${(totalCents / 100).toFixed(2)} €.`,
    ],
    [INVOICE_REMINDER]: [body, 'Merci de régulariser la situation depuis votre espace client.'],
    [PAYMENT_CONFIRMED]: [body],
  }[type];
  return {
    to: email,
    ...buildSimpleNotificationEmail({
      firstName,
      subject: `Equime — ${subject}`,
      paragraphs,
    }),
  };
}

async function findDelivery(id, attempts) {
  const [delivery] = await prisma.$queryRaw`
    SELECT task.type::text AS type, task.body, invoice.number, invoice."totalCents",
      recipient.email, recipient."firstName"
    FROM "billing_emails" task
    JOIN "invoices" invoice ON invoice.id = task."invoiceId"
    JOIN "families" family ON family.id = invoice."familyId" AND family."userId" = task."userId"
    JOIN "users" recipient ON recipient.id = task."userId"
    LEFT JOIN "notification_preferences" preference
      ON preference."userId" = task."userId" AND preference.type = task.type
    WHERE task.id = ${id} AND task.attempts = ${attempts} AND recipient."anonymizedAt" IS NULL
      AND preference."emailEnabled" IS DISTINCT FROM false
      AND (task.type <> 'invoice_created' OR invoice.status <> 'cancelled')
      AND (task.type <> 'invoice_reminder' OR invoice.status IN ('sent', 'overdue'))`;
  return delivery;
}

export async function processPendingBillingEmails({
  shouldStop = () => false,
  now = () => new Date(),
  send = sendTransactionalEmailOrThrow,
} = {}) {
  if (env.NODE_ENV === 'production' && !env.SENDGRID_API_KEY) return;
  for (let index = 0; index < 10 && !shouldStop(); index += 1) {
    const current = now();
    const [claim] = await prisma.$queryRaw`
      WITH candidate AS (
        SELECT id FROM "billing_emails"
        WHERE "failedAt" IS NULL AND "nextAttemptAt" <= ${current}
          AND "createdAt" >= ${new Date(current.getTime() - RETENTION_MS)}
        ORDER BY "nextAttemptAt", id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      UPDATE "billing_emails" AS email
      SET attempts = email.attempts + 1, "nextAttemptAt" = ${new Date(current.getTime() + CLAIM_MS)}
      FROM candidate WHERE email.id = candidate.id
      RETURNING email.id, email.attempts`;
    if (!claim) return;
    const { id, attempts } = claim;
    const where = { id, attempts };
    let failure = attempts > MAX_ATTEMPTS;
    if (!failure) {
      const delivery = await findDelivery(id, attempts);
      if (delivery) {
        try {
          await send(buildBillingEmail(delivery));
        } catch {
          failure = true;
        }
      }
    }
    if (!failure) {
      await prisma.billingEmail.deleteMany({ where });
    } else if (attempts >= MAX_ATTEMPTS) {
      const { count } = await prisma.billingEmail.updateMany({ where, data: { failedAt: now() } });
      if (count)
        logger.error({ id, attempts }, 'Avis financier non transmis après plusieurs tentatives');
    } else {
      await prisma.billingEmail.updateMany({
        where,
        data: { nextAttemptAt: new Date(now().getTime() + 30_000 * 2 ** (attempts - 1)) },
      });
    }
  }
}

export async function purgeExpiredBillingEmails() {
  return prisma.billingEmail.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } },
  });
}
