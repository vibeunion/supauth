import type { AuthActionResult, Identity } from '@svadmin/core';
import {
  AdminIdentitySchema,
  AdminOidcDiscoverySchema,
  AdminPrincipalSchema,
  AdminSsoConfigSchema,
  decodeSchema,
  type Static,
  type TSchema,
} from '@supauth/shared';
import {
  generateChallenge,
  generateState,
  generateVerifier,
  type TokenStorage,
} from '@svadmin/sso';
import { AdminApiError } from '../admin-api';

export interface AdminSsoConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
  postLogoutRedirectUri: string;
  endSessionEndpoint: string;
}

export type RuntimeAdminSsoConfigResponse = Partial<Static<typeof AdminSsoConfigSchema>>;

export interface AdminEndSessionInput {
  endpoint: string;
  clientId: string;
  idToken: string;
  postLogoutRedirectUri: string;
}

export type AdminPrincipalPermissions = Pick<
  Static<typeof AdminPrincipalSchema>,
  'roles' | 'permissions' | 'authorization_source'
>;

export interface AdminAuthInitializationOptions {
  signal?: AbortSignal;
}

export type AdminOidcDiscovery = Static<typeof AdminOidcDiscoverySchema>;

export interface DeferredAdminLoginResult extends AuthActionResult {
  commitRedirect: (signal: AbortSignal) => Promise<void>;
  rollbackRedirect: () => Promise<void>;
}

export interface PreparedAdminLogin {
  discovery: AdminOidcDiscovery;
  loginResult: DeferredAdminLoginResult;
}

export interface AdminLoginMaterial {
  config: AdminSsoConfig;
  storage: TokenStorage;
  discovery: AdminOidcDiscovery;
  state: string;
  verifier: string;
  challenge: string;
}

export const ADMIN_SSO_STORAGE_KEY = 'supaoauth_admin_sso';
// SSO callback 读取这两个 storageKey 派生键；真实 callback 回归用于锁定升级兼容性。
export const ADMIN_SSO_LOGIN_KEYS = {
  verifier: `${ADMIN_SSO_STORAGE_KEY}_pkce_verifier`,
  state: `${ADMIN_SSO_STORAGE_KEY}_state`,
} as const;
export const ADMIN_OAUTH_CALLBACK_PARAMS = [
  'code',
  'state',
  'error',
  'error_description',
  'error_uri',
  'error_code',
  'iss',
  'session_state',
] as const;
export const ADMIN_SSO_AUTH_LOCK = `${ADMIN_SSO_STORAGE_KEY}:auth`;

function defaultRedirectUri(): string {
  if (typeof window === 'undefined') return '/admin';
  return `${window.location.origin}/admin`;
}

function defaultLoginUri(): string {
  if (typeof window === 'undefined') return '/admin/login';
  return `${window.location.origin}/admin/login`;
}

function defaultLogoutUri(): string {
  if (typeof window === 'undefined') return '/logout';
  return `${window.location.origin}/logout`;
}

export const COMPILED_SSO_CONFIG = normalizeAdminSsoConfig({
  issuer: import.meta.env["VITE_ADMIN_SSO_ISSUER"] || import.meta.env["VITE_SSO_ISSUER"] || '',
  client_id: import.meta.env["VITE_ADMIN_SSO_CLIENT_ID"] || import.meta.env["VITE_SSO_CLIENT_ID"] || '',
  redirect_uri: import.meta.env["VITE_ADMIN_SSO_REDIRECT_URI"] || defaultRedirectUri(),
  post_logout_redirect_uri: import.meta.env["VITE_ADMIN_SSO_POST_LOGOUT_REDIRECT_URI"] || defaultLoginUri(),
});

export function buildAdminEndSessionUrl(input: AdminEndSessionInput): string {
  const browserOrigin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
  const logoutUrl = new URL(input.endpoint, browserOrigin);
  if (!['http:', 'https:'].includes(logoutUrl.protocol) || logoutUrl.username || logoutUrl.password) {
    throw new TypeError('Admin end-session endpoint must be an http(s) URL without credentials');
  }
  logoutUrl.searchParams.set('client_id', input.clientId);
  logoutUrl.searchParams.set('id_token_hint', input.idToken);
  logoutUrl.searchParams.set('post_logout_redirect_uri', input.postLogoutRedirectUri);
  return logoutUrl.toString();
}

export function normalizeAdminSsoConfig(config: RuntimeAdminSsoConfigResponse): AdminSsoConfig | null {
  if (!config.enabled && !(config.issuer && config.client_id)) return null;
  const issuer = (config.issuer || '').replace(/\/+$/, '');
  const clientId = config.client_id || '';
  if (!issuer || !clientId) return null;

  return {
    issuer,
    clientId,
    redirectUri: config.redirect_uri || defaultRedirectUri(),
    postLogoutRedirectUri: config.post_logout_redirect_uri || defaultLoginUri(),
    endSessionEndpoint: config.end_session_endpoint || defaultLogoutUri(),
  };
}

export function decodeAdminResponse<S extends TSchema>(schema: S, response: unknown): Static<S> {
  try {
    return decodeSchema(schema, response);
  } catch {
    throw new AdminApiError('Admin response does not match its contract', 502, 'invalid_upstream_response');
  }
}

export function adminIdentity(response: unknown): Identity {
  const { avatar, ...identity } = decodeAdminResponse(AdminIdentitySchema, response);
  return { ...identity, ...(avatar === null ? {} : { avatar }) };
}

export function adminPrincipalPermissions(identity: unknown): AdminPrincipalPermissions {
  const { roles, permissions, authorization_source } = decodeAdminResponse(AdminPrincipalSchema, identity);
  return { roles, permissions, authorization_source };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Admin authentication request failed';
}

export function adminCheckSignal(params: Record<string, unknown>): AbortSignal | undefined {
  const candidate = params["signal"];
  return typeof AbortSignal !== 'undefined' && candidate instanceof AbortSignal
    ? candidate
    : undefined;
}

export function abortSignal(params: Record<string, unknown>): AbortSignal {
  return adminCheckSignal(params) ?? new AbortController().signal;
}

export function adminAuthErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const code = 'code' in error ? error.code : undefined;
  return typeof code === 'string' ? code : null;
}

function adminOidcEndpoint(endpointCandidate: unknown): string | null {
  if (typeof endpointCandidate !== 'string' || !endpointCandidate) return null;
  try {
    const endpoint = new URL(endpointCandidate);
    return ['http:', 'https:'].includes(endpoint.protocol) && !endpoint.username && !endpoint.password
      ? endpoint.href
      : null;
  } catch {
    return null;
  }
}

function requiredAdminOidcEndpoint(endpointCandidate: unknown): string {
  const endpoint = adminOidcEndpoint(endpointCandidate);
  if (endpoint) return endpoint;
  throw new AdminApiError(
    'Admin OIDC discovery is missing a valid endpoint',
    502,
    'invalid_discovery_document',
  );
}

function readAdminOidcDiscovery(discoveryPayload: unknown): AdminOidcDiscovery {
  let discovery: AdminOidcDiscovery;
  try {
    discovery = decodeSchema(AdminOidcDiscoverySchema, discoveryPayload);
  } catch {
    throw new AdminApiError(
      'Admin OIDC discovery returned an invalid response',
      502,
      'invalid_discovery_document',
    );
  }
  return {
    ...discovery,
    authorization_endpoint: requiredAdminOidcEndpoint(discovery.authorization_endpoint),
    token_endpoint: requiredAdminOidcEndpoint(discovery.token_endpoint),
    userinfo_endpoint: requiredAdminOidcEndpoint(discovery.userinfo_endpoint),
  };
}

async function readAdminOidcResponse(response: Response): Promise<unknown> {
  if (!response.ok) {
    throw new AdminApiError(
      'Admin OIDC discovery failed',
      response.status,
      'oidc_discovery_failed',
    );
  }
  try {
    return await response.json();
  } catch {
    throw new AdminApiError(
      'Admin OIDC discovery returned invalid JSON',
      502,
      'invalid_discovery_document',
    );
  }
}

async function loadAdminOidcDiscovery(
  issuer: string,
  signal: AbortSignal,
): Promise<AdminOidcDiscovery> {
  signal.throwIfAborted();
  const response = await globalThis.fetch(
    `${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`,
    { signal },
  );
  const discoveryPayload = await readAdminOidcResponse(response);
  signal.throwIfAborted();
  return readAdminOidcDiscovery(discoveryPayload);
}

function clearAdminLoginState(storage: TokenStorage, expectedState: string): void {
  if (storage.getItem(ADMIN_SSO_LOGIN_KEYS.state) !== expectedState) return;
  storage.removeItem(ADMIN_SSO_LOGIN_KEYS.verifier);
  storage.removeItem(ADMIN_SSO_LOGIN_KEYS.state);
}

export function adminOAuthCallbackUrl(href: string): URL | null {
  const callbackUrl = new URL(href);
  return callbackUrl.searchParams.has('code') || callbackUrl.searchParams.has('error')
    ? callbackUrl
    : null;
}

export function clearAdminOAuthCallbackUrl(callbackUrl: URL): void {
  for (const parameter of ADMIN_OAUTH_CALLBACK_PARAMS) {
    callbackUrl.searchParams.delete(parameter);
  }
  window.history.replaceState(
    window.history.state,
    '',
    `${callbackUrl.pathname}${callbackUrl.search}${callbackUrl.hash}`,
  );
}

export async function withAdminSsoAuthLock<T>(
  operation: () => Promise<T> | T,
  signal?: AbortSignal,
): Promise<T> {
  const lock = typeof window === 'undefined' ? null : window.navigator?.locks;
  // 与 @svadmin/sso 保持一致：非浏览器探针使用进程内串行语义，真实浏览器必须有 Web Locks。
  if (typeof window !== 'undefined' && window.document === undefined) {
    return operation();
  }
  if (!lock) {
    throw new Error('Admin SSO login requires the browser Web Locks API');
  }
  return signal
    ? lock.request(ADMIN_SSO_AUTH_LOCK, { signal }, operation)
    : lock.request(ADMIN_SSO_AUTH_LOCK, operation);
}

function buildAdminAuthorizeUrl(
  config: AdminSsoConfig,
  authorizationEndpoint: string,
  state: string,
  challenge: string,
): string {
  const authorizeUrl = new URL(authorizationEndpoint);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', config.clientId);
  authorizeUrl.searchParams.set('redirect_uri', config.redirectUri);
  authorizeUrl.searchParams.set('scope', 'openid profile email');
  authorizeUrl.searchParams.set('state', state);
  authorizeUrl.searchParams.set('code_challenge', challenge);
  authorizeUrl.searchParams.set('code_challenge_method', 'S256');
  return authorizeUrl.href;
}

function writeAdminLoginState(
  storage: TokenStorage,
  state: string,
  verifier: string,
  signal: AbortSignal,
): void {
  signal.throwIfAborted();
  storage.setItem(ADMIN_SSO_LOGIN_KEYS.verifier, verifier);
  try {
    storage.setItem(ADMIN_SSO_LOGIN_KEYS.state, state);
  } catch (error) {
    if (storage.getItem(ADMIN_SSO_LOGIN_KEYS.verifier) === verifier) {
      storage.removeItem(ADMIN_SSO_LOGIN_KEYS.verifier);
    }
    throw error;
  }
}

function createAdminLoginCommit(
  storage: TokenStorage,
  state: string,
  verifier: string,
  rollbackRedirect: () => Promise<void>,
): (signal: AbortSignal) => Promise<void> {
  return async (signal) => {
    signal.throwIfAborted();
    await withAdminSsoAuthLock(() => writeAdminLoginState(storage, state, verifier, signal));
    if (!signal.aborted) return;
    await rollbackRedirect();
    signal.throwIfAborted();
  };
}

function preparedAdminLogin(material: AdminLoginMaterial): PreparedAdminLogin {
  const { config, storage, discovery, state, verifier, challenge } = material;
  const rollbackRedirect = () => withAdminSsoAuthLock(
    () => clearAdminLoginState(storage, state),
  );
  return {
    discovery,
    loginResult: {
      success: true,
      redirectTo: buildAdminAuthorizeUrl(config, discovery.authorization_endpoint, state, challenge),
      commitRedirect: createAdminLoginCommit(storage, state, verifier, rollbackRedirect),
      rollbackRedirect,
    },
  };
}

export async function prepareAdminSsoLogin(
  config: AdminSsoConfig,
  storage: TokenStorage,
  signal: AbortSignal,
): Promise<PreparedAdminLogin> {
  signal.throwIfAborted();
  const state = generateState();
  const verifier = generateVerifier();
  const discovery = await loadAdminOidcDiscovery(config.issuer, signal);
  const challenge = await generateChallenge(verifier);
  signal.throwIfAborted();
  return preparedAdminLogin({ config, storage, discovery, state, verifier, challenge });
}
