/** Charge, montures et disponibilités changent ensemble. Le client est celui de la session
 * ayant engagé la mutation, comme les autres invalidations privées de l'application.
 */
export function invalidateHorseWork(queryClient) {
  return Promise.all(
    [
      'horses',
      'admin-horse',
      'instructor-horse',
      'load-alerts',
      'dashboard-kpis',
      'horse-options',
      'planning',
    ].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
  );
}
