import { clubCivilTime, clubInstantsFromCivil } from '@equime/shared';
import { z } from 'zod';

/**
 * Convertit une chaîne vide en `undefined` pour les champs optionnels Zod.
 * @param {unknown} value
 */
export function blankToUndefined(value) {
  return value === '' ? undefined : value;
}

/** Valeur du champ en heure de Marseille, indépendante du fuseau de l’appareil. */
export function toClubDatetimeLocalValue(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(clubCivilTime(date)).toISOString().slice(0, 16);
}

/** Convertit les horaires du formulaire avant les validations métier du schéma. */
export function withClubDatetimes(schema, fields, original = {}) {
  return z.preprocess((input, ctx) => {
    if (!input || typeof input !== 'object') return input;
    const values = { ...input };
    for (const field of fields) {
      const value = values[field];
      if (value === '' || value === undefined) {
        values[field] = undefined;
        continue;
      }
      // Une modification sans changement de ce champ conserve l’instant exact déjà enregistré.
      if (original[field] && value === toClubDatetimeLocalValue(original[field])) {
        values[field] = new Date(original[field]);
        continue;
      }
      const instants = clubInstantsFromCivil(Date.parse(`${value}Z`));
      if (instants.length === 1) {
        values[field] = instants[0];
      } else {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: instants.length
            ? 'Cette heure se répète à Marseille. Choisissez un horaire hors du changement d’heure.'
            : 'Cette heure n’existe pas à Marseille à cette date.',
        });
      }
    }
    return values;
  }, schema);
}
