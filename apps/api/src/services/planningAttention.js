import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';

import { ACTIVE_COURSE_ENROLLMENT } from './courseBooking.js';
import { riderPlanningAttentionRows } from './riderPlanningAttention.js';

const PAGE_SIZE = 20;
const INVALID_INSTRUCTOR = {
  OR: [
    { banned: true },
    { anonymizedAt: { not: null } },
    { role: { notIn: ['admin', 'instructor'] } },
  ],
};

/** État dérivé : une suspension reste visible même si aucun worker n'a tourné.
 * Inclut les séances commencées non terminées sans autoriser la réécriture de leur historique.
 * Pagination et total partagent un snapshot SQL ; l'actualisation peut déplacer les pages.
 */
export async function listPlanningAttention({ kind = 'course', page = 0 }) {
  const now = new Date();
  const isCourse = kind === 'course';
  const isRider = kind === 'rider';
  const model = isCourse ? prisma.course : prisma.event;
  const courseWhere = {
    endAt: { gt: now },
    status: { in: ['scheduled', 'ongoing'] },
    instructor: INVALID_INSTRUCTOR,
  };
  const eventWhere = {
    endAt: { gt: now },
    OR: [{ type: 'stage', instructorId: null }, { instructor: { is: INVALID_INSTRUCTOR } }],
  };
  const where = isCourse ? courseWhere : eventWhere;
  const riderRows = riderPlanningAttentionRows(now);
  const [courseTotal, eventTotal, riderCount, rows] = await prisma.$transaction(
    [
      prisma.course.count({ where: courseWhere }),
      prisma.event.count({ where: eventWhere }),
      prisma.$queryRaw(Prisma.sql`SELECT count(*)::int AS total FROM (${riderRows}) attention`),
      isRider
        ? prisma.$queryRaw(
            Prisma.sql`SELECT * FROM (${riderRows}) attention ORDER BY "startAt", source, id OFFSET ${page * PAGE_SIZE} LIMIT ${PAGE_SIZE}`
          )
        : model.findMany({
            where,
            orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
            skip: page * PAGE_SIZE,
            take: PAGE_SIZE,
            select: {
              id: true,
              title: true,
              startAt: true,
              endAt: true,
              _count: {
                select: isCourse
                  ? { enrollments: { where: ACTIVE_COURSE_ENROLLMENT } }
                  : { registrations: { where: { status: { not: 'cancelled' } } } },
              },
            },
          }),
    ],
    { isolationLevel: 'RepeatableRead' }
  );
  return {
    kind,
    page,
    pageSize: PAGE_SIZE,
    total: isRider ? riderCount[0].total : isCourse ? courseTotal : eventTotal,
    totals: { course: courseTotal, event: eventTotal, rider: riderCount[0].total },
    items: isRider
      ? rows.map((row) => ({ ...row, kind, started: row.startAt <= now }))
      : rows.map(({ _count, ...row }) => ({
          ...row,
          kind,
          started: row.startAt <= now,
          enrolledCount: isCourse ? _count.enrollments : _count.registrations,
        })),
  };
}
