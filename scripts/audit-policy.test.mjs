import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EXCEPTIONS, runAudit } from './audit-ci.mjs';
import { evaluateAudit, parseAuditResult } from './audit-policy.mjs';

const id = 'GHSA-test-1111-2222';
const advisory = (severity = 'high') => ({
  source: 123,
  url: `https://github.com/advisories/${id}`,
  severity,
  title: 'Fixture vulnérabilité',
});
const entry = (severity = 'high', via = [advisory(severity)]) => ({ severity, via });
function report(vulnerabilities = {}) {
  const levels = ['info', 'low', 'moderate', 'high', 'critical'];
  const counts = Object.fromEntries(
    levels.map((level) => [
      level,
      Object.values(vulnerabilities).filter((item) => item.severity === level).length,
    ])
  );
  return {
    auditReportVersion: 2,
    vulnerabilities,
    metadata: { vulnerabilities: { ...counts, total: Object.keys(vulnerabilities).length } },
  };
}
const result = (data = report(), status = 0) => ({ stdout: JSON.stringify(data), status });
const exception = (reexamen = '2026-10-14') => ({
  paquet: 'fixture',
  motif: 'Exposition vérifiée de fixture',
  reexamen,
});
const today = new Date('2026-10-14T12:00:00Z');
const decide = (data, exceptions = {}) =>
  evaluateAudit(
    parseAuditResult(
      result(
        data,
        data.metadata.vulnerabilities.high + data.metadata.vulnerabilities.critical > 0 ? 1 : 0
      )
    ),
    exceptions,
    today
  );

test('un code 1 avec un rapport sans high/critical bloque', () => {
  assert.throws(() => parseAuditResult(result(report(), 1)));
});
test('un code 0 avec un rapport high bloque aussi', () => {
  assert.throws(() => parseAuditResult(result(report({ lib: entry() }), 0)));
});

test('un rapport complet vide réussit', () => {
  assert.deepEqual(decide(report()), { accepted: [], rejected: [], unused: [] });
});
for (const [label, value] of [
  ['erreur registre JSON', { error: { code: 'ECONNREFUSED' } }],
  ['erreur avec rapport apparent', { ...report(), error: { code: 'EAUDIT' } }],
  ['rapport vide', {}],
  ['vulnérabilités absentes', { ...report(), vulnerabilities: undefined }],
  ['ancien format', { ...report(), auditReportVersion: 1 }],
  ['tableau', { ...report(), vulnerabilities: [] }],
  ['compteurs absents', { ...report(), metadata: {} }],
  [
    'compteurs incohérents',
    {
      ...report(),
      metadata: {
        vulnerabilities: { info: 0, low: 0, moderate: 0, high: 1, critical: 0, total: 1 },
      },
    },
  ],
  ['gravité inconnue', report({ lib: entry('unknown') })],
  ['graphe incomplet', report({ lib: entry('high', ['absent']) })],
  ['advisory sans identifiant', report({ lib: entry('high', [{ severity: 'high' }]) })],
])
  test(`refuse ${label}`, () => assert.throws(() => parseAuditResult(result(value, 1))));

for (const [label, extra] of [
  ['commande introuvable', { error: new Error('spawn failure') }],
  ['timeout', { error: new Error('ETIMEDOUT'), signal: 'SIGTERM' }],
  ['signal', { signal: 'SIGTERM' }],
  ['code inattendu', { status: 2 }],
  ['code absent', { status: null }],
  ['JSON tronqué', { stdout: '{' }],
  ['sortie vide', { stdout: '' }],
])
  test(`refuse ${label} même avec une sortie rassurante`, () =>
    assert.throws(() => parseAuditResult({ ...result(), ...extra })));

test('une vulnérabilité high ou critical non couverte bloque', () => {
  for (const severity of ['high', 'critical'])
    assert.equal(decide(report({ lib: entry(severity) })).rejected.length, 1);
});
test('les gravités inférieures au seuil ne bloquent pas', () => {
  assert.equal(decide(report({ lib: entry('moderate') })).rejected.length, 0);
});
test('exception valable jusqu’à la fin du jour UTC de réexamen', () => {
  assert.equal(decide(report({ lib: entry() }), { [id]: exception() }).accepted.length, 1);
});
test('exception expirée bloque sans prolongation automatique', () => {
  const decision = decide(report({ lib: entry() }), { [id]: exception('2026-10-13') });
  assert.equal(decision.accepted.length, 0);
  assert.equal(decision.rejected[0].expired, true);
});
for (const date of ['2026-02-30', '2026-13-01', '14/10/2026', ''])
  test(`date d'exception invalide : ${date}`, () =>
    assert.throws(() => decide(report(), { [id]: exception(date) })));
test('exception sans justification refusée même inutilisée', () => {
  assert.throws(() => decide(report(), { [id]: { ...exception(), motif: '' } }));
});
test('exception devenue inutile signalée sans masquer de vulnérabilité', () => {
  assert.deepEqual(decide(report(), { [id]: exception('2025-01-01') }).unused, [id]);
});
test('déduplique les advisories propagées en conservant tous les paquets', () => {
  const decision = decide(report({ lib: entry(), parent: entry('high', ['lib']) }));
  assert.equal(decision.rejected.length, 1);
  assert.deepEqual([...decision.rejected[0].paquets].sort(), ['lib', 'parent']);
});
test('un parent high ne disparaît pas derrière une racine moderate', () => {
  assert.throws(() => decide(report({ lib: entry('moderate'), parent: entry('high', ['lib']) })));
});
test('une racine high ne promeut pas une autre advisory moderate du même paquet', () => {
  const moderate = {
    ...advisory('moderate'),
    url: 'https://github.com/advisories/GHSA-other-1111-2222',
  };
  const decision = decide(
    report({ lib: entry('high', [advisory(), moderate]), parent: entry('high', ['lib']) }),
    { [id]: exception() }
  );
  assert.equal(decision.accepted.length, 1);
  assert.equal(decision.rejected.length, 0);
});
test('une advisory sans GHSA conserve son identifiant source', () => {
  const decision = decide(report({ lib: entry('high', [{ source: 42, severity: 'high' }]) }));
  assert.equal(decision.rejected[0].id, 'npm:42');
});
test('un cycle sans advisory ou une entrée high vide bloque', () => {
  for (const vulnerabilities of [
    { lib: entry('high', []) },
    { lib: entry('high', ['other']), other: entry('high', ['lib']) },
  ])
    assert.throws(() => decide(report(vulnerabilities)));
});
test('un cycle avec une racine reste analysable et bloquant', () => {
  assert.equal(
    decide(report({ lib: entry('high', ['parent', advisory()]), parent: entry('high', ['lib']) }))
      .rejected.length,
    1
  );
});
test('la commande CI retourne un échec sans imprimer le JSON d’erreur brut', () => {
  const messages = [];
  const code = runAudit({
    execute: () => result({ error: { message: 'SECRET_FIXTURE' } }, 1),
    output: { log: (msg) => messages.push(msg), error: (msg) => messages.push(msg) },
  });
  assert.equal(code, 1);
  assert.equal(messages.join().includes('SECRET_FIXTURE'), false);
});
test('la commande CI refuse un avis sans exception ou après son échéance', () => {
  const knownId = Object.keys(EXCEPTIONS)[0] ?? id;
  const data = report({
    lib: entry('high', [{ ...advisory(), url: `https://github.com/advisories/${knownId}` }]),
  });
  const output = { log() {}, error() {} };
  assert.equal(
    runAudit({ execute: () => result(data, 1), output, now: today }),
    EXCEPTIONS[knownId] ? 0 : 1
  );
  assert.equal(
    runAudit({ execute: () => result(data, 1), output, now: new Date('2030-01-01') }),
    1
  );
});
