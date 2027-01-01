import { createHostedTranslator, detectHostedLocale } from './locale.js';

const SESSION_MESSAGES = {
  'zh-CN': {
    magicLinkInvalid: '一次性登录链接无效或不完整，请重新生成。',
    magicLinkSessionFailed: '一次性登录会话无法建立：{detail}',
    oidcStateMismatch: 'OIDC 登录回调校验失败，请返回登录页重新发起认证。',
    oidcExchangeFailed: 'OIDC 授权码换取会话失败：{detail}',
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
    oidcStateMismatch: 'OIDC callback state verification failed. Please start sign-in again.',
    oidcExchangeFailed: 'Failed to exchange OIDC authorization code: {detail}',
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
export const HOSTED_OIDC_PKCE_STORAGE_KEY = 'supaoauth.hosted.oidc.pkce';
export const DEFAULT_HOSTED_OIDC_CLIENT_ID = 'supauth-hosted';
export const LEGACY_ACCOUNT_ACCESS_TOKEN_STORAGE_KEY = 'supaoauth.account.access_token';

const SENSITIVE_AUTH_URL_PARAMS = [
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
] as const;

const OIDC_CALLBACK_URL_PARAMS = ['code', 'state', 'session_state', 'iss'] as const;

export type HostedAuthChangeEvent =
  | 'INITIAL_SESSION'
  | 'SIGNED_IN'
  | 'SIGNED_OUT'
  | 'TOKEN_REFRESHED'
  | 'USER_UPDATED'
  | 'MFA_CHALLENGE_VERIFIED';

export interface HostedUser {
  id: string;
  aud: string;
  role?: string;
  email?: string;
  phone?: string;
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
  created_at: string;
}

export interface HostedSession {
  access_token: string;
  refresh_token: string;
  id_token?: string;
  token_type: string;
  expires_in?: number;
  expires_at?: number;
  user: HostedUser;
}

export type Session = HostedSession;
export type AuthChangeEvent = HostedAuthChangeEvent;

export interface HostedSubscription {
  id: string;
  callback: (event: HostedAuthChangeEvent, session: HostedSession | null) => void;
  unsubscribe: () => void;
}

export interface HostedPasswordlessCredentials {
  email?: string;
  phone?: string;
  options?: {
    emailRedirectTo?: string;
    captchaToken?: string;
    shouldCreateUser?: boolean;
  };
}

export interface HostedVerifyOtpParams {
  email?: string;
  phone?: string;
  token: string;
  type: 'email' | 'sms' | 'magiclink' | 'signup';
}

export interface HostedOidcAuthorizeOptions {
  clientId?: string;
  redirectUri?: string;
  redirectTo?: string;
  scope?: string;
  prompt?: 'login' | 'create' | 'none' | string;
  loginHint?: string;
  kcAction?: 'UPDATE_PASSWORD' | string;
  kcIdpHint?: string;
  acrValues?: string;
  uiLocales?: string;
}

export interface HostedOidcCallbackResult {
  session: HostedSession;
  redirectTo?: string;
}

interface StoredPkceState {
  state: string;
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  redirectTo?: string;
  createdAt: number;
}

export class HostedAuthRetryableError extends Error {
  readonly __isAuthError = true;
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'AuthRetryableFetchError';
    this.status = status;
  }
}

export class HostedAuthApiError extends Error {
  readonly __isAuthError = true;
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    if (code !== undefined) this.code = code;
  }
}

export function isHostedRetryableError(error: unknown): boolean {
  if (error instanceof HostedAuthRetryableError) return true;
  if (typeof error !== 'object' || error === null) return false;
  if ('name' in error && error.name === 'AuthRetryableFetchError') return true;
  if ('isAcquireTimeout' in error && error.isAcquireTimeout === true) return true;
  return false;
}

export class HostedAuthError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'magic_link_invalid'
      | 'oidc_callback_invalid'
      | 'request_not_replayable'
      | 'session_read_failed'
      | 'session_missing'
      | 'refresh_retryable'
      | 'refresh_failed',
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
      // Ignore unavailable storage in restricted browser contexts.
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

export interface HostedAuthAssuranceLevelData {
  currentLevel: 'aal1' | 'aal2' | null;
  nextLevel: 'aal1' | 'aal2' | null;
  currentAuthenticationMethods: Array<{ method: string; timestamp?: number }>;
}

export interface HostedAuthMfaVerifyData {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in?: number;
  expires_at?: number;
  user?: HostedUser;
}

export interface HostedAuthMfaApi {
  getAuthenticatorAssuranceLevel(jwt?: string): Promise<{
    data: HostedAuthAssuranceLevelData | null;
    error: { message?: string } | null;
  }>;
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
  verify(params: { factorId: string; challengeId: string; code: string }): Promise<{
    data: HostedAuthMfaVerifyData | null;
    error: { message?: string } | null;
  }>;
  unenroll(params: { factorId: string }): Promise<{
    data: { id: string } | null;
    error: { message?: string } | null;
  }>;
}

export interface HostedAuthSessionResponse {
  data: { user?: HostedUser | null; session: HostedSession | null };
  error: Error | { message?: string; status?: number; name?: string } | null;
}

export interface HostedAuthClient {
  startOidcAuthorize?(options?: HostedOidcAuthorizeOptions): Promise<{ url: string }>;
  exchangeOidcCodeFromUrl?(
    location?: Pick<Location, 'href' | 'origin' | 'pathname' | 'search' | 'hash'>,
    history?: Pick<History, 'replaceState'>,
  ): Promise<HostedOidcCallbackResult | null>;
  signInWithOtp?(credentials: HostedPasswordlessCredentials): Promise<{
    data: { user: HostedUser | null; session: HostedSession | null };
    error: { message?: string } | null;
  }>;
  verifyOtp?(params: HostedVerifyOtpParams): Promise<HostedAuthSessionResponse>;
  mfa?: HostedAuthMfaApi;
  getSession(): Promise<{ data: { session: HostedSession | null }; error: Error | { message?: string } | null }>;
  setSession(session: { access_token: string; refresh_token: string; id_token?: string }): Promise<HostedAuthSessionResponse>;
  refreshSession(): Promise<HostedAuthSessionResponse>;
  onAuthStateChange(callback: (event: HostedAuthChangeEvent, session: HostedSession | null) => void): {
    data: { subscription: HostedSubscription };
  };
  signOut(options?: { scope?: 'global' | 'local' | 'others' }): Promise<{
    error: { message?: string; status?: number; name?: string } | null;
  }>;
}

export interface HostedAuthApi {
  startOidcAuthorize(options?: HostedOidcAuthorizeOptions): Promise<{ url: string }>;
  exchangeOidcCodeFromUrl(): Promise<HostedOidcCallbackResult | null>;
  signInWithOtp(credentials: HostedPasswordlessCredentials): Promise<{
    data: { user: HostedUser | null; session: HostedSession | null };
    error: { message?: string } | null;
  }>;
  verifyOtp(params: HostedVerifyOtpParams): Promise<HostedAuthSessionResponse>;
  mfa: HostedAuthMfaApi;
  getSession(): Promise<{ data: { session: HostedSession | null }; error: Error | { message?: string } | null }>;
  setSession(session: { access_token: string; refresh_token: string; id_token?: string }): Promise<HostedAuthSessionResponse>;
  consumeMagicLinkSessionFromUrl(): Promise<HostedSession | null>;
  authenticatedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  onAuthStateChange(callback: (event: HostedAuthChangeEvent, session: HostedSession | null) => void): {
    data: { subscription: HostedSubscription };
  };
  signOut(options?: { scope?: 'global' | 'local' | 'others' }): Promise<{
    error: { message?: string; status?: number; name?: string } | null;
  }>;
}

export type HostedFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeJwtClaims(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split('.');
  const encoded = parts[1];
  if (parts.length !== 3 || !encoded) return null;
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=');
    const decoded = atob(padded);
    const parsed: unknown = JSON.parse(decoded);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function generatePkcePair(): Promise<{ codeVerifier: string; codeChallenge: string }> {
  const randomBytes = new Uint8Array(48);
  crypto.getRandomValues(randomBytes);
  const codeVerifier = base64UrlEncode(randomBytes);
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const codeChallenge = base64UrlEncode(new Uint8Array(digest));
  return { codeVerifier, codeChallenge };
}

function randomOidcState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

function userFromTokenClaims(accessToken: string, idToken?: string): HostedUser {
  const claims = decodeJwtClaims(idToken || '') || decodeJwtClaims(accessToken) || {};
  const sub = typeof claims['sub'] === 'string' && claims['sub'] ? claims['sub'] : 'authenticated-user';
  const email = typeof claims['email'] === 'string' ? claims['email'] : undefined;
  const phone = typeof claims['phone'] === 'string' ? claims['phone'] : undefined;
  const aud = typeof claims['aud'] === 'string'
    ? claims['aud']
    : Array.isArray(claims['aud']) && typeof claims['aud'][0] === 'string'
      ? claims['aud'][0]
      : 'authenticated';
  const appMetadata = typeof claims['app_metadata'] === 'object' && claims['app_metadata'] !== null && !Array.isArray(claims['app_metadata'])
    ? (claims['app_metadata'] as Record<string, unknown>)
    : {};
  const userMetadata = typeof claims['user_metadata'] === 'object' && claims['user_metadata'] !== null && !Array.isArray(claims['user_metadata'])
    ? (claims['user_metadata'] as Record<string, unknown>)
    : {
        ...(typeof claims['name'] === 'string' ? { name: claims['name'] } : {}),
        ...(typeof claims['preferred_username'] === 'string' ? { preferred_username: claims['preferred_username'] } : {}),
      };
  return {
    id: sub,
    aud,
    ...(typeof claims['role'] === 'string' ? { role: claims['role'] } : {}),
    ...(email !== undefined ? { email } : {}),
    ...(phone !== undefined ? { phone } : {}),
    app_metadata: appMetadata,
    user_metadata: userMetadata,
    created_at: new Date(0).toISOString(),
  };
}

function buildHostedSession(input: {
  access_token: string;
  refresh_token: string;
  id_token?: string;
  token_type?: string;
  expires_in?: number;
  expires_at?: number;
  user?: HostedUser;
}): HostedSession {
  const claims = decodeJwtClaims(input.access_token);
  const jwtExp = typeof claims?.['exp'] === 'number' ? claims['exp'] : undefined;
  const expiresIn = typeof input.expires_in === 'number' ? input.expires_in : 3600;
  const expiresAt = typeof input.expires_at === 'number'
    ? input.expires_at
    : jwtExp ?? Math.floor(Date.now() / 1000) + expiresIn;
  return {
    access_token: input.access_token,
    refresh_token: input.refresh_token,
    ...(input.id_token ? { id_token: input.id_token } : {}),
    token_type: (input.token_type || 'bearer').toLowerCase(),
    expires_in: expiresIn,
    expires_at: expiresAt,
    user: input.user || userFromTokenClaims(input.access_token, input.id_token),
  };
}

function hasMfaAssuranceClaim(claims: Record<string, unknown> | null): boolean {
  if (!claims) return false;
  if (claims['aal'] === 'aal2' || claims['acr'] === 'aal2') return true;
  if (Array.isArray(claims['amr'])) {
    const amrItems: unknown[] = claims['amr'];
    return amrItems.some(
      (item: unknown) => typeof item === 'string' && ['mfa', 'otp', 'totp', 'hwk', 'swk'].includes(item),
    );
  }
  return false;
}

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
): Promise<HostedSession | null> {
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
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' && error.message) {
    return error.message;
  }
  return sessionTranslator()('unknownAuthError');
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

async function requireSession(client: HostedAuthClient): Promise<HostedSession> {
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

export function createFerrisKeyHostedClient(options: {
  authBaseUrl: string;
  clientId?: string;
  storageKey?: string;
  fetchImpl?: HostedFetch;
  localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  sessionStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  navigate?: (url: string) => void;
}): HostedAuthClient {
  const authBaseUrl = options.authBaseUrl.replace(/\/+$/, '');
  const defaultClientId = options.clientId || DEFAULT_HOSTED_OIDC_CLIENT_ID;
  const storageKey = options.storageKey || HOSTED_AUTH_STORAGE_KEY;
  const fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
  const listeners = new Map<string, HostedSubscription>();

  function getLocalStore() {
    if (options.localStorage) return options.localStorage;
    try {
      return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
      return null;
    }
  }

  function getSessionStore() {
    if (options.sessionStorage) return options.sessionStorage;
    try {
      return typeof window !== 'undefined' ? window.sessionStorage : null;
    } catch {
      return null;
    }
  }

  function notify(event: HostedAuthChangeEvent, session: HostedSession | null) {
    for (const sub of listeners.values()) {
      try {
        sub.callback(event, session);
      } catch {
        // Isolate subscriber errors.
      }
    }
  }

  function readStoredSession(): HostedSession | null {
    const store = getLocalStore();
    if (!store) return null;
    const raw = store.getItem(storageKey);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === 'object'
        && parsed !== null
        && !Array.isArray(parsed)
        && typeof (parsed as Record<string, unknown>)['access_token'] === 'string'
        && typeof (parsed as Record<string, unknown>)['refresh_token'] === 'string'
      ) {
        const rec = parsed as Record<string, unknown>;
        return buildHostedSession({
          access_token: String(rec['access_token']),
          refresh_token: String(rec['refresh_token']),
          ...(typeof rec['id_token'] === 'string' ? { id_token: rec['id_token'] } : {}),
          ...(typeof rec['token_type'] === 'string' ? { token_type: rec['token_type'] } : {}),
          ...(typeof rec['expires_in'] === 'number' ? { expires_in: rec['expires_in'] } : {}),
          ...(typeof rec['expires_at'] === 'number' ? { expires_at: rec['expires_at'] } : {}),
          ...(typeof rec['user'] === 'object' && rec['user'] !== null ? { user: rec['user'] as HostedUser } : {}),
        });
      }
    } catch {
      return null;
    }
    return null;
  }

  function writeStoredSession(session: HostedSession | null): void {
    const store = getLocalStore();
    if (!store) return;
    if (!session) {
      store.removeItem(storageKey);
      return;
    }
    store.setItem(storageKey, JSON.stringify(session));
  }

  async function readJsonPayload(res: Response): Promise<Record<string, unknown> | null> {
    const text = await res.text();
    if (!text.trim()) return null;
    try {
      const parsed: unknown = JSON.parse(text);
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }

  async function listFactors(): Promise<{
    data: HostedAuthMfaFactorsData | null;
    error: { message?: string } | null;
  }> {
    const current = readStoredSession();
    if (!current?.access_token) {
      return { data: null, error: { message: 'Missing active session' } };
    }
    try {
      const res = await fetchImpl(`${authBaseUrl}/user`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${current.access_token}` },
      });
      const payload = await readJsonPayload(res);
      if (!res.ok || !payload) {
        return { data: null, error: { message: String(payload?.['message'] || payload?.['msg'] || 'Failed to read MFA factors') } };
      }
      const rawFactors = Array.isArray(payload['factors']) ? (payload['factors'] as HostedAuthMfaFactor[]) : [];
      const totp = rawFactors.filter((factor) => (factor.factor_type || factor.type) === 'totp');
      const phone = rawFactors.filter((factor) => (factor.factor_type || factor.type) === 'phone');
      return { data: { all: rawFactors, totp, phone }, error: null };
    } catch (err) {
      return { data: null, error: { message: errorMessage(err) } };
    }
  }

  const mfaApi: HostedAuthMfaApi = {
    async getAuthenticatorAssuranceLevel(jwt?: string) {
      const current = readStoredSession();
      const token = jwt || current?.access_token || '';
      if (!token) {
        return { data: { currentLevel: null, nextLevel: null, currentAuthenticationMethods: [] }, error: null };
      }
      const claims = decodeJwtClaims(token);
      const currentLevel: 'aal1' | 'aal2' = hasMfaAssuranceClaim(claims) ? 'aal2' : 'aal1';
      let hasVerifiedFactor = currentLevel === 'aal2';
      if (!hasVerifiedFactor) {
        const factors = await listFactors();
        if (factors.error) return { data: null, error: factors.error };
        const verified = (factors.data?.all || []).some((factor) => factor.status === 'verified');
        hasVerifiedFactor = verified;
      }
      const amrList = Array.isArray(claims?.['amr'])
        ? (claims['amr'] as unknown[]).flatMap((entry) =>
            typeof entry === 'string'
              ? [{ method: entry }]
              : typeof entry === 'object' && entry !== null && typeof (entry as Record<string, unknown>)['method'] === 'string'
                ? [{ method: String((entry as Record<string, unknown>)['method']) }]
                : [],
          )
        : [];
      return {
        data: {
          currentLevel,
          nextLevel: hasVerifiedFactor ? 'aal2' : 'aal1',
          currentAuthenticationMethods: amrList,
        },
        error: null,
      };
    },
    listFactors,
    async enroll(params) {
      const current = readStoredSession();
      if (!current?.access_token) return { data: null, error: { message: 'Missing active session' } };
      try {
        const res = await fetchImpl(`${authBaseUrl}/factors`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${current.access_token}`,
          },
          body: JSON.stringify({
            factor_type: params.factorType,
            ...(params.friendlyName ? { friendly_name: params.friendlyName } : {}),
            ...(params.issuer ? { issuer: params.issuer } : {}),
          }),
        });
        const payload = await readJsonPayload(res);
        if (!res.ok || !payload) {
          return { data: null, error: { message: String(payload?.['message'] || payload?.['msg'] || 'MFA enrollment failed') } };
        }
        const totp = typeof payload['totp'] === 'object' && payload['totp'] !== null
          ? (payload['totp'] as Record<string, unknown>)
          : {};
        return {
          data: {
            id: String(payload['id'] || ''),
            type: String(payload['type'] || params.factorType),
            ...(typeof payload['friendly_name'] === 'string' ? { friendly_name: payload['friendly_name'] } : {}),
            totp: {
              qr_code: String(totp['qr_code'] || ''),
              ...(typeof totp['secret'] === 'string' ? { secret: totp['secret'] } : {}),
              uri: String(totp['uri'] || ''),
            },
          },
          error: null,
        };
      } catch (err) {
        return { data: null, error: { message: errorMessage(err) } };
      }
    },
    async challenge(params) {
      const current = readStoredSession();
      if (!current?.access_token) return { data: null, error: { message: 'Missing active session' } };
      try {
        const res = await fetchImpl(`${authBaseUrl}/factors/${encodeURIComponent(params.factorId)}/challenge`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${current.access_token}`,
          },
          body: JSON.stringify({}),
        });
        const payload = await readJsonPayload(res);
        if (!res.ok || !payload || typeof payload['id'] !== 'string') {
          return { data: null, error: { message: String(payload?.['message'] || payload?.['msg'] || 'MFA challenge failed') } };
        }
        return { data: { id: payload['id'] }, error: null };
      } catch (err) {
        return { data: null, error: { message: errorMessage(err) } };
      }
    },
    async verify(params) {
      const current = readStoredSession();
      if (!current?.access_token) return { data: null, error: { message: 'Missing active session' } };
      try {
        const res = await fetchImpl(`${authBaseUrl}/factors/${encodeURIComponent(params.factorId)}/verify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${current.access_token}`,
          },
          body: JSON.stringify({
            challenge_id: params.challengeId,
            code: params.code,
          }),
        });
        const payload = await readJsonPayload(res);
        if (!res.ok || !payload || typeof payload['access_token'] !== 'string' || typeof payload['refresh_token'] !== 'string') {
          return { data: null, error: { message: String(payload?.['message'] || payload?.['msg'] || 'MFA verification failed') } };
        }
        const upgraded = buildHostedSession({
          access_token: payload['access_token'],
          refresh_token: payload['refresh_token'],
          ...(typeof payload['token_type'] === 'string' ? { token_type: payload['token_type'] } : {}),
          ...(typeof payload['expires_in'] === 'number' ? { expires_in: payload['expires_in'] } : {}),
        });
        writeStoredSession(upgraded);
        notify('MFA_CHALLENGE_VERIFIED', upgraded);
        return {
          data: {
            access_token: upgraded.access_token,
            refresh_token: upgraded.refresh_token,
            token_type: upgraded.token_type,
            ...(upgraded.expires_in !== undefined ? { expires_in: upgraded.expires_in } : {}),
            ...(upgraded.expires_at !== undefined ? { expires_at: upgraded.expires_at } : {}),
            user: upgraded.user,
          },
          error: null,
        };
      } catch (err) {
        return { data: null, error: { message: errorMessage(err) } };
      }
    },
    async unenroll(params) {
      const current = readStoredSession();
      if (!current?.access_token) return { data: null, error: { message: 'Missing active session' } };
      try {
        const res = await fetchImpl(`${authBaseUrl}/factors/${encodeURIComponent(params.factorId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${current.access_token}` },
        });
        const payload = await readJsonPayload(res);
        if (!res.ok) {
          return { data: null, error: { message: String(payload?.['message'] || payload?.['msg'] || 'MFA unenroll failed') } };
        }
        return { data: { id: String(payload?.['id'] || params.factorId) }, error: null };
      } catch (err) {
        return { data: null, error: { message: errorMessage(err) } };
      }
    },
  };

  return {
    mfa: mfaApi,

    async startOidcAuthorize(authorizeOptions: HostedOidcAuthorizeOptions = {}) {
      const { codeVerifier, codeChallenge } = await generatePkcePair();
      const state = randomOidcState();
      const clientId = authorizeOptions.clientId || defaultClientId;
      const defaultCallback = typeof window !== 'undefined'
        ? new URL('/login', window.location.origin).toString()
        : `${authBaseUrl.replace(/\/auth\/v1$/, '')}/login`;
      const redirectUri = authorizeOptions.redirectUri || defaultCallback;

      const sessionStore = getSessionStore();
      if (sessionStore) {
        const storedState: StoredPkceState = {
          state,
          codeVerifier,
          clientId,
          redirectUri,
          ...(authorizeOptions.redirectTo ? { redirectTo: authorizeOptions.redirectTo } : {}),
          createdAt: Date.now(),
        };
        sessionStore.setItem(HOSTED_OIDC_PKCE_STORAGE_KEY, JSON.stringify(storedState));
      }

      const authorizeEndpoint = authBaseUrl.includes('/realms/')
        ? `${authBaseUrl}/protocol/openid-connect/auth`
        : `${authBaseUrl}/oauth/authorize`;
      const authorizeUrl = new URL(authorizeEndpoint);
      authorizeUrl.searchParams.set('response_type', 'code');
      authorizeUrl.searchParams.set('client_id', clientId);
      authorizeUrl.searchParams.set('redirect_uri', redirectUri);
      authorizeUrl.searchParams.set('scope', authorizeOptions.scope || 'openid profile email offline_access');
      authorizeUrl.searchParams.set('state', state);
      authorizeUrl.searchParams.set('code_challenge', codeChallenge);
      authorizeUrl.searchParams.set('code_challenge_method', 'S256');
      if (authorizeOptions.prompt) authorizeUrl.searchParams.set('prompt', authorizeOptions.prompt);
      if (authorizeOptions.loginHint) authorizeUrl.searchParams.set('login_hint', authorizeOptions.loginHint);
      if (authorizeOptions.kcAction) authorizeUrl.searchParams.set('kc_action', authorizeOptions.kcAction);
      if (authorizeOptions.kcIdpHint) authorizeUrl.searchParams.set('kc_idp_hint', authorizeOptions.kcIdpHint);
      if (authorizeOptions.acrValues) authorizeUrl.searchParams.set('acr_values', authorizeOptions.acrValues);
      if (authorizeOptions.uiLocales) authorizeUrl.searchParams.set('ui_locales', authorizeOptions.uiLocales);

      const url = authorizeUrl.toString();
      if (options.navigate) {
        options.navigate(url);
      } else if (typeof window !== 'undefined') {
        window.location.assign(url);
      }
      return { url };
    },

    async exchangeOidcCodeFromUrl(
      location = typeof window !== 'undefined' ? window.location : undefined,
      history = typeof window !== 'undefined' ? window.history : undefined,
    ): Promise<HostedOidcCallbackResult | null> {
      if (!location || !location.search) return null;
      const query = new URLSearchParams(location.search);
      const code = query.get('code') || '';
      const returnedState = query.get('state') || '';
      if (!code && !query.get('error')) return null;

      const cleanSearch = new URLSearchParams(location.search);
      for (const key of OIDC_CALLBACK_URL_PARAMS) cleanSearch.delete(key);
      cleanSearch.delete('error');
      cleanSearch.delete('error_description');
      if (history) {
        const encoded = cleanSearch.toString();
        history.replaceState(null, '', `${location.pathname}${encoded ? `?${encoded}` : ''}${location.hash || ''}`);
      }

      const t = sessionTranslator();
      if (query.get('error')) {
        throw new HostedAuthError(
          t('oidcExchangeFailed', { detail: query.get('error_description') || query.get('error') || 'access_denied' }),
          'oidc_callback_invalid',
        );
      }

      const sessionStore = getSessionStore();
      const rawPkce = sessionStore?.getItem(HOSTED_OIDC_PKCE_STORAGE_KEY) || null;
      sessionStore?.removeItem(HOSTED_OIDC_PKCE_STORAGE_KEY);
      if (!rawPkce) {
        throw new HostedAuthError(t('oidcStateMismatch'), 'oidc_callback_invalid');
      }

      let storedPkce: StoredPkceState | null = null;
      try {
        const parsedPkce: unknown = JSON.parse(rawPkce);
        if (
          typeof parsedPkce === 'object'
          && parsedPkce !== null
          && !Array.isArray(parsedPkce)
          && 'state' in parsedPkce
          && typeof parsedPkce.state === 'string'
          && 'codeVerifier' in parsedPkce
          && typeof parsedPkce.codeVerifier === 'string'
          && 'clientId' in parsedPkce
          && typeof parsedPkce.clientId === 'string'
          && 'redirectUri' in parsedPkce
          && typeof parsedPkce.redirectUri === 'string'
          && 'createdAt' in parsedPkce
          && typeof parsedPkce.createdAt === 'number'
        ) {
          storedPkce = {
            state: parsedPkce.state,
            codeVerifier: parsedPkce.codeVerifier,
            clientId: parsedPkce.clientId,
            redirectUri: parsedPkce.redirectUri,
            ...('redirectTo' in parsedPkce && typeof parsedPkce.redirectTo === 'string'
              ? { redirectTo: parsedPkce.redirectTo }
              : {}),
            createdAt: parsedPkce.createdAt,
          };
        }
      } catch {
        storedPkce = null;
      }
      if (!storedPkce || !storedPkce.state || storedPkce.state !== returnedState || !storedPkce.codeVerifier) {
        throw new HostedAuthError(t('oidcStateMismatch'), 'oidc_callback_invalid');
      }

      const tokenEndpoint = authBaseUrl.includes('/realms/')
        ? `${authBaseUrl}/protocol/openid-connect/token`
        : `${authBaseUrl}/oauth/token`;
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: storedPkce.clientId || defaultClientId,
        code,
        redirect_uri: storedPkce.redirectUri,
        code_verifier: storedPkce.codeVerifier,
      });

      const res = await fetchImpl(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      const payload = await readJsonPayload(res);
      if (!res.ok || !payload || typeof payload['access_token'] !== 'string' || typeof payload['refresh_token'] !== 'string') {
        throw new HostedAuthError(
          t('oidcExchangeFailed', {
            detail: String(payload?.['error_description'] || payload?.['message'] || payload?.['error'] || res.status),
          }),
          'oidc_callback_invalid',
        );
      }

      const nextSession = buildHostedSession({
        access_token: payload['access_token'],
        refresh_token: payload['refresh_token'],
        ...(typeof payload['id_token'] === 'string' ? { id_token: payload['id_token'] } : {}),
        ...(typeof payload['token_type'] === 'string' ? { token_type: payload['token_type'] } : {}),
        ...(typeof payload['expires_in'] === 'number' ? { expires_in: payload['expires_in'] } : {}),
      });
      writeStoredSession(nextSession);
      notify('SIGNED_IN', nextSession);
      return {
        session: nextSession,
        ...(storedPkce.redirectTo ? { redirectTo: storedPkce.redirectTo } : {}),
      };
    },

    async signInWithOtp(credentials) {
      try {
        const res = await fetchImpl(`${authBaseUrl}/otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(credentials.email ? { email: credentials.email } : {}),
            ...(credentials.phone ? { phone: credentials.phone } : {}),
            create_user: credentials.options?.shouldCreateUser ?? true,
            ...(credentials.options?.emailRedirectTo ? { email_redirect_to: credentials.options.emailRedirectTo } : {}),
            ...(credentials.options?.captchaToken
              ? { gotrue_meta_security: { captcha_token: credentials.options.captchaToken } }
              : {}),
          }),
        });
        const payload = await readJsonPayload(res);
        if (!res.ok) {
          return {
            data: { user: null, session: null },
            error: { message: String(payload?.['message'] || payload?.['msg'] || 'Failed to send verification code') },
          };
        }
        return { data: { user: null, session: null }, error: null };
      } catch (err) {
        return { data: { user: null, session: null }, error: { message: errorMessage(err) } };
      }
    },

    async verifyOtp(params) {
      try {
        const res = await fetchImpl(`${authBaseUrl}/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: params.type,
            token: params.token,
            ...(params.email ? { email: params.email } : {}),
            ...(params.phone ? { phone: params.phone } : {}),
          }),
        });
        const payload = await readJsonPayload(res);
        if (!res.ok || !payload || typeof payload['access_token'] !== 'string' || typeof payload['refresh_token'] !== 'string') {
          return {
            data: { user: null, session: null },
            error: { message: String(payload?.['message'] || payload?.['msg'] || 'Invalid verification code') },
          };
        }
        const nextSession = buildHostedSession({
          access_token: payload['access_token'],
          refresh_token: payload['refresh_token'],
          ...(typeof payload['token_type'] === 'string' ? { token_type: payload['token_type'] } : {}),
          ...(typeof payload['expires_in'] === 'number' ? { expires_in: payload['expires_in'] } : {}),
        });
        writeStoredSession(nextSession);
        notify('SIGNED_IN', nextSession);
        return { data: { user: nextSession.user, session: nextSession }, error: null };
      } catch (err) {
        return { data: { user: null, session: null }, error: { message: errorMessage(err) } };
      }
    },

    async getSession() {
      try {
        return { data: { session: readStoredSession() }, error: null };
      } catch (err) {
        return { data: { session: null }, error: err instanceof Error ? err : new Error(String(err)) };
      }
    },

    async setSession(tokens) {
      if (!tokens.access_token || !tokens.refresh_token) {
        return {
          data: { user: null, session: null },
          error: new HostedAuthApiError('Missing session tokens', 400, 'invalid_session'),
        };
      }
      const nextSession = buildHostedSession({
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        ...(tokens.id_token ? { id_token: tokens.id_token } : {}),
      });
      writeStoredSession(nextSession);
      notify('SIGNED_IN', nextSession);
      return { data: { user: nextSession.user, session: nextSession }, error: null };
    },

    async refreshSession() {
      const current = readStoredSession();
      if (!current?.refresh_token) {
        return {
          data: { user: null, session: null },
          error: new HostedAuthApiError('Refresh token missing', 400, 'refresh_token_not_found'),
        };
      }
      const tokenEndpoint = authBaseUrl.includes('/realms/')
        ? `${authBaseUrl}/protocol/openid-connect/token`
        : `${authBaseUrl}/oauth/token`;
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: defaultClientId,
        refresh_token: current.refresh_token,
      });

      let res: Response;
      try {
        res = await fetchImpl(tokenEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
      } catch (err) {
        return {
          data: { user: null, session: null },
          error: new HostedAuthRetryableError(errorMessage(err), 0),
        };
      }

      const payload = await readJsonPayload(res);
      if (res.status >= 500 || res.status === 429) {
        return {
          data: { user: null, session: null },
          error: new HostedAuthRetryableError(
            String(payload?.['error_description'] || payload?.['message'] || 'Authentication service temporarily unavailable'),
            res.status,
          ),
        };
      }
      if (!res.ok || !payload || typeof payload['access_token'] !== 'string') {
        return {
          data: { user: null, session: null },
          error: new HostedAuthApiError(
            String(payload?.['error_description'] || payload?.['message'] || 'Invalid refresh token'),
            res.status,
            typeof payload?.['error'] === 'string' ? payload['error'] : 'invalid_grant',
          ),
        };
      }

      const refreshed = buildHostedSession({
        access_token: payload['access_token'],
        refresh_token: typeof payload['refresh_token'] === 'string' && payload['refresh_token']
          ? payload['refresh_token']
          : current.refresh_token,
        ...(typeof payload['id_token'] === 'string'
          ? { id_token: payload['id_token'] }
          : current.id_token
            ? { id_token: current.id_token }
            : {}),
        ...(typeof payload['token_type'] === 'string' ? { token_type: payload['token_type'] } : {}),
        ...(typeof payload['expires_in'] === 'number' ? { expires_in: payload['expires_in'] } : {}),
      });
      writeStoredSession(refreshed);
      notify('TOKEN_REFRESHED', refreshed);
      return { data: { user: refreshed.user, session: refreshed }, error: null };
    },

    onAuthStateChange(callback) {
      const id = randomOidcState();
      const subscription: HostedSubscription = {
        id,
        callback,
        unsubscribe: () => {
          listeners.delete(id);
        },
      };
      listeners.set(id, subscription);
      return { data: { subscription } };
    },

    async signOut(signOutOptions = { scope: 'local' }) {
      const scope = signOutOptions.scope || 'local';
      const current = readStoredSession();

      if (scope !== 'others') {
        writeStoredSession(null);
        getSessionStore()?.removeItem(HOSTED_OIDC_PKCE_STORAGE_KEY);
      }

      if (current?.access_token && (scope === 'global' || scope === 'others')) {
        const logoutPaths = authBaseUrl.includes('/realms/')
          ? [`${authBaseUrl}/protocol/openid-connect/logout?scope=${scope}`]
          : [`${authBaseUrl}/oauth/logout?scope=${scope}`, `${authBaseUrl}/logout?scope=${scope}`];
        let succeeded = false;
        let lastError: { message?: string; status?: number } | null = null;
        for (const [idx, logoutUrl] of logoutPaths.entries()) {
          try {
            const res = await fetchImpl(logoutUrl, {
              method: 'POST',
              headers: { Authorization: `Bearer ${current.access_token}` },
            });
            if (res.ok || res.status === 204 || res.status === 401) {
              succeeded = true;
              break;
            }
            if (res.status === 404 && idx < logoutPaths.length - 1) continue;
            lastError = { message: `Logout failed (${res.status})`, status: res.status };
            break;
          } catch (err) {
            lastError = { message: errorMessage(err) };
            break;
          }
        }
        if (!succeeded && lastError) {
          if (scope !== 'others') notify('SIGNED_OUT', null);
          return { error: lastError };
        }
      }

      if (scope !== 'others') notify('SIGNED_OUT', null);
      return { error: null };
    },
  };
}

export function createHostedAuthApi(
  client: HostedAuthClient,
  fetchImpl: HostedFetch = globalThis.fetch.bind(globalThis),
): HostedAuthApi {
  let refreshPromise: Promise<HostedSession> | null = null;

  async function refreshSessionOnce(): Promise<HostedSession> {
    if (!refreshPromise) {
      refreshPromise = (async () => {
        const t = sessionTranslator();
        let data: Awaited<ReturnType<HostedAuthClient['refreshSession']>>['data'];
        let error: Awaited<ReturnType<HostedAuthClient['refreshSession']>>['error'];
        try {
          ({ data, error } = await client.refreshSession());
        } catch (refreshError) {
          if (isHostedRetryableError(refreshError)) {
            throw new HostedAuthError(
              t('refreshRetryable', { detail: errorMessage(refreshError) }),
              'refresh_retryable',
            );
          }
          return throwTerminalRefreshError(client, refreshError);
        }
        if (error || !data.session?.access_token) {
          if (isHostedRetryableError(error)) {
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
  ) {
    return client.signOut({ scope: options.scope || 'local' });
  }

  return Object.freeze({
    startOidcAuthorize: (options?: HostedOidcAuthorizeOptions) => {
      if (!client.startOidcAuthorize) throw new Error('startOidcAuthorize is unavailable on this auth client');
      return client.startOidcAuthorize(options);
    },
    exchangeOidcCodeFromUrl: () => {
      if (!client.exchangeOidcCodeFromUrl) return Promise.resolve(null);
      return client.exchangeOidcCodeFromUrl(window.location, window.history);
    },
    signInWithOtp: (credentials: HostedPasswordlessCredentials) => {
      if (!client.signInWithOtp) throw new Error('signInWithOtp is unavailable on this auth client');
      return client.signInWithOtp(credentials);
    },
    verifyOtp: (params: HostedVerifyOtpParams) => {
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
    setSession: (session: { access_token: string; refresh_token: string; id_token?: string }) => client.setSession(session),
    consumeMagicLinkSessionFromUrl: () => consumeMagicLinkSessionFromUrl(client, window.location, window.history),
    onAuthStateChange: (callback: (event: HostedAuthChangeEvent, session: HostedSession | null) => void) =>
      client.onAuthStateChange(callback),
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
  const client = createFerrisKeyHostedClient({
    authBaseUrl: browserAuthUrl(),
    storageKey: HOSTED_AUTH_STORAGE_KEY,
  });

  window.SupaOAuthHostedAuth = createHostedAuthApi(client);
}
