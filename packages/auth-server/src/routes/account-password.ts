// Public self-service password change flow (FerrisKey OIDC 2.1 + SupaCloud Management API).
// Authenticates the caller via an active FerrisKey OIDC Bearer token (/oauth/userinfo),
// verifies the authenticated account email matches the request, and updates the password
// through SupaCloudAdapter.updateUser without legacy GoTrue ROPC grants.

import { readUpstreamObject } from '../utils/upstream-contract.js';
import { ApiContractError } from '../utils/api-contract.js';
import { accountContract, accountOutput, readAccountNormalization } from '../utils/account-contract.js';
import { getConfig } from '../config/index.js';
import * as auditRepo from '../repositories/audit.js';
import { dispatchEventBestEffort } from '../repositories/webhook-delivery.js';
import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import {
  passwordPolicyFromAuthConfig,
  passwordPolicyViolation,
  type PasswordPolicyViolation,
  type PublicPasswordPolicy,
} from '../utils/password-policy.js';
import { BoundedFixedWindowLimiter, resolveClientIp } from '../utils/rate-limit.js';
import {
  isWeakPasswordResponse,
  preferredUpstreamNetworkFailure,
  upstreamNetworkFailure,
  upstreamResponseFailure,
  type PublicUpstreamFailure,
} from '../utils/upstream-failure.js';
import { bearerToken } from './account-self-service-config.js';
import {
  readAccountCenterConfig,
  type AccountCenterConfig,
} from './account-self-service.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';

const PASSWORD_CHANGE_LIMIT_WINDOW_MS = 60_000;
const PASSWORD_CHANGE_LIMIT_MAX = 8;
const attempts = new BoundedFixedWindowLimiter({ windowMs: PASSWORD_CHANGE_LIMIT_WINDOW_MS });
const adapter = getSupaCloudAdapter();

export interface PasswordChangeInput {
  email: string;
  currentPassword?: string | undefined;
  newPassword: string;
}

export interface PasswordChangeContext {
  accessToken?: string | null | undefined;
  headers?: Record<string, string | undefined> | undefined;
}

interface PasswordChangeSuccess {
  ok: true;
  userId?: string;
}

type PasswordChangeFailure = PublicUpstreamFailure;

export type PasswordChangeResult = PasswordChangeSuccess | PasswordChangeFailure;

interface RuntimeRequestOptions {
  bases: string[];
  fetchImpl: typeof fetch;
}

interface RuntimeJsonSuccess {
  ok: true;
  payload: Record<string, unknown> | null;
}

interface VerifiedOidcAccount {
  ok: true;
  userId: string;
  email: string;
}

function requestIp(headers: Record<string, string | undefined>): string {
  return resolveClientIp(headers, getConfig().trustProxyHeaders);
}

function rateLimitKey(ip: string, email: string) {
  return `${ip}:${email.toLowerCase()}`;
}

function consumeLimit(ip: string, email: string): boolean {
  const key = rateLimitKey(ip, email);
  return attempts.consume(key, PASSWORD_CHANGE_LIMIT_MAX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeEmail(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

function readString(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function passwordChangeFailure(status: number, code: string, message: string): PasswordChangeFailure {
  return { ok: false, status, code, message };
}

function passwordViolationFailure(
  violation: PasswordPolicyViolation,
  minLength: number,
): PasswordChangeFailure {
  const messages: Record<PasswordPolicyViolation, string> = {
    password_too_short: `New password must be at least ${minLength} characters.`,
    password_requires_uppercase: 'New password must include an uppercase letter.',
    password_requires_lowercase: 'New password must include a lowercase letter.',
    password_requires_number: 'New password must include a number.',
    password_requires_symbol: 'New password must include a symbol.',
  };
  return { ok: false, status: 400, code: violation, message: messages[violation] };
}

function parsePasswordChangeInput(body: unknown): PasswordChangeInput | PasswordChangeFailure {
  const data = isRecord(body) ? body : {};
  const email = normalizeEmail(data["email"]);
  const currentPassword = readString(data["current_password"] || data["currentPassword"]);
  const newPassword = readString(data["new_password"] || data["newPassword"]);
  const confirmPassword = readString(data["confirm_password"] || data["confirmPassword"]);

  if (!email || !newPassword) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      message: 'Email and new password are required.',
    };
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_email',
      message: 'Enter a valid email address.',
    };
  }
  if (confirmPassword && confirmPassword !== newPassword) {
    return {
      ok: false,
      status: 400,
      code: 'password_mismatch',
      message: 'New password confirmation does not match.',
    };
  }
  if (currentPassword && currentPassword === newPassword) {
    return {
      ok: false,
      status: 400,
      code: 'password_unchanged',
      message: 'New password must be different from the current password.',
    };
  }

  return {
    email,
    ...(currentPassword ? { currentPassword } : {}),
    newPassword,
  };
}

function passwordPolicyFailure(
  input: PasswordChangeInput,
  passwordPolicy: PublicPasswordPolicy,
): PasswordChangeFailure | null {
  const violation = passwordPolicyViolation(input.newPassword, passwordPolicy);
  return violation ? passwordViolationFailure(violation, passwordPolicy.min_length) : null;
}

function isPasswordChangeFailure(value: PasswordChangeInput | PasswordChangeFailure): value is PasswordChangeFailure {
  return 'ok' in value && value.ok === false;
}

function buildAuthRuntimeUrl(baseUrl: string, path: string) {
  const base = new URL(baseUrl);
  base.pathname = base.pathname.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (base.pathname.includes('/realms/')) {
    const oidcPath = normalizedPath === '/oauth/userinfo' ? '/protocol/openid-connect/userinfo' : normalizedPath;
    base.pathname = `${base.pathname}${oidcPath}`.replace(/\/+/g, '/');
  } else {
    if (!base.pathname.endsWith('/auth/v1')) {
      base.pathname = `${base.pathname}/auth/v1`.replace(/\/+/g, '/');
    }
    base.pathname = `${base.pathname}${normalizedPath}`.replace(/\/+/g, '/');
  }
  base.search = '';
  base.hash = '';
  return base.toString();
}

function runtimeBaseCandidates(runtimeBaseUrls?: string[]) {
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

const readJson = readUpstreamObject;

async function readRuntimeJson(
  response: Response,
): Promise<RuntimeJsonSuccess | PasswordChangeFailure> {
  try {
    return { ok: true, payload: await readJson(response) };
  } catch (error) {
    if (error instanceof ApiContractError) {
      return response.ok ? invalidRuntimeResponse() : { ok: true, payload: null };
    }
    return upstreamNetworkFailure(error);
  }
}

function weakPassword(): PasswordChangeFailure {
  return passwordChangeFailure(400, 'weak_password', 'New password does not satisfy the current password policy.');
}

function invalidRuntimeResponse(): PasswordChangeFailure {
  return passwordChangeFailure(502, 'invalid_upstream_response', 'Authentication runtime returned an invalid response.');
}

function missingBearerFailure(): PasswordChangeFailure {
  return passwordChangeFailure(
    401,
    'oidc_bearer_required',
    'An active FerrisKey OIDC Bearer token is required to change the account password.',
  );
}

async function auditPasswordChange(userId: string | undefined, email: string) {
  await auditRepo.logAudit({
    eventType: 'my_account.password.changed',
    actorId: userId || email,
    actorType: 'user',
    resourceType: 'user',
    resourceId: userId || email,
    details: { method: 'oidc_session' },
  });
}

function extractVerifiedIdentity(payload: Record<string, unknown> | null): { userId: string; email: string } | null {
  if (!payload) return null;
  const userRecord = isRecord(payload["user"]) ? payload["user"] : payload;
  const rawId = userRecord["sub"] ?? userRecord["id"];
  const userId = typeof rawId === 'string' ? rawId.trim() : '';
  const email = normalizeEmail(userRecord["email"]);
  if (!userId || !email) return null;
  return { userId, email };
}

async function verifyOidcBearerAccount(
  accessToken: string,
  options: RuntimeRequestOptions,
): Promise<VerifiedOidcAccount | PasswordChangeFailure> {
  let lastNetworkFailure: PasswordChangeFailure | null = null;

  for (const base of options.bases) {
    const candidatePaths = base.includes('/realms/')
      ? ['/oauth/userinfo']
      : ['/oauth/userinfo', '/user'];

    for (const [pathIndex, candidatePath] of candidatePaths.entries()) {
      let response: Response;
      try {
        response = await options.fetchImpl(buildAuthRuntimeUrl(base, candidatePath), {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          signal: AbortSignal.timeout(5000),
        });
      } catch (error) {
        lastNetworkFailure = preferredUpstreamNetworkFailure(lastNetworkFailure, error);
        break;
      }

      const parsed = await readRuntimeJson(response);
      if (!parsed.ok) return parsed;
      if (response.status === 404 && pathIndex < candidatePaths.length - 1) {
        continue;
      }
      if (!response.ok) {
        return upstreamResponseFailure(
          response.status,
          {
            code: 'invalid_token',
            message: 'Authentication runtime rejected the OIDC access token.',
          },
          parsed.payload,
        );
      }

      const identity = extractVerifiedIdentity(parsed.payload);
      if (!identity) return invalidRuntimeResponse();
      return { ok: true, ...identity };
    }
  }

  return lastNetworkFailure || upstreamNetworkFailure(null);
}

function classifyManagementUpdateError(error: unknown): PasswordChangeFailure {
  if (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  ) {
    return upstreamNetworkFailure(error);
  }
  if (error instanceof ApiContractError) {
    if (error.code === 'weak_password' || isWeakPasswordResponse(error.status, { code: error.code, message: error.message })) {
      return weakPassword();
    }
    return upstreamResponseFailure(error.status, {
      code: 'password_update_failed',
      message: 'Management runtime rejected the password update request.',
    });
  }
  if (isRecord(error)) {
    const status = typeof error["status"] === 'number' ? error["status"] : 502;
    if (isWeakPasswordResponse(status, error)) return weakPassword();
    if (typeof error["status"] === 'number') {
      return upstreamResponseFailure(status, {
        code: 'password_update_failed',
        message: 'Management runtime rejected the password update request.',
      });
    }
  }
  return upstreamNetworkFailure(error);
}

export interface ChangePasswordWithFerrisKeyOptions {
  accessToken?: string | null | undefined;
  fetchImpl?: typeof fetch;
  runtimeBaseUrls?: string[];
  updateUserImpl?: (userId: string, data: { password: string }) => Promise<unknown>;
  auditImpl?: typeof auditPasswordChange;
}

export async function changePasswordWithFerrisKey(
  input: PasswordChangeInput,
  options: ChangePasswordWithFerrisKeyOptions = {},
): Promise<PasswordChangeResult> {
  const token = typeof options.accessToken === 'string' ? options.accessToken.trim() : '';
  if (!token) return missingBearerFailure();

  const fetchImpl = options.fetchImpl || fetch;
  const auditImpl = options.auditImpl || auditPasswordChange;
  const updateUserImpl = options.updateUserImpl || ((userId: string, data: { password: string }) => adapter.updateUser(userId, data));
  const bases = runtimeBaseCandidates(options.runtimeBaseUrls);
  if (bases.length === 0) {
    return passwordChangeFailure(500, 'runtime_unavailable', 'Authentication runtime is not configured.');
  }

  const verified = await verifyOidcBearerAccount(token, { bases, fetchImpl });
  if (!verified.ok) return verified;

  if (verified.email !== normalizeEmail(input.email)) {
    return passwordChangeFailure(
      403,
      'account_email_mismatch',
      'Authenticated OIDC account email does not match the requested email.',
    );
  }

  try {
    await updateUserImpl(verified.userId, { password: input.newPassword });
  } catch (error) {
    return classifyManagementUpdateError(error);
  }

  await auditImpl(verified.userId, input.email);
  return { ok: true, userId: verified.userId };
}

export const changePasswordWithGoTrue = changePasswordWithFerrisKey;

async function accountCenterFeatureFailure(
  getAccountCenterConfig: () => Promise<AccountCenterConfig>,
): Promise<PasswordChangeFailure | null> {
  let accountCenterConfig: AccountCenterConfig;
  try {
    accountCenterConfig = await getAccountCenterConfig();
  } catch {
    return passwordChangeFailure(
      503,
      'account_center_unavailable',
      'Account center configuration is temporarily unavailable.',
    );
  }
  return accountCenterConfig.enabled && accountCenterConfig.security.password_change
    ? null
    : passwordChangeFailure(403, 'password_change_disabled', 'Password change is disabled for this account center.');
}

async function authoritativePasswordPolicy(
  getAuthConfig: () => Promise<unknown>,
): Promise<{ ok: true; policy: PublicPasswordPolicy } | PasswordChangeFailure> {
  try {
    return { ok: true, policy: passwordPolicyFromAuthConfig(await getAuthConfig()) };
  } catch {
    return passwordChangeFailure(503, 'password_policy_unavailable', 'Password policy is temporarily unavailable.');
  }
}

function publicPasswordChangeFailure(failure: PasswordChangeFailure) {
  return { success: false, error: { code: failure.code, message: failure.message } };
}

export function createPublicAccountPasswordRoutes(options?: {
  changePassword?: (input: PasswordChangeInput, context?: PasswordChangeContext) => Promise<PasswordChangeResult>;
  getAccountCenterConfig?: () => Promise<AccountCenterConfig>;
  getAuthConfig?: () => Promise<unknown>;
}) {
  const changePassword = options?.changePassword
    || ((input: PasswordChangeInput, context?: PasswordChangeContext) =>
      changePasswordWithFerrisKey(input, { accessToken: context?.accessToken }));
  const getAccountCenterConfig = options?.getAccountCenterConfig || readAccountCenterConfig;
  const getAuthConfig = options?.getAuthConfig || (() => adapter.getAuthConfig());

  return defineHttpOperations({ prefix: '/v1/public/account-password' }, {
    postChange: defineHttpOperation('POST', '/change', async ({ body, headers, set, request }) => {
      const featureFailure = await accountCenterFeatureFailure(getAccountCenterConfig);
      if (featureFailure) {
        set.status = featureFailure.status;
        return publicPasswordChangeFailure(featureFailure);
      }
      const parsed = parsePasswordChangeInput(body);
      if (isPasswordChangeFailure(parsed)) {
        set.status = parsed.status;
        return publicPasswordChangeFailure(parsed);
      }

      const ip = requestIp(headers);
      if (!consumeLimit(ip, parsed.email)) {
        set.status = 429;
        return { success: false, error: { code: 'too_many_attempts', message: 'Too many attempts. Please try again later.' } };
      }

      const policy = await authoritativePasswordPolicy(getAuthConfig);
      if (!policy.ok) {
        set.status = policy.status;
        return publicPasswordChangeFailure(policy);
      }
      const policyFailure = passwordPolicyFailure(parsed, policy.policy);
      if (policyFailure) {
        set.status = policyFailure.status;
        return publicPasswordChangeFailure(policyFailure);
      }

      const accessToken = bearerToken(headers);
      const result = await changePassword(
        readAccountNormalization('password', request, parsed),
        { accessToken, headers },
      );
      if (!result.ok) {
        set.status = result.status;
        return publicPasswordChangeFailure(result);
      }

      await dispatchEventBestEffort('user.password_changed', {
        email: parsed.email,
      });

      return accountOutput('password', { success: true, status: 'password_changed' });
    }, accountContract('password', {
      detail: { summary: 'Change password with an authenticated FerrisKey OIDC session', tags: ['Public', 'Account Center'] },
    })),
  });
}

export const publicAccountPasswordRoutes = createPublicAccountPasswordRoutes();
