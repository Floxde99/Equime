// @ts-check
/**
 * TVA des factures (ADR 010). Les prix du club sont saisis TTC, comme ils sont
 * affichés aux familles : on en extrait la part de TVA, arrondie au centime.
 */

/**
 * Décompose un montant TTC en HT + TVA.
 * @param {number} totalCents Montant TTC en centimes
 * @param {number} rateBp Taux en points de base (550 = 5,5 %) ; 0 = pas de TVA
 * @returns {{ htCents: number, vatCents: number }}
 */
export function splitVatIncluded(totalCents, rateBp) {
  if (rateBp <= 0) return { htCents: totalCents, vatCents: 0 };
  const htCents = Math.round((totalCents * 10_000) / (10_000 + rateBp));
  return { htCents, vatCents: totalCents - htCents };
}

/**
 * @param {number} rateBp
 * @returns {string} ex. « 5,5 % »
 */
export function formatVatRate(rateBp) {
  return `${(rateBp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;
}
