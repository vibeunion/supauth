// SupaOAuth AuthProvider for @svadmin/core.
// Production uses @svadmin/sso OIDC PKCE; development can keep ADMIN_TOKEN login.

import type { AuthProvider, Identity, AuthActionResult, CheckResult } from '@svadmin/core';
import { AdminSsoConfigSchema } from '@supauth/shared';
import { createSSOAuthProvider, type SSOAuthProvider } from '@svadmin/sso';
import {
  adminApiRequest,
  runBoundedAdminRequest,
  setAdminAuthenticatedFetch,
} from '../admin-api';
import { adminCheckFailure } from '../admin-auth-result';
import {
  createAdminMfaStepUp,
  createAdminSsoStorage,
  type AdminMfaStepUp,
  type AdminMfaStepUpState,
  type AdminTotpEnrollment,
} from '../admin-mfa-step-up';
import { requireAdminAuthenticatedFetch } from '../admin-sso-capability';
import {
  clearStoredAdminToken,
  setAdminAccessTokenProvider,
  setStoredAdminToken,
} from '../auth-token';
import { AdminLoginResponseSchema } from '@supauth/shared';
import {
  abortSignal,
  ADMIN_SSO_LOGIN_KEYS,
  ADMIN_SSO_STORAGE_KEY,
  adminAuthErrorCode,
  adminCheckSignal,
  adminIdentity,
  adminOAuthCallbackUrl,
  adminPrincipalPermissions,
  buildAdminEndSessionUrl,
  clearAdminOAuthCallbackUrl,
  COMPILED_SSO_CONFIG,
  decodeAdminResponse,
  errorMessage,
  normalizeAdminSsoConfig,
  prepareAdminSsoLogin,
  withAdminSsoAuthLock,
  type AdminAuthInitializationOptions,
  type AdminOidcDiscovery,
  type AdminPrincipalPermissions,
  type AdminSsoConfig,
} from './auth-helpers.js';

export { buildAdminEndSessionUrl };

let runtimeSsoConfigPromise: Promise<AdminSsoConfig | null> | null = null;
let currentSsoProvider: SSOAuthProvider | null = null;
let currentAdminMfaStepUp: AdminMfaStepUp | null = null;
export let adminSsoEnabled = Boolean(COMPILED_SSO_CONFIG);

async function loadRuntimeAdminSsoConfig(
  options: AdminAuthInitializationOptions = {},
): Promise<AdminSsoConfig | null> {
  if (COMPILED_SSO_CONFIG) return COMPILED_SSO_CONFIG;
  // 调用方的取消只属于当前挂载；共享它会把旧页面的 Abort 泄漏给新页面。
  if (options.signal) return requestRuntimeAdminSsoConfig(options.signal);
  if (runtimeSsoConfigPromise) return runtimeSsoConfigPromise;

  const pendingConfig = requestRuntimeAdminSsoConfig(options.signal);
  runtimeSsoConfigPromise = pendingConfig;
  try {
    return await pendingConfig;
  } catch (error) {
    // 此处刻意比较 Promise 身份；await 会比较结果值并破坏过期请求保护。
    if (Object.is(runtimeSsoConfigPromise, pendingConfig)) runtimeSsoConfigPromise = null;
    throw error;
  }
}

async function requestRuntimeAdminSsoConfig(
  signal?: AbortSignal,
): Promise<AdminSsoConfig | null> {
  const response = await adminApiRequest('/v1/public/admin-sso-config', signal ? { signal } : {});
  return normalizeAdminSsoConfig(decodeAdminResponse(AdminSsoConfigSchema, response));
}

function destroyCurrentAdminSsoRuntime(): void {
  currentSsoProvider?.destroy();
  currentSsoProvider = null;
  currentAdminMfaStepUp = null;
  setAdminAccessTokenProvider(null);
  setAdminAuthenticatedFetch(null);
}

export function resetAdminAuthRuntimeForTests(): void {
  runtimeSsoConfigPromise = null;
  destroyCurrentAdminSsoRuntime();
  adminSsoEnabled = Boolean(COMPILED_SSO_CONFIG);
  supaoauthAuthProvider = tokenAuthProvider;
}

export async function prepareAdminAuthCallbackRetry(
  options: AdminAuthInitializationOptions = {},
): Promise<void> {
  if (typeof window === 'undefined') return;
  const callbackHref = window.location.href;
  if (!adminOAuthCallbackUrl(callbackHref)) return;

  options.signal?.throwIfAborted();
  await withAdminSsoAuthLock(() => {
    options.signal?.throwIfAborted();
    if (window.location.href !== callbackHref) return;
    const callbackUrl = adminOAuthCallbackUrl(window.location.href);
    if (!callbackUrl) return;
    window.sessionStorage.removeItem(ADMIN_SSO_LOGIN_KEYS.state);
    window.sessionStorage.removeItem(ADMIN_SSO_LOGIN_KEYS.verifier);
    destroyCurrentAdminSsoRuntime();
    clearAdminOAuthCallbackUrl(callbackUrl);
  }, options.signal);
}

async function getAdminPrincipalPermissions(): Promise<AdminPrincipalPermissions> {
  return adminPrincipalPermissions(await adminApiRequest('/v1/auth/identity'));
}

const tokenAuthProvider: AuthProvider = {
  login: async (params: Record<string, unknown>): Promise<AuthActionResult> => {
    try {
      const result = await adminApiRequest('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          token: params["token"] || params["password"],
          email: params["email"],
          password: params["password"],
        }),
      });
      const login = decodeAdminResponse(AdminLoginResponseSchema, result);
      if (login.success) {
        setStoredAdminToken(login.token);
        return { success: true, redirectTo: '/admin/dashboard' };
      }
      return { success: false, error: { message: 'Login failed' } };
    } catch (e) {
      return { success: false, error: { message: errorMessage(e) } };
    }
  },

  logout: async (): Promise<AuthActionResult> => {
    let revokeError: unknown = null;
    try {
      await adminApiRequest('/v1/auth/logout', { method: 'POST' });
    } catch (error) {
      revokeError = error;
    }
    clearStoredAdminToken();
    if (revokeError) {
      return { success: false, error: { message: errorMessage(revokeError) } };
    }
    return { success: true, redirectTo: '/admin/login' };
  },

  check: async (params = {}): Promise<CheckResult> => {
    try {
      const signal = adminCheckSignal(params);
      adminIdentity(await adminApiRequest('/v1/auth/identity', signal ? { signal } : {}));
      return { authenticated: true };
    } catch (error) {
      return adminCheckFailure(error);
    }
  },

  getIdentity: async (): Promise<Identity | null> => {
    try {
      const identity = await adminApiRequest('/v1/auth/identity');
      return adminIdentity(identity);
    } catch {
      return null;
    }
  },

  getPermissions: async (): Promise<unknown> => {
    return getAdminPrincipalPermissions();
  },

  onError: async (error: unknown): Promise<{ redirectTo?: string; logout?: boolean }> => {
    const status = typeof error === 'object' && error && 'statusCode' in error ? error.statusCode : undefined;
    if (status === 401) {
      return { redirectTo: '/admin/login', logout: true };
    }
    return {};
  },
};

export let supaoauthAuthProvider: AuthProvider = tokenAuthProvider;

function createSupaOAuthSSOProvider(config: AdminSsoConfig): AuthProvider {
  const storage = typeof window === 'undefined' ? null : createAdminSsoStorage(window.sessionStorage);
  const discoveryUrl = `${config.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
  let cachedDiscovery: AdminOidcDiscovery | null = null;
  let pendingSsoCheck: Promise<CheckResult> | null = null;
  const fetchSsoRequest = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const requestUrl = input instanceof Request ? input.url : String(input);
    if (cachedDiscovery && requestUrl === discoveryUrl) {
      return Response.json(cachedDiscovery);
    }
    return globalThis.fetch(input, init);
  };
  const ssoProvider: SSOAuthProvider = createSSOAuthProvider({
    issuer: config.issuer,
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    postLogoutRedirectUri: config.postLogoutRedirectUri,
    // RP 导航由 wrapper 在远程 revoke 完成后统一提交，避免页面卸载中止请求。
    endSessionEndpoint: '',
    scopes: ['openid', 'profile', 'email'],
    storage: storage || 'session',
    storageKey: ADMIN_SSO_STORAGE_KEY,
    legacyStorageKey: 'svadmin_sso',
    autoRefresh: false,
    fetcher: fetchSsoRequest,
  });
  const authenticatedFetch = requireAdminAuthenticatedFetch(ssoProvider);

  currentSsoProvider = ssoProvider;
  currentAdminMfaStepUp = storage ? createAdminMfaStepUp(config.issuer, ssoProvider, storage) : null;
  setAdminAccessTokenProvider(() => ssoProvider.getAccessToken());
  setAdminAuthenticatedFetch(authenticatedFetch);

  function sharedSsoCheck(): Promise<CheckResult> {
    if (pendingSsoCheck) return pendingSsoCheck;
    // 授权码只能兑换一次；外层超时后的重试必须等待同一次在途兑换。
    const currentCheck = Promise.resolve().then(() => ssoProvider.check());
    const sharedCheck = currentCheck.finally(() => {
      if (pendingSsoCheck === sharedCheck) pendingSsoCheck = null;
    });
    pendingSsoCheck = sharedCheck;
    return sharedCheck;
  }

  return {
    login: async (params): Promise<AuthActionResult> => {
      if (!storage || typeof window === 'undefined') {
        return {
          success: false,
          error: { message: 'Admin SSO login requires a browser environment' },
        };
      }
      const signal = abortSignal(params);
      try {
        const preparedLogin = await prepareAdminSsoLogin(config, storage, signal);
        cachedDiscovery = preparedLogin.discovery;
        return preparedLogin.loginResult;
      } catch (error) {
        if (signal.aborted) throw error;
        const code = adminAuthErrorCode(error);
        return {
          success: false,
          error: {
            message: error instanceof Error && error.message
              ? error.message
              : 'Admin SSO login preparation failed',
            ...(code ? { name: code } : {}),
          },
        };
      }
    },

    logout: async (): Promise<AuthActionResult> => {
      const currentSessionRequest = ssoProvider.getSession().catch(() => null);
      clearStoredAdminToken();
      // 先同步推进本地认证 generation；远程 revoke 挂起时旧 callback 也不能复活会话。
      const providerLogoutRequest = ssoProvider.logout({});
      const revokeRequest = adminApiRequest('/v1/auth/logout', { method: 'POST' })
        .then(() => null, (error: unknown) => error);
      const [currentSession, providerLogout, revokeError] = await Promise.all([
        currentSessionRequest,
        providerLogoutRequest,
        revokeRequest,
      ]);
      if (currentSession?.id_token && typeof window !== 'undefined') {
        window.location.assign(buildAdminEndSessionUrl({
          endpoint: config.endSessionEndpoint,
          clientId: config.clientId,
          idToken: currentSession.id_token,
          postLogoutRedirectUri: config.postLogoutRedirectUri,
        }));
        return { success: true };
      }
      if (revokeError) {
        return {
          success: false,
          error: { message: errorMessage(revokeError) },
          ...(providerLogout.redirectTo === undefined ? {} : { redirectTo: providerLogout.redirectTo }),
        };
      }
      return providerLogout;
    },

    check: async (params = {}): Promise<CheckResult> => {
      const signal = adminCheckSignal(params);
      const ssoCheck = await runBoundedAdminRequest(
        () => sharedSsoCheck(),
        signal ? { signal } : {},
      );
      if (!ssoCheck.authenticated) {
        return { ...ssoCheck, redirectTo: ssoCheck.redirectTo || '/admin/login' };
      }

      try {
        adminIdentity(await adminApiRequest('/v1/auth/identity', signal ? { signal } : {}));
        return { authenticated: true };
      } catch (error) {
        return adminCheckFailure(error);
      }
    },

    getIdentity: async (): Promise<Identity | null> => {
      try {
        const identity = await adminApiRequest('/v1/auth/identity');
        return adminIdentity(identity);
      } catch {
        return ssoProvider.getIdentity();
      }
    },

    getPermissions: async (): Promise<unknown> => {
      return getAdminPrincipalPermissions();
    },

    onError: async (error: unknown): Promise<{ redirectTo?: string; logout?: boolean }> => {
      const status = typeof error === 'object' && error
        ? ('statusCode' in error ? error.statusCode : 'status' in error ? error.status : undefined)
        : undefined;
      if (status === 403) return {};
      return ssoProvider.onError?.(error) ?? {};
    },
  };
}

export async function getAdminMfaStepUpState(
  options: AdminAuthInitializationOptions = {},
): Promise<AdminMfaStepUpState> {
  if (!currentAdminMfaStepUp) throw new Error('管理员 MFA 会话尚未初始化，请重新登录。');
  const stepUp = currentAdminMfaStepUp;
  return runBoundedAdminRequest(
    () => {
      if (currentAdminMfaStepUp !== stepUp) {
        throw new Error('管理员 MFA 会话已变化，请重新登录。');
      }
      return stepUp.state();
    },
    options.signal ? { signal: options.signal } : {},
  );
}

export async function enrollAdminTotp(input: { friendlyName: string; issuer: string }): Promise<AdminTotpEnrollment> {
  if (!currentAdminMfaStepUp) throw new Error('管理员 MFA 会话尚未初始化，请重新登录。');
  return currentAdminMfaStepUp.enroll(input);
}

export async function verifyAdminMfaStepUp(input: { factorId: string; code: string }): Promise<void> {
  if (!currentAdminMfaStepUp) throw new Error('管理员 MFA 会话尚未初始化，请重新登录。');
  await currentAdminMfaStepUp.verify(input.factorId, input.code);
}

export async function initializeAdminAuthProvider(
  options: AdminAuthInitializationOptions = {},
): Promise<AuthProvider> {
  if (currentSsoProvider) return supaoauthAuthProvider;

  const ssoConfig = await loadRuntimeAdminSsoConfig(options);
  if (!ssoConfig) {
    adminSsoEnabled = false;
    setAdminAuthenticatedFetch(null);
    supaoauthAuthProvider = tokenAuthProvider;
    return supaoauthAuthProvider;
  }

  adminSsoEnabled = true;
  supaoauthAuthProvider = createSupaOAuthSSOProvider(ssoConfig);
  return supaoauthAuthProvider;
}
