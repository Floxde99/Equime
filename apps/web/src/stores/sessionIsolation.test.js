import { afterEach, describe, expect, it } from 'vitest';

import { useAuthStore } from './authStore.js';

const user = (id, role = 'client') => ({ id, role, firstName: id });
const store = () => useAuthStore.getState();

afterEach(() => store().clear());

describe('isolation des données entre sessions', () => {
  it('efface immédiatement les données privées au logout ou à expiration', () => {
    store().setUser(user('A'));
    const oldClient = store().queryClient;
    oldClient.setQueryData(['riders'], [{ id: 'cavalier-A' }]);
    store().clear();
    expect(oldClient.getQueryData(['riders'])).toBeUndefined();
    store().setUser(user('B'));
    expect(store().queryClient.getQueryData(['riders'])).toBeUndefined();
    expect(store().queryClient).not.toBe(oldClient);
  });

  it('isole aussi un changement direct de compte ou de rôle', () => {
    store().setUser(user('A'));
    const first = store().queryClient;
    first.setQueryData(['client-invoices'], [{ id: 'facture-A' }]);
    store().setUser(user('B'));
    expect(store().queryClient.getQueryData(['client-invoices'])).toBeUndefined();
    const second = store().queryClient;
    store().setUser(user('B', 'admin'));
    expect(store().queryClient).not.toBe(second);
  });

  it('préserve le cache lors de la mise à jour du profil du même compte', () => {
    store().setUser(user('A'));
    const client = store().queryClient;
    client.setQueryData(['riders'], [{ id: 'cavalier-A' }]);
    store().setUser({ ...user('A'), firstName: 'Prénom modifié' });
    expect(store().queryClient).toBe(client);
    expect(client.getQueryData(['riders'])).toEqual([{ id: 'cavalier-A' }]);
  });

  it('une réponse tardive ne remplit pas le cache de la nouvelle session', async () => {
    store().setUser(user('A'));
    const oldClient = store().queryClient;
    let finish;
    const response = new Promise((resolve) => {
      finish = resolve;
    });
    const pending = oldClient.fetchQuery({ queryKey: ['riders'], queryFn: () => response });
    const handled = pending.catch(() => undefined);
    store().clear();
    store().setUser(user('B'));
    finish([{ id: 'cavalier-A' }]);
    await handled;
    expect(store().queryClient.getQueryData(['riders'])).toBeUndefined();
    expect(oldClient.getQueryData(['riders'])).toBeUndefined();
  });

  it('un callback tardif de mutation ne peut pas écrire dans le nouveau cache', () => {
    store().setUser(user('A'));
    const capturedClient = store().queryClient;
    store().clear();
    store().setUser(user('B'));
    capturedClient.setQueryData(['admin-horse', 'horse'], { privateNote: 'session A' });
    expect(store().queryClient.getQueryData(['admin-horse', 'horse'])).toBeUndefined();
    capturedClient.clear();
  });
});
