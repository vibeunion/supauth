import {
  GoTrueClient,
  isAuthRetryableFetchError,
  type AuthChangeEvent,
  type Session,
  type SignInWithPasswordCredentials,
  type SignInWithPasswordlessCredentials,
  type VerifyOtpParams,
  type Subscription,
} from '@supabase/auth-js';
import { createHostedTranslator, detectHostedLocale } from './locale.js';

const SESSION_MESSAGES = {
  'zh-CN': {
    magicLinkInvalid: '一次性登录链接无效或不完整，请重新生成。',
    magicLinkSessionFailed: '一次性登录会话无法建立：{detail}',
    unknownAuthError: '未知认证错误',
    refreshFailed: '登录状态刷新失败，请重新登录：{detail}{cleanupSuffix}',
    cleanupSuffix: '；本地会话清理失败：{detail}',
    requestNotReplayableBodyUsed: '无法创建认证请求，可能是请求体已经被读取，无法安全重放。',
    requestNotReplayableCreate: '无法创建认证请求，可能是请求体已经被读取：{detail}',
    requestNotReplayableClone: '认证请求包含不可重放的请求体，无法在令牌刷新后安全重试：{detail}',
    sessionReadFailed: '无法读取登录状态：{detail}',
    sessionMissing: '当前登录状态已失效，请重新登录。',
    refreshRetryable: '认证服务暂时不可用，登录状态已保留，请稍后重试：{detail}',
    retryUnauthorizedCleanupFailed: '请求重试后仍未通过认证，且本地会话清理失败：{detail}',
  },
  en: {
    magicLinkInvalid: 'This magic sign-in link is invalid or incomplete. Request a new link and try again.',
    magicLinkSessionFailed: 'Unable to establish magic-link session: {detail}',
    unknownAuthError: 'Unknown authentication error',
    refreshFailed: 'Session refresh failed. Sign in again: {detail}{cleanupSuffix}',
    cleanupSuffix: '; local session cleanup failed: {detail}',
    requestNotReplayableBodyUsed: 'Unable to create authenticated request because the request body was already read.',
    requestNotReplayableCreate: 'Unable to create authenticated request because the body is unreadable: {detail}',
    requestNotReplayableClone: 'Authenticated request body cannot be replayed safely after token refresh: {detail}',
    sessionReadFailed: 'Unable to read session status: {detail}',
    sessionMissing: 'Your current sign-in session has expired. Please sign in again.',
    refreshRetryable: 'Authentication service is temporarily unavailable. Your session is preserved; retry shortly: {detail}',
    retryUnauthorizedCleanupFailed: 'Request remained unauthorized after retry and local session cleanup failed: {detail}',
  },
} as const;

function sessionTranslator() {
  return createHostedTranslator(SESSION_MESSAGES, detectHostedLocale('zh-CN'));
}

export const HOSTED_AUTH_STORAGE_KEY = 'supaoauth.hosted.auth.session';
export const LEGACY_ACCOUNT_ACCESS_TOKEN_STORAGE_KEY = 'supaoauth.account.access_token';
const SENSITIVE_AUTH_URL_PARAMS = [
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
] as const;

export class HostedAuthError extends Error {
  constructor(
    message: string,
    public readonly code: 'magic_link_invalid' | 'request_not_replayable' | 'session_read_failed' | 'session_missing' | 'refresh_retryable' | 'refresh_failed',
  ) {
    super(message);
    this.name = 'HostedAuthError';
  }
}

export function clearLegacyAccountAccessToken(
  target: Pick<Window, 'sessionStorage' | 'localStorage'>,
): void {
  for (const storageName of ['sessionStorage', 'localStorage'] as const) {
    try {
      target[storageName].removeItem(LEGACY_ACCOUNT_ACCESS_TOKEN_STORAGE_KEY);
    } catch {
      // 隐私模式下 Storage 可能不可用；旧 token 只删除，不读取也不迁移。
    }
  }
}

function sanitizeAuthUrlParams(rawParams: string): { encoded: string; removedSensitiveParam: boolean } {
  const params = new URLSearchParams(rawParams.replace(/^[?#]/, ''));
  let removedSensitiveParam = false;
  for (const key of SENSITIVE_AUTH_URL_PARAMS) {
    if (params.has(key)) removedSensitiveParam = true;
    params.delete(key);
  }
  return { encoded: params.toString(), removedSensitiveParam };
}

export function clearLegacyAccountTokensFromUrl(
  location: Pick<Location, 'pathname' | 'search' | 'hash'>,
  history: Pick<History, 'replaceState'>,
): void {
  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath !== '/account' && normalizedPath !== '/account.html') return;
  const safeQuery = sanitizeAuthUrlParams(location.search);
  const safeFragment = sanitizeAuthUrlParams(location.hash);
  if (!safeQuery.removedSensitiveParam && !safeFragment.removedSensitiveParam) return;
  history.replaceState(
    null,
    '',
    `${location.pathname}${safeQuery.encoded ? `?${safeQuery.encoded}` : ''}${safeFragment.encoded ? `#${safeFragment.encoded}` : ''}`,
  );
}

export interface HostedAuthMfaTotpEnrollment {
  id: string;
  type: string;
  friendly_name?: string;
  totp: {
    qr_code: string;
    secret?: string;
    uri: string;
  };
}

export interface HostedAuthMfaFactor {
  id: string;
  factor_type?: string;
  type?: string;
  status?: string;
  friendly_name?: string;
  created_at?: string;
  updated_at?: string;
  last_challenged_at?: string;
}

export interface HostedAuthMfaFactorsData {
  all?: HostedAuthMfaFactor[];
  totp?: HostedAuthMfaFactor[];
  phone?: HostedAuthMfaFactor[];
  [key: string]: unknown;
}

export interface HostedAuthMfaApi {
  getAuthenticatorAssuranceLevel(jwt?: string): ReturnType<GoTrueClient['mfa']['getAuthenticatorAssuranceLevel']>;
  listFactors(): Promise<{
    data: HostedAuthMfaFactorsData | null;
    error: { message?: string } | null;
  }>;
  enroll(params: { factorType: 'totp'; friendlyName?: string; issuer?: string }): Promise<{
    data: HostedAuthMfaTotpEnrollment | null;
    error: { message?: string } | null;
  }>;
  challenge(params: { factorId: string }): Promise<{
    data: { id: string } | null;
    error: { message?: string } | null;
  }>;
  verify(params: { factorId: string; challengeId: string; code: string }): ReturnType<GoTrueClient['mfa']['verify']>;
  unenroll(params: { factorId: string }): ReturnType<GoTrueClient['mfa']['unenroll']>;
}

export interface HostedAuthClient {
  signInWithPassword(credentials: SignInWithPasswordCredentials): ReturnType<GoTrueClient['signInWithPassword']>;
  signInWithOtp?(credentials: SignInWithPasswordlessCredentials): ReturnType<GoTrueClient['signInWithOtp']>;
  verifyOtp?(params: VerifyOtpParams): ReturnType<GoTrueClient['verifyOtp']>;
  mfa?: HostedAuthMfaApi;
  getSession(): ReturnType<GoTrueClient['getSession']>;
  setSession(session: { access_token: string; refresh_token: string }): ReturnType<GoTrueClient['setSession']>;
  refreshSession(): ReturnType<GoTrueClient['refreshSession']>;
  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void): {
    data: { subscription: Subscription };
  };
  signOut(options?: { scope?: 'global' | 'local' | 'others' }): ReturnType<GoTrueClient['signOut']>;
}

export interface HostedAuthApi {
  signInWithPassword(credentials: SignInWithPasswordCredentials): ReturnType<GoTrueClient['signInWithPassword']>;
  signInWithOtp(credentials: SignInWithPasswordlessCredentials): ReturnType<GoTrueClient['signInWithOtp']>;
  verifyOtp(params: VerifyOtpParams): ReturnType<GoTrueClient['verifyOtp']>;
  mfa: HostedAuthMfaApi;
  getSession(): ReturnType<GoTrueClient['getSession']>;
  setSession(session: { access_token: string; refresh_token: string }): ReturnType<GoTrueClient['setSession']>;
  consumeMagicLinkSessionFromUrl(): Promise<Session | null>;
  authenticatedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void): {
    data: { subscription: Subscription };
  };
  signOut(options?: { scope?: 'global' | 'local' | 'others' }): ReturnType<GoTrueClient['signOut']>;
}

export type HostedFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function magicLinkSessionTokens(fragmentText: string): { accessToken: string; refreshToken: string } | null {
  const fragment = new URLSearchParams(fragmentText.replace(/^#/, ''));
  if (!SENSITIVE_AUTH_URL_PARAMS.some((name) => fragment.has(name))) return null;

  const accessToken = fragment.get('access_token') || '';
  const refreshToken = fragment.get('refresh_token') || '';
  const tokenType = (fragment.get('token_type') || '').toLowerCase();
  const flowType = fragment.get('type') || '';
  if (!accessToken || !refreshToken || tokenType !== 'bearer' || flowType !== 'magiclink') {
    throw new HostedAuthError(sessionTranslator()('magicLinkInvalid'), 'magic_link_invalid');
  }
  return { accessToken, refreshToken };
}

function clearAuthFragment(
  location: Pick<Location, 'pathname' | 'search'>,
  history: Pick<History, 'replaceState'>,
): void {
  history.replaceState(null, '', `${location.pathname}${location.search}`);
}

export async function consumeMagicLinkSessionFromUrl(
  client: HostedAuthClient,
  location: Pick<Location, 'pathname' | 'search' | 'hash'>,
  history: Pick<History, 'replaceState'>,
): Promise<Session | null> {
  if (location.pathname.replace(/\/+$/, '') !== '/oauth/authorize' || !location.hash) return null;

  let tokens: ReturnType<typeof magicLinkSessionTokens>;
  try {
    tokens = magicLinkSessionTokens(location.hash);
  } catch (error) {
    clearAuthFragment(location, history);
    throw error;
  }
  if (!tokens) return null;
  clearAuthFragment(location, history);

  const { data, error } = await client.setSession({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
  });
  if (error || !data.session?.access_token) {
    throw new HostedAuthError(
      sessionTranslator()('magicLinkSessionFailed', { detail: errorMessage(error) }),
      'magic_link_invalid',
    );
  }
  return data.session;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : sessionTranslator()('unknownAuthError');
}

function isRetryableRefreshError(error: unknown): boolean {
  return isAuthRetryableFetchError(error)
    || (
      typeof error === 'object'
      && error !== null
      && 'isAcquireTimeout' in error
      && error.isAcquireTimeout === true
    );
}

async function throwTerminalRefreshError(client: HostedAuthClient, refreshError: unknown): Promise<never> {
  const t = sessionTranslator();
  let cleanupError: unknown = null;
  try {
    cleanupError = (await client.signOut({ scope: 'local' })).error;
  } catch (error) {
    cleanupError = error;
  }
  const cleanupSuffix = cleanupError
    ? t('cleanupSuffix', { detail: errorMessage(cleanupError) })
    : '';
  throw new HostedAuthError(
    t('refreshFailed', { detail: errorMessage(refreshError), cleanupSuffix }),
    'refresh_failed',
  );
}

function createReplayableRequests(input: RequestInfo | URL, init?: RequestInit): [Request, Request] {
  const t = sessionTranslator();
  if (input instanceof Request && input.bodyUsed) {
    throw new HostedAuthError(t('requestNotReplayableBodyUsed'), 'request_not_replayable');
  }
  let request: Request;
  try {
    request = new Request(input, init);
  } catch (error) {
    throw new HostedAuthError(
      t('requestNotReplayableCreate', { detail: errorMessage(error) }),
      'request_not_replayable',
    );
  }

  try {
    return [request, request.clone()];
  } catch (error) {
    throw new HostedAuthError(
      t('requestNotReplayableClone', { detail: errorMessage(error) }),
      'request_not_replayable',
    );
  }
}

function withAccessToken(request: Request, accessToken: string): Request {
  const headers = new Headers(request.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  return new Request(request, { headers });
}

async function requireSession(client: HostedAuthClient): Promise<Session> {
  const t = sessionTranslator();
  const { data, error } = await client.getSession();
  if (error) {
    throw new HostedAuthError(t('sessionReadFailed', { detail: errorMessage(error) }), 'session_read_failed');
  }
  if (!data.session?.access_token) {
    throw new HostedAuthError(t('sessionMissing'), 'session_missing');
  }
  return data.session;
}

export function createHostedAuthApi(
  client: HostedAuthClient,
  fetchImpl: HostedFetch = globalThis.fetch.bind(globalThis),
): HostedAuthApi {
  let refreshPromise: Promise<Session> | null = null;

  async function refreshSessionOnce(): Promise<Session> {
    if (!refreshPromise) {
      refreshPromise = (async () => {
        const t = sessionTranslator();
        let data: Awaited<ReturnType<HostedAuthClient['refreshSession']>>['data'];
        let error: Awaited<ReturnType<HostedAuthClient['refreshSession']>>['error'];
        try {
          ({ data, error } = await client.refreshSession());
        } catch (refreshError) {
          if (isRetryableRefreshError(refreshError)) {
            throw new HostedAuthError(
              t('refreshRetryable', { detail: errorMessage(refreshError) }),
              'refresh_retryable',
            );
          }
          return throwTerminalRefreshError(client, refreshError);
        }
        if (error || !data.session?.access_token) {
          if (isAuthRetryableFetchError(error)) {
            throw new HostedAuthError(
              t('refreshRetryable', { detail: errorMessage(error) }),
              'refresh_retryable',
            );
          }
          return throwTerminalRefreshError(client, error);
        }
        return data.session;
      })().finally(() => {
        refreshPromise = null;
      });
    }
    return refreshPromise;
  }

  function signOutSession(
    options: { scope?: 'global' | 'local' | 'others' } = { scope: 'local' },
  ): ReturnType<GoTrueClient['signOut']> {
    return client.signOut({ scope: options.scope || 'local' });
  }

  return Object.freeze({
    signInWithPassword: (credentials: SignInWithPasswordCredentials) => client.signInWithPassword(credentials),
    signInWithOtp: (credentials: SignInWithPasswordlessCredentials) => {
      if (!client.signInWithOtp) throw new Error('signInWithOtp is unavailable on this auth client');
      return client.signInWithOtp(credentials);
    },
    verifyOtp: (params: VerifyOtpParams) => {
      if (!client.verifyOtp) throw new Error('verifyOtp is unavailable on this auth client');
      return client.verifyOtp(params);
    },
    mfa: {
      getAuthenticatorAssuranceLevel: (jwt?: string) => {
        if (!client.mfa) throw new Error('mfa is unavailable on this auth client');
        return client.mfa.getAuthenticatorAssuranceLevel(jwt);
      },
      listFactors: () => {
        if (!client.mfa) throw new Error('mfa is unavailable on this auth client');
        return client.mfa.listFactors();
      },
      enroll: (params: { factorType: 'totp'; friendlyName?: string; issuer?: string }) => {
        if (!client.mfa) throw new Error('mfa is unavailable on this auth client');
        return client.mfa.enroll(params);
      },
      challenge: (params: { factorId: string }) => {
        if (!client.mfa) throw new Error('mfa is unavailable on this auth client');
        return client.mfa.challenge(params);
      },
      verify: (params: { factorId: string; challengeId: string; code: string }) => {
        if (!client.mfa) throw new Error('mfa is unavailable on this auth client');
        return client.mfa.verify(params);
      },
      unenroll: (params: { factorId: string }) => {
        if (!client.mfa) throw new Error('mfa is unavailable on this auth client');
        return client.mfa.unenroll(params);
      },
    },
    getSession: () => client.getSession(),
    setSession: (session: { access_token: string; refresh_token: string }) => client.setSession(session),
    consumeMagicLinkSessionFromUrl: () => consumeMagicLinkSessionFromUrl(client, window.location, window.history),
    onAuthStateChange: (callback: (event: AuthChangeEvent, session: Session | null) => void) => client.onAuthStateChange(callback),
    signOut: signOutSession,
    async authenticatedFetch(input: RequestInfo | URL, init?: RequestInit) {
      const [initialRequest, retryRequest] = createReplayableRequests(input, init);
      const currentSession = await requireSession(client);
      const response = await fetchImpl(withAccessToken(initialRequest, currentSession.access_token));

      if (response.status !== 401) {
        return response;
      }

      const latestSession = await requireSession(client);
      const retrySession = latestSession.access_token === currentSession.access_token
        ? await refreshSessionOnce()
        : latestSession;
      const retryResponse = await fetchImpl(withAccessToken(retryRequest, retrySession.access_token));
      if (retryResponse.status === 401) {
        const cleanup = await client.signOut({ scope: 'local' });
        if (cleanup.error) {
          throw new HostedAuthError(
            sessionTranslator()('retryUnauthorizedCleanupFailed', { detail: errorMessage(cleanup.error) }),
            'refresh_failed',
          );
        }
      }
      return retryResponse;
    },
  });
}

function browserAuthUrl(): string {
  return new URL('/auth/v1', window.location.origin).toString().replace(/\/$/, '');
}

declare global {
  interface Window {
    SupaOAuthHostedAuth: HostedAuthApi;
  }
}

if (typeof window !== 'undefined') {
  clearLegacyAccountAccessToken(window);
  clearLegacyAccountTokensFromUrl(window.location, window.history);
  const client = new GoTrueClient({
    url: browserAuthUrl(),
    storageKey: HOSTED_AUTH_STORAGE_KEY,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  });

  window.SupaOAuthHostedAuth = createHostedAuthApi(client);
}
