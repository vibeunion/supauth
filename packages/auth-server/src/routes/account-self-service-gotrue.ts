import { getConfig } from '../config/index.js';
import * as auditRepo from '../repositories/audit.js';
import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import { definedFields } from '../utils/defined-fields.js';
import {
  preferredUpstreamNetworkFailure,
  upstreamNetworkFailure,
  upstreamResponseFailure,
} from '../utils/upstream-failure.js';
import {
  accountUnavailable,
  isRecord,
  publicMfaEnrollmentPayload,
  sanitizeUser,
  type AccountFailure,
  type AccountResult,
  type GoTruePayloadResult,
  type ListOperationResult,
  type LogoutScope,
  type MfaOperationResult,
  type ProviderLinkRequest,
} from './account-self-service-config.js';

function goTrueRoute(routePath: string) {
  const separator = routePath.indexOf('?');
  return separator === -1
    ? { pathname: routePath, search: '' }
    : { pathname: routePath.slice(0, separator), search: routePath.slice(separator) };
}

function buildGoTrueApiUrl(baseUrl: string, routePath: string) {
  const base = new URL(baseUrl);
  base.pathname = base.pathname.replace(/\/+$/, '');
  if (!base.pathname.endsWith('/auth/v1')) {
    base.pathname = `${base.pathname}/auth/v1`.replace(/\/+/g, '/');
  }
  const route = goTrueRoute(routePath);
  const normalizedPath = route.pathname.startsWith('/') ? route.pathname : `/${route.pathname}`;
  base.pathname = `${base.pathname}${normalizedPath}`.replace(/\/+/g, '/');
  base.search = route.search;
  base.hash = '';
  return base.toString();
}

function buildRawGoTrueApiUrl(baseUrl: string, routePath: string) {
  const base = new URL(baseUrl);
  base.pathname = base.pathname.replace(/\/+$/, '');
  const route = goTrueRoute(routePath);
  const normalizedPath = route.pathname.startsWith('/') ? route.pathname : `/${route.pathname}`;
  base.pathname = `${base.pathname}${normalizedPath}`.replace(/\/+/g, '/');
  base.search = route.search;
  base.hash = '';
  return base.toString();
}

function normalizeBaseUrl(value?: string) {
  return value ? value.replace(/\/+$/, '') : '';
}

function shouldUseRawGoTrueFallback(baseUrl: string) {
  const base = new URL(baseUrl);
  if (base.pathname.replace(/\/+$/, '').endsWith('/auth/v1')) return false;

  const config = getConfig();
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const internalBase = normalizeBaseUrl(config.oauthRuntimeInternalUrl);
  const runtimeBase = normalizeBaseUrl(config.oauthRuntimeUrl);
  const publicBase = normalizeBaseUrl(config.publicBaseUrl);
  if (internalBase && normalizedBase === internalBase && normalizedBase !== runtimeBase && normalizedBase !== publicBase) {
    return true;
  }

  return ['127.0.0.1', '::1', 'localhost'].includes(base.hostname);
}

function goTrueRequestUrls(baseUrl: string, routePath: string) {
  const urls = [buildGoTrueApiUrl(baseUrl, routePath)];
  if (shouldUseRawGoTrueFallback(baseUrl)) urls.push(buildRawGoTrueApiUrl(baseUrl, routePath));
  return urls.filter((url, index) => urls.indexOf(url) === index);
}

function goTrueBaseCandidates(runtimeBaseUrls?: string[]) {
  if (runtimeBaseUrls?.length) return runtimeBaseUrls;
  const config = getConfig();
  const values = [config.publicBaseUrl, config.oauthRuntimeInternalUrl, config.oauthRuntimeUrl].filter(Boolean);
  const seen = new Set<string>();
  return values.filter((value) => {
    const normalized = value.replace(/\/+$/, '');
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function requestGoTrueWithUserToken(input: {
  accessToken: string;
  routePath: string;
  init: RequestInit;
  failureCode: string;
  fallbackMessage: string;
  fetchImpl?: typeof fetch;
  runtimeBaseUrls?: string[];
}): Promise<GoTruePayloadResult> {
  const bases = goTrueBaseCandidates(input.runtimeBaseUrls);
  if (bases.length === 0) return accountUnavailable();

  let lastNetworkFailure: AccountFailure | null = null;
  for (const base of bases) {
    const urls = goTrueRequestUrls(base, input.routePath);
    for (const [urlIndex, url] of urls.entries()) {
      let response: Response;
      try {
        response = await (input.fetchImpl || fetch)(url, {
          ...input.init,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${input.accessToken}`,
            ...(input.init.headers || {}),
          },
          signal: input.init.signal || AbortSignal.timeout(5000),
        });
      } catch (error) {
        lastNetworkFailure = preferredUpstreamNetworkFailure(lastNetworkFailure, error);
        continue;
      }

      let payload: unknown;
      try {
        payload = await readJson(response);
      } catch (error) {
        return upstreamNetworkFailure(error);
      }
      if (response.ok) return { ok: true, payload };
      if (response.status === 404 && urlIndex < urls.length - 1) continue;
      return upstreamResponseFailure(response.status, {
        code: input.failureCode,
        message: input.fallbackMessage,
      }, payload);
    }
  }

  return lastNetworkFailure || accountUnavailable();
}

async function fetchGoTrueJsonWithUserToken(input: {
  accessToken: string;
  routePath: string;
  init: RequestInit;
  failureCode: string;
  fallbackMessage: string;
  fetchImpl?: typeof fetch;
  runtimeBaseUrls?: string[];
  emptySuccessData?: Record<string, unknown>;
}): Promise<MfaOperationResult> {
  const response = await requestGoTrueWithUserToken(definedFields({
    accessToken: input.accessToken,
    routePath: input.routePath,
    init: input.init,
    failureCode: input.failureCode,
    fallbackMessage: input.fallbackMessage,
    fetchImpl: input.fetchImpl,
    runtimeBaseUrls: input.runtimeBaseUrls,
  }));
  if (!response.ok) return response;
  if (isRecord(response.payload)) return { ok: true, data: response.payload };
  if (response.payload === null && input.emptySuccessData) {
    return { ok: true, data: input.emptySuccessData };
  }
  return {
    ok: false,
    status: 502,
    code: 'invalid_gotrue_response',
    message: 'Authentication runtime returned an invalid response.',
  };
}

async function auditProfileUpdate(user: Record<string, unknown>, keys: string[]) {
  const userId = typeof user["id"] === 'string' ? user["id"] : undefined;
  if (!userId) return;

  await auditRepo.logAudit({
    eventType: 'my_account.profile.updated',
    actorId: userId,
    actorType: 'user',
    resourceType: 'user',
    resourceId: userId,
    details: { fields: keys },
  });
}

export async function auditAccountEvent(eventType: string, userId: string, details?: Record<string, unknown>) {
  await auditRepo.logAudit({
    eventType,
    actorId: userId,
    actorType: 'user',
    resourceType: 'user',
    resourceId: userId,
    details,
  });
}

export async function getAccountWithGoTrue(
  accessToken: string,
  options: {
    fetchImpl?: typeof fetch;
    runtimeBaseUrls?: string[];
  } = {},
): Promise<AccountResult> {
  const primary = await fetchGoTrueJsonWithUserToken(definedFields({
    accessToken,
    routePath: '/user',
    init: { method: 'GET' },
    failureCode: 'account_lookup_failed',
    fallbackMessage: 'Account lookup failed.',
    fetchImpl: options.fetchImpl,
    runtimeBaseUrls: options.runtimeBaseUrls,
  }));
  if (primary.ok) {
    return { ok: true, user: sanitizeUser(primary.data) };
  }
  if (primary.status !== 404) return primary;

  const oidcResult = await fetchGoTrueJsonWithUserToken(definedFields({
    accessToken,
    routePath: '/oauth/userinfo',
    init: { method: 'GET' },
    failureCode: 'account_lookup_failed',
    fallbackMessage: 'Account lookup failed.',
    fetchImpl: options.fetchImpl,
    runtimeBaseUrls: options.runtimeBaseUrls,
  }));
  if (!oidcResult.ok) return oidcResult;
  return { ok: true, user: sanitizeUser(oidcResult.data) };
}

export async function updateAccountProfileWithGoTrue(
  accessToken: string,
  data: Record<string, unknown>,
  options: {
    fetchImpl?: typeof fetch;
    runtimeBaseUrls?: string[];
    audit?: boolean;
  } = {},
): Promise<AccountResult> {
  const result = await fetchGoTrueJsonWithUserToken(definedFields({
    accessToken,
    routePath: '/user',
    init: {
      method: 'PUT',
      body: JSON.stringify({ data }),
    },
    failureCode: 'profile_update_failed',
    fallbackMessage: 'Profile update failed.',
    fetchImpl: options.fetchImpl,
    runtimeBaseUrls: options.runtimeBaseUrls,
  }));
  if (!result.ok) return result;
  const user = sanitizeUser(result.data);
  if (options.audit !== false) {
    await auditProfileUpdate(user, Object.keys(data));
  }
  return { ok: true, user };
}

export async function updateAccountContactWithGoTrue(
  accessToken: string,
  data: { email?: string; phone?: string },
  options: {
    fetchImpl?: typeof fetch;
    runtimeBaseUrls?: string[];
  } = {},
): Promise<AccountResult> {
  const result = await fetchGoTrueJsonWithUserToken({
    accessToken,
    routePath: '/user',
    init: {
      method: 'PUT',
      body: JSON.stringify(data),
    },
    failureCode: 'contact_update_failed',
    fallbackMessage: 'Contact update failed.',
    ...options,
  });
  if (!result.ok) return result;
  return { ok: true, user: sanitizeUser(result.data) };
}

export async function enrollTotpMfaWithGoTrue(
  accessToken: string,
  input: { friendly_name: string; issuer?: string },
  options: {
    fetchImpl?: typeof fetch;
    runtimeBaseUrls?: string[];
  } = {},
): Promise<MfaOperationResult> {
  const result = await fetchGoTrueJsonWithUserToken({
    accessToken,
    routePath: '/factors',
    init: {
      method: 'POST',
      body: JSON.stringify({
        factor_type: 'totp',
        friendly_name: input.friendly_name,
        ...(input.issuer ? { issuer: input.issuer } : {}),
      }),
    },
    failureCode: 'mfa_enrollment_failed',
    fallbackMessage: 'MFA enrollment failed.',
    ...options,
  });
  if (!result.ok) return result;
  return { ok: true, data: publicMfaEnrollmentPayload(result.data) };
}

export async function verifyTotpMfaWithGoTrue(
  accessToken: string,
  factorId: string,
  input: { code: string; challengeId?: string | null },
  options: {
    fetchImpl?: typeof fetch;
    runtimeBaseUrls?: string[];
  } = {},
): Promise<MfaOperationResult> {
  const encodedFactorId = encodeURIComponent(factorId);
  let challengeId = input.challengeId || null;
  if (!challengeId) {
    const challenge = await fetchGoTrueJsonWithUserToken({
      accessToken,
      routePath: `/factors/${encodedFactorId}/challenge`,
      init: {
        method: 'POST',
        body: JSON.stringify({}),
      },
      failureCode: 'mfa_challenge_failed',
      fallbackMessage: 'MFA challenge failed.',
      ...options,
    });
    if (!challenge.ok) return challenge;
    const rawChallengeId = challenge.data["id"] || challenge.data["challenge_id"];
    challengeId = typeof rawChallengeId === 'string' ? rawChallengeId : null;
    if (!challengeId) {
      return {
        ok: false,
        status: 502,
        code: 'mfa_challenge_invalid',
        message: 'MFA challenge response did not include a challenge id.',
      };
    }
  }

  return fetchGoTrueJsonWithUserToken({
    accessToken,
    routePath: `/factors/${encodedFactorId}/verify`,
    init: {
      method: 'POST',
      body: JSON.stringify({
        code: input.code,
        challenge_id: challengeId,
      }),
    },
    failureCode: 'mfa_verification_failed',
    fallbackMessage: 'MFA verification failed.',
    ...options,
  });
}

export async function unenrollMfaFactorWithGoTrue(
  accessToken: string,
  factorId: string,
  options: {
    fetchImpl?: typeof fetch;
    runtimeBaseUrls?: string[];
  } = {},
): Promise<MfaOperationResult> {
  const encodedFactorId = encodeURIComponent(factorId);
  return fetchGoTrueJsonWithUserToken({
    accessToken,
    routePath: `/factors/${encodedFactorId}`,
    init: { method: 'DELETE' },
    failureCode: 'mfa_unenroll_failed',
    fallbackMessage: 'MFA factor unenroll failed.',
    ...options,
    emptySuccessData: { id: factorId, status: 'unenrolled' },
  });
}

export async function listOAuthGrantsWithGoTrue(
  accessToken: string,
  options: { fetchImpl?: typeof fetch; runtimeBaseUrls?: string[] } = {},
): Promise<ListOperationResult> {
  const response = await requestGoTrueWithUserToken({
    accessToken,
    routePath: '/user/oauth/grants',
    init: { method: 'GET' },
    failureCode: 'oauth_grants_lookup_failed',
    fallbackMessage: 'Application grants lookup failed.',
    ...options,
  });
  if (!response.ok) return response;
  if (Array.isArray(response.payload)) {
    return { ok: true, items: response.payload, total: response.payload.length };
  }
  return {
    ok: false,
    status: 502,
    code: 'invalid_gotrue_response',
    message: 'Authentication runtime returned an invalid grants response.',
  };
}

export function revokeOAuthGrantWithGoTrue(
  accessToken: string,
  clientId: string,
  options: { fetchImpl?: typeof fetch; runtimeBaseUrls?: string[] } = {},
): Promise<MfaOperationResult> {
  return fetchGoTrueJsonWithUserToken({
    accessToken,
    routePath: `/user/oauth/grants?client_id=${encodeURIComponent(clientId)}`,
    init: { method: 'DELETE' },
    failureCode: 'oauth_grant_revoke_failed',
    fallbackMessage: 'Application grant revocation failed.',
    ...options,
    emptySuccessData: { client_id: clientId, status: 'revoked' },
  });
}

export function unlinkIdentityWithGoTrue(
  accessToken: string,
  identityId: string,
  options: { fetchImpl?: typeof fetch; runtimeBaseUrls?: string[] } = {},
): Promise<MfaOperationResult> {
  return fetchGoTrueJsonWithUserToken({
    accessToken,
    routePath: `/user/identities/${encodeURIComponent(identityId)}`,
    init: { method: 'DELETE' },
    failureCode: 'identity_unlink_failed',
    fallbackMessage: 'Identity unlink failed.',
    ...options,
  });
}

function providerAuthorizationUrl(payload: unknown) {
  if (!isRecord(payload) || typeof payload["url"] !== 'string') return null;
  try {
    const authorizationUrl = new URL(payload["url"]);
    if (!['http:', 'https:'].includes(authorizationUrl.protocol)
      || authorizationUrl.username
      || authorizationUrl.password) return null;
    return authorizationUrl.toString();
  } catch {
    return null;
  }
}

export async function authorizeIdentityLinkWithGoTrue(
  accessToken: string,
  request: ProviderLinkRequest,
  options: { fetchImpl?: typeof fetch; runtimeBaseUrls?: string[] } = {},
): Promise<MfaOperationResult> {
  const query = new URLSearchParams({
    provider: request.provider,
    redirect_to: request.redirectTo,
    skip_http_redirect: 'true',
  });
  const response = await requestGoTrueWithUserToken({
    accessToken,
    routePath: `/user/identities/authorize?${query.toString()}`,
    init: { method: 'GET', redirect: 'manual' },
    failureCode: 'identity_link_authorization_failed',
    fallbackMessage: 'Identity linking could not be started.',
    ...options,
  });
  if (!response.ok) return response;

  const url = providerAuthorizationUrl(response.payload);
  if (!url) {
    return {
      ok: false,
      status: 502,
      code: 'invalid_gotrue_response',
      message: 'Authentication runtime returned an invalid identity linking URL.',
    };
  }
  return { ok: true, data: { provider: request.provider, url } };
}

export function logoutWithGoTrue(
  accessToken: string,
  scope: LogoutScope,
  options: { fetchImpl?: typeof fetch; runtimeBaseUrls?: string[] } = {},
): Promise<MfaOperationResult> {
  return fetchGoTrueJsonWithUserToken({
    accessToken,
    routePath: `/logout?scope=${scope}`,
    init: { method: 'POST' },
    failureCode: 'logout_failed',
    fallbackMessage: 'Logout failed.',
    ...options,
    emptySuccessData: { scope, status: 'logged_out' },
  });
}

export async function deleteCurrentUserAccount(userId: string) {
  const result = await getSupaCloudAdapter().deleteUser(userId);
  await auditAccountEvent('my_account.deleted', userId);
  return result;
}
