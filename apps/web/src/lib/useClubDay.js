import { clubCivilTime, clubInstantFromCivil } from '@equime/shared';
import { useEffect, useState } from 'react';

/** Un instant représentatif du jour du club, actualisé à minuit et à la reprise de l’onglet. */
export function useClubDay() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer;
    function refresh() {
      clearTimeout(timer);
      const current = new Date();
      const civil = new Date(clubCivilTime(current));
      civil.setUTCHours(24, 0, 0, 0);
      const nextDay = clubInstantFromCivil(civil.getTime());
      setNow(current);
      timer = setTimeout(refresh, nextDay.getTime() - current.getTime());
    }

    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return now;
}
