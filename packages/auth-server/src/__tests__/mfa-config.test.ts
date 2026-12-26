import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { Elysia, operationTestPlugin } from './http-fixture.js';
import type { MfaConfigResponse } from '../../../shared/src/mfa-policy.js';

process.env['SUPACLOUD_INTERNAL_API_URL'] = 'http://supacloud.internal';
process.env['SUPACLOUD_INTERNAL_TOKEN'] = 'test-token';
process.env['SUPAOAUTH_BFF_SIGNING_SECRET'] =
  'test-bff-signing-secret-32-characters';
process.env['SUPACLOUD_PROJECT_REF'] = 'test-project';
process.env['SUPACLOUD_RUNTIME_URL'] = 'http://runtime.internal';
process.env['SUPACLOUD_DATABASE_URL'] = 'postgres://test';
process.env['ADMIN_AUTH_MODE'] = 'token';
process.env.NODE_ENV = 'test';

interface StoredRow {
  id: string;
  configType: string;
  key: string;
  value: Record<string, unknown>;
  enabled: boolean;
}

const rows = new Map<string, StoredRow>();
const getTenantConfig = mock(
  async (configType: string, key: string) =>
    rows.get(`${configType}:${key}`) ?? null,
);
const listTenantConfigs = mock(async (configType?: string) =>
  [...rows.values()].filter(
    (row) => !configType || row.configType === configType,
  ),
);
const upsertTenantConfig = mock(
  async (
    configType: string,
    key: string,
    input: { value?: Record<string, unknown>; enabled?: boolean },
  ) => {
    const row: StoredRow = {
      id: 'config-1',
      configType,
      key,
      value: input.value || {},
      enabled: input.enabled ?? true,
    };
    rows.set(`${configType}:${key}`, row);
    return row;
  },
);

const baseAuthConfig = {
  enable_signup: true,
  enable_confirmations: true,
  external_anonymous_users_enabled: false,
  jwt_expiry: 3600,
  password_min_length: 12,
  mfa_max_enrolled_factors: 10,
};

let runtimeAuthConfig: Record<string, unknown> = { ...baseAuthConfig };
const updateAuthConfig = mock(async (requested: Record<string, unknown>) => {
  runtimeAuthConfig = { ...runtimeAuthConfig, ...requested };
  return runtimeAuthConfig;
});
const getAuthConfig = mock(async () => runtimeAuthConfig);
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

mock.module('../repositories/tenant-config.js', () => ({
  listTenantConfigs,
  getTenantConfig,
  upsertTenantConfig,
  deleteTenantConfig: mock(async () => null),
}));

mock.module('../repositories/audit.js', () => ({ logAudit }));

const { observabilityMiddleware } = await import('../middleware/index.js');
const { mfaConfigRoutes } = await import('../routes/mfa-config.js');

const app = new Elysia()
  .use(observabilityMiddleware)
  .use(operationTestPlugin(mfaConfigRoutes));

function patchRequest(body: unknown) {
  return new Request('http://localhost/v1/mfa-config/', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('general MFA configuration routes', () => {
  beforeEach(() => {
    rows.clear();
    runtimeAuthConfig = { ...baseAuthConfig };
    delete process.env['ADMIN_SSO_REQUIRE_AAL2'];
    delete process.env['EDGEFN_SUPAUTH_ADMIN_SSO_REQUIRE_AAL2'];
    updateAuthConfig.mockClear();
    getAuthConfig.mockClear();
    listTenantConfigs.mockClear();
    logAudit.mockClear();
  });

  test('GET reports every configurable option as disabled by default', async () => {
    const response = await app.handle(
      new Request('http://localhost/v1/mfa-config/'),
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as MfaConfigResponse;
    expect(payload).toMatchObject({
      factors: {
        totp: { enroll_enabled: false, verify_enabled: false },
        phone: { enroll_enabled: false, verify_enabled: false },
        device_authenticator: {
          available: false,
          enroll_enabled: false,
          verify_enabled: false,
          reason_code: 'gotrue_device_authenticator_ceremony_unavailable',
        },
        offline_codes: {
          available: false,
          reason_code: 'gotrue_offline_code_store_unavailable',
        },
      },
      max_enrolled_factors: 10,
      policy: {
        mode: 'off',
        prompt_trigger: 'sign_in_only',
        prompt_cooldown_days: 7,
        enforcement: 'hosted_prompt_only',
        enforced_by: 'application_aal_claim',
        updated_at: null,
      },
      account_center: { mfa_enabled: false },
      runtime_status: {
        admin_sso_require_aal2: false,
        organizations_requiring_mfa_count: 0,
      },
    });
    expect(payload.capabilities).toContainEqual({
      capability: 'mfa_global_mandatory',
      available: false,
      source: 'gotrue',
      reason_code: 'gotrue_mfa_requirement_unavailable',
    });
    expect(payload.capabilities).toContainEqual({
      capability: 'mfa_totp',
      available: true,
      source: 'gotrue',
      reason_code: null,
    });
  });

  test('GET reads GoTrue factors, stored policy, and Account Center linkage', async () => {
    runtimeAuthConfig = {
      ...baseAuthConfig,
      mfa_totp_enroll_enabled: true,
      mfa_totp_verify_enabled: true,
      mfa_phone_enroll_enabled: true,
      mfa_max_enrolled_factors: 4,
    };
    rows.set('mfa_policy:default', {
      id: 'policy-1',
      configType: 'mfa_policy',
      key: 'default',
      value: { mode: 'prompt_only' },
      enabled: true,
    });
    rows.set('account_center:default', {
      id: 'account-1',
      configType: 'account_center',
      key: 'default',
      value: {
        enabled: true,
        security: {
          password_change: true,
          mfa: true,
          email_change: false,
          phone_change: false,
        },
      },
      enabled: true,
    });

    const response = await app.handle(
      new Request('http://localhost/v1/mfa-config/'),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      factors: {
        totp: { enroll_enabled: true, verify_enabled: true },
        phone: { enroll_enabled: true, verify_enabled: false },
      },
      max_enrolled_factors: 4,
      policy: { mode: 'prompt_only' },
      account_center: { mfa_enabled: true },
    });
  });

  test('PATCH writes GoTrue factor switches, verifies read-back, and audits', async () => {
    const response = await app.handle(
      patchRequest({
        factors: { totp: { enroll_enabled: true, verify_enabled: true } },
        max_enrolled_factors: 6,
      }),
    );

    expect(response.status).toBe(200);
    expect(updateAuthConfig).toHaveBeenCalledWith({
      mfa_totp_enroll_enabled: true,
      mfa_totp_verify_enabled: true,
      mfa_max_enrolled_factors: 6,
    });
    expect(await response.json()).toMatchObject({
      factors: { totp: { enroll_enabled: true, verify_enabled: true } },
      max_enrolled_factors: 6,
    });
    expect(logAudit).toHaveBeenCalledTimes(1);
  });

  test('PATCH rejects verify without enroll against the effective state', async () => {
    const response = await app.handle(
      patchRequest({
        factors: { totp: { verify_enabled: true, enroll_enabled: false } },
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_mfa_config' },
    });
    expect(updateAuthConfig).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test('PATCH fails closed for passkey and recovery-code capabilities', async () => {
    const passkeyResponse = await app.handle(
      patchRequest({
        factors: { device_authenticator: { enroll_enabled: true } },
      }),
    );
    expect(passkeyResponse.status).toBe(501);
    expect(await passkeyResponse.json()).toMatchObject({
      error: {
        code: 'capability_unavailable',
        details: {
          capability: 'mfa_device_authenticator',
          reason_code: 'gotrue_device_authenticator_ceremony_unavailable',
        },
      },
    });

    const recoveryResponse = await app.handle(
      patchRequest({
        factors: { offline_codes: { enabled: true } },
      }),
    );
    expect(recoveryResponse.status).toBe(501);
    expect(await recoveryResponse.json()).toMatchObject({
      error: {
        code: 'capability_unavailable',
        details: { capability: 'mfa_offline_codes' },
      },
    });
    expect(updateAuthConfig).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test('PATCH stores the declared policy mode with default-off semantics', async () => {
    const response = await app.handle(
      patchRequest({ policy: { mode: 'organization_required' } }),
    );

    expect(response.status).toBe(200);
    expect(rows.get('mfa_policy:default')).toMatchObject({
      enabled: true,
      value: {
        mode: 'organization_required',
        prompt_trigger: 'sign_in_only',
        prompt_cooldown_days: 7,
      },
    });
    expect(await response.json()).toMatchObject({
      policy: {
        mode: 'organization_required',
        prompt_trigger: 'sign_in_only',
        prompt_cooldown_days: 7,
      },
    });

    const offResponse = await app.handle(
      patchRequest({ policy: { mode: 'off' } }),
    );
    expect(offResponse.status).toBe(200);
    expect(rows.get('mfa_policy:default')).toMatchObject({
      enabled: false,
      value: {
        mode: 'off',
        prompt_trigger: 'sign_in_only',
        prompt_cooldown_days: 7,
      },
    });
    expect(await offResponse.json()).toMatchObject({ policy: { mode: 'off' } });
  });

  test('PATCH persists prompt trigger and cooldown days while preserving old fields', async () => {
    const response = await app.handle(
      patchRequest({
        policy: {
          mode: 'prompt_only',
          prompt_trigger: 'sign_in_and_sign_up',
          prompt_cooldown_days: 0,
        },
      }),
    );
    expect(response.status).toBe(200);
    expect(rows.get('mfa_policy:default')).toMatchObject({
      enabled: true,
      value: {
        mode: 'prompt_only',
        prompt_trigger: 'sign_in_and_sign_up',
        prompt_cooldown_days: 0,
      },
    });
    expect(await response.json()).toMatchObject({
      policy: {
        mode: 'prompt_only',
        prompt_trigger: 'sign_in_and_sign_up',
        prompt_cooldown_days: 0,
      },
    });

    // Backward-compatible patch that omits prompt fields keeps stored values.
    const modeOnly = await app.handle(
      patchRequest({ policy: { mode: 'prompt_only' } }),
    );
    expect(modeOnly.status).toBe(200);
    expect(rows.get('mfa_policy:default')).toMatchObject({
      value: {
        mode: 'prompt_only',
        prompt_trigger: 'sign_in_and_sign_up',
        prompt_cooldown_days: 0,
      },
    });

    for (const invalid of [
      { policy: { mode: 'prompt_only', prompt_trigger: 'always' } },
      { policy: { mode: 'prompt_only', prompt_cooldown_days: 366 } },
      { policy: { mode: 'prompt_only', prompt_cooldown_days: -1 } },
    ]) {
      const rejected = await app.handle(patchRequest(invalid));
      expect(rejected.status).toBe(400);
    }
  });

  test('PATCH links the Account Center MFA module without dropping other modules', async () => {
    rows.set('account_center:default', {
      id: 'account-1',
      configType: 'account_center',
      key: 'default',
      value: {
        enabled: true,
        profile: { edit_mode: 'editable', fields: ['name', 'email'] },
        security: {
          password_change: true,
          mfa: false,
          email_change: true,
          phone_change: false,
        },
        grants: { enabled: true },
        identities: { enabled: false },
        delete_account: { enabled: false, url: null },
      },
      enabled: true,
    });

    const response = await app.handle(
      patchRequest({ account_center: { mfa_enabled: true } }),
    );

    expect(response.status).toBe(200);
    expect(rows.get('account_center:default')?.value).toMatchObject({
      enabled: true,
      profile: { edit_mode: 'editable', fields: ['name', 'email'] },
      security: {
        password_change: true,
        mfa: true,
        email_change: true,
        phone_change: false,
      },
      grants: { enabled: true },
    });
    expect(await response.json()).toMatchObject({
      account_center: { mfa_enabled: true },
    });
    expect(logAudit).toHaveBeenCalledTimes(1);
  });

  test('PATCH fails closed when GoTrue read-back drops a requested factor switch', async () => {
    updateAuthConfig.mockImplementationOnce(async () => {
      // Simulate a platform that accepts the write but does not persist it.
      return runtimeAuthConfig;
    });

    const response = await app.handle(
      patchRequest({
        factors: { totp: { enroll_enabled: true } },
      }),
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

  test('GET reports read-only runtime status for admin SSO and organization MFA policies', async () => {
    rows.set('organization_mfa_policy:org-one', {
      id: 'org-policy-1',
      configType: 'organization_mfa_policy',
      key: 'org-one',
      value: { require_mfa: true },
      enabled: true,
    });
    rows.set('organization_mfa_policy:org-two', {
      id: 'org-policy-2',
      configType: 'organization_mfa_policy',
      key: 'org-two',
      value: { require_mfa: false },
      enabled: true,
    });
    rows.set('organization_mfa_policy:org-three', {
      id: 'org-policy-3',
      configType: 'organization_mfa_policy',
      key: 'org-three',
      value: { require_mfa: true },
      enabled: false,
    });
    process.env['ADMIN_SSO_REQUIRE_AAL2'] = 'true';

    const response = await app.handle(
      new Request('http://localhost/v1/mfa-config/'),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      runtime_status: {
        admin_sso_require_aal2: true,
        organizations_requiring_mfa_count: 1,
      },
    });
    expect(listTenantConfigs).toHaveBeenCalledWith('organization_mfa_policy');

    process.env['EDGEFN_SUPAUTH_ADMIN_SSO_REQUIRE_AAL2'] = 'false';
    const overridden = await app.handle(
      new Request('http://localhost/v1/mfa-config/'),
    );
    expect(await overridden.json()).toMatchObject({
      runtime_status: { admin_sso_require_aal2: false },
    });
  });

  test('PATCH rejects invalid factor limits and empty bodies before writing', async () => {
    const tooMany = await app.handle(
      patchRequest({ max_enrolled_factors: 21 }),
    );
    expect(tooMany.status).toBe(400);
    const empty = await app.handle(patchRequest({}));
    expect(empty.status).toBe(400);
    expect(updateAuthConfig).not.toHaveBeenCalled();
  });
});
