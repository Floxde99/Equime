import { Prisma } from '../../generated/prisma/client.js';

/** Comparaisons de RiderLevel : même enum PostgreSQL ordonné de initiation à galop_7
 * pour le cavalier, le cours et le cheval (migration initiale et schéma courant).
 * Aucun instantané nominatif n'est persisté : les profils sont lus dans leur état courant.
 */
export function riderPlanningAttentionRows(now) {
  return Prisma.sql`
    SELECT ce.id, 'course'::text AS source, c.id AS "parentId", c.title,
      c."startAt", c."endAt", r.id AS "riderId", r."firstName", r."lastName",
      r.level::text AS level, c."minLevel"::text AS "courseMinLevel",
      c."maxLevel"::text AS "courseMaxLevel", h.id AS "horseId", h.name AS "horseName",
      h."minLevel"::text AS "horseMinLevel",
      (r.level < c."minLevel" OR r.level > c."maxLevel") AS "courseMismatch",
      COALESCE(r.level < h."minLevel", false) AS "horseMismatch"
    FROM course_enrollments ce
    JOIN courses c ON c.id = ce."courseId"
    JOIN riders r ON r.id = ce."riderId"
    LEFT JOIN horses h ON h.id = ce."horseId"
    WHERE ce."releasedAt" IS NULL AND c.status IN ('scheduled', 'ongoing')
      AND c."endAt" > ${now}
      AND (r.level < c."minLevel" OR r.level > c."maxLevel" OR r.level < h."minLevel")
    UNION ALL
    SELECT er.id, 'event'::text AS source, e.id AS "parentId", e.title,
      e."startAt", e."endAt", r.id AS "riderId", r."firstName", r."lastName",
      r.level::text AS level, NULL::text AS "courseMinLevel", NULL::text AS "courseMaxLevel",
      h.id AS "horseId", h.name AS "horseName", h."minLevel"::text AS "horseMinLevel",
      false AS "courseMismatch", true AS "horseMismatch"
    FROM event_registrations er
    JOIN events e ON e.id = er."eventId"
    JOIN riders r ON r.id = er."riderId"
    JOIN horses h ON h.id = er."horseId"
    WHERE er.status <> 'cancelled' AND e."endAt" > ${now} AND r.level < h."minLevel"
  `;
}
