import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MFA_FORM,
  buildMfaConfigUpdateBody,
  mfaFormFromConfig,
  normalizeMfaFactorLimit,
  normalizeMfaPromptCooldownDays,
  normalizeMfaPromptTrigger,
  withPhoneEnroll,
  withPhoneVerify,
  withTotpEnroll,
  withTotpVerify,
} from "./mfa-config-form.js";

describe("MFA configuration form helpers", () => {
  test("defaults every switch and the account center module to off", () => {
    expect(DEFAULT_MFA_FORM).toEqual({
      totp_enroll: false,
      totp_verify: false,
      phone_enroll: false,
      phone_verify: false,
      policy_mode: "off",
      prompt_trigger: "sign_in_only",
      prompt_cooldown_days: 7,
      account_center_mfa: false,
      max_factors: 10,
    });
    expect(buildMfaConfigUpdateBody(DEFAULT_MFA_FORM)).toEqual({
      factors: {
        totp: { enroll_enabled: false, verify_enabled: false },
        phone: { enroll_enabled: false, verify_enabled: false },
      },
      max_enrolled_factors: 10,
      policy: {
        mode: "off",
        prompt_trigger: "sign_in_only",
        prompt_cooldown_days: 7,
      },
      account_center: { mfa_enabled: false },
    });
  });

  test("disabling enrollment turns off verification for the same factor", () => {
    const enabled = withTotpVerify(withTotpEnroll(DEFAULT_MFA_FORM, true), true);
    expect(enabled).toMatchObject({ totp_enroll: true, totp_verify: true });

    const disabled = withTotpEnroll(enabled, false);
    expect(disabled).toMatchObject({ totp_enroll: false, totp_verify: false });

    const phoneEnabled = withPhoneVerify(withPhoneEnroll(DEFAULT_MFA_FORM, true), true);
    expect(phoneEnabled).toMatchObject({ phone_enroll: true, phone_verify: true });
    expect(withPhoneEnroll(phoneEnabled, false)).toMatchObject({
      phone_enroll: false,
      phone_verify: false,
    });
  });

  test("enabling verification also enables enrollment", () => {
    expect(withTotpVerify(DEFAULT_MFA_FORM, true)).toMatchObject({
      totp_enroll: true,
      totp_verify: true,
    });
    expect(withPhoneVerify(DEFAULT_MFA_FORM, true)).toMatchObject({
      phone_enroll: true,
      phone_verify: true,
    });
  });

  test("clamps factor limits to 1-20", () => {
    expect(normalizeMfaFactorLimit(0)).toBe(1);
    expect(normalizeMfaFactorLimit(21)).toBe(20);
    expect(normalizeMfaFactorLimit("7")).toBe(7);
    expect(normalizeMfaFactorLimit("not-a-number")).toBe(1);
  });

  test("clamps prompt cooldown days to 0-365 and normalizes prompt trigger", () => {
    expect(normalizeMfaPromptCooldownDays(-1)).toBe(0);
    expect(normalizeMfaPromptCooldownDays(0)).toBe(0);
    expect(normalizeMfaPromptCooldownDays(366)).toBe(365);
    expect(normalizeMfaPromptCooldownDays("14")).toBe(14);
    expect(normalizeMfaPromptCooldownDays("not-a-number")).toBe(7);
    expect(normalizeMfaPromptTrigger("sign_in_and_sign_up")).toBe("sign_in_and_sign_up");
    expect(normalizeMfaPromptTrigger("unknown")).toBe("sign_in_only");
  });

  test("maps authoritative config responses and never sends verify without enroll", () => {
    const form = mfaFormFromConfig({
      factors: {
        totp: { enroll_enabled: true, verify_enabled: true },
        phone: { enroll_enabled: false, verify_enabled: false },
        device_authenticator: {
          available: false,
          enroll_enabled: false,
          verify_enabled: false,
          reason_code: "gotrue_device_authenticator_ceremony_unavailable",
        },
        offline_codes: {
          available: false,
          reason_code: "gotrue_offline_code_store_unavailable",
        },
      },
      max_enrolled_factors: 4,
      policy: {
        mode: "organization_required",
        prompt_trigger: "sign_in_and_sign_up",
        prompt_cooldown_days: 0,
        enforcement: "hosted_prompt_only",
        enforced_by: "application_aal_claim",
        updated_at: null,
      },
      account_center: { mfa_enabled: true },
      runtime_status: {
        admin_sso_require_aal2: false,
        organizations_requiring_mfa_count: 0,
      },
      capabilities: [],
    });
    expect(form).toEqual({
      totp_enroll: true,
      totp_verify: true,
      phone_enroll: false,
      phone_verify: false,
      policy_mode: "organization_required",
      prompt_trigger: "sign_in_and_sign_up",
      prompt_cooldown_days: 0,
      account_center_mfa: true,
      max_factors: 4,
    });
    expect(buildMfaConfigUpdateBody(form).factors?.phone).toEqual({
      enroll_enabled: false,
      verify_enabled: false,
    });
  });
});
