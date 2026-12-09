import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  api,
  apiFetch,
  apiFetchBlob,
  getAccessToken,
  refreshSession,
  setAccessToken,
  setOnSessionExpired,
} from './apiClient.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setAccessToken(null);
  setOnSessionExpired(null);
});

describe('réponses appartenant à une ancienne session', () => {
  const calls = [
    ['JSON', () => apiFetch('/riders')],
    ['export', () => apiFetchBlob('/auth/me/export')],
    ['upload', () => api.upload('/riders/r/license', new FormData())],
  ];

  it.each(calls)(
    'ignore une réponse %s tardive et préserve le nouveau compte',
    async (_name, call) => {
      setAccessToken('account-A');
      let finish;
      vi.stubGlobal(
        'fetch',
        vi.fn(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            })
        )
      );
      const pending = call();
      setAccessToken('account-B');
      finish(new Response(JSON.stringify({ privateData: 'A' }), { status: 200 }));
      await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
      expect(getAccessToken()).toBe('account-B');
    }
  );

  it.each(calls)('un ancien 401 %s ne déconnecte pas le nouveau compte', async (_name, call) => {
    setAccessToken('account-A');
    const expired = vi.fn();
    setOnSessionExpired(expired);
    let finish;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
    );
    const pending = call();
    setAccessToken('account-B');
    finish(new Response(JSON.stringify({ error: { code: 'TOKEN_EXPIRED' } }), { status: 401 }));
    await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(expired).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('account-B');
  });

  it('un refresh tardif ne restaure pas le compte déconnecté', async () => {
    setAccessToken('account-A');
    let finish;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
    );
    const pending = refreshSession();
    setAccessToken(null);
    finish(new Response(JSON.stringify({ accessToken: 'fresh-A', user: { id: 'A' } })));
    await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(getAccessToken()).toBeNull();
  });
});

describe('apiFetch', () => {
  it.each([
    ['JSON', () => apiFetch('/incidents/critical-count')],
    ['upload', () => api.upload('/riders/r/license', new FormData())],
  ])('rejette une réponse réussie %s dont le JSON est tronqué', async (_name, call) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{', { status: 200 }))
    );
    await expect(call()).rejects.toMatchObject({ code: 'INVALID_RESPONSE', status: 200 });
  });

  it('propage une interruption pendant la lecture du corps sans faux succès', async () => {
    const interrupted = new DOMException('Interrupted', 'AbortError');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 200,
        ok: true,
        json: async () => {
          throw interrupted;
        },
      }))
    );
    await expect(apiFetch('/incidents/critical-count')).rejects.toBe(interrupted);
  });

  it('conserve une erreur HTTP même si son corps est illisible', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Bad Gateway', { status: 502 }))
    );
    await expect(apiFetch('/incidents/critical-count')).rejects.toMatchObject({ status: 502 });
  });

  it('un échec de connexion conserve son message sans invalider la session', async () => {
    setAccessToken('existing-session');
    const expired = vi.fn();
    setOnSessionExpired(expired);
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 'INVALID_CREDENTIALS', message: 'Identifiants invalides' },
          }),
          { status: 401 }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      apiFetch('/auth/login', {
        method: 'POST',
        body: { email: 'test@example.test', password: 'incorrect' },
        authenticated: false,
      })
    ).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Identifiants invalides',
    });
    expect(expired).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('existing-session');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it('renvoie le JSON en cas de succès', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    );
    await expect(apiFetch('/ping')).resolves.toEqual({ ok: true });
  });

  it('rafraîchit puis rejoue sur TOKEN_EXPIRED', async () => {
    setAccessToken('expired');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'expiré' } }), {
          status: 401,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accessToken: 'fresh', user: { id: '1', role: 'client' } }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/secure')).resolves.toEqual({ ok: true });
    expect(getAccessToken()).toBe('fresh');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('clear la session sur un 401 générique (ban, blacklist…)', async () => {
    setAccessToken('still-there');
    const onExpired = vi.fn();
    setOnSessionExpired(onExpired);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'banni' } }), {
            status: 401,
          })
      )
    );

    await expect(apiFetch('/secure')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED',
    });
    expect(getAccessToken()).toBeNull();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('clear la session si le refresh échoue après TOKEN_EXPIRED', async () => {
    setAccessToken('expired');
    const onExpired = vi.fn();
    setOnSessionExpired(onExpired);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'expiré' } }), {
          status: 401,
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/secure')).rejects.toBeInstanceOf(ApiError);
    expect(getAccessToken()).toBeNull();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('lève ApiError sur un 400', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'BAD_REQUEST', message: 'invalide' } }), {
            status: 400,
          })
      )
    );
    await expect(apiFetch('/bad')).rejects.toBeInstanceOf(ApiError);
  });
});

describe('refreshSession', () => {
  it.each([500, 503, 429])(
    'préserve le token sur une indisponibilité HTTP %s du refresh',
    async (status) => {
      setAccessToken('existing');
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status }))
      );
      await expect(refreshSession()).rejects.toMatchObject({ status });
      expect(getAccessToken()).toBe('existing');
    }
  );
  it.each([
    {},
    { accessToken: 'new', user: { id: 'user', role: 'unknown' } },
    { accessToken: 'new', user: { id: {}, role: 'client' } },
  ])('refuse une réponse de session invalide sans effacer le token : %j', async (payload) => {
    setAccessToken('existing');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(payload)))
    );
    await expect(refreshSession()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(getAccessToken()).toBe('existing');
  });
  it('ne déconnecte pas sur une course de refresh perdue', async () => {
    setAccessToken('existing');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'REFRESH_RACE' } }), { status: 401 })
      )
    );
    await expect(refreshSession()).rejects.toMatchObject({ code: 'REFRESH_RACE' });
    expect(getAccessToken()).toBe('existing');
  });
  it('ne lance qu’un seul POST /auth/refresh pour des appels concurrents', async () => {
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({ accessToken: 'fresh', user: { id: '1', role: 'client' } }),
                {
                  status: 200,
                }
              )
            );
          }, 20);
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const [first, second] = await Promise.all([refreshSession(), refreshSession()]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
    expect(getAccessToken()).toBe('fresh');
  });
});

describe('délais et erreurs réseau', () => {
  const cases = [
    ['JSON', () => apiFetch('/riders'), 15000],
    ['mutation', () => api.post('/events/e/registrations', { riderId: 'r' }), 15000],
    ['export', () => apiFetchBlob('/auth/me/export'), 120000],
    ['upload', () => api.upload('/riders/r/license', new FormData()), 60000],
    ['refresh', () => refreshSession(), 15000],
  ];
  it.each(cases)(
    'borne une requête %s sans réponse et ne la rejoue pas',
    async (_label, call, timeout) => {
      vi.useFakeTimers();
      setAccessToken('existing');
      const expired = vi.fn();
      setOnSessionExpired(expired);
      const fetchMock = vi.fn(() => new Promise(() => {}));
      vi.stubGlobal('fetch', fetchMock);
      const assertion = expect(call()).rejects.toMatchObject({
        code: 'REQUEST_TIMEOUT',
        status: 0,
      });
      await vi.advanceTimersByTimeAsync(timeout);
      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
      expect(getAccessToken()).toBe('existing');
      expect(expired).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    }
  );
  it('borne aussi la lecture d’un corps bloqué après réception des headers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ status: 200, ok: true, json: () => new Promise(() => {}) }))
    );
    const assertion = expect(apiFetch('/riders')).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(15000);
    await assertion;
  });
  it('avertit qu’une mutation expirée peut avoir été enregistrée', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {}))
    );
    const assertion = expect(api.post('/invoices')).rejects.toThrow(/peut avoir été enregistrée/);
    await vi.advanceTimersByTimeAsync(15000);
    await assertion;
  });
  it.each([
    ['JSON', () => apiFetch('/riders')],
    ['export', () => apiFetchBlob('/auth/me/export')],
    ['upload', () => api.upload('/riders/r/license', new FormData())],
  ])(
    'propage une erreur temporaire de refresh %s sans déconnecter ni rejouer',
    async (_label, call) => {
      setAccessToken('expired');
      const expired = vi.fn();
      setOnSessionExpired(expired);
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { code: 'TOKEN_EXPIRED' } }), { status: 401 })
        )
        .mockResolvedValueOnce(new Response('{}', { status: 503 }));
      vi.stubGlobal('fetch', fetchMock);
      await expect(call()).rejects.toMatchObject({ status: 503 });
      expect(expired).not.toHaveBeenCalled();
      expect(getAccessToken()).toBe('expired');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  );
  it('normalise une coupure réseau avec une consigne de vérification avant toute nouvelle mutation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );
    await expect(api.post('/events/e/registrations')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: expect.stringContaining('actualisez pour vérifier'),
    });
  });
});

describe('apiFetchBlob', () => {
  it('retourne un Blob sans parser le JSON', async () => {
    const payload = new Blob(['{"hello":true}'], { type: 'application/json' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(payload, { status: 200 }))
    );
    const blob = await apiFetchBlob('/auth/me/export');
    expect(blob).toBeInstanceOf(Blob);
    await expect(blob.text()).resolves.toBe('{"hello":true}');
  });

  it('clear la session sur un 401 générique', async () => {
    setAccessToken('still-there');
    const onExpired = vi.fn();
    setOnSessionExpired(onExpired);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'banni' } }), {
            status: 401,
          })
      )
    );

    await expect(apiFetchBlob('/auth/me/export')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED',
    });
    expect(getAccessToken()).toBeNull();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('rafraîchit puis rejoue sur TOKEN_EXPIRED', async () => {
    setAccessToken('expired');
    const blobBody = new Blob(['export'], { type: 'application/zip' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'expiré' } }), {
          status: 401,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accessToken: 'fresh', user: { id: '1', role: 'client' } }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response(blobBody, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const blob = await apiFetchBlob('/auth/me/export');
    expect(blob).toBeInstanceOf(Blob);
    expect(getAccessToken()).toBe('fresh');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
