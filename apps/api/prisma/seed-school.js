// @ts-check
/** Fixtures de démonstration uniquement : prix fictifs, aucun paiement ou envoi externe. */
import {
  MARSEILLE_CALENDAR_PRESETS,
  nextCivilDay,
  schoolSeasonBodySchema,
  tenMonthlyPaymentDays,
} from '@equime/shared';

import { captureInvoiceIdentity } from '../src/lib/invoiceIdentity.js';
import { nextInvoiceNumber } from '../src/services/invoiceNumber.js';
import { applyBestDiscount } from '../src/services/pricing.js';
import { courseSeasonPeriod, debitRiderSession } from '../src/services/sessionRights.js';

/** @param {string} day */
const dateOf = (day) => new Date(`${day}T00:00:00Z`);
/** @param {Date} date */
const dayOf = (date) => date.toISOString().slice(0, 10);
const CONFIGS = [
  // Les fins de trimestre relèvent du club fictif.
  ['2026-09-01', '2026-12-18', '2027-04-16'],
  ['2027-09-02', '2027-12-17', '2028-04-07'],
].map(([startOn, firstTermEndsOn, secondTermEndsOn]) => {
  const year = Number(startOn.slice(0, 4));
  const firstPayment = `${year}-09-05`;
  return schoolSeasonBodySchema.parse({
    name: `Démonstration ${year}–${year + 1}`,
    schoolZone: 'B',
    startOn,
    endOn: `${year + 1}-06-30`,
    firstTermEndsOn,
    secondTermEndsOn,
    closures: MARSEILLE_CALENDAR_PRESETS[year].closures,
    paymentSchedules: [
      { installments: 3, dueDays: [firstPayment, `${year + 1}-01-05`, `${year + 1}-04-05`] },
      { installments: 10, dueDays: tenMonthlyPaymentDays(firstPayment) },
    ],
  });
});

/** @returns {Date} Horloge de fixture optionnelle ; ne modifie jamais l'horloge de l'API. */
export function demoReferenceInstant() {
  const reference = process.env.SEED_REFERENCE_INSTANT;
  const date = reference ? new Date(reference) : new Date();
  if (!Number.isFinite(date.getTime()))
    throw new Error('Date de référence de démonstration invalide');
  return date;
}

/** Vérifié avant reset : ne pas inventer le calendrier d'une saison suivante. */
export function demoSeasonConfig(now = new Date()) {
  const day = now.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
  const config = CONFIGS.find(({ startOn, endOn }) => day >= startOn && day <= endOn);
  if (!config)
    throw new Error('Actualiser et vérifier le calendrier de démonstration avant de réinitialiser');
  return config;
}

/** Heure de Paris, sans dépendre du fuseau de la machine qui exécute le seed.
 * @param {string} day @param {number} hour
 */
function parisInstant(day, hour) {
  const instant = new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`);
  const parisHour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(instant)
  );
  return new Date(instant.getTime() - (parisHour - hour) * 3600000);
}

/** Toutes les occurrences du jour demandé, hors fermetures, dans la saison.
 * @param {any} season @param {number} weekday @param {number} hour
 */
export function demoTeachingStarts(season, weekday, hour) {
  const starts = [];
  for (
    let day = new Date(season.startOn);
    day <= season.endOn;
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    if (day.getUTCDay() !== weekday) continue;
    const startAt = parisInstant(dayOf(day), hour);
    if (courseSeasonPeriod({ startAt, endAt: new Date(startAt.getTime() + 90 * 60000) }, [season]))
      starts.push(startAt);
  }
  return starts;
}

/** Crée le calendrier et les tarifs fictifs explicites, jamais un ancien prix multiplié.
 * @param {any} prisma @param {Array<any>} plans @param {(typeof CONFIGS)[number]} config
 */
export async function createDemoSeason(prisma, plans, config) {
  const season = await prisma.schoolSeason.create({
    data: {
      name: config.name,
      schoolZone: config.schoolZone,
      startOn: dateOf(config.startOn),
      endOn: dateOf(config.endOn),
      publishedAt: new Date(),
      terms: {
        create: [
          { position: 1, startOn: dateOf(config.startOn), endOn: dateOf(config.firstTermEndsOn) },
          {
            position: 2,
            startOn: dateOf(nextCivilDay(config.firstTermEndsOn)),
            endOn: dateOf(config.secondTermEndsOn),
          },
          {
            position: 3,
            startOn: dateOf(nextCivilDay(config.secondTermEndsOn)),
            endOn: dateOf(config.endOn),
          },
        ],
      },
      closures: {
        create: config.closures.map((c) => ({
          ...c,
          startOn: dateOf(c.startOn),
          resumeOn: dateOf(c.resumeOn),
        })),
      },
      paymentSchedules: {
        create: config.paymentSchedules.map((s) => ({ ...s, dueDays: s.dueDays.map(dateOf) })),
      },
    },
    include: { terms: true, closures: true, paymentSchedules: true },
  });
  const teachingDays = demoTeachingStarts(season, 3, 14);
  const offers = [];
  for (const [index, plan] of plans.entries()) {
    for (const period of [0, 1, 2, 3]) {
      const term = season.terms.find((t) => t.position === period);
      const days = term
        ? teachingDays.filter((d) => {
            const day = dateOf(d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }));
            return day >= term.startOn && day <= term.endOn;
          })
        : teachingDays;
      offers.push(
        await prisma.seasonOffer.create({
          data: {
            seasonId: season.id,
            planId: plan.id,
            period,
            priceCents: (period === 0 ? [60000, 110000, 150000] : [20000, 37000, 50000])[index],
            sessionCount: days.length * plan.sessionsPerWeek,
          },
        })
      );
    }
  }
  return { ...season, offers };
}

/** Une facture familiale avec une ligne par contrat et des échéances dont la somme est exacte.
 * @param {any} prisma @param {any} season @param {string} familyId
 * @param {Array<any>} riders @param {any} plan @param {number} paymentCount
 */
export async function createDemoContracts(
  prisma,
  season,
  familyId,
  riders,
  plan,
  paymentCount = 10
) {
  const offer = season.offers.find((o) => o.planId === plan.id && o.period === 0);
  return prisma.$transaction(async (tx) => {
    const rules = await tx.discountRule.findMany({ where: { active: true } });
    const pricing = applyBestDiscount({
      basePriceCents: offer.priceCents,
      riderCount: riders.length,
      rules,
    });
    const contracts = [];
    for (const rider of riders)
      contracts.push(
        await tx.riderContract.create({
          data: {
            riderId: rider.id,
            seasonId: season.id,
            offerId: offer.id,
            period: 0,
            planName: plan.name,
            sessionsPerWeek: plan.sessionsPerWeek,
            startsOn: season.startOn,
            endsOn: season.endOn,
            expiresOn: season.endOn,
            priceCents: offer.priceCents,
            discountCents: pricing.discountCents,
            totalCents: pricing.finalPriceCents,
            discountLabel: pricing.appliedRule?.label ?? null,
            discountPercent: pricing.appliedRule?.percentage ?? null,
            sessionCount: offer.sessionCount,
            remainingSessions: offer.sessionCount,
            paymentCount,
          },
        })
      );
    const totalCents = contracts.reduce((sum, c) => sum + c.totalCents, 0);
    const dueDays = season.paymentSchedules.find((s) => s.installments === paymentCount).dueDays;
    const installments = dueDays.map((dueOn, index) => ({
      dueOn,
      amountCents: contracts.reduce(
        (sum, c) =>
          sum +
          Math.floor(c.totalCents / paymentCount) +
          (index < c.totalCents % paymentCount ? 1 : 0),
        0
      ),
    }));
    const issuedAt = new Date();
    await tx.invoice.create({
      data: {
        familyId,
        number: await nextInvoiceNumber(tx),
        status: 'sent',
        issuedAt,
        billingIdentity: await captureInvoiceIdentity(tx, familyId, issuedAt),
        dueAt: dueDays[0],
        totalCents,
        items: {
          create: contracts.map((c, index) => ({
            riderContractId: c.id,
            label: `${riders[index].firstName} — ${plan.name} (année, ${season.name})`,
            quantity: 1,
            unitCents: c.totalCents,
            totalCents: c.totalCents,
          })),
        },
        installments: { create: installments },
      },
    });
    return contracts;
  });
}

/** Débit réel de fixture, réutilisant la sélection atomique du service métier.
 * @param {any} prisma @param {any} season @param {any} course @param {any} rider
 * @param {string} attendance
 */
export async function createDemoEnrollment(prisma, season, course, rider, attendance = 'pending') {
  if (!rider.medicalDeclaredAt || rider.licenseStatus !== 'approved') return null;
  return prisma.$transaction(async (tx) => {
    const period = courseSeasonPeriod(course, [season]);
    if (!period) throw new Error('Cours de démonstration hors calendrier');
    const riderContractId = await debitRiderSession(tx, rider.id, period);
    const released = attendance === 'excused';
    if (released)
      await tx.riderContract.update({
        where: { id: riderContractId },
        data: { remainingSessions: { increment: 1 } },
      });
    return tx.courseEnrollment.create({
      data: {
        courseId: course.id,
        riderId: rider.id,
        riderContractId,
        attendance,
        quotaDebited: !released,
        releasedAt: released ? new Date(course.startAt.getTime() - 3600000) : null,
      },
    });
  });
}
