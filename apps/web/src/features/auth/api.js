// @ts-check
/**
 * Appels API du module auth. Chaque fonction synchronise le token mémoire
 * et laisse l'appelant mettre à jour le store.
 */
import { api, apiFetch, apiFetchBlob, setAccessToken } from '@/lib/apiClient.js';

/** @param {{ email: string, password: string, firstName: string, lastName: string, phone?: string }} input */
export async function register(input) {
  const data = await apiFetch('/auth/register', {
    method: 'POST',
    body: input,
    authenticated: false,
  });
  setAccessToken(data.accessToken);
  return data.user;
}

/** @param {{ email: string, password: string }} input */
export async function login(input) {
  const data = await apiFetch('/auth/login', { method: 'POST', body: input, authenticated: false });
  setAccessToken(data.accessToken);
  return data.user;
}

export async function logout() {
  try {
    await api.post('/auth/logout');
  } finally {
    setAccessToken(null);
  }
}

/** @param {string} email */
export function forgotPassword(email) {
  return apiFetch('/auth/forgot-password', {
    method: 'POST',
    body: { email },
    authenticated: false,
  });
}

/** @param {{ token: string, password: string }} input */
export function resetPassword(input) {
  return apiFetch('/auth/reset-password', { method: 'POST', body: input, authenticated: false });
}

/** @param {{ firstName: string, lastName: string, phone?: string | null, address?: string | null }} input */
export async function updateProfile(input) {
  const data = await api.patch('/auth/me', input);
  return data.user;
}

/** @param {{ confirmation: string }} input */
export async function deleteAccount(input) {
  await api.delete('/auth/me', input);
  setAccessToken(null);
}

/** Télécharge l'export portabilité RGPD (JSON). */
export async function exportAccountData() {
  const blob = await apiFetchBlob('/auth/me/export');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'equime-export.json';
  anchor.click();
  URL.revokeObjectURL(url);
}
