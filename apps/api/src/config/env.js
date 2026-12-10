// @ts-check
/**
 * Configuration d'environnement validée par Zod au démarrage.
 * Toute variable manquante ou invalide provoque un crash explicite (règle n° 7).
 */
import process from 'node:process';

import { z } from 'zod';

/** Chaîne optionnelle : une valeur vide dans le .env vaut « non renseignée ». */
function optionalText() {
  return z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().optional()
  );
}

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    SENTRY_DSN: optionalText(),
    SENTRY_ENVIRONMENT: z.enum(['preproduction', 'production']).default('production'),
    SENTRY_RELEASE: optionalText(),
    LOG_LEVEL: z
      .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])
      .default('info'),
    /** Requise — aucune valeur par défaut : les identifiants ne vivent qu'en .env (règle n° 7) */
    DATABASE_URL: z.url(),
    REDIS_URL: z.url().default('redis://localhost:6379'),
    /** Origines CORS autorisées, séparées par des virgules. */
    CORS_ORIGIN: z
      .string()
      .default('http://localhost:5173')
      .transform((value) => value.split(',').map((origin) => origin.trim())),

    // --- Authentification (Phase 2) ---
    /** Secret de signature des access tokens JWT — requis, ≥ 32 caractères */
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET doit faire au moins 32 caractères'),
    /** Durée de vie de l'access token, en minutes */
    ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().positive().default(15),
    /** Durée de vie du refresh token, en jours */
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
    /** URL publique du front (liens des emails : réinitialisation de mot de passe) */
    APP_URL: z.url().default('http://localhost:5173'),

    // --- Emails (SendGrid) ---
    /** Optionnelle en dev : sans clé, les emails sont loggés au lieu d'être envoyés */
    SENDGRID_API_KEY: z.string().optional(),
    MAIL_FROM: z.email().default('no-reply@equime.local'),

    /** Répertoire de stockage des fichiers téléversés (documents cavaliers) */
    UPLOAD_DIR: z.string().default('./uploads'),

    // --- Émetteur des PDF de facture (coordonnées publiques, pas de secrets) ---
    CLUB_NAME: z.string().default('Equime'),
    CLUB_ADDRESS: z.string().default('12 chemin des Écuries, 31000 Toulouse'),
    CLUB_PHONE: z.string().default('05 61 00 00 00'),
    CLUB_EMAIL: z.string().default('contact@equime.local'),

    // --- Informations légales de l'instance (LCEN art. 1-1, RGPD art. 13) ---
    // Une instance par club : le club est éditeur et responsable de traitement,
    // le fournisseur du logiciel est son sous-traitant. Tout est public, rien de
    // secret ; une valeur vide vaut « non renseignée ».
    /** Raison sociale (défaut : CLUB_NAME) */
    CLUB_LEGAL_NAME: optionalText(),
    /** Forme juridique et capital, ex. « SAS au capital de 10 000 € » */
    CLUB_LEGAL_FORM: optionalText(),
    /** Immatriculation, ex. « RCS Toulouse 123 456 789 » ou SIRET */
    CLUB_REGISTRATION: optionalText(),
    CLUB_PUBLICATION_DIRECTOR: optionalText(),
    /** Médiateur de la consommation (Code de la consommation, L612-1) */
    CLUB_MEDIATOR: optionalText(),
    HOST_NAME: optionalText(),
    HOST_ADDRESS: optionalText(),
    HOST_PHONE: optionalText(),
    /** Fournisseur du logiciel Equime (sous-traitant RGPD du club) */
    SOFTWARE_PROVIDER: optionalText(),
    /** Instance de démonstration : pas de vente réelle, éditeur non professionnel */
    LEGAL_DEMO_INSTANCE: z.stringbool().default(false),

    // --- TVA des factures (prix saisis TTC) ---
    /** Numéro de TVA intracommunautaire du club, s'il est assujetti */
    CLUB_VAT_NUMBER: optionalText(),
    /** Taux de TVA en points de base (550 = 5,5 %, 2000 = 20 %) ; 0 = non assujetti */
    CLUB_VAT_RATE_BP: z.coerce.number().int().min(0).max(10000).default(0),
    /** Mention imprimée quand le club n'applique pas de TVA */
    CLUB_VAT_EXEMPTION_MENTION: z.string().default('TVA non applicable, article 293 B du CGI'),

    // --- Paiement Stripe (optionnel : absent → simulé en development|test uniquement) ---
    /** Clé secrète Stripe — `sk_test_…` ou `sk_live_…` (test autorisé jusqu’au go-live) */
    STRIPE_SECRET_KEY: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().optional()
    ),
    /** Secret de signature des webhooks — `whsec_…` (CLI ou Dashboard) */
    STRIPE_WEBHOOK_SECRET: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().optional()
    ),
    /** Devise ISO lowercase pour Checkout (défaut EUR) */
    STRIPE_CURRENCY: z
      .string()
      .regex(/^[a-z]{3}$/, 'STRIPE_CURRENCY doit être un code ISO à 3 lettres (ex. eur)')
      .default('eur'),
    /**
     * Stripe Connect (ADR 010) : compte Stripe du club, relié à la plateforme.
     * Renseigné, les paiements sont des « direct charges » encaissées par le club ;
     * STRIPE_SECRET_KEY est alors la clé de la plateforme, jamais celle du club.
     */
    STRIPE_CONNECTED_ACCOUNT_ID: optionalText(),
    /** Commission de la plateforme en points de base (100 = 1 %) ; 0 = aucune */
    STRIPE_APPLICATION_FEE_BPS: z.coerce.number().int().min(0).max(10000).default(0),
    STRIPE_ALLOW_LIVE_MODE: z.stringbool().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.STRIPE_SECRET_KEY) {
      if (!data.STRIPE_ALLOW_LIVE_MODE && data.STRIPE_SECRET_KEY.startsWith('sk_live_')) {
        ctx.addIssue({
          code: 'custom',
          path: ['STRIPE_SECRET_KEY'],
          message: 'Une clé Stripe de test est obligatoire sur cet environnement',
        });
      }
      if (
        !data.STRIPE_SECRET_KEY.startsWith('sk_test_') &&
        !data.STRIPE_SECRET_KEY.startsWith('sk_live_')
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['STRIPE_SECRET_KEY'],
          message: 'STRIPE_SECRET_KEY doit commencer par sk_test_ ou sk_live_',
        });
      }
      if (!data.STRIPE_WEBHOOK_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['STRIPE_WEBHOOK_SECRET'],
          message: 'STRIPE_WEBHOOK_SECRET est requis lorsque STRIPE_SECRET_KEY est défini',
        });
      }
    }
    if (data.STRIPE_WEBHOOK_SECRET && !data.STRIPE_WEBHOOK_SECRET.startsWith('whsec_')) {
      ctx.addIssue({
        code: 'custom',
        path: ['STRIPE_WEBHOOK_SECRET'],
        message: 'STRIPE_WEBHOOK_SECRET doit commencer par whsec_',
      });
    }
    if (data.STRIPE_CONNECTED_ACCOUNT_ID && !data.STRIPE_CONNECTED_ACCOUNT_ID.startsWith('acct_')) {
      ctx.addIssue({
        code: 'custom',
        path: ['STRIPE_CONNECTED_ACCOUNT_ID'],
        message: 'STRIPE_CONNECTED_ACCOUNT_ID doit commencer par acct_',
      });
    }
    if (data.STRIPE_APPLICATION_FEE_BPS > 0 && !data.STRIPE_CONNECTED_ACCOUNT_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['STRIPE_APPLICATION_FEE_BPS'],
        message: 'Une commission exige un compte connecté (STRIPE_CONNECTED_ACCOUNT_ID)',
      });
    }

    if (data.NODE_ENV !== 'production') return;
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'string' && value.startsWith('change_me')) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} ne doit pas commencer par « change_me » en production`,
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Configuration invalide — variables d’environnement :');
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}

/** @typedef {z.infer<typeof envSchema>} Env */

/** @type {Env} */
export const env = parsed.data;

export const isDev = env.NODE_ENV === 'development';
export const isTest = env.NODE_ENV === 'test';
export const isProd = env.NODE_ENV === 'production';

/** Stripe configuré (clés présentes et validées au boot). */
export const isStripeConfigured = Boolean(env.STRIPE_SECRET_KEY);

/**
 * Paiement simulé autorisé uniquement sans Stripe et hors production.
 * @returns {boolean}
 */
export function isSimulatedPaymentAllowed() {
  return !isStripeConfigured && (isDev || isTest);
}

/**
 * Config exposable au front (bandeau mode test).
 * @returns {{ provider: 'stripe' | 'simulated' | 'unavailable', mode: 'test' | 'live' | null }}
 */
export function getPaymentConfig() {
  if (!isStripeConfigured) {
    return isSimulatedPaymentAllowed()
      ? { provider: 'simulated', mode: 'test' }
      : { provider: 'unavailable', mode: null };
  }
  const mode = env.STRIPE_SECRET_KEY.startsWith('sk_live_') ? 'live' : 'test';
  return { provider: 'stripe', mode };
}
