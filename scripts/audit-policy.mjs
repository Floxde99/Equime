const LEVELS = ['info', 'low', 'moderate', 'high', 'critical'];
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Une sortie JSON d'erreur ou un processus interrompu n'est jamais un audit réussi. */
export function parseAuditResult(result) {
  if (result.error || result.signal || ![0, 1].includes(result.status))
    throw new Error('Le processus npm audit a échoué ou a été interrompu.');
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new Error('Le rapport npm audit est absent ou illisible.');
  }
  if (
    !isObject(report) ||
    report.error ||
    report.auditReportVersion !== 2 ||
    !isObject(report.vulnerabilities)
  )
    throw new Error(
      'Le rapport npm audit est incomplet, en erreur ou de format non pris en charge.'
    );
  const counts = report.metadata?.vulnerabilities;
  if (!isObject(counts)) throw new Error('Les compteurs du rapport npm audit sont absents.');
  for (const level of [...LEVELS, 'total'])
    if (!Number.isInteger(counts[level]) || counts[level] < 0)
      throw new Error('Les compteurs du rapport npm audit sont invalides.');
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    if (!isObject(entry) || !LEVELS.includes(entry.severity) || !Array.isArray(entry.via))
      throw new Error(`Entrée de vulnérabilité invalide : ${name}.`);
    for (const via of entry.via) {
      if (typeof via === 'string') {
        if (!Object.hasOwn(report.vulnerabilities, via))
          throw new Error('Une dépendance du graphe de vulnérabilités est absente.');
      } else if (
        !isObject(via) ||
        !LEVELS.includes(via.severity) ||
        (!(typeof via.url === 'string' && /\/GHSA-[a-z0-9-]+\/?$/.test(via.url)) &&
          !(
            (typeof via.source === 'number' && Number.isFinite(via.source)) ||
            (typeof via.source === 'string' && via.source.trim())
          ))
      )
        throw new Error('Une advisory du rapport npm audit est invalide.');
    }
  }
  const entries = Object.values(report.vulnerabilities);
  if (
    counts.total !== entries.length ||
    LEVELS.some(
      (level) => counts[level] !== entries.filter((entry) => entry.severity === level).length
    )
  )
    throw new Error('Les compteurs et les vulnérabilités du rapport npm audit sont incohérents.');
  if (result.status !== (counts.high + counts.critical > 0 ? 1 : 0))
    throw new Error('Le code de sortie ne correspond pas au rapport npm audit au seuil high.');
  return report;
}

export function evaluateAudit(report, exceptions, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  if (!isObject(exceptions)) throw new Error('Configuration des exceptions invalide.');
  for (const [id, exception] of Object.entries(exceptions)) {
    if (
      !isObject(exception) ||
      typeof exception.paquet !== 'string' ||
      !exception.paquet.trim() ||
      typeof exception.motif !== 'string' ||
      !exception.motif.trim() ||
      typeof exception.reexamen !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(exception.reexamen) ||
      Number.isNaN(Date.parse(`${exception.reexamen}T00:00:00Z`)) ||
      new Date(`${exception.reexamen}T00:00:00Z`).toISOString().slice(0, 10) !== exception.reexamen
    )
      throw new Error(`Exception invalide : ${id}.`);
  }
  function roots(name, seen = new Set()) {
    if (seen.has(name)) return [];
    const visited = new Set([...seen, name]);
    return report.vulnerabilities[name].via.flatMap((via) => {
      if (typeof via === 'string') return roots(via, visited);
      const match = via.url?.match(/\/(GHSA-[a-z0-9-]+)\/?$/);
      return [
        { id: match?.[1] ?? `npm:${via.source}`, title: via.title ?? '', severity: via.severity },
      ];
    });
  }
  const blocking = new Map();
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    const advisories = roots(name);
    if (
      ['high', 'critical'].includes(entry.severity) &&
      !advisories.some((advisory) => ['high', 'critical'].includes(advisory.severity))
    )
      throw new Error(`Vulnérabilité bloquante sans advisory résolue : ${name}.`);
    for (const advisory of advisories) {
      // La gravité agrégée du paquet ne doit pas promouvoir ses autres advisories moderate.
      const severity = advisory.severity;
      if (!['high', 'critical'].includes(severity)) continue;
      const current = blocking.get(advisory.id);
      if (current) {
        current.paquets.add(name);
        if (severity === 'critical') current.severity = severity;
      } else blocking.set(advisory.id, { ...advisory, severity, paquets: new Set([name]) });
    }
  }
  const accepted = [],
    rejected = [];
  for (const [id, info] of blocking) {
    const exception = Object.hasOwn(exceptions, id) ? exceptions[id] : null;
    if (exception && today <= exception.reexamen) accepted.push({ id, ...info, exception });
    else rejected.push({ id, ...info, expired: Boolean(exception), exception });
  }
  return { accepted, rejected, unused: Object.keys(exceptions).filter((id) => !blocking.has(id)) };
}
