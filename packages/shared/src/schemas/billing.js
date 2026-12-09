/**
 * Schémas Zod — abonnements, réductions et factures (EPIC 6).
 */
import { z } from 'zod';

import { INVOICE_STATUS_VALUES } from '../constants.js';

export const invoiceIdParamSchema = z.object({
  id: z.string().min(1),
});

export const invoiceHistoryQuerySchema = z
  .object({
    before: z
      .string()
      .regex(/^[1-9]\d{0,18}$/)
      .refine((value) => value.length < 19 || value <= '9223372036854775807')
      .optional(),
  })
  .strict();

export const invoiceInstallmentParamSchema = invoiceIdParamSchema.extend({
  installmentId: z.string().min(1),
});

export const checkoutAttemptListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .strict();
export const checkoutAttemptParamSchema = z.object({ attemptId: z.uuid() });
export const checkoutAttemptRecoverySchema = z
  .object({
    sessionId: z
      .string()
      .trim()
      .regex(/^cs_[A-Za-z0-9_]+$/, 'Référence de session Stripe attendue (cs_…)')
      .max(255),
  })
  .strict();

const isoDay = z.iso
  .date('Date civile valide au format AAAA-MM-JJ')
  .transform((value) => new Date(`${value}T00:00:00.000Z`));

/** Dates civiles de Marseille ; export borné sans troncature silencieuse. */
export const financialMovementExportQuerySchema = z
  .object({
    from: z.iso
      .date()
      .min(10)
      .refine((value) => value >= '1900-01-01' && value <= '2099-12-31'),
    to: z.iso
      .date()
      .min(10)
      .refine((value) => value >= '1900-01-01' && value <= '2099-12-31'),
  })
  .strict()
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'La fin précède le début' })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) < 366 * 86400000, {
    path: ['to'],
    message: 'Choisissez au maximum 366 jours inclus',
  });

/**
 * Période d'export comptable des factures émises (bornes incluses), pour le
 * comptable du club ou sa plateforme de facturation électronique (ADR 010).
 */
export const invoiceExportQuerySchema = z
  .object({ from: isoDay, to: isoDay })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'La fin précède le début' });

const nullableDateSchema = z
  .union([z.coerce.date(), z.literal('').transform(() => undefined)])
  .optional();

export const subscriptionPlanBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Le nom est requis').max(80),
    description: z
      .string()
      .trim()
      .max(500)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    sessionsPerWeek: z.coerce.number().int().positive().max(14),
    active: z.boolean(),
  })
  .strict();

export const createSubscriptionPlanSchema = subscriptionPlanBodySchema.extend({
  active: z.boolean().default(true),
});
export const updateSubscriptionPlanSchema = subscriptionPlanBodySchema.partial();

export const discountRuleBodySchema = z.object({
  label: z.string().trim().min(1, 'Le libellé est requis').max(120),
  description: z
    .string()
    .trim()
    .max(500)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  percentage: z.coerce.number().int().min(0).max(100),
  minRiders: z.coerce.number().int().positive().max(20).optional(),
  active: z.boolean(),
});

export const createDiscountRuleSchema = discountRuleBodySchema.extend({
  active: z.boolean().default(true),
});
export const updateDiscountRuleSchema = discountRuleBodySchema.partial();

export const invoiceItemInputSchema = z.object({
  label: z.string().trim().min(1, 'Le libellé est requis').max(200),
  quantity: z.coerce.number().int().positive().max(999).default(1),
  unitCents: z.coerce.number().int().min(0).max(2147483647),
});

export const createInvoiceSchema = z
  .object({
    familyId: z.string().min(1),
    dueAt: nullableDateSchema,
    items: z.array(invoiceItemInputSchema).min(1, 'Ajoutez au moins une prestation').max(100),
  })
  .strict()
  .refine(
    (input) =>
      input.items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0) <= 2147483647,
    {
      path: ['items'],
      message: 'Le montant total dépasse la limite de facturation',
    }
  );

export const updateInvoiceStatusSchema = z.object({
  status: z.enum(INVOICE_STATUS_VALUES),
});

export const familyIdParamSchema = z.object({
  id: z.string().min(1),
});
