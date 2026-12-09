import {
  createCourseSchema,
  createDiscountRuleSchema,
  createEventSchema,
  createSubscriptionPlanSchema,
  updateCourseSchema,
  updateDiscountRuleSchema,
  updateEventSchema,
  updateSubscriptionPlanSchema,
} from '@equime/shared';
import { describe, expect, it } from 'vitest';

describe('modifications partielles des activités', () => {
  it('renomme un cours sans changer son état ni ses niveaux', () => {
    const patch = updateCourseSchema.parse({ title: 'Nouveau titre' });
    expect(patch).toEqual({ title: 'Nouveau titre' });
    const existing = { status: 'cancelled', minLevel: 'galop_3', maxLevel: 'galop_5' };
    expect({ ...existing, ...patch }).toEqual({ ...existing, title: 'Nouveau titre' });
  });

  it('renomme un stage sans effacer son prix', () => {
    const patch = updateEventSchema.parse({ title: 'Stage renommé' });
    expect(patch).toEqual({ title: 'Stage renommé' });
    expect({ priceCents: 7500, ...patch }.priceCents).toBe(7500);
  });

  it('conserve un passage explicite à un stage gratuit', () => {
    expect(updateEventSchema.parse({ priceCents: 0 })).toEqual({ priceCents: 0 });
  });

  it('ne transforme pas un PATCH vide en modifications implicites', () => {
    expect(updateCourseSchema.parse({})).toEqual({});
    expect(updateEventSchema.parse({})).toEqual({});
    expect(updateSubscriptionPlanSchema.parse({})).toEqual({});
    expect(updateDiscountRuleSchema.parse({})).toEqual({});
  });

  it('renomme une formule inactive sans la remettre en vente', () => {
    const patch = updateSubscriptionPlanSchema.parse({ name: 'Formule archivée' });
    expect({ active: false, ...patch }).toEqual({ active: false, name: 'Formule archivée' });
    expect(updateSubscriptionPlanSchema.parse({ active: true })).toEqual({ active: true });
  });

  it('modifie une réduction inactive sans la réactiver', () => {
    const patch = updateDiscountRuleSchema.parse({ percentage: 15 });
    expect({ active: false, ...patch }).toEqual({ active: false, percentage: 15 });
    expect(updateDiscountRuleSchema.parse({ active: false })).toEqual({ active: false });
  });

  it('active explicitement les formules et réductions à leur création par défaut', () => {
    expect(
      createSubscriptionPlanSchema.parse({
        name: 'Découverte',
        sessionsPerWeek: 1,
      }).active
    ).toBe(true);
    expect(createDiscountRuleSchema.parse({ label: 'Famille', percentage: 10 }).active).toBe(true);
  });

  it('préserve les valeurs par défaut à la création des cours', () => {
    expect(
      createCourseSchema.parse({
        title: 'Cours',
        instructorId: 'instructor',
        spaceId: 'space',
        capacity: 8,
        startAt: '2027-01-05T10:00:00Z',
        endAt: '2027-01-05T11:00:00Z',
      })
    ).toMatchObject({ minLevel: 'initiation', maxLevel: 'galop_7', status: 'scheduled' });
  });

  it('préserve le prix gratuit par défaut à la création des événements', () => {
    expect(
      createEventSchema.parse({
        title: 'Stage',
        type: 'stage',
        instructorId: 'coach-fixture',
        spaceId: 'space-fixture',
        capacity: 8,
        startAt: '2027-01-05T10:00:00Z',
        endAt: '2027-01-05T11:00:00Z',
      })
    ).toMatchObject({ priceCents: 0 });
  });

  it('refuse une série dépassant un an et conserve une saison de septembre à juin', () => {
    const course = {
      title: 'Cours annuel',
      instructorId: 'instructor',
      spaceId: 'space',
      capacity: 8,
      startAt: '2026-09-05T08:00:00Z',
      endAt: '2026-09-05T09:00:00Z',
      recurrenceRule: 'weekly',
    };
    expect(
      createCourseSchema.safeParse({ ...course, recurrenceEndDate: '9999-06-30T10:00:00Z' }).success
    ).toBe(false);
    expect(
      createCourseSchema.safeParse({ ...course, recurrenceEndDate: '2027-06-30T10:00:00Z' }).success
    ).toBe(true);
  });
});
