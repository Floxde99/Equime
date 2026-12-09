/** Bornes comptables françaises, indépendantes du fuseau du serveur. */
export function parisMonthRange(now = new Date()) {
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
  const monthDay = `${today.slice(0, 7)}-01`;
  const midnightUtc = new Date(`${monthDay}T00:00:00Z`);
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(midnightUtc)
  );
  return {
    startInstant: new Date(midnightUtc.getTime() - hour * 3600000),
    firstDay: midnightUtc,
    today: new Date(`${today}T00:00:00Z`),
  };
}
