import { describe, expect, mock, test } from 'bun:test';
import {
  clearLegacyAccountAccessToken,
  clearLegacyAccountTokensFromUrl,
  consumeMagicLinkSessionFromUrl,
  createFerrisKeyHostedClient,
  createHostedAuthApi,
  HostedAuthApiError as AuthApiError,
  HostedAuthRetryableError as AuthRetryableFetchError,
  HOSTED_OIDC_PKCE_STORAGE_KEY,
  LEGACY_ACCOUNT_ACCESS_TOKEN_STORAGE_KEY,
  type HostedAuthClient,
  type HostedFetch,
  type Session,
} from './session-client.js';

function session(accessToken: string): Session {
  return {
    access_token: accessToken,
    refresh_token: `refresh-${accessToken}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: 'user-1',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: new Date(0).toISOString(),
    },
  };
}

function client(overrides: Partial<HostedAuthClient> = {}): HostedAuthClient {
  const currentSession = session('access-old');
  return {
    getSession: mock(async () => ({ data: { session: currentSession }, error: null })),
    setSession: mock(async () => ({ data: { user: currentSession.user, session: currentSession }, error: null })),
    refreshSession: mock(async () => ({ data: { user: currentSession.user, session: currentSession }, error: null })),
    onAuthStateChange: mock((callback: Parameters<HostedAuthClient['onAuthStateChange']>[0]) => ({
      data: { subscription: { id: 'test', callback, unsubscribe() {} } },
    })),
    signOut: mock(async () => ({ error: null })),
    ...overrides,
  };
}

function memoryStorage(removeItem: Storage['removeItem'], getItem: Storage['getItem']): Storage {
  return { length: 0, clear() {}, key() { return null; }, setItem() {}, removeItem, getItem };
}

function requestOnlyFetch(fetcher: (request: Request) => Promise<Response>): HostedFetch {
  return (input, init) => fetcher(input instanceof Request && init === undefined ? input : new Request(input, init));
}

describe('hosted session client', () => {
  test('deletes legacy access-token remnants without reading or migrating them', () => {
    const sessionRemove = mock(() => {});
    const localRemove = mock(() => {});
    const sessionGet = mock(() => 'legacy-token');
    const localGet = mock(() => 'legacy-token');

    clearLegacyAccountAccessToken({
      sessionStorage: memoryStorage(sessionRemove, sessionGet),
      localStorage: memoryStorage(localRemove, localGet),
    });

    expect(sessionRemove).toHaveBeenCalledWith(LEGACY_ACCOUNT_ACCESS_TOKEN_STORAGE_KEY);
    expect(localRemove).toHaveBeenCalledWith(LEGACY_ACCOUNT_ACCESS_TOKEN_STORAGE_KEY);
    expect(sessionGet).not.toHaveBeenCalled();
    expect(localGet).not.toHaveBeenCalled();
  });

  test('removes sensitive auth tokens from query and fragment while preserving safe parameters', () => {
    const replaceState = mock(() => {});

    clearLegacyAccountTokensFromUrl({
      pathname: '/account/',
      search: '?section=profile&access_token=legacy-access&provider_token=provider-access',
      hash: '#refresh_token=legacy-refresh&provider_refresh_token=provider-refresh&token_type=bearer',
    }, { replaceState });

    expect(replaceState).toHaveBeenCalledWith(null, '', '/account/?section=profile#token_type=bearer');
  });

  test('does not rewrite an account URL that contains no sensitive auth token', () => {
    const replaceState = mock(() => {});

    clearLegacyAccountTokensFromUrl({
      pathname: '/account.html',
      search: '?section=profile',
      hash: '#security',
    }, { replaceState });

    expect(replaceState).not.toHaveBeenCalled();
  });

  test('consumes one complete magic-link session only on the hosted authorize route and clears the fragment first', async () => {
    const persistedSession = session('magic-access');
    const events: string[] = [];
    const setSession = mock(async () => {
      events.push('set-session');
      return { data: { user: persistedSession.user, session: persistedSession }, error: null };
    });
    const replaceState = mock(() => events.push('clear-fragment'));

    const result = await consumeMagicLinkSessionFromUrl(client({ setSession }), {
      pathname: '/oauth/authorize',
      search: '?authorization_id=authorization-1',
      hash: '#access_token=magic-access&refresh_token=magic-refresh&token_type=bearer&type=magiclink&expires_in=3600',
    }, { replaceState });

    expect(events).toEqual(['clear-fragment', 'set-session']);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/oauth/authorize?authorization_id=authorization-1');
    expect(setSession).toHaveBeenCalledWith({ access_token: 'magic-access', refresh_token: 'magic-refresh' });
    expect(result?.access_token).toBe('magic-access');
  });

  test('rejects and clears incomplete or non-magic-link fragments without persisting them', async () => {
    for (const hash of [
      '#access_token=access&token_type=bearer&type=magiclink',
      '#access_token=access&refresh_token=refresh&token_type=bearer&type=recovery',
    ]) {
      const setSession = mock(async () => ({ data: { user: null, session: null }, error: null }));
      const replaceState = mock(() => {});
      await expect(consumeMagicLinkSessionFromUrl(client({ setSession }), {
        pathname: '/oauth/authorize',
        search: '?authorization_id=authorization-1',
        hash,
      }, { replaceState })).rejects.toMatchObject({ code: 'magic_link_invalid' });
      expect(replaceState).toHaveBeenCalledWith(null, '', '/oauth/authorize?authorization_id=authorization-1');
      expect(setSession).not.toHaveBeenCalled();
    }
  });

  test('ignores auth fragments outside the hosted authorize route', async () => {
    const setSession = mock(async () => ({ data: { user: null, session: null }, error: null }));
    const replaceState = mock(() => {});

    const result = await consumeMagicLinkSessionFromUrl(client({ setSession }), {
      pathname: '/account',
      search: '',
      hash: '#access_token=access&refresh_token=refresh&token_type=bearer&type=magiclink',
    }, { replaceState });

    expect(result).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
    expect(setSession).not.toHaveBeenCalled();
  });

  test('retries one 401 with a refreshed token while preserving the cloned request', async () => {
    const refreshedSession = session('access-new');
    const authClient = client({
      refreshSession: mock(async () => ({ data: { user: refreshedSession.user, session: refreshedSession }, error: null })),
    });
    const requests: Array<{ authorization: string | null; body: string; trace: string | null; aborted: boolean }> = [];
    const fetchImpl = mock(async (request: Request) => {
      requests.push({
        authorization: request.headers.get('authorization'),
        body: await request.text(),
        trace: request.headers.get('x-trace-id'),
        aborted: request.signal.aborted,
      });
      if (requests.length === 1) controller.abort();
      return new Response(null, { status: requests.length === 1 ? 401 : 200 });
    });
    const controller = new AbortController();
    const api = createHostedAuthApi(authClient, requestOnlyFetch(fetchImpl));

    const response = await api.authenticatedFetch('https://auth.example.test/v1/public/account/profile', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-trace-id': 'trace-1' },
      body: JSON.stringify({ data: { name: 'Updated' } }),
      signal: controller.signal,
    });

    expect(response.status).toBe(200);
    expect(authClient.refreshSession).toHaveBeenCalledTimes(1);
    expect(requests).toEqual([
      { authorization: 'Bearer access-old', body: '{"data":{"name":"Updated"}}', trace: 'trace-1', aborted: false },
      { authorization: 'Bearer access-new', body: '{"data":{"name":"Updated"}}', trace: 'trace-1', aborted: true },
    ]);
  });

  test('does not refresh a forbidden response', async () => {
    const authClient = client();
    const fetchImpl = mock(async () => new Response(null, { status: 403 }));
    const api = createHostedAuthApi(authClient, fetchImpl);

    const response = await api.authenticatedFetch('https://auth.example.test/v1/public/account/me');

    expect(response.status).toBe(403);
    expect(authClient.refreshSession).not.toHaveBeenCalled();
    expect(authClient.signOut).not.toHaveBeenCalled();
  });

  test('delegates MFA-issued session persistence to the official GoTrue client', async () => {
    const upgradedSession = session('access-aal2');
    const setSession = mock(async () => ({
      data: { user: upgradedSession.user, session: upgradedSession },
      error: null,
    }));
    const authClient = client({ setSession });
    const api = createHostedAuthApi(authClient);

    const result = await api.setSession({
      access_token: upgradedSession.access_token,
      refresh_token: upgradedSession.refresh_token,
    });

    expect(setSession).toHaveBeenCalledWith({
      access_token: 'access-aal2',
      refresh_token: 'refresh-access-aal2',
    });
    expect(result.data.session?.access_token).toBe('access-aal2');
  });

  test('keeps the local session when refresh fails with a retryable 503', async () => {
    const authClient = client({
      refreshSession: mock(async () => ({
        data: { user: null, session: null },
        error: new AuthRetryableFetchError('Service temporarily unavailable', 503),
      })),
    });
    const api = createHostedAuthApi(
      authClient,
      mock(async () => new Response(null, { status: 401 })),
    );

    await expect(api.authenticatedFetch('https://auth.example.test/v1/public/account/me'))
      .rejects.toMatchObject({ code: 'refresh_retryable' });
    expect(authClient.signOut).not.toHaveBeenCalled();
  });

  test('keeps the local session when refresh throws an auth-js retryable fetch error', async () => {
    const authClient = client({
      refreshSession: mock(async () => {
        throw new AuthRetryableFetchError('Network unavailable', 0);
      }),
    });
    const api = createHostedAuthApi(
      authClient,
      mock(async () => new Response(null, { status: 401 })),
    );

    await expect(api.authenticatedFetch('https://auth.example.test/v1/public/account/me'))
      .rejects.toMatchObject({ code: 'refresh_retryable' });
    expect(authClient.signOut).not.toHaveBeenCalled();
  });

  test('does not misclassify an unexpected TypeError as a retryable auth-js fetch error', async () => {
    const signOut = mock(async () => ({ error: null }));
    const authClient = client({
      refreshSession: mock(async () => {
        throw new TypeError('Load failed');
      }),
      signOut,
    });
    const api = createHostedAuthApi(
      authClient,
      mock(async () => new Response(null, { status: 401 })),
    );

    await expect(api.authenticatedFetch('https://auth.example.test/v1/public/account/me'))
      .rejects.toMatchObject({ code: 'refresh_failed' });
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  test('keeps the local session when the auth-js refresh lock times out', async () => {
    const lockError = Object.assign(new Error('Lock acquire timed out'), {
      isAcquireTimeout: true,
    });
    const authClient = client({
      refreshSession: mock(async () => {
        throw lockError;
      }),
    });
    const api = createHostedAuthApi(
      authClient,
      mock(async () => new Response(null, { status: 401 })),
    );

    await expect(api.authenticatedFetch('https://auth.example.test/v1/public/account/me'))
      .rejects.toMatchObject({ code: 'refresh_retryable' });
    expect(authClient.signOut).not.toHaveBeenCalled();
  });

  test('clears the local session when refresh token is terminally invalid', async () => {
    const signOut = mock(async () => ({ error: null }));
    const authClient = client({
      refreshSession: mock(async () => ({
        data: { user: null, session: null },
        error: new AuthApiError('Invalid refresh token', 400, 'refresh_token_not_found'),
      })),
      signOut,
    });
    const api = createHostedAuthApi(
      authClient,
      mock(async () => new Response(null, { status: 401 })),
    );

    await expect(api.authenticatedFetch('https://auth.example.test/v1/public/account/me'))
      .rejects.toMatchObject({ code: 'refresh_failed' });
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  test('deduplicates concurrent 401 refreshes', async () => {
    const refreshedSession = session('access-new');
    const { promise: refreshGate, resolve: releaseRefresh } = Promise.withResolvers<void>();
    const refreshSession = mock(async () => {
      await refreshGate;
      return { data: { user: refreshedSession.user, session: refreshedSession }, error: null };
    });
    const authClient = client({ refreshSession });
    const fetchImpl = mock(async (request: Request) => new Response(null, {
      status: request.headers.get('authorization') === 'Bearer access-old' ? 401 : 200,
    }));
    const api = createHostedAuthApi(authClient, requestOnlyFetch(fetchImpl));

    const first = api.authenticatedFetch('https://auth.example.test/v1/public/account/me');
    const second = api.authenticatedFetch('https://auth.example.test/v1/public/account/sessions');
    await Promise.resolve();
    await Promise.resolve();
    releaseRefresh();

    const responses = await Promise.all([first, second]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  test('reuses a rotated session when a delayed 401 arrives after refresh', async () => {
    const oldSession = session('access-old');
    const refreshedSession = session('access-new');
    let currentSession = oldSession;
    const { promise: delayedUnauthorized, resolve: releaseDelayedUnauthorized } = Promise.withResolvers<void>();
    const refreshSession = mock(async () => {
      currentSession = refreshedSession;
      releaseDelayedUnauthorized();
      return { data: { user: refreshedSession.user, session: refreshedSession }, error: null };
    });
    const authClient = client({
      getSession: mock(async () => ({ data: { session: currentSession }, error: null })),
      refreshSession,
    });
    let oldTokenRequests = 0;
    const fetchImpl = mock(async (request: Request) => {
      if (request.headers.get('authorization') === 'Bearer access-old') {
        oldTokenRequests += 1;
        if (oldTokenRequests === 2) await delayedUnauthorized;
        return new Response(null, { status: 401 });
      }
      return new Response(null, { status: 200 });
    });
    const api = createHostedAuthApi(authClient, requestOnlyFetch(fetchImpl));

    const responses = await Promise.all([
      api.authenticatedFetch('https://auth.example.test/v1/public/account/me'),
      api.authenticatedFetch('https://auth.example.test/v1/public/account/sessions'),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  test('clears the local session after the retried request also returns 401', async () => {
    const refreshedSession = session('access-new');
    const signOut = mock(async () => ({ error: null }));
    const authClient = client({
      refreshSession: mock(async () => ({ data: { user: refreshedSession.user, session: refreshedSession }, error: null })),
      signOut,
    });
    const api = createHostedAuthApi(
      authClient,
      mock(async () => new Response(null, { status: 401 })),
    );

    const response = await api.authenticatedFetch('https://auth.example.test/v1/public/account/me');

    expect(response.status).toBe(401);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  test('fails explicitly before fetch when a consumed request cannot be replayed', async () => {
    const authClient = client();
    const fetchImpl = mock(async () => new Response(null, { status: 200 }));
    const api = createHostedAuthApi(authClient, fetchImpl);
    const request = new Request('https://auth.example.test/v1/public/account/profile', {
      method: 'PATCH',
      body: 'used body',
    });
    await request.text();

    await expect(api.authenticatedFetch(request)).rejects.toMatchObject({ code: 'request_not_replayable' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('forwards TOTP enrollment parameters to the GoTrue client', async () => {
    const enroll = mock(async (_params: unknown) => ({
      data: {
        id: 'factor-1',
        type: 'totp',
        totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/example' },
      },
      error: null,
    }));
    const hosted = createHostedAuthApi(client({
      mfa: {
        enroll,
        getAuthenticatorAssuranceLevel: mock(async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null })),
        listFactors: mock(async () => ({ data: { all: [], totp: [] }, error: null })),
        challenge: mock(async () => ({ data: { id: 'challenge-1' }, error: null })),
        verify: mock(async () => ({ data: null, error: null })),
      } as never,
    }));

    await hosted.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'SupaOAuth' });

    expect(enroll).toHaveBeenCalledTimes(1);
    expect(enroll).toHaveBeenCalledWith({
      factorType: 'totp',
      friendlyName: 'Authenticator app',
      issuer: 'SupaOAuth',
    });
  });

  test('exposes phone factors and forwards MFA unenroll requests to GoTrue', async () => {
    const phoneFactor = {
      id: 'phone-factor-1',
      factor_type: 'phone',
      status: 'verified',
      friendly_name: 'Mobile SMS',
    };
    const listFactors = mock(async () => ({
      data: { all: [phoneFactor], totp: [], phone: [phoneFactor] },
      error: null,
    }));
    const unenroll = mock(async (_params: { factorId: string }) => ({
      data: { id: 'phone-factor-1' },
      error: null,
    }));
    const hosted = createHostedAuthApi(client({
      mfa: {
        enroll: mock(async () => ({ data: null, error: null })),
        getAuthenticatorAssuranceLevel: mock(async () => ({
          data: { currentLevel: 'aal1', nextLevel: 'aal2' },
          error: null,
        })),
        listFactors,
        challenge: mock(async () => ({ data: { id: 'challenge-1' }, error: null })),
        verify: mock(async () => ({ data: null, error: null })),
        unenroll,
      } as never,
    }));

    const listed = await hosted.mfa.listFactors();
    expect(listed.data?.phone?.[0]).toMatchObject({ id: 'phone-factor-1', factor_type: 'phone' });

    const removed = await hosted.mfa.unenroll({ factorId: 'phone-factor-1' });
    expect(unenroll).toHaveBeenCalledTimes(1);
    expect(unenroll).toHaveBeenCalledWith({ factorId: 'phone-factor-1' });
    expect(removed.data?.id).toBe('phone-factor-1');
  });

  test('signs out only the current browser session', async () => {
    const signOut = mock(async () => ({ error: null }));
    const api = createHostedAuthApi(client({ signOut }));

    const result = await api.signOut();

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(result.error).toBeNull();
  });

  test('forwards an explicit account-center logout scope exactly once', async () => {
    const signOut = mock(async () => ({ error: null }));
    const api = createHostedAuthApi(client({ signOut }));

    await api.signOut({ scope: 'others' });

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  test('starts FerrisKey OIDC 2.1 + PKCE S256 authorization and exchanges callback code', async () => {
    const httpsPrefix = ['https', '://'].join('');
    const store = new Map<string, string>();
    const kvStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    };
    const navigated: string[] = [];
    const tokenPayload = {
      sub: '00000000-0000-4000-8000-000000000042',
      email: 'alice@example.test',
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    const fakeJwt = `eyJhbGciOiJSUzI1NiJ9.${btoa(JSON.stringify(tokenPayload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.sig`;
    const capturedTokenRequests: Array<{ url: string; body: string }> = [];

    const ferrisClient = createFerrisKeyHostedClient({
      authBaseUrl: `${httpsPrefix}auth.example.test/auth/v1`,
      clientId: 'supauth-hosted',
      localStorage: kvStorage,
      sessionStorage: kvStorage,
      navigate: (url) => navigated.push(url),
      fetchImpl: async (input, init) => {
        capturedTokenRequests.push({
          url: String(input),
          body: String(init?.body ?? ''),
        });
        return Response.json({
          access_token: fakeJwt,
          refresh_token: 'ferris-refresh-1',
          id_token: fakeJwt,
          token_type: 'Bearer',
          expires_in: 3600,
        });
      },
    });

    const started = await ferrisClient.startOidcAuthorize?.({
      redirectUri: `${httpsPrefix}auth.example.test/login`,
      redirectTo: '/account',
      prompt: 'create',
      kcAction: 'UPDATE_PASSWORD',
      kcIdpHint: 'github',
      loginHint: 'alice@example.test',
    });
    expect(started?.url).toBeDefined();
    expect(navigated).toHaveLength(1);
    const firstNavigated = navigated[0];
    if (!firstNavigated) throw new Error('Expected OIDC navigation URL');
    const authorizeUrl = new URL(firstNavigated);
    expect(authorizeUrl.pathname).toBe('/auth/v1/oauth/authorize');
    expect(authorizeUrl.searchParams.get('response_type')).toBe('code');
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizeUrl.searchParams.get('code_challenge')).toBeTruthy();
    expect(authorizeUrl.searchParams.get('prompt')).toBe('create');
    expect(authorizeUrl.searchParams.get('kc_action')).toBe('UPDATE_PASSWORD');
    expect(authorizeUrl.searchParams.get('kc_idp_hint')).toBe('github');
    const state = authorizeUrl.searchParams.get('state') ?? '';
    expect(state).toBeTruthy();
    expect(kvStorage.getItem(HOSTED_OIDC_PKCE_STORAGE_KEY)).toBeTruthy();

    const replacedUrls: string[] = [];
    const callbackResult = await ferrisClient.exchangeOidcCodeFromUrl?.(
      {
        href: `${httpsPrefix}auth.example.test/login?code=oidc-code-1&state=${encodeURIComponent(state)}`,
        origin: `${httpsPrefix}auth.example.test`,
        pathname: '/login',
        search: `?code=oidc-code-1&state=${encodeURIComponent(state)}`,
        hash: '',
      },
      {
        replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => {
          replacedUrls.push(String(url ?? ''));
        },
      },
    );

    expect(replacedUrls).toEqual(['/login']);
    expect(kvStorage.getItem(HOSTED_OIDC_PKCE_STORAGE_KEY)).toBeNull();
    expect(capturedTokenRequests).toHaveLength(1);
    expect(capturedTokenRequests[0]?.url).toBe(`${httpsPrefix}auth.example.test/auth/v1/oauth/token`);
    const tokenParams = new URLSearchParams(capturedTokenRequests[0]?.body);
    expect(tokenParams.get('grant_type')).toBe('authorization_code');
    expect(tokenParams.get('code')).toBe('oidc-code-1');
    expect(tokenParams.get('code_verifier')).toBeTruthy();
    expect(callbackResult?.redirectTo).toBe('/account');
    expect(callbackResult?.session.user.id).toBe('00000000-0000-4000-8000-000000000042');
    expect(callbackResult?.session.user.email).toBe('alice@example.test');
  });
});
