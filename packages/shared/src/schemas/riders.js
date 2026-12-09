/**
 * Schémas Zod — cavaliers et documents (EPIC 2).
 */
import { z } from 'zod';

import { AFFINITY_TYPE_VALUES, DOCUMENT_STATUS_VALUES, RIDER_LEVEL_VALUES } from '../constants.js';

const riderLevelSchema = z.enum(RIDER_LEVEL_VALUES);

// Valider le calendrier avant conversion : Date seule normalise notamment le 30 février.
const inputDateSchema = z
  .union([z.date(), z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => (value instanceof Date ? value : new Date(value)));

/** Date de fin de validité d'un document (certificat / licence) — jour UTC. */
export const documentExpiresAtSchema = inputDateSchema;

export const riderIdParamSchema = z.object({
  id: z.string().min(1),
});

export const createRiderSchema = z.object({
  firstName: z.string().trim().min(1, 'Le prénom est requis').max(80),
  lastName: z.string().trim().min(1, 'Le nom est requis').max(80),
  birthdate: inputDateSchema,
  level: riderLevelSchema.default('initiation'),
  // Optionnel et sans format imposé : les numéros de licence FFE varient
  // selon les clubs et les années d'émission, une contrainte de format
  // rejetterait des numéros valides.
  licenseNumber: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((value) => value || undefined),
});

export const updateRiderSchema = createRiderSchema.partial();

/**
 * Seule la licence se téléverse : le certificat médical n'est jamais stocké
 * (minimisation des données de santé, ADR 010) — voir `medicalDeclarationSchema`.
 */
export const documentTypeParamSchema = z.object({
  id: z.string().min(1),
  docType: z.enum(['license']),
});

/** Champs multipart hors fichier (validés après multer). */
export const documentUploadFieldsSchema = z.object({
  expiresAt: documentExpiresAtSchema,
});

/**
 * Attestation sur l'honneur de la famille : certificat médical de non
 * contre-indication (majeur) ou questionnaire de santé (mineur). Le club
 * vérifie l'original avant de valider.
 */
export const medicalDeclarationSchema = z.object({
  attestation: z.literal(true, { error: 'L’attestation sur l’honneur est requise' }),
  expiresAt: documentExpiresAtSchema,
});

export const upsertAffinitySchema = z.object({
  affinity: z.enum(AFFINITY_TYPE_VALUES),
});

export const affinityHorseParamSchema = z.object({
  id: z.string().min(1),
  horseId: z.string().min(1),
});

/** Réponse publique d'un cavalier (sans données sensibles inutiles). */
export const riderPublicSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  birthdate: z.coerce.date().nullable(),
  level: riderLevelSchema,
  medicalCertificateStatus: z.enum(DOCUMENT_STATUS_VALUES),
  medicalCertificateRejectionReason: z.string().nullable().optional(),
  medicalCertificateExpiresAt: z.coerce.date().nullable().optional(),
  licenseStatus: z.enum(DOCUMENT_STATUS_VALUES),
  licenseRejectionReason: z.string().nullable().optional(),
  licenseExpiresAt: z.coerce.date().nullable().optional(),
  licenseNumber: z.string().nullable().optional(),
  medicalDeclaredAt: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
