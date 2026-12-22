import type { AdminEndpointInput, AdminEndpointResult } from "@supauth/shared";

export type MfaPolicyMode = AdminEndpointResult<"getMfaConfig">["policy"]["mode"];
export type MfaPromptTrigger = AdminEndpointResult<"getMfaConfig">["policy"]["prompt_trigger"];
export type MfaConfigUpdateBody = AdminEndpointInput<"updateMfaConfig">["body"];

export interface MfaFormState {
  totp_enroll: boolean;
  totp_verify: boolean;
  phone_enroll: boolean;
  phone_verify: boolean;
  policy_mode: MfaPolicyMode;
  prompt_trigger: MfaPromptTrigger;
  prompt_cooldown_days: number;
  account_center_mfa: boolean;
  max_factors: number;
}

// Every configurable option defaults to disabled/off for backward compatibility.
export const DEFAULT_MFA_FORM: Readonly<MfaFormState> = Object.freeze({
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

export function normalizeMfaFactorLimit(rawLimit: unknown): number {
  const parsedLimit = Number(rawLimit);
  if (!Number.isFinite(parsedLimit)) return 1;
  return Math.min(20, Math.max(1, Math.trunc(parsedLimit)));
}

export function normalizeMfaPromptCooldownDays(rawDays: unknown): number {
  const parsedDays = Number(rawDays);
  if (!Number.isFinite(parsedDays)) return 7;
  return Math.min(365, Math.max(0, Math.trunc(parsedDays)));
}

export function normalizeMfaPromptTrigger(rawTrigger: unknown): MfaPromptTrigger {
  return rawTrigger === "sign_in_and_sign_up" ? "sign_in_and_sign_up" : "sign_in_only";
}

export function mfaFormFromConfig(
  config: AdminEndpointResult<"getMfaConfig">,
): MfaFormState {
  return {
    totp_enroll: config.factors.totp.enroll_enabled === true,
    totp_verify: config.factors.totp.verify_enabled === true,
    phone_enroll: config.factors.phone.enroll_enabled === true,
    phone_verify: config.factors.phone.verify_enabled === true,
    policy_mode: config.policy.mode,
    prompt_trigger: normalizeMfaPromptTrigger(config.policy.prompt_trigger),
    prompt_cooldown_days: normalizeMfaPromptCooldownDays(config.policy.prompt_cooldown_days),
    account_center_mfa: config.account_center.mfa_enabled === true,
    max_factors: normalizeMfaFactorLimit(config.max_enrolled_factors),
  };
}

// Disabling enrollment always disables verification for the same factor.
export function withTotpEnroll(form: MfaFormState, enabled: boolean): MfaFormState {
  return {
    ...form,
    totp_enroll: enabled,
    totp_verify: enabled ? form.totp_verify : false,
  };
}

export function withTotpVerify(form: MfaFormState, enabled: boolean): MfaFormState {
  return {
    ...form,
    totp_verify: enabled,
    totp_enroll: enabled ? true : form.totp_enroll,
  };
}

export function withPhoneEnroll(form: MfaFormState, enabled: boolean): MfaFormState {
  return {
    ...form,
    phone_enroll: enabled,
    phone_verify: enabled ? form.phone_verify : false,
  };
}

export function withPhoneVerify(form: MfaFormState, enabled: boolean): MfaFormState {
  return {
    ...form,
    phone_verify: enabled,
    phone_enroll: enabled ? true : form.phone_enroll,
  };
}

export function buildMfaConfigUpdateBody(form: MfaFormState): MfaConfigUpdateBody {
  return {
    factors: {
      totp: {
        enroll_enabled: form.totp_enroll,
        verify_enabled: form.totp_enroll && form.totp_verify,
      },
      phone: {
        enroll_enabled: form.phone_enroll,
        verify_enabled: form.phone_enroll && form.phone_verify,
      },
    },
    max_enrolled_factors: normalizeMfaFactorLimit(form.max_factors),
    policy: {
      mode: form.policy_mode,
      prompt_trigger: normalizeMfaPromptTrigger(form.prompt_trigger),
      prompt_cooldown_days: normalizeMfaPromptCooldownDays(form.prompt_cooldown_days),
    },
    account_center: { mfa_enabled: form.account_center_mfa },
  };
}
