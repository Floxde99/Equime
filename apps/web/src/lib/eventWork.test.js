import {
  createEventSchema,
  eventWorkSlots,
  eventWorkHours,
  updateEventSchema,
} from '@equime/shared';
import { describe, expect, it } from 'vitest';

const event = {
  title: 'Stage fictif',
  type: 'stage',
  instructorId: 'coach-fixture',
  spaceId: 'space-fixture',
  capacity: 8,
  priceCents: 0,
  startAt: new Date('2027-04-12T07:00:00Z'),
  endAt: new Date('2027-04-14T15:00:00Z'),
  dailyWorkPeriods: [
    { start: '09:00', end: '12:00' },
    { start: '14:00', end: '17:00' },
  ],
};
describe('Travail quotidien des chevaux en stage', () => {
  it('compte trois journées de six heures, sans nuits ni pause', () => {
    expect(eventWorkHours(event)).toBe(18);
    const slots = eventWorkSlots(event);
    expect(slots).toHaveLength(6);
    expect(slots[2].startAt.toISOString()).toBe('2027-04-13T07:00:00.000Z');
    expect(createEventSchema.safeParse(event).success).toBe(true);
  });
  it('conserve la même heure de Marseille après le changement d’heure', () => {
    const slots = eventWorkSlots({
      ...event,
      startAt: new Date('2027-03-27T08:00:00Z'),
      endAt: new Date('2027-03-29T15:00:00Z'),
    });
    expect(slots[0].startAt.toISOString()).toBe('2027-03-27T08:00:00.000Z');
    expect(slots[2].startAt.toISOString()).toBe('2027-03-28T07:00:00.000Z');
    expect(
      eventWorkHours({
        ...event,
        startAt: new Date('2027-03-27T08:00:00Z'),
        endAt: new Date('2027-03-29T15:00:00Z'),
      })
    ).toBe(18);
  });
  it.each(
    [
      [],
      [{ start: '12:00', end: '09:00' }],
      [
        { start: '09:00', end: '12:00' },
        { start: '11:00', end: '14:00' },
      ],
      [{ start: '08:00', end: '10:00' }],
      [{ start: '09:00', end: '18:00' }],
      [{ start: '24:00', end: '25:00' }],
    ].map((periods) => [periods])
  )('refuse les horaires absents, invalides ou hors du séjour : %j', (dailyWorkPeriods) => {
    expect(createEventSchema.safeParse({ ...event, dailyWorkPeriods }).success).toBe(false);
  });
  it('ne devine pas les horaires historiques mais permet leur lecture conservatrice', () => {
    expect(() => eventWorkSlots({ ...event, dailyWorkPeriods: [] })).toThrow(/Renseignez/);
    expect(eventWorkHours({ ...event, dailyWorkPeriods: [] }, { allowUnknown: true })).toBe(56);
  });
  it('garde le créneau entier pour un événement sur une journée sans plages distinctes', () => {
    expect(
      eventWorkHours({ ...event, endAt: new Date('2027-04-12T08:00:00Z'), dailyWorkPeriods: [] })
    ).toBe(1);
  });
  it('refuse une plage à heure inexistante au changement d’heure', () => {
    expect(
      createEventSchema.safeParse({
        ...event,
        startAt: new Date('2027-03-27T00:00:00Z'),
        endAt: new Date('2027-03-29T22:00:00Z'),
        dailyWorkPeriods: [{ start: '02:15', end: '03:30' }],
      }).success
    ).toBe(false);
  });
  it('n’ajoute pas de valeur par défaut à une modification partielle', () => {
    expect(updateEventSchema.parse({ title: 'Autre titre' })).toEqual({ title: 'Autre titre' });
  });
  it('exige un responsable et un espace pour un nouveau stage, sans les imposer à une compétition extérieure', () => {
    for (const field of ['instructorId', 'spaceId'])
      expect(createEventSchema.safeParse({ ...event, [field]: '' }).success).toBe(false);
    expect(
      createEventSchema.safeParse({
        ...event,
        type: 'competition_external',
        instructorId: '',
        spaceId: '',
      }).success
    ).toBe(true);
  });
});
