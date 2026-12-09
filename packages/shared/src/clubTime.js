/** Horloge civile du club, indépendante du fuseau du navigateur/serveur. */
const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function clubCivilTime(instant) {
  const parts = Object.fromEntries(
    clock.formatToParts(instant).map(({ type, value }) => [type, value])
  );
  return Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
    instant.getUTCMilliseconds()
  );
}

/** Renvoie les instants possibles, du premier au second lors du retour à l'heure d'hiver. */
export function clubInstantsFromCivil(wallTime) {
  if (!Number.isFinite(wallTime)) return [];
  const offsets = new Set(
    [-86400000, 0, 86400000].map((shift) => {
      const sample = new Date(wallTime + shift);
      return clubCivilTime(sample) - sample.getTime();
    })
  );
  return [...offsets]
    .map((offset) => new Date(wallTime - offset))
    .filter((candidate) => clubCivilTime(candidate) === wallTime)
    .sort((first, second) => first.getTime() - second.getTime());
}

/** Refuse une heure locale inexistante ou double plutôt que choisir implicitement un décalage. */
export function clubInstantFromCivil(wallTime) {
  const candidates = clubInstantsFromCivil(wallTime);
  if (candidates.length !== 1)
    throw new RangeError(
      'Une occurrence tombe sur une heure inexistante ou ambiguë à Marseille ; choisissez un autre horaire'
    );
  return candidates[0];
}
