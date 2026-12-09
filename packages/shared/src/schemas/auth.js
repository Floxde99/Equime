/**
 * Schémas Zod du module authentification — source unique de vérité :
 * validés côté API (middleware validate) ET côté front (react-hook-form).
 */
import { z } from 'zod';

/** Politique de mot de passe (affichée telle quelle sous les champs). */
export const PASSWORD_POLICY =
  'Au moins 12 caractères, dont une majuscule, une minuscule et un chiffre.';

export const passwordSchema = z
  .string()
  .min(12, PASSWORD_POLICY)
  .regex(/[a-z]/, PASSWORD_POLICY)
  .regex(/[A-Z]/, PASSWORD_POLICY)
  .regex(/[0-9]/, PASSWORD_POLICY);

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Adresse email invalide'));

const firstNameSchema = z.string().trim().min(1, 'Le prénom est requis').max(80);
const lastNameSchema = z.string().trim().min(1, 'Le nom est requis').max(80);
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 .-]{6,20}$/, 'Numéro de téléphone invalide');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  firstName: firstNameSchema,
  lastName: lastNameSchema,
  phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
});

/**
 * Adresse postale de facturation, sauf opposition explicite du particulier.
 * Une chaîne vide efface l'adresse.
 */
const addressSchema = z
  .string()
  .trim()
  .max(300, 'Adresse trop longue')
  .transform((value) => value || null);

/** Édition du profil connecté (Excel 3.1) — prénom, nom, téléphone, adresse. */
export const updateMeSchema = z.object({
  firstName: firstNameSchema,
  lastName: lastNameSchema,
  phone: phoneSchema
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  address: addressSchema.nullable().optional(),
  billingAddressOpposed: z.boolean().optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Le mot de passe est requis'),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Jeton manquant'),
  password: passwordSchema,
});

/** Confirmation d'interface : le contrat API reste token + password. */
export const resetPasswordFormSchema = resetPasswordSchema
  .extend({ confirmPassword: z.string().min(1, 'Confirmez le nouveau mot de passe') })
  .refine((value) => value.password === value.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Les mots de passe ne correspondent pas',
  });

/** Confirmation explicite pour la suppression de compte (US-1.6). */
export const deleteAccountSchema = z.object({
  confirmation: z.literal('SUPPRIMER MON COMPTE', {
    // Zod 4 : paramètre unifié `error` (remplace l'ancien `errorMap` de Zod 3)
    error: 'Saisissez exactement « SUPPRIMER MON COMPTE » pour confirmer',
  }),
});
