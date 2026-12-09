// @ts-check
/**
 * Store d'authentification (Zustand) — état client global minimal :
 * l'utilisateur courant et l'état de la session. Tout le reste (données
 * serveur) passe par TanStack Query.
 */
import { create } from 'zustand';

import { createSessionQueryClient } from '../lib/sessionQueryClient.js';

/**
 * @typedef {{ id: string, email: string, firstName: string, lastName: string,
 *   phone: string | null, address?: string | null, role: string,
 *   sessionQuota?: number | null }} AuthUser
 * @typedef {'loading' | 'authenticated' | 'unauthenticated'} AuthStatus
 */

export const useAuthStore = create((set) => ({
  /** @type {AuthUser | null} */
  user: null,
  /** @type {AuthStatus} `loading` au démarrage, le temps du refresh silencieux */
  status: 'loading',
  queryClient: createSessionQueryClient(),
  sessionRevision: 0,

  /** @param {AuthUser} user */
  setUser: (user) =>
    set((state) => {
      if (state.user?.id === user.id && state.user?.role === user.role) {
        return { user, status: 'authenticated' };
      }
      state.queryClient.clear();
      return {
        user,
        status: 'authenticated',
        queryClient: createSessionQueryClient(),
        sessionRevision: state.sessionRevision + 1,
      };
    }),

  clear: () =>
    set((state) => {
      state.queryClient.clear();
      return {
        user: null,
        status: 'unauthenticated',
        queryClient: createSessionQueryClient(),
        sessionRevision: state.sessionRevision + 1,
      };
    }),
}));
