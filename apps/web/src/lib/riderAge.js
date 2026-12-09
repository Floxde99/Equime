/** Une date effacée ne doit jamais être interprétée comme le 1er janvier 1970. */
export function isMinor(birthdate, now = new Date()) {
  if (!birthdate) return null;
  const birth = new Date(birthdate);
  if (Number.isNaN(birth.getTime())) return null;
  const eighteenth = new Date(
    Date.UTC(birth.getUTCFullYear() + 18, birth.getUTCMonth(), birth.getUTCDate())
  );
  return now < eighteenth;
}
