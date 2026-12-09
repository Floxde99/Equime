// @ts-check
/**
 * Service événements — vitrine publique, CRUD admin et inscriptions client.
 */
import {
  createEventSchema,
  eventStateSchema,
  eventWorkSlots,
  NOTIFICATION_TYPES,
  ROLES,
} from '@equime/shared';

import { AppError } from '../lib/appError.js';
import { getFamilyIdForUser } from '../lib/family.js';
import { logger } from '../lib/logger.js';
import { escapeHtml } from '../lib/mailer.js';
import { prisma } from '../lib/prisma.js';
import { assertRiderDocumentsApproved } from '../lib/riderDocuments.js';

import { lockNotificationRecipient } from './billingNotifications.js';
import { createSentInvoiceForEventRegistration } from './billingService.js';
import {
  EVENT_RESOURCE_SELECT,
  assertEventPlanningReady,
  eventPlanningIssues,
  lockEventInstructor,
} from './eventReadiness.js';
import { assertEventResources } from './eventScheduling.js';
import { financialSnapshot, recordFinancialEvent } from './financialJournal.js';
import {
  assignHorsesForEvent,
  listEventHorseOverrideOptions,
  overrideEventAssignedHorse,
} from './horseAssignment.js';
import { dispatchNotification } from './notificationService.js';
import { assertRiderScheduleAvailable, lockCourseScheduling } from './scheduleAvailability.js';

const EVENT_SELECT = {
  id: true,
  title: true,
  description: true,
  type: true,
  startAt: true,
  endAt: true,
  dailyWorkPeriods: true,
  capacity: true,
  priceCents: true,
  location: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { registrations: { where: { status: { not: 'cancelled' } } } } },
};

function formatEvent(event) {
  return {
    ...event,
    registeredCount: event._count.registrations,
  };
}

const REGISTRATION_LIST_INCLUDE = {
  rider: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      family: { select: { userId: true } },
    },
  },
  horse: { select: { id: true, name: true } },
};

const ADMIN_EVENT_SELECT = {
  ...EVENT_SELECT,
  ...EVENT_RESOURCE_SELECT,
  registrations: {
    select: {
      id: true,
      status: true,
      horseId: true,
      rider: { select: { id: true, firstName: true, lastName: true } },
      horse: { select: { id: true, name: true } },
      invoiceItem: {
        select: {
          invoice: {
            select: {
              id: true,
              number: true,
              status: true,
              totalCents: true,
              refund: {
                select: { amountCents: true, occurredOn: true, reference: true, createdAt: true },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  },
};

export async function listPublicEvents() {
  const events = await prisma.event.findMany({
    where: { startAt: { gt: new Date() } },
    select: { ...EVENT_SELECT, ...EVENT_RESOURCE_SELECT },
    orderBy: { startAt: 'asc' },
  });
  return events.map((event) => {
    const ready = eventPlanningIssues(event).length === 0;
    const {
      instructorId: _instructorId,
      spaceId: _spaceId,
      instructor: _instructor,
      space: _space,
      ...visible
    } = event;
    const result = formatEvent(visible);
    return {
      ...result,
      planningReady: ready,
      registrationOpen: ready && result.registeredCount < event.capacity,
      registrationNotice: !ready
        ? 'Les inscriptions ouvriront après confirmation de l’organisation par le club.'
        : result.registeredCount >= event.capacity
          ? 'Événement complet.'
          : null,
    };
  });
}

export async function listAdminEvents() {
  const events = await prisma.event.findMany({
    select: ADMIN_EVENT_SELECT,
    orderBy: { startAt: 'asc' },
  });
  return events.map((event) => ({
    ...formatEvent(event),
    planningIssues: eventPlanningIssues(event),
  }));
}

export async function listTeachingEvents(userId) {
  const events = await prisma.event.findMany({
    where: { instructorId: userId, endAt: { gt: new Date() } },
    orderBy: { startAt: 'asc' },
    select: {
      ...EVENT_SELECT,
      space: { select: { name: true } },
      registrations: {
        where: { status: { not: 'cancelled' } },
        select: {
          id: true,
          status: true,
          rider: { select: { firstName: true, lastName: true } },
          horse: { select: { name: true } },
        },
      },
    },
  });
  return events.map(formatEvent);
}

export async function listMyEventRegistrations(userId) {
  const familyId = await getFamilyIdForUser(userId);
  return prisma.eventRegistration.findMany({
    where: { rider: { familyId } },
    select: {
      id: true,
      eventId: true,
      riderId: true,
      status: true,
      rider: { select: { firstName: true, lastName: true } },
      event: { select: { title: true, startAt: true } },
      invoiceItem: {
        select: {
          invoice: {
            select: {
              number: true,
              status: true,
              refund: { select: { amountCents: true, occurredOn: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

/** @param {object} input */
export async function createEvent(input) {
  const validated = createEventSchema.safeParse(input);
  if (!validated.success) throw AppError.badRequest(validated.error.issues[0].message);
  input = validated.data;
  try {
    eventWorkSlots(input);
  } catch (error) {
    throw AppError.badRequest(error.message);
  }
  const event = await prisma.$transaction(async (tx) => {
    await lockCourseScheduling(tx);
    await assertEventResources(tx, input);
    return tx.event.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        type: input.type,
        startAt: input.startAt,
        endAt: input.endAt,
        dailyWorkPeriods: input.dailyWorkPeriods ?? [],
        instructorId: input.instructorId ?? null,
        spaceId: input.spaceId ?? null,
        capacity: input.capacity,
        priceCents: input.priceCents ?? 0,
        location: input.location ?? null,
      },
      select: ADMIN_EVENT_SELECT,
    });
  });
  return formatEvent(event);
}

/** @param {string} eventId @param {Partial<object>} input */
export async function updateEvent(eventId, input) {
  const event = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
    await lockCourseScheduling(tx);
    const current = await tx.event.findUnique({ where: { id: eventId } });
    if (!current) throw AppError.notFound('Événement introuvable');
    const scheduleChanged = ['startAt', 'endAt', 'dailyWorkPeriods'].some((key) =>
      Object.hasOwn(input, key)
    );
    // Un historique incomplet reste consultable et ses métadonnées peuvent être corrigées.
    const state = {
      ...current,
      ...input,
      description: input.description ?? current.description ?? undefined,
      location: input.location ?? current.location ?? undefined,
    };
    const result = eventStateSchema.safeParse(state);
    if (!result.success) throw AppError.badRequest(result.error.issues[0].message);
    const next = result.data;
    const resourcesChanged =
      next.instructorId !== current.instructorId ||
      next.spaceId !== current.spaceId ||
      next.capacity !== current.capacity ||
      next.type !== current.type ||
      next.startAt.getTime() !== current.startAt.getTime() ||
      next.endAt.getTime() !== current.endAt.getTime() ||
      JSON.stringify(next.dailyWorkPeriods ?? []) !== JSON.stringify(current.dailyWorkPeriods);
    if (scheduleChanged) {
      try {
        eventWorkSlots(next);
      } catch (error) {
        throw AppError.badRequest(error.message);
      }
    }
    const count = await tx.eventRegistration.count({
      where: { eventId, status: { not: 'cancelled' } },
    });
    if (next.capacity < count)
      throw AppError.conflict('La capacité ne peut pas être inférieure au nombre d’inscrits');
    if (
      count &&
      (next.startAt.getTime() !== current.startAt.getTime() ||
        next.endAt.getTime() !== current.endAt.getTime() ||
        next.priceCents !== current.priceCents)
    ) {
      throw AppError.conflict('Annulez les inscriptions avant de modifier les dates ou le tarif');
    }
    if (
      JSON.stringify(next.dailyWorkPeriods ?? []) !== JSON.stringify(current.dailyWorkPeriods) &&
      (await tx.eventRegistration.count({
        where: { eventId, status: { not: 'cancelled' }, horseId: { not: null } },
      }))
    )
      throw AppError.conflict(
        'Annulez les inscriptions avec cheval attribué avant de modifier les horaires de travail'
      );
    if (resourcesChanged) {
      if (next.type === 'stage' && (!next.instructorId || !next.spaceId))
        throw AppError.badRequest('Renseignez le moniteur et l’espace du stage');
      if (current.startAt <= new Date())
        throw AppError.conflict('Le stage a commencé ; ses ressources historiques sont conservées');
      await assertEventResources(tx, next, eventId);
    }
    return tx.event.update({
      where: { id: eventId },
      data: {
        ...input,
        ...(Object.hasOwn(input, 'description') ? { description: input.description || null } : {}),
        ...(Object.hasOwn(input, 'location') ? { location: input.location || null } : {}),
      },
      select: ADMIN_EVENT_SELECT,
    });
  });
  return formatEvent(event);
}

/** @param {string} eventId */
export async function deleteEvent(eventId) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
    await lockCourseScheduling(tx);
    if (!(await tx.event.findUnique({ where: { id: eventId } })))
      throw AppError.notFound('Événement introuvable');
    if (await tx.eventRegistration.count({ where: { eventId } }))
      throw AppError.conflict(
        'Cet événement possède un historique d’inscriptions et doit être conservé'
      );
    await tx.event.delete({ where: { id: eventId } });
  });
}

/** @param {string} eventId */
export async function listEventRegistrations(eventId) {
  await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  return prisma.eventRegistration.findMany({
    where: { eventId },
    include: REGISTRATION_LIST_INCLUDE,
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * @param {string} userId
 * @param {string} eventId
 * @param {string} riderId
 * @param {{ role: string, force?: boolean }} [options] `force` n'est honoré que pour un admin (Excel 10.4).
 */
export async function registerRider(userId, eventId, riderId, options = {}) {
  const force = options.role === ROLES.ADMIN && options.force === true;
  const riderSelect = {
    id: true,
    firstName: true,
    lastName: true,
    medicalCertificateStatus: true,
    licenseStatus: true,
    medicalCertificateExpiresAt: true,
    licenseExpiresAt: true,
    family: { select: { id: true, userId: true } },
  };

  const rider =
    options.role === ROLES.ADMIN
      ? await prisma.rider.findUnique({
          where: { id: riderId },
          select: riderSelect,
        })
      : await prisma.rider.findFirst({
          where: { id: riderId, familyId: await getFamilyIdForUser(userId) },
          select: riderSelect,
        });
  if (!rider) throw AppError.notFound('Cavalier introuvable');

  if (!force) {
    assertRiderDocumentsApproved(rider);
  }

  const existing = await prisma.eventRegistration.findUnique({
    where: { eventId_riderId: { eventId, riderId } },
  });
  if (existing && existing.status !== 'cancelled') {
    throw AppError.conflict('Ce cavalier est déjà inscrit à cet événement');
  }

  // Capacité + upsert atomiques. Sous READ COMMITTED, recompter dans la
  // transaction ne suffit pas : deux inscriptions simultanées liraient le même
  // compte. Le verrou de ligne sur l'événement sérialise les inscriptions à un
  // même événement jusqu'au commit.
  const { registration, event } = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
    const eventRow = await tx.event.findUnique({
      where: { id: eventId },
      include: {
        _count: { select: { registrations: { where: { status: { not: 'cancelled' } } } } },
      },
    });
    if (!eventRow || eventRow.startAt <= new Date()) {
      throw AppError.notFound('Événement introuvable');
    }
    if (
      options.expectedPriceCents !== undefined &&
      options.expectedPriceCents !== eventRow.priceCents
    ) {
      throw AppError.conflict(
        'Le tarif a changé ; rechargez les stages avant de confirmer votre inscription'
      );
    }
    await lockCourseScheduling(tx);
    await lockEventInstructor(tx, eventId);
    const resources = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { ...EVENT_SELECT, ...EVENT_RESOURCE_SELECT },
    });
    assertEventPlanningReady(resources);
    await assertEventResources(tx, resources, eventId);
    // L'effacement prend le verrou du compte avant celui du cavalier.
    await lockNotificationRecipient(tx, rider.family.userId);
    await tx.$queryRaw`SELECT id FROM "riders" WHERE id = ${riderId} FOR UPDATE`;
    const currentRider = await tx.rider.findUnique({ where: { id: riderId }, select: riderSelect });
    if (!currentRider || currentRider.family.id !== rider.family.id)
      throw AppError.notFound('Cavalier introuvable');
    if (!force) assertRiderDocumentsApproved(currentRider);
    await assertRiderScheduleAvailable(tx, [riderId], eventRow, { eventId });

    const current = await tx.eventRegistration.findUnique({
      where: { eventId_riderId: { eventId, riderId } },
    });
    if (current && current.status !== 'cancelled') {
      throw AppError.conflict('Ce cavalier est déjà inscrit à cet événement');
    }

    if (current) {
      const item = await tx.invoiceItem.findUnique({
        where: { eventRegistrationId: current.id },
        include: { invoice: true },
      });
      if (item) {
        await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${item.invoiceId} FOR UPDATE`;
        const invoice = await tx.invoice.findUniqueOrThrow({
          where: { id: item.invoiceId },
          include: { refund: true },
        });
        if (
          (invoice.status === 'paid' && !invoice.refund) ||
          (invoice.stripeCheckoutSessionId && !invoice.refund)
        ) {
          throw AppError.conflict(
            'Contactez le club pour régulariser le paiement ou le remboursement avant une nouvelle inscription'
          );
        }
        if (invoice.status !== 'cancelled' && !invoice.refund)
          throw AppError.conflict('La facture précédente doit être annulée');
        await tx.invoiceItem.update({
          where: { id: item.id },
          data: { eventRegistrationId: null },
        });
      }
    }

    if (eventRow._count.registrations >= eventRow.capacity) {
      throw AppError.conflict('Cet événement est complet');
    }

    const reg = await tx.eventRegistration.upsert({
      where: { eventId_riderId: { eventId, riderId } },
      create: {
        eventId,
        riderId,
        status: 'confirmed',
      },
      update: {
        status: 'confirmed',
        horseId: null,
      },
      include: {
        rider: { select: { id: true, firstName: true, lastName: true } },
        event: { select: { id: true, title: true, startAt: true } },
        horse: { select: { id: true, name: true } },
      },
    });

    await createSentInvoiceForEventRegistration(
      {
        familyId: rider.family.id,
        registrationId: reg.id,
        registrationStatus: reg.status,
        riderName: `${rider.firstName} ${rider.lastName}`,
        eventTitle: eventRow.title,
        priceCents: eventRow.priceCents,
        dueAt: eventRow.startAt,
      },
      {
        transaction: tx,
        context: { source: options.role === ROLES.ADMIN ? 'staff' : 'family', actorId: userId },
      }
    );
    return { registration: reg, event: eventRow };
  });

  try {
    await dispatchNotification({
      userId: rider.family.userId,
      type: NOTIFICATION_TYPES.REGISTRATION_CONFIRMED,
      title: 'Inscription à l’événement confirmée',
      body: `${rider.firstName} est inscrit(e) à « ${event.title} »`,
      linkUrl: '/app/evenements',
      email: {
        subject: 'Equime — Inscription événement confirmée',
        text: [
          `Bonjour,`,
          '',
          `${rider.firstName} ${rider.lastName} est inscrit(e) à l'événement « ${event.title} ».`,
          `Début : ${event.startAt.toLocaleString('fr-FR')}.`,
        ].join('\n'),
        html: [
          '<p>Bonjour,</p>',
          `<p>${escapeHtml(rider.firstName)} ${escapeHtml(rider.lastName)} est inscrit(e) à l'événement <strong>${escapeHtml(event.title)}</strong>.</p>`,
          `<p>Début : ${escapeHtml(event.startAt.toLocaleString('fr-FR'))}</p>`,
        ].join('\n'),
      },
    });
  } catch (err) {
    logger.error({ err, eventId }, 'Notification de stage indisponible après inscription');
  }

  try {
    await assignHorsesForEvent(eventId);
  } catch (err) {
    logger.error({ err, eventId }, 'Attribution des chevaux à reprendre après inscription');
  }

  return prisma.eventRegistration.findUniqueOrThrow({
    where: { id: registration.id },
    include: {
      rider: { select: { id: true, firstName: true, lastName: true } },
      event: { select: { id: true, title: true, startAt: true } },
      horse: { select: { id: true, name: true } },
    },
  });
}

/**
 * @param {string} eventId
 */
export async function assignHorses(eventId) {
  return assignHorsesForEvent(eventId);
}

/**
 * @param {string} eventId
 * @param {string} registrationId
 */
export async function listHorseOptions(eventId, registrationId) {
  return listEventHorseOverrideOptions(eventId, registrationId);
}

/**
 * @param {string} eventId
 * @param {string} registrationId
 * @param {string} horseId
 */
export async function overrideHorse(eventId, registrationId, horseId) {
  return overrideEventAssignedHorse(eventId, registrationId, horseId);
}

/**
 * Annule une inscription et retire la charge cheval (Excel 11.2).
 *
 * @param {string} userId
 * @param {string} eventId
 * @param {string} registrationId
 * @param {{ role: string }} options
 */
export async function cancelRegistration(userId, eventId, registrationId, options = {}) {
  const familyId = options.role === ROLES.ADMIN ? null : await getFamilyIdForUser(userId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
    const registration = await tx.eventRegistration.findFirst({
      where: { id: registrationId, eventId },
      include: {
        rider: { select: { familyId: true } },
        event: { select: { startAt: true, endAt: true, dailyWorkPeriods: true } },
      },
    });
    if (!registration) throw AppError.notFound('Inscription introuvable');

    if (options.role !== ROLES.ADMIN) {
      if (registration.rider.familyId !== familyId) {
        throw AppError.notFound('Inscription introuvable');
      }
    }

    if (registration.status === 'cancelled') {
      return tx.eventRegistration.findUniqueOrThrow({
        where: { id: registrationId },
        include: REGISTRATION_LIST_INCLUDE,
      });
    }

    if (registration.event.startAt <= new Date())
      throw AppError.conflict('Le stage a déjà commencé ; contactez le club');
    const item = await tx.invoiceItem.findUnique({
      where: { eventRegistrationId: registrationId },
    });
    let invoiceBefore;
    let invoiceAfter;
    if (item) {
      await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${item.invoiceId} FOR UPDATE`;
      invoiceBefore = await tx.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } });
      invoiceAfter = invoiceBefore;
      if (invoiceBefore.status !== 'paid' && invoiceBefore.status !== 'cancelled') {
        invoiceAfter = await tx.invoice.update({
          where: { id: invoiceBefore.id },
          data: { status: 'cancelled' },
        });
      }
    }

    const updated = await tx.eventRegistration.update({
      where: { id: registrationId },
      data: { status: 'cancelled', horseId: null },
      include: REGISTRATION_LIST_INCLUDE,
    });
    if (invoiceBefore) {
      await recordFinancialEvent(tx, {
        invoiceId: invoiceBefore.id,
        kind: 'stage_cancelled',
        context: { source: options.role === ROLES.ADMIN ? 'staff' : 'family', actorId: userId },
        before: financialSnapshot(invoiceBefore, { registration }),
        after: financialSnapshot(invoiceAfter, { registration: updated }),
      });
    }
    return updated;
  });
}

/** Enregistre une opération déjà réalisée par le club ; ne déplace aucun argent. */
export async function recordStageRefund(adminId, eventId, registrationId, input) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
    const registration = await tx.eventRegistration.findFirst({
      where: { id: registrationId, eventId },
      include: { invoiceItem: true },
    });
    if (!registration) throw AppError.notFound('Inscription introuvable');
    if (registration.status !== 'cancelled')
      throw AppError.conflict('Annulez l’inscription avant de consigner un remboursement');
    if (!registration.invoiceItem)
      throw AppError.conflict('Aucune facture associée à cette inscription');
    const invoiceId = registration.invoiceItem.invoiceId;
    await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${invoiceId} FOR UPDATE`;
    const invoice = await tx.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { refund: true, items: true, installments: true },
    });
    if (invoice.refund) {
      if (
        invoice.refund.reference !== input.reference ||
        invoice.refund.occurredOn.toISOString().slice(0, 10) !== input.occurredOn
      ) {
        throw AppError.conflict('Un remboursement est déjà enregistré avec d’autres informations');
      }
      return invoice.refund;
    }
    if (
      invoice.status !== 'paid' ||
      !invoice.paidAt ||
      invoice.totalCents <= 0 ||
      invoice.items.length !== 1 ||
      invoice.installments.length
    ) {
      throw AppError.conflict(
        'Seule une facture de stage intégralement payée peut être remboursée ici'
      );
    }
    const parisDay = (date) => date.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
    if (input.occurredOn < parisDay(invoice.paidAt) || input.occurredOn > parisDay(new Date())) {
      throw AppError.badRequest(
        'Le remboursement doit dater du paiement ou d’un jour ultérieur, sans être futur'
      );
    }
    const refund = await tx.invoiceRefund.create({
      data: {
        invoiceId,
        amountCents: invoice.totalCents,
        occurredOn: new Date(`${input.occurredOn}T00:00:00Z`),
        reference: input.reference,
        recordedById: adminId,
      },
    });
    await recordFinancialEvent(tx, {
      invoiceId,
      kind: 'refund_recorded',
      context: { source: 'staff', actorId: adminId },
      amountCents: refund.amountCents,
      before: financialSnapshot(invoice, { registration }),
      after: financialSnapshot(invoice, { registration, refund }),
    });
    return refund;
  });
}
