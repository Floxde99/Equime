import { NOTIFICATION_TYPES } from '@equime/shared';

import { AppError } from '../lib/appError.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';

import {
  assignCourseHorsesInTransaction,
  assignEventHorsesInTransaction,
} from './horseAssignment.js';
import { invalidatePlanningCache } from './planningCache.js';
import { lockHorseAssignments, lockCourseScheduling } from './scheduleAvailability.js';

/** Appelé dans la transaction de statut, sous mutex chevaux. Les tâches ne prennent pas de FK
 * sur les parents : une attribution concurrente peut déjà détenir leur verrou avant ce mutex.
 */
export async function queueHorseReassignments(
  tx,
  horseId,
  now = new Date(),
  { includeOngoing = true } = {}
) {
  const courses = await tx.courseEnrollment.findMany({
    where: {
      horseId,
      releasedAt: null,
      course: { endAt: { gt: now }, status: { notIn: ['cancelled', 'completed'] } },
    },
    select: { course: { select: { id: true, startAt: true } } },
  });
  const events = await tx.eventRegistration.findMany({
    where: { horseId, status: { not: 'cancelled' }, event: { endAt: { gt: now } } },
    select: { event: { select: { id: true, startAt: true } } },
  });
  let futureCount = 0,
    ongoingCount = 0;
  for (const [kind, parents] of [
    ['course', courses.map((row) => row.course)],
    ['event', events.map((row) => row.event)],
  ]) {
    for (const reassign of [true, false]) {
      if (!reassign && !includeOngoing) continue;
      const ids = [
        ...new Set(
          parents.filter((parent) => parent.startAt > now === reassign).map((parent) => parent.id)
        ),
      ];
      if (!ids.length) continue;
      if (reassign) futureCount += ids.length;
      else ongoingCount += ids.length;
      await tx.horseReassignmentTask.createMany({
        data: ids.map((parentId) => ({
          kind,
          parentId,
          sourceHorseId: horseId,
          reassign,
          queuedAt: now,
          nextAttemptAt: now,
        })),
        skipDuplicates: true,
      });
      await tx.horseReassignmentTask.updateMany({
        where: { kind, parentId: { in: ids } },
        data: {
          sourceHorseId: horseId,
          reassign,
          revision: { increment: 1 },
          queuedAt: now,
          nextAttemptAt: now,
          attempts: 0,
          lastErrorCode: null,
          completedAt: null,
          outcome: null,
        },
      });
    }
  }
  await tx.courseEnrollment.updateMany({
    where: {
      horseId,
      releasedAt: null,
      course: { startAt: { gt: now }, status: { notIn: ['cancelled', 'completed'] } },
    },
    data: { horseId: null, horseAssignedAt: null },
  });
  await tx.eventRegistration.updateMany({
    where: { horseId, status: { not: 'cancelled' }, event: { startAt: { gt: now } } },
    data: { horseId: null },
  });
  return { queuedCount: futureCount + ongoingCount, futureCount, ongoingCount };
}

/** Pas d'email : alerte opérationnelle in-app, dans le même commit que le résultat.
 * Sans responsable actif, l'administration prend le relais.
 */
async function notifyMissing(tx, parent, kind, missing, started, attentionReason) {
  // La suspension/suppression du responsable peut être en cours : décider le repli sous son verrou.
  if (parent.instructorId)
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${parent.instructorId} FOR UPDATE`;
  const eligible = { banned: false, anonymizedAt: null, role: { in: ['admin', 'instructor'] } };
  let recipients = parent.instructorId
    ? await tx.user.findMany({
        where: { ...eligible, id: parent.instructorId },
        select: { id: true, role: true },
      })
    : [];
  if (!recipients.length)
    recipients = await tx.user.findMany({
      where: { ...eligible, role: 'admin' },
      select: { id: true, role: true },
    });
  for (const recipient of recipients.sort((a, b) => a.id.localeCompare(b.id))) {
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${recipient.id} FOR UPDATE`;
    const user = await tx.user.findFirst({
      where: { ...eligible, id: recipient.id },
      select: { id: true, role: true },
    });
    if (!user) continue;
    const pref = await tx.notificationPreference.findUnique({
      where: {
        userId_type: { userId: user.id, type: NOTIFICATION_TYPES.HORSE_ASSIGNMENT_ATTENTION },
      },
    });
    if (pref?.inAppEnabled === false) continue;
    await tx.notification.create({
      data: {
        userId: user.id,
        type: NOTIFICATION_TYPES.HORSE_ASSIGNMENT_ATTENTION,
        title: started
          ? 'Monture indisponible : séance commencée à vérifier'
          : 'Remplacement de monture à terminer',
        body: `${parent.title} : ${missing} attribution(s) à vérifier. ${
          started
            ? 'La séance a commencé ; son historique est conservé. Contactez le club pour intervenir.'
            : `${attentionReason ?? 'Aucun cheval compatible et disponible n’a pu être attribué à tous les cavaliers.'} Les inscriptions sont conservées.`
        }`,
        linkUrl:
          kind === 'event'
            ? user.role === 'admin'
              ? '/admin/evenements'
              : '/moniteur/evenements'
            : user.role === 'admin'
              ? '/admin/planning'
              : '/moniteur/planning',
      },
    });
  }
}

/** Une tâche peut être rejouée après crash. Parent → chevaux → tâche ; résultat/alerte atomiques. */
export async function processHorseReassignment(taskId, db = prisma) {
  const candidate = await db.horseReassignmentTask.findUnique({ where: { id: taskId } });
  if (!candidate || candidate.completedAt || candidate.nextAttemptAt > new Date()) return false;
  let revision = candidate.revision;
  try {
    const changed = await db.$transaction(async (tx) => {
      if (candidate.kind === 'course')
        await tx.$queryRaw`SELECT id FROM "courses" WHERE id = ${candidate.parentId} FOR UPDATE`;
      else await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${candidate.parentId} FOR UPDATE`;
      if (candidate.kind === 'event') await lockCourseScheduling(tx);
      await lockHorseAssignments(tx);
      await tx.$queryRaw`SELECT id FROM "horse_reassignment_tasks" WHERE id = ${taskId} FOR UPDATE`;
      const task = await tx.horseReassignmentTask.findUnique({ where: { id: taskId } });
      if (!task || task.completedAt || task.nextAttemptAt > new Date()) return false;
      revision = task.revision;
      const parent =
        task.kind === 'course'
          ? await tx.course.findUnique({ where: { id: task.parentId } })
          : await tx.event.findUnique({ where: { id: task.parentId } });
      let outcome = 'inactive';
      if (
        parent &&
        !(task.kind === 'course' && ['draft', 'cancelled', 'completed'].includes(parent.status))
      ) {
        const started = !task.reassign || parent.startAt <= new Date();
        let attentionReason;
        if (!started) {
          try {
            if (task.kind === 'course') await assignCourseHorsesInTransaction(tx, parent.id);
            else await assignEventHorsesInTransaction(tx, parent.id);
          } catch (error) {
            // Horaires historiques manquants : intervention métier, pas boucle de retry SQL.
            if (!(error instanceof AppError) || error.statusCode >= 500) throw error;
            attentionReason = error.message;
          }
        }
        const where = { OR: [{ horseId: null }, { horse: { status: { not: 'fit' } } }] };
        const missing =
          task.kind === 'course'
            ? await tx.courseEnrollment.count({
                where: { ...where, courseId: parent.id, releasedAt: null },
              })
            : await tx.eventRegistration.count({
                where: { ...where, eventId: parent.id, status: { not: 'cancelled' } },
              });
        outcome = missing ? 'needs_action' : 'assigned';
        if (missing) await notifyMissing(tx, parent, task.kind, missing, started, attentionReason);
      }
      await tx.horseReassignmentTask.update({
        where: { id: task.id },
        data: {
          completedAt: new Date(),
          outcome,
          lastErrorCode: null,
          attempts: { increment: 1 },
        },
      });
      return true;
    });
    if (changed) await invalidatePlanningCache();
    return changed;
  } catch (error) {
    await db.horseReassignmentTask.updateMany({
      where: { id: taskId, revision, completedAt: null },
      data: {
        attempts: { increment: 1 },
        lastErrorCode: 'REASSIGNMENT_FAILED',
        nextAttemptAt: new Date(Date.now() + 30000),
      },
    });
    throw error;
  }
}

export async function processPendingHorseReassignments({ shouldStop = () => false } = {}) {
  const tasks = await prisma.horseReassignmentTask.findMany({
    where: { completedAt: null, nextAttemptAt: { lte: new Date() } },
    orderBy: { queuedAt: 'asc' },
    take: 20,
    select: { id: true },
  });
  for (const task of tasks) {
    if (shouldStop()) break;
    try {
      await processHorseReassignment(task.id);
    } catch (error) {
      logger.error({ error, taskId: task.id }, 'Réattribution différée, nouvelle tentative prévue');
    }
  }
}

/** Seule la trace technique terminée est purgée ; une tâche en attente n'expire pas. */
export async function purgeCompletedHorseReassignments() {
  return prisma.horseReassignmentTask.deleteMany({
    where: { completedAt: { lt: new Date(Date.now() - 30 * 86400000) } },
  });
}
