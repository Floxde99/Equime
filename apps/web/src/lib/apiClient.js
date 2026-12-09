// @ts-check
/**
 * Client HTTP de l'application.
 *
 * Sécurité (voir docs/securite.md) :
 * - l'access token vit UNIQUEMENT en mémoire (jamais localStorage → un XSS
 *   ne peut pas l'exfiltrer d'un stockage persistant) ;
 * - le refresh token est un cookie httpOnly envoyé automatiquement,
 *   invisible depuis le JavaScript ;
 * - sur un 401 TOKEN_EXPIRED, un refresh silencieux « single-flight » est
 *   déclenché (une seule requête de refresh même si dix appels échouent en
 *   même temps), puis la requête initiale est rejouée une fois.
 */

const API_BASE = '/api/v1';

/** @type {string | null} Access token courant (mémoire uniquement) */
let accessToken = null;

// Change uniquement aux frontières de session (login/logout), pas à la rotation.
let sessionVersion = 0;

/** @type {Promise<{ user: object, accessToken: string } | null> | null} */
let refreshInFlight = null;

/** @type {(() => void) | null} Callback branché par AuthProvider (session expirée) */
let onSessionExpired = null;

/** @param {string | null} token */
export function setAccessToken(token) {
  sessionVersion += 1;
  refreshInFlight = null;
  accessToken = token;
}

/** Empêche une réponse de A de modifier la session ou l'interface de B. */
function assertCurrentSession(version) {
  if (version !== sessionVersion) {
    throw new ApiError(409, { code: 'SESSION_CHANGED', message: 'La session a changé.' });
  }
}

/** @returns {string | null} */
export function getAccessToken() {
  return accessToken;
}

/** @param {(() => void) | null} handler */
export function setOnSessionExpired(handler) {
  onSessionExpired = handler;
}

/** Erreur API structurée (miroir du format d'erreur de l'API Express). */
export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {{ code?: string, message?: string, details?: unknown }} body
   */
  constructor(status, body) {
    super(body.message ?? 'Erreur inattendue');
    this.name = 'ApiError';
    this.status = status;
    this.code = body.code ?? 'UNKNOWN';
    this.details = body.details;
  }
}

/** Borne aussi la lecture du corps. Une mutation expirée ne doit jamais être rejouée automatiquement. */
async function request(path, options, readBody, timeoutMs = 15_000) {
  const controller = new AbortController();
  const isMutation = options.method !== 'GET' && path !== '/auth/refresh';
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new ApiError(0, {
          code: 'REQUEST_TIMEOUT',
          message: !isMutation
            ? 'Le serveur met trop de temps à répondre. Veuillez réessayer.'
            : 'Le serveur met trop de temps à répondre. L’opération peut avoir été enregistrée ; actualisez pour vérifier avant de réessayer.',
        })
      );
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(`${API_BASE}${path}`, {
          ...options,
          signal: controller.signal,
        });
        return { response, payload: await readBody(response) };
      })(),
      deadline,
    ]);
  } catch (error) {
    if (error instanceof TypeError)
      throw new ApiError(0, {
        code: 'NETWORK_ERROR',
        message: !isMutation
          ? 'Connexion au serveur impossible. Vérifiez votre réseau puis réessayez.'
          : 'Connexion interrompue. L’opération peut avoir été enregistrée ; actualisez pour vérifier avant de réessayer.',
      });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Une réponse réussie illisible doit rester une erreur, jamais un faux succès. */
async function readJsonResponse(res, version) {
  try {
    const data = await res.json();
    assertCurrentSession(version);
    return data;
  } catch (error) {
    assertCurrentSession(version);
    if (error?.name === 'AbortError') throw error;
    if (!res.ok) return {};
    throw new ApiError(res.status, {
      code: 'INVALID_RESPONSE',
      message: 'La réponse du serveur est illisible. Veuillez réessayer.',
    });
  }
}

/**
 * Appelle POST /auth/refresh et met à jour le token en mémoire.
 * Single-flight : React StrictMode (dev) monte AuthProvider deux fois ; deux
 * POST concurrents présenteraient le même refresh, et la rotation côté API
 * révoquerait toute la famille (détection de réutilisation).
 * @returns {Promise<{ user: object, accessToken: string } | null>} null si la session est morte
 */
export function refreshSession() {
  if (!refreshInFlight) {
    const pending = performRefresh().finally(() => {
      if (refreshInFlight === pending) refreshInFlight = null;
    });
    refreshInFlight = pending;
  }
  return refreshInFlight;
}

/** @returns {Promise<{ user: object, accessToken: string } | null>} */
async function performRefresh() {
  const version = sessionVersion;
  const { response: res, payload: data } = await request(
    '/auth/refresh',
    {
      method: 'POST',
      credentials: 'include',
    },
    (response) => readJsonResponse(response, version)
  );
  assertCurrentSession(version);
  if (!res.ok) {
    if (data?.error?.code === 'REFRESH_RACE') throw new ApiError(res.status, data.error);
    if (![401, 403].includes(res.status))
      throw new ApiError(res.status, {
        code: data?.error?.code ?? 'REFRESH_UNAVAILABLE',
        message: 'Le renouvellement de session est momentanément indisponible. Veuillez réessayer.',
      });
    accessToken = null;
    return null;
  }
  if (
    typeof data?.accessToken !== 'string' ||
    !data.accessToken ||
    typeof data.user?.id !== 'string' ||
    !data.user.id ||
    !['admin', 'instructor', 'client'].includes(data.user?.role)
  )
    throw new ApiError(res.status, {
      code: 'INVALID_RESPONSE',
      message: 'La réponse de session est illisible. Veuillez réessayer.',
    });
  assertCurrentSession(version);
  accessToken = data.accessToken;
  return data;
}

/** Refresh silencieux partagé entre appels concurrents (boolean pour le rejeu). */
function refreshOnce() {
  return refreshSession().then((data) => data !== null);
}

/**
 * Requête API générique.
 * @param {string} path Chemin relatif à /api/v1 (ex. `/auth/login`)
 * @param {{ method?: string, body?: unknown, retry?: boolean, authenticated?: boolean }} [options]
 * @returns {Promise<any>} Corps JSON de la réponse (ou undefined si 204)
 * @throws {ApiError}
 */
export async function apiFetch(
  path,
  { method = 'GET', body, retry = true, authenticated = true } = {}
) {
  const version = sessionVersion;
  const { response: res, payload: data } = await request(
    path,
    {
      method,
      credentials: 'include',
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(authenticated && accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    },
    (response) => (response.status === 204 ? undefined : readJsonResponse(response, version))
  );

  assertCurrentSession(version);
  if (res.status === 204) return undefined;

  if (res.ok) return data;

  // 401 : tenter un refresh uniquement sur TOKEN_EXPIRED ; sinon (ou refresh
  // échoué) → session morte → clear token + callback AuthProvider.
  if (res.status === 401 && authenticated) {
    if (data.error?.code === 'TOKEN_EXPIRED' && retry) {
      const refreshed = await refreshOnce();
      assertCurrentSession(version);
      if (refreshed) {
        return apiFetch(path, { method, body, retry: false, authenticated });
      }
    }
    setAccessToken(null);
    onSessionExpired?.();
  }

  throw new ApiError(res.status, data.error ?? {});
}

/**
 * Télécharge une réponse binaire (export RGPD). Ne parse pas le JSON.
 * @param {string} path
 * @param {{ retry?: boolean }} [options]
 * @returns {Promise<Blob>}
 */
export async function apiFetchBlob(path, { retry = true } = {}) {
  const version = sessionVersion;
  const { response: res, payload } = await request(
    path,
    {
      method: 'GET',
      credentials: 'include',
      headers: {
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
    },
    (response) => (response.ok ? response.blob() : readJsonResponse(response, version)),
    120_000
  );

  assertCurrentSession(version);

  if (res.status === 401) {
    const data = payload;
    assertCurrentSession(version);
    if (data.error?.code === 'TOKEN_EXPIRED' && retry) {
      const refreshed = await refreshOnce();
      assertCurrentSession(version);
      if (refreshed) return apiFetchBlob(path, { retry: false });
    }
    setAccessToken(null);
    onSessionExpired?.();
    throw new ApiError(res.status, data.error ?? {});
  }

  if (!res.ok) {
    const data = payload;
    throw new ApiError(res.status, data.error ?? {});
  }

  const blob = payload;
  assertCurrentSession(version);
  return blob;
}

export const api = {
  /** @param {string} path */
  get: (path) => apiFetch(path),
  /** @param {string} path @param {unknown} [body] */
  post: (path, body) => apiFetch(path, { method: 'POST', body }),
  /** @param {string} path @param {unknown} [body] */
  put: (path, body) => apiFetch(path, { method: 'PUT', body }),
  /** @param {string} path @param {unknown} [body] */
  patch: (path, body) => apiFetch(path, { method: 'PATCH', body }),
  /** @param {string} path @param {unknown} [body] */
  delete: (path, body) => apiFetch(path, { method: 'DELETE', body }),
  /**
   * @param {string} path
   * @param {FormData} formData
   */
  upload: (path, formData) => apiUpload(path, formData),
};

/**
 * @param {string} path
 * @param {FormData} formData
 * @param {boolean} [retry]
 */
async function apiUpload(path, formData, retry = true) {
  const version = sessionVersion;
  const { response: res, payload: data } = await request(
    path,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: formData,
    },
    (response) => readJsonResponse(response, version),
    60_000
  );
  assertCurrentSession(version);

  if (res.ok) return data;

  if (res.status === 401) {
    if (data.error?.code === 'TOKEN_EXPIRED' && retry) {
      const refreshed = await refreshOnce();
      assertCurrentSession(version);
      if (refreshed) return apiUpload(path, formData, false);
    }
    setAccessToken(null);
    onSessionExpired?.();
  }

  throw new ApiError(res.status, data.error ?? {});
}
