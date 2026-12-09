// @ts-check
/**
 * Service bénévolat — CRUD admin et inscriptions client.
 */
import { volunteerMissionStateSchema } from '@equime/shared';

import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';

const MISSION_SELECT = {
  id: true,
  title: true,
  description: true,
  startAt: true,
  endAt: true,
  slots: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { signups: true } },
};

function formatMission(mission) {
  return {
    ...mission,
    signupCount: mission._count.signups,
    remainingSlots: Math.max(0, mission.slots - mission._count.signups),
  };
}

export async function listVolunteerMissions(viewer) {
  const missions = await prisma.volunteerMission.findMany({
    select: MISSION_SELECT,
    orderBy: { startAt: 'asc' },
  });
  const ownSignups = viewer
    ? await prisma.volunteerSignup.findMany({
        where: { userId: viewer.id },
        select: { missionId: true },
      })
    : [];
  const signedIds = new Set(ownSignups.map((signup) => signup.missionId));
  const now = new Date();
  return missions.map((mission) => {
    const formatted = formatMission(mission);
    const isSignedUp = signedIds.has(mission.id);
    return {
      ...formatted,
      isSignedUp,
      canSignup:
        viewer?.role === 'client' &&
        !isSignedUp &&
        mission.startAt > now &&
        formatted.remainingSlots > 0,
      canCancelSignup: viewer?.role === 'client' && isSignedUp && mission.startAt > now,
    };
  });
}

async function lockMission(tx, missionId) {
  await tx.$queryRaw`SELECT id FROM "volunteer_missions" WHERE id = ${missionId} FOR UPDATE`;
  const mission = await tx.volunteerMission.findUnique({
    where: { id: missionId },
    select: MISSION_SELECT,
  });
  if (!mission) throw AppError.notFound('Mission introuvable');
  return mission;
}

/** @param {object} input */
export async function createVolunteerMission(input) {
  const mission = await prisma.volunteerMission.create({
    data: {
      title: input.title,
      description: input.description ?? null,
      startAt: input.startAt,
      endAt: input.endAt ?? null,
      slots: input.slots,
    },
    select: MISSION_SELECT,
  });
  return formatMission(mission);
}

/** @param {string} missionId @param {Partial<object>} input */
export async function updateVolunteerMission(missionId, input) {
  const mission = await prisma.$transaction(async (tx) => {
    const existing = await lockMission(tx, missionId);
    const merged = {
      ...existing,
      ...input,
      description: input.description ?? existing.description ?? undefined,
    };
    const parsed = volunteerMissionStateSchema.safeParse(merged);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0].message);
    if (merged.slots < existing._count.signups)
      throw AppError.conflict(
        'Le nombre de places ne peut pas être inférieur au nombre de bénévoles inscrits'
      );
    return tx.volunteerMission.update({
      where: { id: missionId },
      data: input,
      select: MISSION_SELECT,
    });
  });
  return formatMission(mission);
}

/** @param {string} missionId */
export async function deleteVolunteerMission(missionId) {
  await prisma.$transaction(async (tx) => {
    const mission = await lockMission(tx, missionId);
    if (mission._count.signups > 0)
      throw AppError.conflict('Impossible de supprimer une mission avec des bénévoles inscrits');
    await tx.volunteerMission.delete({ where: { id: missionId } });
  });
}

/**
 * @param {string} missionId
 * @param {string} userId
 */
export async function signupVolunteerMission(missionId, userId) {
  return prisma.$transaction(async (tx) => {
    const mission = await lockMission(tx, missionId);
    if (mission.startAt <= new Date()) throw AppError.badRequest('Cette mission a déjà commencé');

    const existing = await tx.volunteerSignup.findUnique({
      where: { missionId_userId: { missionId, userId } },
    });
    if (existing) throw AppError.conflict('Vous êtes déjà inscrit à cette mission');

    if (mission._count.signups >= mission.slots) {
      throw AppError.conflict('Cette mission est complète');
    }

    return tx.volunteerSignup.create({
      data: { missionId, userId },
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        mission: { select: { id: true, title: true } },
      },
    });
  });
}

/** Désinscription de son propre compte uniquement ; aucun identifiant tiers transmis. */
export async function cancelVolunteerSignup(missionId, userId) {
  await prisma.$transaction(async (tx) => {
    const mission = await lockMission(tx, missionId);
    if (mission.startAt <= new Date())
      throw AppError.badRequest(
        'Une mission commencée ne peut plus être quittée depuis cet espace'
      );
    await tx.volunteerSignup.deleteMany({ where: { missionId, userId } });
  });
}
