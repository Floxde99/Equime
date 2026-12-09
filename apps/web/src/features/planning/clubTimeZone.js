import { clubCivilTime, clubInstantsFromCivil } from '@equime/shared';
import { createPlugin } from '@fullcalendar/core';
import { NamedTimeZoneImpl } from '@fullcalendar/core/internal';

class ClubTimeZone extends NamedTimeZoneImpl {
  timestampToArray(timestamp) {
    const civil = new Date(clubCivilTime(new Date(timestamp)));
    return [
      civil.getUTCFullYear(),
      civil.getUTCMonth(),
      civil.getUTCDate(),
      civil.getUTCHours(),
      civil.getUTCMinutes(),
      civil.getUTCSeconds(),
      civil.getUTCMilliseconds(),
    ];
  }

  offsetForArray(parts) {
    const civil = Date.UTC(...parts);
    // Le calendrier privilégie le premier passage à l’automne. Au printemps,
    // le décalage précédant le saut avance une heure civile inexistante.
    const [first] = clubInstantsFromCivil(civil);
    if (first) return (civil - first.getTime()) / 60000;
    const previousDay = new Date(civil - 86400000);
    return (clubCivilTime(previousDay) - previousDay.getTime()) / 60000;
  }
}

export const clubTimeZonePlugin = createPlugin({
  name: 'equime-club-time-zone',
  namedTimeZonedImpl: ClubTimeZone,
});
