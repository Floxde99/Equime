#!/usr/bin/env node
// @ts-check
/**
 * Contrôle des vulnérabilités des dépendances (CI).
 *
 * Remplace `npm audit --omit=dev --audit-level=high`, qui ne permet pas de
 * documenter une exception : la seule alternative serait d'abaisser le seuil
 * global, ce qui masquerait aussi les vulnérabilités futures.
 *
 * Ici, chaque exception est nominative, justifiée et datée. Toute advisory
 * high/critical non listée fait échouer la CI.
 *
 * Usage : node scripts/audit-ci.mjs
 */
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { evaluateAudit, parseAuditResult } from './audit-policy.mjs';

/** Seuils considérés comme bloquants. */

/**
 * Exceptions acceptées, par identifiant d'advisory.
 * Chaque entrée doit porter une justification d'exposition réelle et une date
 * de réexamen. Retirer l'entrée dès qu'un correctif non-cassant existe.
 *
 * @type {Record<string, { paquet: string, motif: string, reexamen: string }>}
 */
export const EXCEPTIONS = {
  'GHSA-7589-6fvf-x4pw': {
    paquet: 'effect via @prisma/config (Prisma 7.10.1)',
    motif:
      'ReDoS de Schema.TemplateLiteral : aucun appel de ce constructeur dans @prisma/config 7.10.1 ni dans les sources API. La CLI valide une configuration locale avec Schema.Struct/String ; les entrées HTTP sont validées avec Zod. Prisma impose Effect 3.20.0 et le remplacement essayé ne donne pas un graphe npm valide. Conserver cette alerte visible et retirer cette exception dès un correctif compatible ; voir ADR 069.',
    reexamen: '2026-12-21',
  },
};

export function runAudit({
  execute = () =>
    spawnSync('npm audit --omit=dev --audit-level=high --json', {
      encoding: 'utf8',
      shell: true,
      maxBuffer: 32 * 1024 * 1024,
      timeout: 60_000,
    }),
  output = console,
  now = new Date(),
} = {}) {
  try {
    const decision = evaluateAudit(parseAuditResult(execute()), EXCEPTIONS, now);
    for (const { id, exception } of decision.accepted)
      output.log(
        `· ${id} — exception acceptée (${exception.paquet}) — réexamen ${exception.reexamen}`
      );
    for (const id of decision.unused)
      output.log(`· ${id} — exception devenue inutile, la retirer de scripts/audit-ci.mjs`);
    if (decision.rejected.length) {
      for (const { id, severity, expired, exception, paquets } of decision.rejected)
        output.error(
          `${id} (${severity}) — ${expired ? `réexamen échu depuis le ${exception.reexamen}` : 'exception absente'} — paquets : ${[...paquets].join(', ')}`
        );
      return 1;
    }
    output.log(
      `Aucune vulnérabilité high/critical non traitée (${decision.accepted.length} exception(s)).`
    );
    return 0;
  } catch (error) {
    // Aucun stdout/stderr brut : ils peuvent contenir des URL ou paramètres confidentiels.
    output.error(`Audit bloqué : ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  process.exitCode = runAudit();
