// @ts-check
/** Allocation commune à toutes les factures, dans leur transaction d'insertion.
 * @param {any} tx
 */
export async function nextInvoiceNumber(tx) {
  const year = new Date().getUTCFullYear();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(730012, ${year}::integer)`;
  const pattern = `^FAC-${year}-([0-9]+)$`;
  const [latest] = await tx.$queryRaw`
    SELECT COALESCE(MAX(substring("number" from ${pattern})::bigint), 0) AS "counter"
    FROM "invoices" WHERE "number" ~ ${pattern}
  `;
  return `FAC-${year}-${String(latest.counter + 1n).padStart(4, '0')}`;
}
