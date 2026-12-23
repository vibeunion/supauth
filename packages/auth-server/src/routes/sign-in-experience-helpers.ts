import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import * as sieRepo from '../repositories/sign-in-experience.js';
import * as connectorRepo from '../repositories/connectors.js';
import * as ssoRepo from '../repositories/enterprise-sso.js';
import { ApiContractError, isRecord } from '../utils/api-contract.js';
import { readUpstreamObject, decodeProviderReadback, decodeAuthConfigReadback } from '../utils/upstream-contract.js';
import { containsSecret } from '../utils/secrets.js';
import * as auditRepo from '../repositories/audit.js';
import * as consentRepo from '../repositories/consents.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import { decodeConfigurationResponse } from '../utils/configuration-contract.js';
import { OAuthAuthorizationResultSchema, OAuthRedirectResultSchema, BuiltinOAuthProvidersSchema } from '../../../shared/src/server-configuration.js';
import { LOGIN_EMAIL_DOMAIN_CONFIG, readLoginEmailDomain } from '../../../shared/src/login-email-domain.js';
import { LEGAL_CONFIG, readLegalConfig } from '../../../shared/src/legal-config.js';
import { ORG_MFA_POLICY_CONFIG_TYPE, readOrganizationMfaPolicy } from '../../../shared/src/org-mfa-policy.js';
import {
  MFA_FACTOR_AUTH_CONFIG_KEYS,
  MFA_MAX_ENROLLED_FACTORS_LIMIT,
  MFA_POLICY_CONFIG_KEY,
  MFA_POLICY_CONFIG_TYPE,
  MFA_UNSUPPORTED_CAPABILITY_REASONS,
  buildPublicMfaConfig,
  readMfaPolicy,
} from '../../../shared/src/mfa-policy.js';
import { SIGN_IN_THEME_CONFIG, readSignInThemeConfig, type SignInThemeConfig } from '../../../shared/src/theme-config.js';
import type { PublicCaptchaConfig, PublicEnterpriseSsoDomain, PublicOrganizationBranding, PublicProfileField } from '../../../shared/src/core.js';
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

function adapter() {
  return getSupaCloudAdapter();
}

const MFA_AUTH_CONFIG_BOOLEAN_KEYS = [
  MFA_FACTOR_AUTH_CONFIG_KEYS.totpEnroll,
  MFA_FACTOR_AUTH_CONFIG_KEYS.totpVerify,
  MFA_FACTOR_AUTH_CONFIG_KEYS.phoneEnroll,
  MFA_FACTOR_AUTH_CONFIG_KEYS.phoneVerify,
] as const;

// GoTrue exposes no device authenticator ceremony contract here; reject attempts to enable it.
const MFA_DEVICE_AUTHENTICATOR_UNSUPPORTED_FIELDS = [
  'mfa_device_authenticator_enroll_enabled',
  'mfa_device_authenticator_verify_enabled',
] as const;

const READ_BACK_EXACT_FIELDS = new Set<string>([
  'password_min_length',
  'password_required_characters',
  MFA_FACTOR_AUTH_CONFIG_KEYS.maxEnrolledFactors,
]);
const READ_BACK_BOOLEAN_FIELDS = new Set<string>(MFA_AUTH_CONFIG_BOOLEAN_KEYS);

export async function auditSignInExperience(eventType: string, resourceType: string, resourceId: string) {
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
  const config = getConfig();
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
  const config = getConfig();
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

export async function getSupaCloudSignInSource(applicationId?: string) {
  return resolveSupaCloudSignInSourceRequests(
    adapter().getProject(),
    applicationId ? adapter().getOAuthClient(applicationId) : Promise.resolve(null),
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
      adapter().listProviders(),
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
  const authConfig = decodeAuthConfigReadback(await adapter().getAuthConfig());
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

export async function getEnabledConnector(connectorId: string) {
  try {
    const connectorConfig = await connectorRepo.getConnectorConfig(connectorId);
    if (!connectorConfig || connectorConfig.enabled !== true) return null;
    if (['custom_oidc', 'saml'].includes(connectorConfig.runtime_kind)) {
      return sanitizeConnector({ id: connectorId }, connectorConfig);
    }
    const payload = await adapter().getProvider(connectorId);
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

interface PublicSignInExperienceOptions {
  organizationId?: string;
  getExperience?: (applicationId?: string) => Promise<Record<string, unknown> | null>;
  getConnectors?: () => Promise<unknown[]>;
  getAuthConfig?: () => Promise<unknown>;
  getOrganizationBranding?: (orgId: string) => Promise<unknown>;
  getOrganizationMfaRequired?: (orgId: string) => Promise<boolean>;
  getThemeConfig?: () => Promise<SignInThemeConfig>;
  getMfaPolicy?: () => Promise<unknown>;
  getEnterpriseSsoDomains?: () => Promise<PublicEnterpriseSsoDomain[]>;
  getProfileFields?: () => Promise<PublicProfileField[]>;
  getLegalConfig?: () => Promise<Record<string, unknown> | null>;
}

async function authoritativePublicPasswordPolicy(authConfig: unknown) {
  try {
    return passwordPolicyFromAuthConfig(authConfig);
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

async function publicLegalConfig() {
  try {
    const { type, key } = LEGAL_CONFIG;
    return readLegalConfig(await tenantConfigRepo.getTenantConfig(type, key));
  } catch {
    return null;
  }
}

async function publicMfaPolicy() {
  try {
    return readMfaPolicy(
      await tenantConfigRepo.getTenantConfig(MFA_POLICY_CONFIG_TYPE, MFA_POLICY_CONFIG_KEY),
    );
  } catch {
    // MFA policy is optional metadata; unreadable policy must fall back to off.
    return readMfaPolicy(null);
  }
}

async function publicThemeConfig(): Promise<SignInThemeConfig> {
  try {
    return readSignInThemeConfig(
      await tenantConfigRepo.getTenantConfig(SIGN_IN_THEME_CONFIG.type, SIGN_IN_THEME_CONFIG.key),
    );
  } catch {
    return readSignInThemeConfig(null);
  }
}

function normalizeOptionalOrgBrandingField(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function normalizePublicOrgBranding(
  organizationId: string,
  payload: unknown,
): PublicOrganizationBranding | null {
  if (!isRecord(payload)) return null;
  const result: PublicOrganizationBranding = { organization_id: organizationId };
  if (typeof payload['name'] === 'string' && payload['name'].trim()) {
    result.name = payload['name'].trim();
  }
  const fields = [
    'logo_url',
    'dark_logo_url',
    'favicon_url',
    'primary_color',
    'page_title',
    'background_url',
    'button_label',
    'custom_css',
  ] as const;
  for (const key of fields) {
    const normalized = normalizeOptionalOrgBrandingField(payload[key]);
    if (normalized !== undefined) {
      result[key] = normalized;
    }
  }
  return result;
}

function mergeOrganizationBranding(
  experience: Record<string, unknown>,
  orgBranding: PublicOrganizationBranding,
): Record<string, unknown> {
  const existingBranding = isRecord(experience['branding']) ? experience['branding'] : {};
  const mergedBranding: Record<string, unknown> = { ...existingBranding };
  const keys = ['logo_url', 'favicon_url', 'primary_color', 'page_title', 'background_url', 'button_label', 'custom_css'] as const;
  for (const key of keys) {
    const val = orgBranding[key];
    if (typeof val === 'string' && val.trim()) {
      mergedBranding[key] = val.trim();
    }
  }
  return { ...experience, branding: mergedBranding };
}

async function publicCaptchaConfig(authConfig: unknown): Promise<PublicCaptchaConfig | undefined> {
  if (!isRecord(authConfig)) return undefined;
  const enabled = authConfig["security_captcha_enabled"] === true;
  const provider = typeof authConfig["security_captcha_provider"] === 'string'
    ? authConfig["security_captcha_provider"].trim()
    : 'none';
  if (!enabled || !provider || provider === 'none') return undefined;
  let siteKey: string | null = null;
  try {
    const captchaTenantConfig = await tenantConfigRepo.getTenantConfig('captcha', 'default');
    if (captchaTenantConfig?.enabled && isRecord(captchaTenantConfig.value)) {
      const candidate = captchaTenantConfig.value["site_key"];
      if (typeof candidate === 'string' && candidate.trim()) siteKey = candidate.trim();
    }
  } catch {
    // 忽略站点 Key 读取失败；不影响启用状态表达
  }
  return {
    enabled: true,
    provider,
    site_key: siteKey,
  };
}

async function publicProfileFields(): Promise<PublicProfileField[]> {
  try {
    const configs = await tenantConfigRepo.listTenantConfigs('profile_field');
    if (!Array.isArray(configs)) return [];
    const fields: PublicProfileField[] = [];
    const seen = new Set<string>();
    const standardNames = new Set(['email', 'phone']);
    for (const entry of configs) {
      if (!entry || entry.enabled === false || !isRecord(entry.value)) continue;
      const value = entry.value;
      const rawFields = value["fields"];
      if (Array.isArray(rawFields)) {
        const legacyFields: unknown[] = rawFields;
        for (const item of legacyFields) {
          const name = typeof item === 'string' ? item.trim() : '';
          if (!name || standardNames.has(name) || seen.has(name)) continue;
          seen.add(name);
          fields.push({ key: entry.key, name, label: name, type: 'text', required: false });
        }
        continue;
      }
      const name = typeof value["name"] === 'string' && value["name"].trim()
        ? value["name"].trim()
        : entry.key.trim();
      if (!name || standardNames.has(name) || seen.has(name)) continue;
      seen.add(name);
      const rawOptions = value["options"];
      const options = Array.isArray(rawOptions)
        ? (rawOptions as unknown[]).filter((opt): opt is string => typeof opt === 'string' && opt.trim().length > 0)
        : undefined;
      fields.push({
        key: entry.key,
        name,
        ...(typeof value["label"] === 'string' && value["label"].trim() ? { label: value["label"].trim() } : {}),
        ...(typeof value["type"] === 'string' && value["type"].trim() ? { type: value["type"].trim() } : {}),
        ...(typeof value["required"] === 'boolean' ? { required: value["required"] } : {}),
        ...(typeof value["placeholder"] === 'string' && value["placeholder"].trim() ? { placeholder: value["placeholder"].trim() } : {}),
        ...(options && options.length > 0 ? { options } : {}),
      });
    }
    return fields;
  } catch {
    return [];
  }
}

async function publicEnterpriseSsoDomains(): Promise<PublicEnterpriseSsoDomain[]> {
  try {
    const enabledConnectors = await connectorRepo.listEnabledConnectorConfigs();
    if (!Array.isArray(enabledConnectors) || enabledConnectors.length === 0) return [];
    const enterpriseConnectors = enabledConnectors.filter(
      (connector) => connector.enabled === true && connector.category === 'enterprise_sso',
    );
    if (enterpriseConnectors.length === 0) return [];
    const ssoConfigs = await ssoRepo.listEnterpriseSSOConfigs();
    if (!Array.isArray(ssoConfigs) || ssoConfigs.length === 0) return [];
    const connectorByRecordId = new Map(
      enterpriseConnectors.map((connector) => [String(connector.connector_record_id || ''), connector]),
    );
    const result: PublicEnterpriseSsoDomain[] = [];
    for (const ssoConfig of ssoConfigs) {
      const connector = connectorByRecordId.get(String(ssoConfig.connectorId || ''));
      if (!connector) continue;
      const protocol = ssoConfig.ssoProtocol === 'saml' || connector.runtime_kind === 'saml' ? 'saml' : 'oidc';
      const domains = Array.isArray(ssoConfig.domains) ? ssoConfig.domains : [];
      for (const rawDomain of domains) {
        if (typeof rawDomain !== 'string') continue;
        const normalized = rawDomain.trim().replace(/^@/, '').toLowerCase();
        if (!normalized) continue;
        result.push({
          domain: normalized,
          connector_id: String(connector.provider_id || connector.id),
          name: String(connector.name || connector.provider_id || connector.id),
          protocol,
        });
      }
    }
    return result;
  } catch {
    return [];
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
  const fetchAuthConfig = options.getAuthConfig || (() => adapter().getAuthConfig());
  const authConfigPromise = Promise.resolve().then(() => fetchAuthConfig()).catch((error: unknown) => {
    const detail = error instanceof Error
      ? {
        name: error.name,
        status: 'status' in error && typeof error.status === 'number'
          ? error.status
          : undefined,
        message: error.message.slice(0, 160),
      }
      : { name: typeof error };
    console.error(`[sign-in-experience] auth config fetch failed ${JSON.stringify(detail)}`);
    throw new ApiContractError(
      503,
      'password_policy_unavailable',
      'Password policy is temporarily unavailable.',
    );
  });
  const normalizedOrgId = options.organizationId?.trim() || undefined;
  const resolveOrgBranding = normalizedOrgId
    ? (options.getOrganizationBranding || ((orgId: string) => adapter().getOrganizationBranding(orgId).catch(() => null)))(normalizedOrgId)
      .catch(() => null)
    : Promise.resolve(null);
  const resolveOrgMfa = normalizedOrgId
    ? (options.getOrganizationMfaRequired || (async (orgId: string) => {
      const record = await tenantConfigRepo.getTenantConfig(ORG_MFA_POLICY_CONFIG_TYPE, orgId);
      return readOrganizationMfaPolicy(orgId, record).require_mfa;
    }))(normalizedOrgId).catch(() => false)
    : Promise.resolve(undefined);
  const resolveMfaPolicy = (options.getMfaPolicy || publicMfaPolicy)().catch(() => readMfaPolicy(null));

  const resolveDependencies = () => Promise.all([
    getExperience(applicationId),
    (options.getConnectors || getEnabledConnectors)(),
    authConfigPromise,
    (options.getEnterpriseSsoDomains || publicEnterpriseSsoDomains)(),
    (options.getProfileFields || publicProfileFields)(),
    (options.getLegalConfig || publicLegalConfig)(),
    (options.getThemeConfig || publicThemeConfig)(),
    resolveOrgBranding,
    resolveOrgMfa,
    resolveMfaPolicy,
  ]);
  let resolved: Awaited<ReturnType<typeof resolveDependencies>>;
  try {
    resolved = await resolveDependencies();
  } catch (error: unknown) {
    const detail = error instanceof Error
      ? { name: error.name, message: error.message.slice(0, 500) }
      : { name: typeof error };
    console.error(`[sign-in-experience] resolve dependencies failed ${JSON.stringify(detail)}`);
    throw error;
  }
  const [experience, connectors, authConfig, enterpriseSsoDomains, profileFields, legal, theme, rawOrgBranding, orgMfaRequired, mfaPolicy] = resolved;
  const [passwordPolicy, captcha] = await Promise.all([
    authoritativePublicPasswordPolicy(authConfig),
    publicCaptchaConfig(authConfig),
  ]);
  if (experience === null) {
    throw new ApiContractError(503, 'sign_in_experience_unavailable', 'Sign-in experience is unavailable');
  }
  const orgBranding = normalizedOrgId ? normalizePublicOrgBranding(normalizedOrgId, rawOrgBranding) : null;
  const effectiveExperience = orgBranding ? mergeOrganizationBranding(experience, orgBranding) : experience;
  return {
    ...effectiveExperience,
    connectors,
    sign_up_enabled: effectiveExperience["sign_up_enabled"] ?? true,
    password_policy: passwordPolicy,
    theme,
    ...(captcha ? { captcha } : {}),
    ...(enterpriseSsoDomains.length > 0 ? { enterprise_sso_domains: enterpriseSsoDomains } : {}),
    ...(profileFields.length > 0 ? { profile_fields: profileFields } : {}),
    ...(legal ? { legal } : {}),
    ...(orgBranding ? { organization_branding: orgBranding } : {}),
    ...(typeof orgMfaRequired === 'boolean' ? { organization_mfa_required: orgMfaRequired } : {}),
    mfa: buildPublicMfaConfig(authConfig, mfaPolicy),
  };
}

export function oauthBearerToken(headers: Record<string, string | undefined>) {
  return headers["authorization"]?.match(/^Bearer\s+(.+)$/i)?.[1] || null;
}

export async function getGoTrueAuthorization(authorizationId: string, accessToken: string) {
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

export function oauthErrorPayload(failure: PublicUpstreamFailure) {
  return { error: failure.code, error_description: failure.message };
}

export function goTrueOAuthPayload(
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

export function caughtOAuthFailure(error: unknown): PublicUpstreamFailure {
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

export async function completeGoTrueConsent(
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
    // GoTrue 已作出权威授权决定；overlay/审计写入失败不能阻断回跳，
    // 否则用户会看到「服务不可用」，重试时授权请求已不可再处理。
    try {
      await recordConsentDecision(authorizationId, action, decisionContext);
    } catch (error: unknown) {
      const detail = error instanceof Error
        ? { name: error.name, message: error.message.slice(0, 300) }
        : { name: typeof error };
      console.error(`[oauth-consent] decision recording failed ${JSON.stringify({ authorization_id: authorizationId, action, ...detail })}`);
    }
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

export function authConfigPatch(body: unknown): Record<string, unknown> {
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
  for (const field of MFA_AUTH_CONFIG_BOOLEAN_KEYS) {
    const value = requested[field];
    if (value !== undefined && typeof value !== 'boolean') {
      throw new ApiContractError(400, 'invalid_mfa_config', `${field} must be a boolean`);
    }
  }
  const maximumFactors = requested[MFA_FACTOR_AUTH_CONFIG_KEYS.maxEnrolledFactors];
  if (maximumFactors !== undefined && (
    !Number.isInteger(maximumFactors)
    || Number(maximumFactors) < 1
    || Number(maximumFactors) > MFA_MAX_ENROLLED_FACTORS_LIMIT
  )) {
    throw new ApiContractError(400, 'invalid_mfa_config', 'mfa_max_enrolled_factors must be an integer from 1 to 20');
  }
  for (const field of MFA_DEVICE_AUTHENTICATOR_UNSUPPORTED_FIELDS) {
    if (requested[field] !== undefined && requested[field] !== false) {
      throw new ApiContractError(
        501,
        'capability_unavailable',
        'This MFA factor requires a GoTrue device authenticator ceremony and cannot be configured here.',
        { capability: 'mfa_device_authenticator', reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.deviceAuthenticator },
      );
    }
  }
  return requested;
}

export function assertAuthConfigReadBack(requested: Record<string, unknown>, runtime: unknown) {
  const runtimeRecord = runtime && typeof runtime === 'object' ? Object.fromEntries(Object.entries(runtime)) : {};
  const mismatched = Object.entries(requested)
    .filter(([key]) => READ_BACK_EXACT_FIELDS.has(key) || READ_BACK_BOOLEAN_FIELDS.has(key))
    .filter(([key, value]) => READ_BACK_BOOLEAN_FIELDS.has(key)
      ? (runtimeRecord[key] === true) !== value
      : runtimeRecord[key] !== value)
    .map(([key]) => key);
  if (mismatched.length > 0) {
    throw new ApiContractError(502, 'runtime_config_mismatch', 'GoTrue auth configuration read-back did not match the requested policy', {
      fields: mismatched,
    });
  }
}
