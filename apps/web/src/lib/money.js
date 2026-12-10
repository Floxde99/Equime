/**
 * Formatage monétaire FR — vitrine et compte famille.
 * @param {number} cents
 */
export function formatEuroCents(cents) {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(
    (Number(cents) || 0) / 100
  );
}

/**
 * Prix d'événement public : montant ou « Gratuit » si 0.
 * @param {number | null | undefined} cents
 * @returns {string}
 */
export function formatEventPrice(cents) {
  if (cents == null || cents === '') return '';
  if (Number(cents) === 0) return 'Gratuit';
  return formatEuroCents(cents);
}

/** Convertit une saisie en euros en centimes entiers pour l’API. */
export function parseEuroInput(value) {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(String(value ?? '').trim());
  if (!match) return Number.NaN;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : Number.NaN;
}
