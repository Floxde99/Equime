import { expect, it } from 'vitest';

import { invalidateHorseWork } from './horseWorkQueries.js';
import { createSessionQueryClient } from './sessionQueryClient.js';

it('relit une charge et des options modifiées malgré les trente secondes de fraîcheur du cache', async () => {
  const client = createSessionQueryClient();
  client.setQueryData(['horses'], [{ id: 'h', weeklyLoadHours: 4 }]);
  client.setQueryData(['horse-options', 'course', 'enrollment'], ['h']);
  client.setQueryData(['admin-horse', 'h'], { weeklyLoadHours: 4 });
  client.setQueryData(['admin-invoices'], ['invoice']);
  await invalidateHorseWork(client);
  expect(
    await client.fetchQuery({
      queryKey: ['horses'],
      queryFn: async () => [{ id: 'h', weeklyLoadHours: 0 }],
    })
  ).toEqual([{ id: 'h', weeklyLoadHours: 0 }]);
  expect(
    await client.fetchQuery({
      queryKey: ['horse-options', 'course', 'enrollment'],
      queryFn: async () => [],
    })
  ).toEqual([]);
  expect(client.getQueryState(['admin-horse', 'h']).isInvalidated).toBe(true);
  expect(client.getQueryState(['admin-invoices']).isInvalidated).toBe(false);
  client.clear();
});

it('ne touche pas au cache d’une session différente', async () => {
  const previous = createSessionQueryClient(),
    current = createSessionQueryClient();
  current.setQueryData(['horses'], [{ id: 'other', weeklyLoadHours: 2 }]);
  await invalidateHorseWork(previous);
  expect(current.getQueryState(['horses']).isInvalidated).toBe(false);
  expect(current.getQueryData(['horses'])).toEqual([{ id: 'other', weeklyLoadHours: 2 }]);
  previous.clear();
  current.clear();
});
