import { z } from 'zod';

/** Date civile réelle ; pas de normalisation silencieuse du 31 février. */
export const civilDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choisissez une date valide')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Date inexistante');

const closureSchema = z.object({
  label: z.string().trim().min(1, 'Le nom de la fermeture est requis').max(120),
  startOn: civilDaySchema,
  resumeOn: civilDaySchema,
});

const paymentScheduleSchema = z
  .object({
    installments: z.union([z.literal(3), z.literal(10)]),
    dueDays: z.array(civilDaySchema).min(3).max(10),
  })
  .superRefine((schedule, ctx) => {
    if (schedule.dueDays.length !== schedule.installments)
      ctx.addIssue({
        code: 'custom',
        path: ['dueDays'],
        message: 'Renseignez toutes les échéances',
      });
    schedule.dueDays.forEach((day, index) => {
      if (index && day <= schedule.dueDays[index - 1])
        ctx.addIssue({
          code: 'custom',
          path: ['dueDays', index],
          message: 'Les échéances doivent être distinctes et dans l’ordre chronologique',
        });
    });
  });

/** Remplacement complet d'un calendrier brouillon, jamais un PATCH implicite. */
export const schoolSeasonBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Le nom est requis').max(80),
    schoolZone: z.enum(['A', 'B', 'C']),
    startOn: civilDaySchema,
    endOn: civilDaySchema,
    firstTermEndsOn: civilDaySchema,
    secondTermEndsOn: civilDaySchema,
    closures: z.array(closureSchema).max(60).default([]),
    paymentSchedules: z.array(paymentScheduleSchema).max(2).default([]),
  })
  .superRefine((season, ctx) => {
    const issue = (field, message) => ctx.addIssue({ code: 'custom', path: [field], message });
    const startYear = Number(season.startOn.slice(0, 4));
    if (
      new Set(season.paymentSchedules.map((schedule) => schedule.installments)).size !==
      season.paymentSchedules.length
    )
      issue('paymentSchedules', 'Un seul échéancier par mode de paiement');
    if (season.startOn.slice(5, 7) !== '09') issue('startOn', 'La saison débute en septembre');
    if (season.endOn.slice(5, 7) !== '06' || Number(season.endOn.slice(0, 4)) !== startYear + 1) {
      issue('endOn', 'La saison se termine en juin de l’année suivante');
    }
    if (
      season.firstTermEndsOn < season.startOn ||
      season.firstTermEndsOn >= season.secondTermEndsOn
    ) {
      issue('firstTermEndsOn', 'La fin du premier trimestre doit précéder celle du deuxième');
    }
    if (season.secondTermEndsOn >= season.endOn) {
      issue('secondTermEndsOn', 'Le troisième trimestre doit se terminer à la fin de la saison');
    }
    season.closures.forEach((closure, index) => {
      if (
        closure.startOn >= closure.resumeOn ||
        closure.startOn < season.startOn ||
        closure.resumeOn > nextCivilDay(season.endOn)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['closures', index, 'resumeOn'],
          message: 'La fermeture doit être ordonnée et comprise dans la saison',
        });
      }
      if (
        season.closures.some(
          (other, otherIndex) =>
            otherIndex < index &&
            closure.startOn < other.resumeOn &&
            other.startOn < closure.resumeOn
        )
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['closures', index, 'startOn'],
          message: 'Cette fermeture chevauche une autre fermeture',
        });
      }
    });
  });

/** @param {string} day */
export function nextCivilDay(day) {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** Aide à la saisie : dix mois depuis une première date choisie, avec contrôle avant sauvegarde.
 * Le jour d'origine est conservé ; le 31 est borné au dernier jour des mois courts.
 * @param {string} firstDueOn
 */
export function tenMonthlyPaymentDays(firstDueOn) {
  if (!civilDaySchema.safeParse(firstDueOn).success) return [];
  const first = new Date(`${firstDueOn}T00:00:00.000Z`);
  return Array.from({ length: 10 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(1);
    date.setUTCMonth(first.getUTCMonth() + index);
    const last = new Date(date);
    last.setUTCMonth(date.getUTCMonth() + 1, 0);
    date.setUTCDate(Math.min(first.getUTCDate(), last.getUTCDate()));
    return date.toISOString().slice(0, 10);
  });
}

/** Tarif total et droits exacts du cavalier, configurés pour l'année ou le trimestre. */
const nonBlankNumber = z
  .union([z.number(), z.string().trim().min(1, 'Valeur requise')])
  .pipe(z.coerce.number());
export const seasonOfferBodySchema = z.object({
  planId: z.string().min(1, 'La formule est requise'),
  period: nonBlankNumber.pipe(z.number().int().min(0).max(3)),
  priceCents: nonBlankNumber.pipe(z.number().int().min(0).max(2147483647)),
  sessionCount: nonBlankNumber.pipe(z.number().int().min(1).max(2000)),
});

export const seasonIdParamSchema = z.object({ id: z.string().min(1) });
export const publishSchoolSeasonSchema = z.object({
  calendarConfirmed: z.literal(true, { error: 'La vérification du calendrier est requise' }),
});
