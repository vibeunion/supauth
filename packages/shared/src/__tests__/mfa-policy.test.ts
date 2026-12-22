import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_MFA_MAX_ENROLLED_FACTORS,
  DEFAULT_MFA_POLICY_MODE,
  MfaConfigResponseSchema,
  PublicMfaConfigSchema,
  UpdateMfaConfigInputSchema,
  buildPublicMfaConfig,
  readMfaFactorFlags,
  readMfaMaxEnrolledFactors,
  readMfaPolicy,
} from '../mfa-policy.js';
import { decodeSchema, type Static } from '../schema.js';
import { tenantConfigurationValues } from '../sdk-models.js';

describe('MFA policy and configuration contracts', () => {
  test('defaults to off/disabled when no stored record or upstream config exists', () => {
    expect(DEFAULT_MFA_POLICY_MODE).toBe('off');
    expect(DEFAULT_MFA_MAX_ENROLLED_FACTORS).toBe(10);
    expect(readMfaPolicy(null)).toEqual({
      mode: 'off',
      prompt_trigger: 'sign_in_only',
      prompt_cooldown_days: 7,
      updated_at: null,
    });
    expect(readMfaPolicy({ enabled: false, value: { mode: 'prompt_only' } }).mode).toBe('off');
    expect(readMfaPolicy({ value: { mode: 'unknown-mode' } }).mode).toBe('off');
    expect(readMfaFactorFlags({})).toEqual({
      totp: { enroll_enabled: false, verify_enabled: false },
      phone: { enroll_enabled: false, verify_enabled: false },
    });
    expect(readMfaMaxEnrolledFactors({})).toBe(10);
    expect(readMfaMaxEnrolledFactors({ mfa_max_enrolled_factors: 4 })).toBe(4);
    expect(readMfaMaxEnrolledFactors({ mfa_max_enrolled_factors: '9' })).toBe(10);
  });

  test('reads enabled policy modes and factor switches from stored records', () => {
    expect(readMfaPolicy({ enabled: true, value: { mode: 'user_controlled' } })).toMatchObject({
      mode: 'user_controlled',
    });
    expect(readMfaPolicy({ value: { mode: 'organization_required' }, updatedAt: '2026-09-08T00:00:00.000Z' })).toEqual({
      mode: 'organization_required',
      prompt_trigger: 'sign_in_only',
      prompt_cooldown_days: 7,
      updated_at: '2026-09-08T00:00:00.000Z',
    });
    expect(readMfaPolicy({
      enabled: true,
      value: {
        mode: 'prompt_only',
        prompt_trigger: 'sign_in_and_sign_up',
        prompt_cooldown_days: 0,
      },
    })).toMatchObject({
      mode: 'prompt_only',
      prompt_trigger: 'sign_in_and_sign_up',
      prompt_cooldown_days: 0,
    });
    expect(readMfaPolicy({ value: { mode: 'prompt_only', prompt_trigger: 'unknown', prompt_cooldown_days: 999 } })).toMatchObject({
      mode: 'prompt_only',
      prompt_trigger: 'sign_in_only',
      prompt_cooldown_days: 7,
    });
    expect(readMfaFactorFlags({
      mfa_totp_enroll_enabled: true,
      mfa_totp_verify_enabled: true,
      mfa_phone_enroll_enabled: true,
    })).toEqual({
      totp: { enroll_enabled: true, verify_enabled: true },
      phone: { enroll_enabled: true, verify_enabled: false },
    });
  });

  test('accepts only declared MFA config input fields and rejects unsupported shapes', () => {
    expect(decodeSchema(UpdateMfaConfigInputSchema, { policy: { mode: 'off' } })).toEqual({
      policy: { mode: 'off' },
    });
    expect(decodeSchema(UpdateMfaConfigInputSchema, {
      policy: {
        mode: 'prompt_only',
        prompt_trigger: 'sign_in_and_sign_up',
        prompt_cooldown_days: 0,
      },
    })).toEqual({
      policy: {
        mode: 'prompt_only',
        prompt_trigger: 'sign_in_and_sign_up',
        prompt_cooldown_days: 0,
      },
    });
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, {
      policy: { mode: 'prompt_only', prompt_trigger: 'unknown' },
    })).toThrow();
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, {
      policy: { mode: 'prompt_only', prompt_cooldown_days: 366 },
    })).toThrow();
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, {
      policy: { mode: 'prompt_only', prompt_cooldown_days: 1.5 },
    })).toThrow();
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, {})).toThrow();
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, { policy: { mode: 'mandatory' } })).toThrow();
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, { max_enrolled_factors: 0 })).toThrow();
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, { max_enrolled_factors: 21 })).toThrow();
    expect(() => decodeSchema(UpdateMfaConfigInputSchema, { unknown: true })).toThrow();
  });

  test('builds non-sensitive public MFA metadata with default-off values', () => {
    expect(buildPublicMfaConfig({}, null)).toEqual({
      policy_mode: 'off',
      prompt_trigger: 'sign_in_only',
      prompt_cooldown_days: 7,
      totp_enroll_enabled: false,
      totp_verify_enabled: false,
      phone_enroll_enabled: false,
      phone_verify_enabled: false,
      max_enrolled_factors: 10,
    });
    expect(buildPublicMfaConfig(
      {
        mfa_totp_enroll_enabled: true,
        mfa_totp_verify_enabled: true,
        mfa_phone_enroll_enabled: true,
        mfa_phone_verify_enabled: true,
        mfa_max_enrolled_factors: 4,
      },
      {
        enabled: true,
        value: {
          mode: 'prompt_only',
          prompt_trigger: 'sign_in_and_sign_up',
          prompt_cooldown_days: 0,
        },
      },
    )).toEqual({
      policy_mode: 'prompt_only',
      prompt_trigger: 'sign_in_and_sign_up',
      prompt_cooldown_days: 0,
      totp_enroll_enabled: true,
      totp_verify_enabled: true,
      phone_enroll_enabled: true,
      phone_verify_enabled: true,
      max_enrolled_factors: 4,
    });
    expect(decodeSchema(PublicMfaConfigSchema, {
      policy_mode: 'prompt_only',
      prompt_trigger: 'sign_in_and_sign_up',
      prompt_cooldown_days: 0,
      totp_enroll_enabled: true,
      totp_verify_enabled: false,
      phone_enroll_enabled: true,
      phone_verify_enabled: false,
      max_enrolled_factors: 10,
    })).toEqual({
      policy_mode: 'prompt_only',
      prompt_trigger: 'sign_in_and_sign_up',
      prompt_cooldown_days: 0,
      totp_enroll_enabled: true,
      totp_verify_enabled: false,
      phone_enroll_enabled: true,
      phone_verify_enabled: false,
      max_enrolled_factors: 10,
    });
    expect(() => decodeSchema(PublicMfaConfigSchema, {
      policy_mode: 'mandatory',
      prompt_trigger: 'sign_in_only',
      prompt_cooldown_days: 7,
      totp_enroll_enabled: false,
      totp_verify_enabled: false,
      phone_enroll_enabled: false,
      phone_verify_enabled: false,
      max_enrolled_factors: 10,
    })).toThrow();
  });

  test('tenant configuration registry includes the mfa_policy value schema', () => {
    expect(decodeSchema(tenantConfigurationValues.mfa_policy, { mode: 'prompt_only' })).toEqual({
      mode: 'prompt_only',
    });
    expect(decodeSchema(tenantConfigurationValues.mfa_policy, {
      mode: 'prompt_only',
      prompt_trigger: 'sign_in_and_sign_up',
      prompt_cooldown_days: 0,
    })).toMatchObject({
      prompt_trigger: 'sign_in_and_sign_up',
      prompt_cooldown_days: 0,
    });
    expect(() => decodeSchema(tenantConfigurationValues.mfa_policy, { mode: 'mandatory' })).toThrow();
  });

  test('response schema rejects enabled passkey or recovery-code claims', () => {
    const base = {
      factors: {
        totp: { enroll_enabled: false, verify_enabled: false },
        phone: { enroll_enabled: false, verify_enabled: false },
        device_authenticator: {
          available: false, enroll_enabled: false, verify_enabled: false,
          reason_code: 'gotrue_device_authenticator_ceremony_unavailable',
        },
        offline_codes: { available: false, reason_code: 'gotrue_offline_code_store_unavailable' },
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
      capabilities: [],
    } satisfies Static<typeof MfaConfigResponseSchema>;
    expect(decodeSchema(MfaConfigResponseSchema, base)).toEqual(base);
    expect(() => decodeSchema(MfaConfigResponseSchema, {
      ...base,
      factors: { ...base.factors, device_authenticator: { ...base.factors.device_authenticator, available: true } },
    })).toThrow();
  });
});
