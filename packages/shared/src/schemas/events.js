/**
 * Schémas Zod — événements et inscriptions.
 */
import { z } from 'zod';

import { EVENT_TYPE_VALUES } from '../constants.js';
import { eventWorkSlots } from '../eventWork.js';

export const eventIdParamSchema = z.object({
  id: z.string().min(1),
});

export const eventRegistrationIdParamSchema = z.object({
  id: z.string().min(1),
  registrationId: z.string().min(1),
});

const eventBodySchema = z.object({
  title: z.string().trim().min(1, 'Le titre est requis').max(120),
  description: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  type: z.enum(EVENT_TYPE_VALUES),
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  dailyWorkPeriods: z
    .array(
      z.object({
        start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horaire invalide'),
        end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horaire invalide'),
      })
    )
    .max(4)
    .optional(),
  capacity: z.coerce.number().int().positive().max(200),
  priceCents: z.coerce.number().int().min(0).max(1_000_000),
  location: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  instructorId: z
    .string()
    .trim()
    .min(1, 'Choisissez un moniteur')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  spaceId: z
    .string()
    .trim()
    .min(1, 'Choisissez un espace')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
});

/** @param {z.infer<typeof eventBodySchema>} data @param {import('zod').RefinementCtx} ctx */
function validateEventBody(data, ctx, allowUnknown = false) {
  if (data.endAt <= data.startAt) {
    ctx.addIssue({ code: 'custom', message: 'La fin doit être après le début', path: ['endAt'] });
  }
  try {
    eventWorkSlots(data, { allowUnknown });
  } catch (error) {
    ctx.addIssue({ code: 'custom', message: error.message, path: ['dailyWorkPeriods'] });
  }
}

export const createEventSchema = eventBodySchema
  .extend({ priceCents: eventBodySchema.shape.priceCents.default(0) })
  .superRefine((data, ctx) => {
    validateEventBody(data, ctx);
    if (data.type === 'stage') {
      for (const field of ['instructorId', 'spaceId'])
        if (!data[field])
          ctx.addIssue({
            code: 'custom',
            message:
              field === 'instructorId'
                ? 'Choisissez le moniteur du stage'
                : 'Choisissez l’espace du stage',
            path: [field],
          });
    }
  });

export const eventStateSchema = eventBodySchema.superRefine((data, ctx) =>
  validateEventBody(data, ctx, true)
);

export const updateEventSchema = eventBodySchema.partial().superRefine((data, ctx) => {
  if (data.startAt && data.endAt && data.endAt <= data.startAt) {
    ctx.addIssue({ code: 'custom', message: 'La fin doit être après le début', path: ['endAt'] });
  }
});

export const eventRegistrationSchema = z.object({
  riderId: z.string().min(1),
  force: z.boolean().optional(),
  expectedPriceCents: z.number().int().min(0).max(1_000_000).optional(),
});

export const recordStageRefundSchema = z.object({
  reference: z.string().trim().min(3, 'La référence du remboursement est requise').max(120),
  occurredOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((value) => {
      const date = new Date(value);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }, 'Date de remboursement invalide'),
  confirmed: z.literal(true, { error: 'Confirmez que le remboursement a réellement été effectué' }),
});
