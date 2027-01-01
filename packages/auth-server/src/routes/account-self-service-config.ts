import type { Static } from '../../../shared/src/schema.js';
import { AccountCenterSchema, ProviderLinkingSchema } from '../../../shared/src/server-account.js';
import { getConfig } from '../config/index.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import { validateExternalDeleteAccountUrl } from '../utils/external-delete-url.js';

export interface AccountFailure {
  ok: false;
  status: number;
  code: string;
  message: string;
}

export interface AccountSuccess {
  ok: true;
  user: Record<string, unknown>;
}

export type AccountResult = AccountSuccess | AccountFailure;
export type ListOperationResult = { ok: true; items: unknown[]; total: number } | AccountFailure;
export type MfaOperationResult = { ok: true; data: Record<string, unknown> } | AccountFailure;
export type LogoutScope = 'local' | 'global' | 'others';
export type GoTruePayloadResult = { ok: true; payload: unknown } | AccountFailure;
export type AccessTokenApplicationResult = { ok: true; clientId: string | null } | AccountFailure;
export type ProviderLinkingCapability = Static<typeof ProviderLinkingSchema>;

export interface ProviderLinkRequest {
  provider: string;
  redirectTo: string;
}

export type AccountCenterConfig = Static<typeof AccountCenterSchema>;

const NON_OAUTH_PROVIDER_CONFIG_NAMES = new Set(['anonymous_users', 'email', 'phone']);
const OAUTH_PROVIDER_NAME_PATTERN = /^(?:[a-z][a-z0-9_]{0,63}|custom:[a-z0-9][a-z0-9_-]{0,63})$/;

const BLOCKED_PROFILE_KEYS = new Set([
  'app_metadata',
  'aud',
  'email',
  'encrypted_password',
  'id',
  'password',
  'phone',
  'role',
]);

const DEFAULT_ACCOUNT_CENTER_CONFIG: AccountCenterConfig = {
  enabled: true,
  profile: {
    edit_mode: 'read_only',
    fields: ['name', 'email', 'phone'],
  },
  security: {
    password_change: true,
    mfa: false,
    email_change: false,
    phone_change: false,
  },
  grants: { enabled: false },
  identities: { enabled: false },
  delete_account: { enabled: false, url: null },
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function asModuleEnabled(value: unknown, fallback: boolean) {
  return isRecord(value) ? asBoolean(value["enabled"], fallback) : fallback;
}

function asSafeFields(value: unknown) {
  if (!Array.isArray(value)) return DEFAULT_ACCOUNT_CENTER_CONFIG.profile.fields;
  const fields = value
    .filter((field: unknown): field is string => typeof field === 'string')
    .map((field) => field.trim())
    .filter((field) => /^[a-zA-Z0-9_.:-]{1,64}$/.test(field));
  return fields.length ? Array.from(new Set(fields)).slice(0, 30) : DEFAULT_ACCOUNT_CENTER_CONFIG.profile.fields;
}

function asEditMode(value: unknown): AccountCenterConfig['profile']['edit_mode'] {
  return value === 'disabled' || value === 'editable' || value === 'read_only' ? value : 'read_only';
}

function unavailableProviderLinking(reasonCode: string): ProviderLinkingCapability {
  return {
    available: false,
    source: 'gotrue',
    version: null,
    reason_code: reasonCode,
    providers: [],
    redirect_to: null,
  };
}

function enabledOAuthProviders(authConfig: Record<string, unknown>) {
  const providers = Object.entries(authConfig).flatMap(([key, enabled]) => {
    const match = key.match(/^external_(.+)_enabled$/);
    const provider = match?.[1];
    if (enabled !== true || provider === undefined) return [];
    if (NON_OAUTH_PROVIDER_CONFIG_NAMES.has(provider) || !OAUTH_PROVIDER_NAME_PATTERN.test(provider)) return [];
    return [provider];
  });
  return Array.from(new Set(providers)).sort();
}

function accountCenterRedirect(publicBaseUrl: string) {
  try {
    const base = new URL(publicBaseUrl);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) return null;
    return new URL('/account', base).toString();
  } catch {
    return null;
  }
}

export function resolveProviderLinkingCapability(
  authConfig: Record<string, unknown>,
  publicBaseUrl: string,
): ProviderLinkingCapability {
  // v2.193 linking-domain groups affect automatic email matching; GoTrue gates this manual ceremony separately.
  if (authConfig["manual_linking_enabled"] !== true) return unavailableProviderLinking('manual_linking_disabled');

  const providers = enabledOAuthProviders(authConfig);
  if (providers.length === 0) return unavailableProviderLinking('oauth_provider_unavailable');

  const redirectTo = accountCenterRedirect(publicBaseUrl);
  if (!redirectTo) return unavailableProviderLinking('account_redirect_unavailable');

  return {
    available: true,
    source: 'gotrue',
    version: null,
    reason_code: null,
    providers,
    redirect_to: redirectTo,
  };
}

export async function readProviderLinkingCapability(): Promise<ProviderLinkingCapability> {
  try {
    const authConfig = await getSupaCloudAdapter().getAuthConfig();
    if (!isRecord(authConfig)) return unavailableProviderLinking('invalid_auth_config');
    return resolveProviderLinkingCapability(authConfig, getConfig().publicBaseUrl);
  } catch {
    return unavailableProviderLinking('auth_config_unavailable');
  }
}

export function sanitizeAccountCenterConfig(
  config: unknown,
  nodeEnv = getConfig().nodeEnv,
): AccountCenterConfig {
  const row = isRecord(config) ? config : {};
  const value = isRecord(row["value"]) ? row["value"] : row;
  const profile = isRecord(value["profile"]) ? value["profile"] : {};
  const security = isRecord(value["security"]) ? value["security"] : {};
  const deleteAccount = isRecord(value["delete_account"]) ? value["delete_account"] : {};
  const deleteUrlInput = Object.hasOwn(deleteAccount, 'url') ? deleteAccount["url"] : value["delete_account_url"];
  const deleteUrlValidation = validateExternalDeleteAccountUrl(deleteUrlInput, nodeEnv);
  const deleteUrl = deleteUrlValidation.ok ? deleteUrlValidation.url : null;

  return {
    enabled: asBoolean(row["enabled"], asBoolean(value["enabled"], DEFAULT_ACCOUNT_CENTER_CONFIG.enabled)),
    profile: {
      edit_mode: asEditMode(profile["edit_mode"]),
      fields: asSafeFields(profile["fields"]),
    },
    security: {
      password_change: asBoolean(security["password_change"], DEFAULT_ACCOUNT_CENTER_CONFIG.security.password_change),
      mfa: asBoolean(security["mfa"], DEFAULT_ACCOUNT_CENTER_CONFIG.security.mfa),
      email_change: asBoolean(security["email_change"], DEFAULT_ACCOUNT_CENTER_CONFIG.security.email_change),
      phone_change: asBoolean(security["phone_change"], DEFAULT_ACCOUNT_CENTER_CONFIG.security.phone_change),
    },
    grants: { enabled: asModuleEnabled(value["grants"], DEFAULT_ACCOUNT_CENTER_CONFIG.grants.enabled) },
    identities: { enabled: asModuleEnabled(value["identities"], DEFAULT_ACCOUNT_CENTER_CONFIG.identities.enabled) },
    delete_account: {
      enabled: deleteUrlValidation.ok
        ? asBoolean(deleteAccount["enabled"], !!deleteUrl)
        : false,
      url: deleteUrl,
    },
  };
}

export async function readAccountCenterConfig() {
  const config = await tenantConfigRepo.getTenantConfig('account_center', 'default');
  return sanitizeAccountCenterConfig(config || {});
}

export function bearerToken(headers: Record<string, string | undefined>): string | null {
  const authHeader = headers["authorization"] || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function decodedJwtPayload(encodedPayload: string): Record<string, unknown> | null {
  try {
    const parsedPayload: unknown = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    return isRecord(parsedPayload) ? parsedPayload : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function accessTokenApplication(accessToken: string): AccessTokenApplicationResult {
  const segments = accessToken.split('.');
  const encodedPayload = segments[1];
  if (segments.length !== 3 || !encodedPayload || !/^[A-Za-z0-9_-]+$/.test(encodedPayload)) {
    return { ok: false, status: 401, code: 'invalid_token', message: 'The account access token is not a valid JWT.' };
  }
  const tokenPayload = decodedJwtPayload(encodedPayload);
  if (!tokenPayload) {
    return { ok: false, status: 401, code: 'invalid_token', message: 'The account access token payload is invalid.' };
  }
  if (tokenPayload["client_id"] === undefined) return { ok: true, clientId: null };
  if (typeof tokenPayload["client_id"] !== 'string' || !tokenPayload["client_id"].trim() || tokenPayload["client_id"].length > 255) {
    return { ok: false, status: 401, code: 'invalid_token', message: 'The account access token client_id is invalid.' };
  }
  return { ok: true, clientId: tokenPayload["client_id"] };
}

export function accountUnavailable(): AccountFailure {
  return {
    ok: false,
    status: 502,
    code: 'runtime_unavailable',
    message: 'Authentication runtime is unavailable.',
  };
}

export function forbidden(code: string, message: string): AccountFailure {
  return { ok: false, status: 403, code, message };
}

export function sanitizeUser(user: Record<string, unknown>) {
  const resolvedId =
    typeof user["id"] === 'string' && user["id"]
      ? user["id"]
      : typeof user["sub"] === 'string' && user["sub"]
        ? user["sub"]
        : user["id"];
  const oidcDerivedMetadata: Record<string, unknown> = {
    ...(typeof user["name"] === 'string' && user["name"] ? { name: user["name"] } : {}),
    ...(typeof user["preferred_username"] === 'string' && user["preferred_username"]
      ? { preferred_username: user["preferred_username"] }
      : {}),
  };
  return {
    id: resolvedId,
    aud: user["aud"],
    role: user["role"],
    email: user["email"],
    phone: user["phone"],
    email_confirmed_at: user["email_confirmed_at"],
    phone_confirmed_at: user["phone_confirmed_at"],
    last_sign_in_at: user["last_sign_in_at"],
    created_at: user["created_at"],
    updated_at: user["updated_at"],
    user_metadata: isRecord(user["user_metadata"]) ? user["user_metadata"] : oidcDerivedMetadata,
    app_metadata: isRecord(user["app_metadata"]) ? user["app_metadata"] : {},
    identities: Array.isArray(user["identities"]) ? user["identities"] : [],
  };
}

function isPrimitiveProfileValue(value: unknown) {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

export function normalizeProfileData(body: unknown): Record<string, unknown> | AccountFailure {
  const input = isRecord(body) ? body : {};
  const source = isRecord(input["data"])
    ? input["data"]
    : isRecord(input["user_metadata"])
      ? input["user_metadata"]
      : input;
  const data: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(source)) {
    if (BLOCKED_PROFILE_KEYS.has(key)) continue;
    if (!/^[a-zA-Z0-9_.:-]{1,64}$/.test(key)) continue;
    if (!isPrimitiveProfileValue(value)) continue;
    if (typeof value === 'string' && value.length > 1000) continue;
    data[key] = value;
  }

  if (Object.keys(data).length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_profile_data',
      message: 'Provide at least one safe profile metadata field.',
    };
  }

  if (Object.keys(data).length > 30) {
    return {
      ok: false,
      status: 400,
      code: 'profile_data_too_large',
      message: 'Profile metadata contains too many fields.',
    };
  }

  return data;
}

export function isFailure(value: unknown): value is AccountFailure {
  return isRecord(value) && 'ok' in value && value["ok"] === false;
}

export function userIdFromUser(user: Record<string, unknown>): string | null {
  return typeof user["id"] === 'string' && user["id"] ? user["id"] : null;
}

export function normalizeEmail(body: unknown): string | AccountFailure {
  const input = isRecord(body) ? body : {};
  const email = typeof input["email"] === 'string' ? input["email"].trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_email',
      message: 'Provide a valid email address.',
    };
  }
  return email;
}

export function normalizePhone(body: unknown): string | AccountFailure {
  const input = isRecord(body) ? body : {};
  const phone = typeof input["phone"] === 'string' ? input["phone"].trim() : '';
  if (!/^\+?[0-9 ()-]{6,32}$/.test(phone)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_phone',
      message: 'Provide a valid phone number.',
    };
  }
  return phone;
}

export function normalizeLogoutScope(value: unknown): LogoutScope | AccountFailure {
  if (value === 'local' || value === 'global' || value === 'others') return value;
  return {
    ok: false,
    status: 400,
    code: 'invalid_logout_scope',
    message: 'Logout scope must be local, global, or others.',
  };
}

function invalidAccountRequest(code: string, message: string): AccountFailure {
  return { ok: false, status: 400, code, message };
}

function normalizedAccountRedirect(requestedRedirect: unknown, allowedRedirect: string | null) {
  if (typeof requestedRedirect !== 'string' || !allowedRedirect) return null;
  try {
    const requested = new URL(requestedRedirect);
    const allowed = new URL(allowedRedirect);
    const matchesAccountCenter = requested.origin === allowed.origin
      && requested.pathname === allowed.pathname
      && !requested.search
      && !requested.hash
      && !requested.username
      && !requested.password;
    return matchesAccountCenter ? allowed.toString() : null;
  } catch {
    return null;
  }
}

export function normalizeProviderLinkRequest(
  body: unknown,
  capability: ProviderLinkingCapability,
): ProviderLinkRequest | AccountFailure {
  const input = isRecord(body) ? body : {};
  const provider = typeof input["provider"] === 'string' ? input["provider"] : '';
  if (!OAUTH_PROVIDER_NAME_PATTERN.test(provider) || !capability.providers.includes(provider)) {
    return invalidAccountRequest('provider_not_allowed', 'Provider is not enabled for manual identity linking.');
  }

  const redirectTo = normalizedAccountRedirect(input["redirect_to"], capability.redirect_to);
  if (!redirectTo) {
    return invalidAccountRequest('invalid_redirect_to', 'redirect_to must target this account center.');
  }
  return { provider, redirectTo };
}

export function normalizeTotpEnrollment(body: unknown) {
  const input = isRecord(body) ? body : {};
  const friendlyName = typeof input["friendly_name"] === 'string'
    ? input["friendly_name"].trim()
    : typeof input["name"] === 'string'
      ? input["name"].trim()
      : 'Authenticator app';
  const issuer = typeof input["issuer"] === 'string' ? input["issuer"].trim() : '';

  return {
    friendly_name: friendlyName.slice(0, 80) || 'Authenticator app',
    ...(issuer && issuer.length <= 80 ? { issuer } : {}),
  };
}

export function normalizeTotpCode(body: unknown): string | AccountFailure {
  const input = isRecord(body) ? body : {};
  const code = typeof input["code"] === 'string' ? input["code"].replace(/\s+/g, '') : '';
  if (!/^\d{6,8}$/.test(code)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_mfa_code',
      message: 'Provide a valid authenticator code.',
    };
  }
  return code;
}

export function challengeIdFrom(body: unknown): string | null {
  const input = isRecord(body) ? body : {};
  const challengeId = input["challenge_id"] || input["challengeId"];
  return typeof challengeId === 'string' && challengeId.trim() ? challengeId.trim() : null;
}

export function mfaFactorsFromUser(user: Record<string, unknown>) {
  const candidates = [user["factors"], user["mfa_factors"]];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  const appMetadata = isRecord(user["app_metadata"]) ? user["app_metadata"] : {};
  if (Array.isArray(appMetadata["mfa_factors"])) return appMetadata["mfa_factors"];
  return [];
}

export function publicMfaEnrollmentPayload(payload: Record<string, unknown>) {
  const totp = isRecord(payload["totp"]) ? payload["totp"] : {};
  const factorId = payload["id"] || payload["factor_id"];
  return {
    factor_id: typeof factorId === 'string' ? factorId : '',
    id: typeof factorId === 'string' ? factorId : '',
    type: payload["type"] || payload["factor_type"] || 'totp',
    status: payload["status"] || payload["factor_status"] || 'unverified',
    friendly_name: payload["friendly_name"] || payload["name"] || null,
    totp: {
      qr_code: typeof totp["qr_code"] === 'string' ? totp["qr_code"] : '',
      uri: typeof totp["uri"] === 'string' ? totp["uri"] : '',
    },
  };
}

export function mfaSessionFromVerification(payload: Record<string, unknown>) {
  const accessToken = typeof payload["access_token"] === 'string' ? payload["access_token"].trim() : '';
  const refreshToken = typeof payload["refresh_token"] === 'string' ? payload["refresh_token"].trim() : '';
  if (!accessToken || !refreshToken) return null;
  return { access_token: accessToken, refresh_token: refreshToken };
}

export function publicMfaVerificationPayload(payload: Record<string, unknown>) {
  const { access_token: _accessToken, refresh_token: _refreshToken, ...publicPayload } = payload;
  return publicPayload;
}
