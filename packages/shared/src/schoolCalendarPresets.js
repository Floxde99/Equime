/**
 * Aide à la saisie uniquement : le club vérifie ses jours de fermeture avant publication.
 * Source consultée le 12 octobre 2026 : Service Public, calendrier scolaire 2026–2027.
 * Début de fermeture inclus, jour de reprise exclu ; aucune date de trimestre inventée.
 */
export const SCHOOL_CALENDAR_SOURCE =
  'https://www.service-public.gouv.fr/particuliers/actualites/A18563';

export const MARSEILLE_2026_HOLIDAYS = [
  { label: 'Toussaint', startOn: '2026-10-17', resumeOn: '2026-11-02' },
  { label: 'Noël', startOn: '2026-12-19', resumeOn: '2027-01-04' },
  { label: 'Hiver', startOn: '2027-02-20', resumeOn: '2027-03-08' },
  { label: 'Printemps', startOn: '2027-04-17', resumeOn: '2027-05-03' },
  { label: 'Fermeture scolaire du 7 mai', startOn: '2027-05-07', resumeOn: '2027-05-08' },
];

export const MARSEILLE_CALENDAR_PRESETS = {
  2026: { source: SCHOOL_CALENDAR_SOURCE, closures: MARSEILLE_2026_HOLIDAYS },
  2027: {
    source: 'https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000054459736',
    closures: [
      { label: 'Toussaint', startOn: '2027-10-23', resumeOn: '2027-11-08' },
      { label: 'Noël', startOn: '2027-12-18', resumeOn: '2028-01-03' },
      { label: 'Hiver', startOn: '2028-02-05', resumeOn: '2028-02-21' },
      { label: 'Printemps', startOn: '2028-04-08', resumeOn: '2028-04-24' },
      { label: 'Pont scolaire de mai', startOn: '2028-05-26', resumeOn: '2028-05-28' },
    ],
  },
};
