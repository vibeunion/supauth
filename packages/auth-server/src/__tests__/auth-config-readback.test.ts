import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { GOTRUE_PASSWORD_CHARACTER_POLICIES } from '../utils/password-policy.js';
import { Elysia, operationTestPlugin } from './http-fixture.js';

process.env['SUPACLOUD_INTERNAL_API_URL'] = 'http://supacloud.internal';
process.env['SUPACLOUD_INTERNAL_TOKEN'] = 'test-token';
process.env['SUPAOAUTH_BFF_SIGNING_SECRET'] =
  'test-bff-signing-secret-32-characters';
process.env['SUPACLOUD_PROJECT_REF'] = 'test-project';
process.env['SUPACLOUD_RUNTIME_URL'] = 'http://runtime.internal';
process.env['SUPACLOUD_DATABASE_URL'] = 'postgres://test';
process.env['ADMIN_AUTH_MODE'] = 'token';
process.env.NODE_ENV = 'test';

const updateAuthConfig = mock(
  async (_requested: Record<string, unknown>) => ({}),
);
const completeAuthConfig = {
  enable_signup: true,
  disable_signup: false,
  enable_confirmations: true,
  external_anonymous_users_enabled: false,
  jwt_expiry: 3600,
  mfa_max_enrolled_factors: 10,
};
const getAuthConfig = mock(async (): Promise<Record<string, unknown>> => ({
  ...completeAuthConfig,
  password_min_length: 12,
  password_required_characters: '',
}));
const logAudit = mock(async () => ({}));

mock.module('../supacloud/adapter.js', () => ({
  SupaCloudApiError: class SupaCloudApiError extends Error {
    status = 500;
    body = '';
    path = '';
  },
  getSupaCloudAdapter: () => ({ updateAuthConfig, getAuthConfig }),
  isSupaCloudApiError: () => false,
}));

mock.module('../repositories/audit.js', () => ({ logAudit }));

const { observabilityMiddleware } = await import('../middleware/index.js');
const { authConfigRoutes } = await import('../routes/sign-in-experience.js');

const app = new Elysia()
  .use(observabilityMiddleware)
  .use(operationTestPlugin(authConfigRoutes));

function passwordPolicyRequest(
  requiredCharacters: string = GOTRUE_PASSWORD_CHARACTER_POLICIES.standard,
) {
  return new Request('http://localhost/v1/auth-config/', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      password_min_length: 12,
      password_required_characters: requiredCharacters,
    }),
  });
}

function patchRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/v1/auth-config/', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GoTrue auth configuration write-back consistency', () => {
  beforeEach(() => {
    updateAuthConfig.mockClear();
    getAuthConfig.mockClear();
    logAudit.mockClear();
    getAuthConfig.mockImplementation(async () => ({
      ...completeAuthConfig,
      password_min_length: 12,
      password_required_characters: '',
    }));
  });

  test('fails closed when the platform drops the requested character policy', async () => {
    const response = await app.handle(passwordPolicyRequest());

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      success: false,
      error: {
        code: 'runtime_config_mismatch',
        details: { fields: ['password_required_characters'] },
      },
    });
    expect(updateAuthConfig).toHaveBeenCalledTimes(1);
    expect(getAuthConfig).toHaveBeenCalledTimes(1);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test('returns the authoritative policy and audits only after matching read-back', async () => {
    getAuthConfig.mockImplementation(async () => ({
      ...completeAuthConfig,
      password_min_length: 12,
      password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.standard,
    }));

    const response = await app.handle(passwordPolicyRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      password_min_length: 12,
      password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.standard,
    });
    expect(logAudit).toHaveBeenCalledTimes(1);
  });

  test('accepts and reads back the exact strong GoTrue character policy', async () => {
    getAuthConfig.mockImplementation(async () => ({
      ...completeAuthConfig,
      password_min_length: 12,
      password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.strong,
    }));

    const response = await app.handle(
      passwordPolicyRequest(GOTRUE_PASSWORD_CHARACTER_POLICIES.strong),
    );

    expect(response.status).toBe(200);
    expect(updateAuthConfig).toHaveBeenCalledWith({
      password_min_length: 12,
      password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.strong,
    });
    expect(await response.json()).toMatchObject({
      password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.strong,
    });
    expect(GOTRUE_PASSWORD_CHARACTER_POLICIES.strong).toContain('\\\\');
    expect(logAudit).toHaveBeenCalledTimes(1);
  });

  test('rejects an unsupported character policy before writing GoTrue config', async () => {
    const response = await app.handle(
      passwordPolicyRequest('lower:upper:custom'),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'invalid_password_policy' },
    });
    expect(updateAuthConfig).not.toHaveBeenCalled();
    expect(getAuthConfig).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test('rejects malformed authoritative configuration without auditing or replaying the write', async () => {
    getAuthConfig.mockImplementation(async () => ({
      password_min_length: 12,
      password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.standard,
    }));
    const response = await app.handle(passwordPolicyRequest());
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_upstream_response' },
    });
    expect(updateAuthConfig).toHaveBeenCalledTimes(1);
    expect(getAuthConfig).toHaveBeenCalledTimes(1);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test('rejects malformed MFA switches and factor limits before writing', async () => {
    const nonBoolean = await app.handle(
      patchRequest({ mfa_totp_enroll_enabled: 'yes' }),
    );
    expect(nonBoolean.status).toBe(400);
    expect(await nonBoolean.json()).toMatchObject({
      error: { code: 'invalid_mfa_config' },
    });

    const outOfRange = await app.handle(
      patchRequest({ mfa_max_enrolled_factors: 21 }),
    );
    expect(outOfRange.status).toBe(400);
    expect(await outOfRange.json()).toMatchObject({
      error: { code: 'invalid_mfa_config' },
    });

    expect(updateAuthConfig).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test('fails closed when requesting unsupported passkey MFA switches', async () => {
    const response = await app.handle(
      patchRequest({ mfa_device_authenticator_enroll_enabled: true }),
    );
    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({
      error: {
        code: 'capability_unavailable',
        details: {
          capability: 'mfa_device_authenticator',
          reason_code: 'gotrue_device_authenticator_ceremony_unavailable',
        },
      },
    });
    expect(updateAuthConfig).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test('verifies GoTrue MFA switch read-back and treats absent flags as disabled', async () => {
    getAuthConfig.mockImplementation(async () => ({
      ...completeAuthConfig,
      password_min_length: 12,
      password_required_characters: '',
      mfa_totp_enroll_enabled: true,
    }));
    const accepted = await app.handle(
      patchRequest({ mfa_totp_enroll_enabled: true }),
    );
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({
      mfa_totp_enroll_enabled: true,
    });

    const disabled = await app.handle(
      patchRequest({ mfa_phone_enroll_enabled: false }),
    );
    expect(disabled.status).toBe(200);
    expect(logAudit).toHaveBeenCalledTimes(2);
  });

  test('fails closed when GoTrue drops a requested MFA switch', async () => {
    getAuthConfig.mockImplementation(async () => ({
      ...completeAuthConfig,
      password_min_length: 12,
      password_required_characters: '',
    }));
    const response = await app.handle(
      patchRequest({ mfa_totp_enroll_enabled: true }),
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: {
        code: 'runtime_config_mismatch',
        details: { fields: ['mfa_totp_enroll_enabled'] },
      },
    });
    expect(logAudit).not.toHaveBeenCalled();
  });
});
