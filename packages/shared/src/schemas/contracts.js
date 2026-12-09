import { z } from 'zod';

const selectionSchema = z.object({
  riderId: z.string().min(1, 'Le cavalier est requis'),
  offerId: z.string().min(1, 'La formule saisonnière est requise'),
  paymentCount: z.union([z.literal(1), z.literal(3), z.literal(10)]),
});

export const riderContractQuoteSchema = z.object({
  seasonId: z.string().min(1, 'La saison est requise'),
  selections: z
    .array(selectionSchema)
    .min(1, 'Sélectionnez au moins un cavalier')
    .max(20)
    .refine(
      (selections) =>
        new Set(selections.map((selection) => selection.riderId)).size === selections.length,
      'Un seul engagement par cavalier dans cette demande'
    ),
});

export const createRiderContractsSchema = riderContractQuoteSchema.extend({
  expectedTotalCents: z.number().int().min(0).max(2147483647),
  expectedQuoteFingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/, 'Vérifiez le récapitulatif avant de confirmer'),
});
