// Sign-in Experience and Auth Config routes with OpenAPI annotations


import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import * as sieRepo from '../repositories/sign-in-experience.js';
import * as connectorRepo from '../repositories/connectors.js';
import { ApiContractError, isRecord } from '../utils/api-contract.js';
import { readUpstreamObject, decodeProviderReadback, decodeAuthConfigReadback } from '../utils/upstream-contract.js';
import { containsSecret, withoutSecrets } from '../utils/secrets.js';
import * as auditRepo from '../repositories/audit.js';
import * as consentRepo from '../repositories/consents.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import { configurationContract, decodeConfigurationInput, decodeConfigurationResponse } from '../utils/configuration-contract.js';
import { OAuthAuthorizationResultSchema, OAuthRedirectResultSchema, BuiltinOAuthProvidersSchema } from '../../../shared/src/server-configuration.js';
import { AuthConfigResponseSchema } from '../../../shared/src/sdk-models.js';
import { LOGIN_EMAIL_DOMAIN_CONFIG, readLoginEmailDomain } from '../../../shared/src/login-email-domain.js';
import { definedFields, requiredRow } from '../utils/defined-fields.js';
import { getConfig } from '../config/index.js';
import { isOAuthAuthorizationNotFound } from '../utils/oauth-authorization-failure.js';
import {
  GOTRUE_PASSWORD_CHARACTER_POLICIES,
  passwordPolicyFromAuthConfig,
} from '../utils/password-policy.js';
import {
  preferredUpstreamNetworkFailure,
  upstreamNetworkFailure,
  upstreamResponseFailure,
  type PublicUpstreamFailure,
  type UpstreamBadRequestContext,
} from '../utils/upstream-failure.js';
import { customUiStatus, deleteCustomUiAssets } from './sign-in-experience-custom-ui.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';

export { deleteCustomUiAssets };

const adapter = getSupaCloudAdapter();
const config = getConfig();

async function audit(eventType: string, resourceType: string, resourceId: string) {
  await auditRepo.logAudit({ eventType, resourceType, resourceId, actorType: 'admin' });
}

export function buildGoTrueApiUrl(baseUrl: string, path: string) {
  const base = new URL(baseUrl);
  base.pathname = base.pathname.replace(/\/+$/, '');
  if (!base.pathname.endsWith('/auth/v1')) {
    base.pathname = `${base.pathname}/auth/v1`.replace(/\/+/g, '/');
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  base.pathname = `${base.pathname}${normalizedPath}`.replace(/\/+/g, '/');
  base.search = '';
  base.hash = '';
  return base.toString();
}

export function buildRawGoTrueApiUrl(baseUrl: string, path: string) {
  const base = new URL(baseUrl);
  base.pathname = base.pathname.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  base.pathname = `${base.pathname}${normalizedPath}`.replace(/\/+/g, '/');
  base.search = '';
  base.hash = '';
  return base.toString();
}

function goTrueApiBaseCandidates() {
  const values = [config.oauthRuntimeInternalUrl, config.oauthRuntimeUrl, config.publicBaseUrl].filter(Boolean);
  const seen = new Set<string>();
  return values.filter((value) => {
    const normalized = value.replace(/\/+$/, '');
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

async function readJsonResponse(response: Response) {
  return readUpstreamObject(response);
}

function upstreamFailureError(failure: PublicUpstreamFailure) {
  return new ApiContractError(failure.status, failure.code, failure.message);
}

async function fetchGoTrueJson(path: string, init: RequestInit = {}, fetchImpl: typeof fetch = fetch) {
  let lastProtocolError: Error | null = null;
  let lastNetworkFailure: PublicUpstreamFailure | null = null;
  for (const base of goTrueApiBaseCandidates()) {
    const directInternal = base === config.oauthRuntimeInternalUrl
      && base !== config.oauthRuntimeUrl
      && base !== config.publicBaseUrl;
    const urls = directInternal
      ? [buildRawGoTrueApiUrl(base, path), buildGoTrueApiUrl(base, path)]
      : [buildGoTrueApiUrl(base, path)];
    for (const [index, url] of urls.entries()) {
      let response: Response;
      try {
        response = await fetchImpl(url, {
          ...init,
          signal: init.signal || AbortSignal.timeout(5000),
        });
      } catch (error) {
        lastNetworkFailure = preferredUpstreamNetworkFailure(lastNetworkFailure, error);
        continue;
      }

      const rawInternalNotFound = directInternal && index === 0 && response.status === 404;
      let payload: Record<string, unknown> | null;
      try {
        payload = await readJsonResponse(response);
      } catch (error) {
        // 原始路由 404 的响应体不可读时，保留兼容路径回退。
        if (rawInternalNotFound) {
          payload = null;
        } else if (error instanceof ApiContractError) {
          if (response.ok) throw error;
          payload = null;
        } else {
          throw upstreamFailureError(upstreamNetworkFailure(error));
        }
      }
      // 业务资源不存在不是路由缺失，不能改用另一条路径覆盖 GoTrue 的权威结果。
      if (rawInternalNotFound && !isOAuthAuthorizationNotFound(response.status, payload)) {
        lastProtocolError = new Error(`GoTrue ${path} returned 404 from raw internal route`);
        continue;
      }
      if (response.ok && !payload) {
        lastProtocolError = new ApiContractError(502, 'invalid_upstream_response', 'GoTrue returned an empty success response');
        // 写请求可能已提交；缺少回执不能作为向另一 runtime 再次写入的理由。
        if (init.method && init.method !== 'GET' && init.method !== 'HEAD') throw lastProtocolError;
        continue;
      }
      return { response, payload };
    }
  }
  if (lastProtocolError) throw lastProtocolError;
  if (lastNetworkFailure) throw upstreamFailureError(lastNetworkFailure);
  throw new Error(`GoTrue ${path} request failed`);
}

function normalizeSupaCloudSignInSource(request: Promise<unknown>) {
  return request.then(
    (source): Record<string, unknown> | null => isRecord(source) ? source : null,
    () => null,
  );
}

export async function resolveSupaCloudSignInSourceRequests(
  projectRequest: Promise<unknown>,
  applicationRequest: Promise<unknown>,
) {
  const [project, application] = await Promise.all([
    normalizeSupaCloudSignInSource(projectRequest),
    normalizeSupaCloudSignInSource(applicationRequest),
  ]);

  return { project, application };
}

async function getSupaCloudSignInSource(applicationId?: string) {
  return resolveSupaCloudSignInSourceRequests(
    adapter.getProject(),
    applicationId ? adapter.getOAuthClient(applicationId) : Promise.resolve(null),
  );
}

interface ProviderInfo {
  id: string;
  name?: string;
  type?: string;
  [key: string]: unknown;
}

interface ConnectorConfigInfo {
  id: string;
  provider_id?: string;
  name?: string;
  category?: string;
  enabled?: boolean;
  runtime_kind?: string;
}

const CREDENTIAL_PROVIDER_IDS = new Set(['email', 'phone', 'password']);

function sanitizeConnector(provider: ProviderInfo, config?: ConnectorConfigInfo) {
  return {
    id: String(provider.id),
    name: config?.name || provider.name || provider.id,
    type: config?.category || provider.type || 'social',
    runtime_kind: config?.runtime_kind || 'builtin_oauth',
  };
}

export function resolvePublicConnectors(
  providers: ProviderInfo[],
  connectorConfigs: ConnectorConfigInfo[],
) {
  const enabledByProviderId = new Map(
    connectorConfigs
      .filter(config => config.enabled === true)
      .map(config => [String(config.provider_id || config.id), config]),
  );

  const upstreamConnectors = providers
    .filter(provider => {
      if (!provider.id || CREDENTIAL_PROVIDER_IDS.has(provider.id)) return false;
      return provider["enabled"] === true && enabledByProviderId.has(provider.id);
    })
    .map(provider => sanitizeConnector(provider, enabledByProviderId.get(provider.id)));
  const upstreamIds = new Set(upstreamConnectors.map(connector => connector.id));
  const enterpriseConnectors = connectorConfigs
    .filter(connector => connector.enabled === true
      && connector.category === 'enterprise_sso'
      && ['custom_oidc', 'saml'].includes(connector.runtime_kind || '')
      && !upstreamIds.has(String(connector.provider_id || connector.id)))
    .map(connector => sanitizeConnector({ id: String(connector.provider_id || connector.id) }, connector));
  return [...upstreamConnectors, ...enterpriseConnectors];
}

async function getEnabledConnectors(): Promise<Array<{ id: string; name: string; type: string; runtime_kind: string }>> {
  try {
    const [upstreamProviders, connectorConfigs] = await Promise.all([
      adapter.listProviders(),
      connectorRepo.listEnabledConnectorConfigs(),
    ]);
    const providers = decodeConfigurationResponse(BuiltinOAuthProvidersSchema, upstreamProviders);
    return resolvePublicConnectors(providers, connectorConfigs);
  } catch {
    return [];
  }
}

export function resolveDesiredSignupEnabled(authConfig: Record<string, unknown>): boolean {
  if (authConfig["disable_signup"] === true) return false;
  if (authConfig["enable_signup"] === false) return false;
  if (typeof authConfig["disable_signup"] === 'boolean') return authConfig["disable_signup"] === false;
  if (typeof authConfig["enable_signup"] === 'boolean') return authConfig["enable_signup"];
  return true;
}

export function resolveRuntimeSignupEnabled(runtimeSettings: Record<string, unknown>): boolean {
  if (typeof runtimeSettings["disable_signup"] === 'boolean') return runtimeSettings["disable_signup"] === false;
  return true;
}

export async function getAuthConfigRuntimeConsistency(fetchImpl: typeof fetch = fetch) {
  const authConfig = decodeAuthConfigReadback(await adapter.getAuthConfig());
  const { response: runtimeRes, payload } = await fetchGoTrueJson('/settings', {}, fetchImpl);

  if (!runtimeRes.ok) {
    throw new Error(`Runtime settings probe failed with HTTP ${runtimeRes.status}`);
  }
  const runtimeSettings = decodeAuthConfigReadback(payload);

  const desiredSignupEnabled = resolveDesiredSignupEnabled(authConfig);
  const runtimeSignupEnabled = resolveRuntimeSignupEnabled(runtimeSettings);

  return {
    checked_at: new Date().toISOString(),
    consistent: desiredSignupEnabled === runtimeSignupEnabled,
    desired: {
      signups_enabled: desiredSignupEnabled,
      enable_signup: authConfig["enable_signup"] ?? null,
      disable_signup: authConfig["disable_signup"] ?? null,
    },
    runtime: {
      signups_enabled: runtimeSignupEnabled,
      disable_signup: runtimeSettings["disable_signup"] ?? null,
    },
  };
}

async function getEnabledConnector(connectorId: string) {
  try {
    const connectorConfig = await connectorRepo.getConnectorConfig(connectorId);
    if (!connectorConfig || connectorConfig.enabled !== true) return null;
    if (['custom_oidc', 'saml'].includes(connectorConfig.runtime_kind)) {
      return sanitizeConnector({ id: connectorId }, connectorConfig);
    }
    const payload = await adapter.getProvider(connectorId);
    if (payload === null) return null;
    const provider = decodeProviderReadback(payload, connectorId);
    return resolvePublicConnectors([provider], [connectorConfig])[0] || null;
  } catch {
    return null;
  }
}

const SUPPORTED_GOTRUE_PASSWORD_CHARACTER_POLICIES = new Set<string>(
  Object.values(GOTRUE_PASSWORD_CHARACTER_POLICIES),
);

export const sieRoutes = defineHttpOperations({ prefix: '/v1/sign-in-experience' }, {
  getRoot: defineHttpOperation('GET', '/', async () => {
    decodeConfigurationInput('getSignInExperience', {});
    return sieRepo.getSignInExperience();
  }, configurationContract('getSignInExperience', {
    detail: { summary: 'Get sign-in experience configuration', tags: ['Sign-in Experience'] },
  })),

  getResolve: defineHttpOperation('GET', '/resolve', async ({ query }) => {
    const { query: input } = decodeConfigurationInput('resolveSignInExperience', { query });
    const appId = input?.application_id;
    return sieRepo.resolveSignInExperience(appId, await getSupaCloudSignInSource(appId));
  }, configurationContract('resolveSignInExperience', {
    detail: { summary: 'Resolve effective sign-in experience for an application', tags: ['Sign-in Experience', 'Applications'] },
  })),

  putRoot: defineHttpOperation('PUT', '/', async ({ body }) => {
    const input = decodeConfigurationInput('updateSignInExperience', { body });
    const updated = requiredRow(await sieRepo.updateSignInExperience(definedFields({
      ...input.body,
      branding: input.body.branding ?? undefined,
      password_policy: input.body.password_policy ?? undefined,
    })));
    await audit('sign_in_experience.update', 'sign_in_experience', updated.id);
    return sieRepo.getSignInExperience();
  }, configurationContract('updateSignInExperience', {
    detail: { summary: 'Update sign-in experience configuration', tags: ['Sign-in Experience'] },
  })),

  // ─── Custom UI Assets management ────────────────────────────────────
  getCustomUiAssets: defineHttpOperation('GET', '/custom-ui-assets', () => {
    decodeConfigurationInput('getCustomUiStatus', {});
    return customUiStatus();
  }, configurationContract('getCustomUiStatus', {
    detail: { summary: 'Get safe Custom UI lifecycle status', tags: ['Sign-in Experience', 'Custom UI Assets'] },
  })),

  postCustomUiAssets: defineHttpOperation('POST', '/custom-ui-assets', () => {
    decodeConfigurationInput('uploadCustomUiAssets', {});
    throw new ApiContractError(
      501,
      'capability_unavailable',
      'Custom UI upload requires a dedicated isolated origin.',
      {
        capability: 'custom_ui_assets',
        reason_code: 'custom_ui_isolated_origin_required',
      },
    );
  }, configurationContract('uploadCustomUiAssets', {
    detail: { summary: 'Custom UI upload availability', tags: ['Sign-in Experience', 'Custom UI Assets'] },
  })),

  deleteCustomUiAssets: defineHttpOperation('DELETE', '/custom-ui-assets', async ({ set }) => {
    decodeConfigurationInput('deleteCustomUiAssets', {});
    const deletionResult = await deleteCustomUiAssets();
    if ('audit_pending' in deletionResult && deletionResult.audit_pending) set.status = 202;
    return deletionResult;
  }, configurationContract('deleteCustomUiAssets', {
    detail: { summary: 'Delete custom UI assets, revert to default sign-in page', tags: ['Sign-in Experience', 'Custom UI Assets'] },
  })),
});

interface PublicSignInExperienceOptions {
  getExperience?: (applicationId?: string) => Promise<Record<string, unknown> | null>;
  getConnectors?: () => Promise<unknown[]>;
  getAuthConfig?: () => Promise<unknown>;
}

async function authoritativePublicPasswordPolicy(getAuthConfig: () => Promise<unknown>) {
  try {
    return passwordPolicyFromAuthConfig(await getAuthConfig());
  } catch {
    throw new ApiContractError(
      503,
      'password_policy_unavailable',
      'Password policy is temporarily unavailable.',
    );
  }
}

async function publicDefaultEmailDomain() {
  try {
    const { type, key } = LOGIN_EMAIL_DOMAIN_CONFIG;
    return readLoginEmailDomain(await tenantConfigRepo.getTenantConfig(type, key));
  } catch {
    // 邮箱后缀仅用于补全；读取异常不能阻断完整邮箱登录。
    return null;
  }
}

export async function resolvePublicSignInExperience(
  applicationId?: string,
  options: PublicSignInExperienceOptions = {},
) {
  const getExperience = options.getExperience || (async (resolvedApplicationId?: string) => {
    const [experience, defaultEmailDomain] = await Promise.all([
      getSupaCloudSignInSource(resolvedApplicationId)
        .then((source) => sieRepo.resolveSignInExperience(resolvedApplicationId, source)),
      publicDefaultEmailDomain(),
    ]);
    return experience && defaultEmailDomain
      ? { ...experience, default_email_domain: defaultEmailDomain }
      : experience;
  });
  const [experience, connectors, passwordPolicy] = await Promise.all([
    getExperience(applicationId),
    (options.getConnectors || getEnabledConnectors)(),
    authoritativePublicPasswordPolicy(options.getAuthConfig || (() => adapter.getAuthConfig())),
  ]);
  if (experience === null) {
    throw new ApiContractError(503, 'sign_in_experience_unavailable', 'Sign-in experience is unavailable');
  }
  return {
    ...experience,
    connectors,
    sign_up_enabled: experience["sign_up_enabled"] ?? true,
    password_policy: passwordPolicy,
  };
}

export const publicSignInExperienceRoutes = defineHttpOperations({ prefix: '/v1/public/sign-in-experience' }, {
  getResolve: defineHttpOperation('GET', '/resolve', async ({ query }) => {
    const { query: q } = decodeConfigurationInput('resolvePublicSignInExperience', { query });
    const applicationId = q?.application_id;
    const experience = await resolvePublicSignInExperience(applicationId);
    return typeof q?.authorization_id === 'string'
      ? { ...experience, authorization_pending_authentication: true }
      : experience;
  }, configurationContract('resolvePublicSignInExperience', {
    detail: { summary: 'Resolve public effective sign-in experience for hosted login pages', tags: ['Sign-in Experience', 'Public'] },
  })),
});

export const publicConnectorRoutes = defineHttpOperations({ prefix: '/v1/public/connectors' }, {
  getByConnectorIdAuthorize: defineHttpOperation('GET', '/:connectorId/authorize', async ({ params, query, set }) => {
    const connector = await getEnabledConnector(params.connectorId);
    if (!connector) {
      set.status = 404;
      return { error: 'connector_not_enabled' };
    }

    const { query: q } = decodeConfigurationInput('authorizePublicConnector', { params, query });
    const redirectUri = q.redirect_uri || '';
    const authorizationId = q.authorization_id || '';
    const state = q.state || '';

    const isSaml = connector.runtime_kind === 'saml';
    let redirectTarget = redirectUri || config.publicBaseUrl;
    if (authorizationId) {
      const authorizationReturnUrl = new URL('/oauth/authorize', config.publicBaseUrl);
      authorizationReturnUrl.searchParams.set('authorization_id', authorizationId);
      redirectTarget = authorizationReturnUrl.toString();
    }
    if (isSaml) {
      const authorizationUrl = await adapter.startSamlProviderAuthorization(params.connectorId, redirectTarget);
      set.status = 302;
      set.headers['location'] = authorizationUrl;
      return { redirect: authorizationUrl };
    }

    const goTrueUrl = new URL(buildGoTrueApiUrl(config.oauthRuntimeUrl, '/authorize'));
    goTrueUrl.searchParams.set('provider', params.connectorId);
    goTrueUrl.searchParams.set('redirect_to', redirectTarget);
    if (state) goTrueUrl.searchParams.set('state', state);

    const forwardedParams = ['client_id', 'redirect_uri', 'response_type', 'scope', 'code_challenge', 'code_challenge_method', 'nonce', 'resource'] as const;
    for (const parameterName of forwardedParams) {
      const parameterValue = q[parameterName];
      if (typeof parameterValue === 'string') goTrueUrl.searchParams.set(parameterName, parameterValue);
    }

    set.status = 302;
    set.headers['location'] = goTrueUrl.toString();
    return { redirect: goTrueUrl.toString() };
  }, configurationContract('authorizePublicConnector', {
    detail: { summary: 'Redirect to social/SSO connector authorization', tags: ['Public', 'Connectors'] },
  })),
});

export const publicPhrasesRoutes = defineHttpOperations({ prefix: '/v1/public/phrases' }, {
  getByLanguageTag: defineHttpOperation('GET', '/:languageTag', async ({ params }) => {
    decodeConfigurationInput('getPublicPhrases', { params });
    const phrase = await tenantConfigRepo.getTenantConfig('phrase', params.languageTag);
    if (!phrase || !phrase.enabled) {
      // Return empty object so the login page can fall back to defaults
      return { language_tag: params.languageTag, phrases: {} };
    }
    return { language_tag: params.languageTag, phrases: phrase.value || {} };
  }, configurationContract('getPublicPhrases', {
    detail: { summary: 'Get custom phrases for a language tag', tags: ['Public', 'Tenant Config'] },
  })),
});

export const publicCustomUiRoutes = defineHttpOperations({ prefix: '/v1/public/custom-ui' }, {
  getWildcard: defineHttpOperation('GET', '/*', ({ params }) => {
    decodeConfigurationInput('getPublicCustomUi', { params });
    return Response.json({ error: 'not_found' }, {
      status: 404,
      headers: { 'cache-control': 'no-store' },
    });
  }, configurationContract('getPublicCustomUi', {
    detail: { hide: true },
  })),
});

function oauthBearerToken(headers: Record<string, string | undefined>) {
  return headers["authorization"]?.match(/^Bearer\s+(.+)$/i)?.[1] || null;
}

async function getGoTrueAuthorization(authorizationId: string, accessToken: string) {
  const result = await fetchGoTrueJson(`/oauth/authorizations/${authorizationId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (result.response.ok) decodeConfigurationResponse(OAuthAuthorizationResultSchema, result.payload);
  return result;
}

async function submitGoTrueConsent(
  authorizationId: string,
  accessToken: string,
  action: 'approve' | 'deny',
) {
  const result = await fetchGoTrueJson(`/oauth/authorizations/${authorizationId}/consent`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action }),
  });
  if (result.response.ok) decodeConfigurationResponse(OAuthRedirectResultSchema, result.payload);
  return result;
}

function oauthErrorPayload(failure: PublicUpstreamFailure) {
  return { error: failure.code, error_description: failure.message };
}

function goTrueOAuthPayload(
  result: Awaited<ReturnType<typeof fetchGoTrueJson>>,
  set: { status?: number | string },
  badRequest: UpstreamBadRequestContext,
) {
  if (result.response.ok) return result.payload || {};
  if (isOAuthAuthorizationNotFound(result.response.status, result.payload)) {
    set.status = 404;
    return {
      error: 'oauth_authorization_not_found',
      error_description: 'This sign-in request is no longer available. Please return to the application and sign in again.',
    };
  }
  const failure = upstreamResponseFailure(result.response.status, badRequest);
  set.status = failure.status;
  return oauthErrorPayload(failure);
}

function caughtOAuthFailure(error: unknown): PublicUpstreamFailure {
  if (error instanceof ApiContractError) {
    return { ok: false, status: error.status, code: error.code, message: error.message };
  }
  return upstreamNetworkFailure(error);
}

function consentDecisionContext(payload: Record<string, unknown> | null) {
  const client = payload?.["client"];
  const user = payload?.["user"];
  if (!isRecord(client) || !isRecord(user) || typeof client["id"] !== 'string' || typeof user["id"] !== 'string') {
    throw new ApiContractError(
      502,
      'invalid_upstream_response',
      'GoTrue authorization details omitted the client or user identifier',
    );
  }
  return {
    applicationId: client["id"],
    userId: user["id"],
    requestedScopes: typeof payload?.["scope"] === 'string'
      ? payload["scope"].split(/\s+/).filter(Boolean)
      : [],
  };
}

async function completeGoTrueConsent(
  authorizationId: string,
  accessToken: string,
  action: 'approve' | 'deny',
) {
  const authorization = await getGoTrueAuthorization(authorizationId, accessToken);
  if (!authorization.response.ok || typeof authorization.payload?.["redirect_url"] === 'string') {
    return authorization;
  }
  const decisionContext = consentDecisionContext(authorization.payload);
  const consent = await submitGoTrueConsent(authorizationId, accessToken, action);
  if (consent.response.ok) {
    await recordConsentDecision(authorizationId, action, decisionContext);
  }
  return consent;
}

async function recordConsentDecision(
  authorizationId: string,
  action: 'approve' | 'deny',
  context: ReturnType<typeof consentDecisionContext>,
) {
  const decision = action === 'approve' ? 'approved' : 'denied';
  await consentRepo.recordOAuthConsentDecision({ authorizationId, ...context, decision });
  await auditRepo.logAudit({
    eventType: `oauth_consent.${decision}`,
    actorId: context.userId,
    actorType: 'user',
    resourceType: 'application',
    resourceId: context.applicationId,
    details: { authorization_id: authorizationId, requested_scopes: context.requestedScopes },
  });
}

export const publicOAuthRoutes = defineHttpOperations({ prefix: '/v1/public/oauth' }, {
  getAuthorizationsByAuthorizationId: defineHttpOperation('GET', '/authorizations/:authorizationId', async ({ headers, params, set }) => {
    const accessToken = oauthBearerToken(headers);
    if (!accessToken) {
      set.status = 401;
      return { error: 'missing_bearer_token' };
    }
    decodeConfigurationInput('getOAuthAuthorization', { params, headers });
    try {
      return goTrueOAuthPayload(
        await getGoTrueAuthorization(params.authorizationId, accessToken),
        set,
        {
          code: 'gotrue_authorization_lookup_failed',
          message: 'GoTrue authorization lookup failed.',
        },
      );
    } catch (error) {
      const failure = caughtOAuthFailure(error);
      set.status = failure.status;
      return oauthErrorPayload(failure);
    }
  }, configurationContract('getOAuthAuthorization', {
    detail: { summary: 'Get authoritative GoTrue OAuth authorization details', tags: ['Public', 'Consent'] },
  })),
  postAuthorizationsByAuthorizationIdConsent: defineHttpOperation('POST', '/authorizations/:authorizationId/consent', async ({ headers, params, body, set }) => {
    const accessToken = oauthBearerToken(headers);
    if (!accessToken) {
      set.status = 401;
      return { error: 'missing_bearer_token' };
    }
    const action = body && typeof body === 'object' && 'action' in body ? body.action : undefined;
    if (action !== 'approve' && action !== 'deny') {
      set.status = 400;
      return { error: 'validation_failed', message: "action must be 'approve' or 'deny'" };
    }
    const input = decodeConfigurationInput('submitOAuthConsent', { params, headers, body });
    try {
      return goTrueOAuthPayload(
        await completeGoTrueConsent(params.authorizationId, accessToken, input.body.action),
        set,
        {
          code: 'gotrue_consent_failed',
          message: 'GoTrue consent approval failed.',
        },
      );
    } catch (error) {
      const failure = caughtOAuthFailure(error);
      set.status = failure.status;
      return oauthErrorPayload(failure);
    }
  }, configurationContract('submitOAuthConsent', {
    detail: { summary: 'Submit an authoritative GoTrue OAuth consent decision', tags: ['Public', 'Consent'] },
  })),
});

export const authConfigRoutes = defineHttpOperations({ prefix: '/v1/auth-config' }, {
  getRoot: defineHttpOperation('GET', '/', async () => {
    decodeConfigurationInput('getAuthConfig', {});
    return withoutSecrets(await adapter.getAuthConfig());
  }, configurationContract('getAuthConfig', {
    detail: { summary: 'Get auth configuration (GoTrue)', tags: ['Auth Config'] },
  })),
  getRuntimeConsistency: defineHttpOperation('GET', '/runtime-consistency', async () => {
    decodeConfigurationInput('getAuthConfigRuntimeConsistency', {});
    return getAuthConfigRuntimeConsistency();
  }, configurationContract('getAuthConfigRuntimeConsistency', {
    detail: { summary: 'Compare desired auth config with GoTrue runtime settings', tags: ['Auth Config'] },
  })),
  patchRoot: defineHttpOperation('PATCH', '/', async ({ body }) => {
    const { body: requested } = decodeConfigurationInput('updateAuthConfig', { body: authConfigPatch(body) });
    await adapter.updateAuthConfig(requested);
    const updated = await adapter.getAuthConfig();
    assertAuthConfigReadBack(requested, updated);
    const result = decodeConfigurationResponse(AuthConfigResponseSchema, withoutSecrets(updated));
    await audit('auth_config.update', 'auth_config', config.projectRef);
    return result;
  }, configurationContract('updateAuthConfig', {
    detail: { summary: 'Update auth configuration (GoTrue)', tags: ['Auth Config'] },
  })),
});

function authConfigPatch(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new ApiContractError(400, 'invalid_auth_config', 'Auth configuration must be an object');
  }
  const requested = body;
  if (containsSecret(requested)) {
    throw new ApiContractError(400, 'secret_not_allowed', 'Use a secret-backed typed configuration endpoint for auth secrets');
  }
  const minimumLength = requested["password_min_length"];
  if (minimumLength !== undefined && (!Number.isInteger(minimumLength) || Number(minimumLength) < 6 || Number(minimumLength) > 128)) {
    throw new ApiContractError(400, 'invalid_password_policy', 'password_min_length must be an integer from 6 to 128');
  }
  const requiredCharacters = requested["password_required_characters"];
  if (requiredCharacters !== undefined && (
    typeof requiredCharacters !== 'string'
    || !SUPPORTED_GOTRUE_PASSWORD_CHARACTER_POLICIES.has(requiredCharacters)
  )) {
    throw new ApiContractError(400, 'invalid_password_policy', 'password_required_characters cannot be represented exactly by GoTrue');
  }
  return requested;
}

function assertAuthConfigReadBack(requested: Record<string, unknown>, runtime: unknown) {
  const runtimeRecord = runtime && typeof runtime === 'object' ? Object.fromEntries(Object.entries(runtime)) : {};
  const mismatched = Object.entries(requested)
    .filter(([key]) => key === 'password_min_length' || key === 'password_required_characters')
    .filter(([key, value]) => runtimeRecord[key] !== value)
    .map(([key]) => key);
  if (mismatched.length > 0) {
    throw new ApiContractError(502, 'runtime_config_mismatch', 'GoTrue auth configuration read-back did not match the requested policy', {
      fields: mismatched,
    });
  }
}
