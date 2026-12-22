import { Type, type Static } from './schema.js';

// Control-plane MFA configuration types. Credentials and ceremonies stay in GoTrue.
export const MFA_POLICY_CONFIG_TYPE = 'mfa_policy';
export const MFA_POLICY_CONFIG_KEY = 'default';

export const MfaPolicyModeSchema = Type.Union([
  Type.Literal('off'),
  Type.Literal('user_controlled'),
  Type.Literal('prompt_only'),
  Type.Literal('organization_required'),
]);
export type MfaPolicyMode = Static<typeof MfaPolicyModeSchema>;

export const MfaPromptTriggerSchema = Type.Union([
  Type.Literal('sign_in_only'),
  Type.Literal('sign_in_and_sign_up'),
]);
export type MfaPromptTrigger = Static<typeof MfaPromptTriggerSchema>;

export const DEFAULT_MFA_POLICY_MODE: MfaPolicyMode = 'off';
export const DEFAULT_MFA_PROMPT_TRIGGER: MfaPromptTrigger = 'sign_in_only';
export const DEFAULT_MFA_PROMPT_COOLDOWN_DAYS = 7;
export const MFA_PROMPT_COOLDOWN_DAYS_LIMIT = 365;
export const DEFAULT_MFA_MAX_ENROLLED_FACTORS = 10;
export const MFA_MAX_ENROLLED_FACTORS_LIMIT = 20;

// GoTrue auth config keys that back each configurable MFA factor.
export const MFA_FACTOR_AUTH_CONFIG_KEYS = {
  totpEnroll: 'mfa_totp_enroll_enabled',
  totpVerify: 'mfa_totp_verify_enabled',
  phoneEnroll: 'mfa_phone_enroll_enabled',
  phoneVerify: 'mfa_phone_verify_enabled',
  maxEnrolledFactors: 'mfa_max_enrolled_factors',
} as const;

// Fail-closed capability reasons for ceremonies GoTrue does not expose here.
export const MFA_UNSUPPORTED_CAPABILITY_REASONS = {
  deviceAuthenticator: 'gotrue_device_authenticator_ceremony_unavailable',
  offlineCodes: 'gotrue_offline_code_store_unavailable',
  globalMandatory: 'gotrue_mfa_requirement_unavailable',
} as const;

export const MfaPolicySchema = Type.Object({
  mode: MfaPolicyModeSchema,
  prompt_trigger: MfaPromptTriggerSchema,
  prompt_cooldown_days: Type.Integer({ minimum: 0, maximum: MFA_PROMPT_COOLDOWN_DAYS_LIMIT }),
  updated_at: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});
export type MfaPolicy = Static<typeof MfaPolicySchema>;

// Backward-compatible policy input: older clients only send `mode`.
export const MfaPolicyConfigSchema = Type.Object({
  mode: MfaPolicyModeSchema,
  prompt_trigger: Type.Optional(MfaPromptTriggerSchema),
  prompt_cooldown_days: Type.Optional(Type.Integer({
    minimum: 0,
    maximum: MFA_PROMPT_COOLDOWN_DAYS_LIMIT,
  })),
}, { additionalProperties: false });
export type MfaPolicyConfig = Static<typeof MfaPolicyConfigSchema>;

export const UpdateMfaPolicyInputSchema = Type.Object({
  mode: MfaPolicyModeSchema,
}, { additionalProperties: false });
export type UpdateMfaPolicyInput = Static<typeof UpdateMfaPolicyInputSchema>;

const mfaFactorSwitchSchema = Type.Object({
  enroll_enabled: Type.Optional(Type.Boolean()),
  verify_enabled: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

export const UpdateMfaConfigInputSchema = Type.Object({
  factors: Type.Optional(Type.Object({
    totp: Type.Optional(mfaFactorSwitchSchema),
    phone: Type.Optional(mfaFactorSwitchSchema),
    device_authenticator: Type.Optional(mfaFactorSwitchSchema),
    offline_codes: Type.Optional(Type.Object({
      enabled: Type.Optional(Type.Boolean()),
    }, { additionalProperties: false })),
  }, { additionalProperties: false })),
  max_enrolled_factors: Type.Optional(Type.Integer({
    minimum: 1,
    maximum: MFA_MAX_ENROLLED_FACTORS_LIMIT,
  })),
  policy: Type.Optional(MfaPolicyConfigSchema),
  account_center: Type.Optional(Type.Object({ mfa_enabled: Type.Boolean() }, { additionalProperties: false })),
}, { additionalProperties: false, minProperties: 1 });
export type UpdateMfaConfigInput = Static<typeof UpdateMfaConfigInputSchema>;

export const MfaFactorSwitchesSchema = Type.Object({
  enroll_enabled: Type.Boolean(),
  verify_enabled: Type.Boolean(),
});

export const MfaConfigCapabilitySchema = Type.Object({
  capability: Type.String(),
  available: Type.Boolean(),
  source: Type.Literal('gotrue'),
  reason_code: Type.Union([Type.String(), Type.Null()]),
});
export type MfaConfigCapability = Static<typeof MfaConfigCapabilitySchema>;

export const MfaConfigResponseSchema = Type.Object({
  factors: Type.Object({
    totp: MfaFactorSwitchesSchema,
    phone: MfaFactorSwitchesSchema,
    device_authenticator: Type.Object({
      available: Type.Literal(false),
      enroll_enabled: Type.Literal(false),
      verify_enabled: Type.Literal(false),
      reason_code: Type.Literal(MFA_UNSUPPORTED_CAPABILITY_REASONS.deviceAuthenticator),
    }),
    offline_codes: Type.Object({
      available: Type.Literal(false),
      reason_code: Type.Literal(MFA_UNSUPPORTED_CAPABILITY_REASONS.offlineCodes),
    }),
  }),
  max_enrolled_factors: Type.Integer({ minimum: 1, maximum: 100 }),
  policy: Type.Object({
    mode: MfaPolicyModeSchema,
    prompt_trigger: MfaPromptTriggerSchema,
    prompt_cooldown_days: Type.Integer({ minimum: 0, maximum: MFA_PROMPT_COOLDOWN_DAYS_LIMIT }),
    // SupaOAuth records the declared policy; applications must check the JWT aal claim.
    enforcement: Type.Literal('hosted_prompt_only'),
    enforced_by: Type.Literal('application_aal_claim'),
    updated_at: Type.Union([Type.String(), Type.Null()]),
  }),
  account_center: Type.Object({ mfa_enabled: Type.Boolean() }),
  runtime_status: Type.Object({
    admin_sso_require_aal2: Type.Boolean(),
    organizations_requiring_mfa_count: Type.Integer({ minimum: 0 }),
  }),
  capabilities: Type.Array(MfaConfigCapabilitySchema),
});
export type MfaConfigResponse = Static<typeof MfaConfigResponseSchema>;

export const MfaRuntimeStatusSchema = MfaConfigResponseSchema.properties.runtime_status;
export type MfaRuntimeStatus = Static<typeof MfaRuntimeStatusSchema>;

/** Input schema for the stored `mfa_policy` tenant config value. */
export const StoredMfaPolicyValueSchema = Type.Object({
  mode: MfaPolicyModeSchema,
  prompt_trigger: Type.Optional(MfaPromptTriggerSchema),
  prompt_cooldown_days: Type.Optional(Type.Integer({
    minimum: 0,
    maximum: MFA_PROMPT_COOLDOWN_DAYS_LIMIT,
  })),
});

// Non-sensitive MFA metadata exposed on the public sign-in experience payload.
export const PublicMfaConfigSchema = Type.Object({
  policy_mode: MfaPolicyModeSchema,
  prompt_trigger: MfaPromptTriggerSchema,
  prompt_cooldown_days: Type.Integer({ minimum: 0, maximum: MFA_PROMPT_COOLDOWN_DAYS_LIMIT }),
  totp_enroll_enabled: Type.Boolean(),
  totp_verify_enabled: Type.Boolean(),
  phone_enroll_enabled: Type.Boolean(),
  phone_verify_enabled: Type.Boolean(),
  max_enrolled_factors: Type.Integer({ minimum: 1, maximum: 100 }),
});
export type PublicMfaConfig = Static<typeof PublicMfaConfigSchema>;

/** Builds the public MFA metadata; absent upstream switches mean disabled. */
export function buildPublicMfaConfig(authConfig: unknown, policyRecord: unknown): PublicMfaConfig {
  const flags = readMfaFactorFlags(authConfig);
  const policy = readMfaPolicy(policyRecord);
  return {
    policy_mode: policy.mode,
    prompt_trigger: policy.prompt_trigger,
    prompt_cooldown_days: policy.prompt_cooldown_days,
    totp_enroll_enabled: flags.totp.enroll_enabled,
    totp_verify_enabled: flags.totp.verify_enabled,
    phone_enroll_enabled: flags.phone.enroll_enabled,
    phone_verify_enabled: flags.phone.verify_enabled,
    max_enrolled_factors: readMfaMaxEnrolledFactors(authConfig),
  };
}

export interface MfaConfigErrorDescriptor {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeMfaPolicyMode(value: unknown): MfaPolicyMode {
  return value === 'user_controlled' || value === 'prompt_only' || value === 'organization_required'
    ? value
    : DEFAULT_MFA_POLICY_MODE;
}

export function normalizeMfaPromptTrigger(value: unknown): MfaPromptTrigger {
  return value === 'sign_in_and_sign_up' || value === 'sign_in_only'
    ? value
    : DEFAULT_MFA_PROMPT_TRIGGER;
}

export function normalizeMfaPromptCooldownDays(value: unknown): number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 0
    && value <= MFA_PROMPT_COOLDOWN_DAYS_LIMIT
    ? value
    : DEFAULT_MFA_PROMPT_COOLDOWN_DAYS;
}

/**
 * Reads the stored `mfa_policy` tenant config record. Missing, disabled, or
 * malformed records resolve to the default `off` mode; older records that omit
 * the prompt fields resolve to the backward-compatible defaults.
 */
export function readMfaPolicy(record: unknown): MfaPolicy {
  const row = isPlainRecord(record) ? record : null;
  const enabled = row && typeof row['enabled'] === 'boolean' ? row['enabled'] : true;
  const value = row && isPlainRecord(row['value']) ? row['value'] : row;
  const mode = enabled && value ? normalizeMfaPolicyMode(value['mode']) : DEFAULT_MFA_POLICY_MODE;
  const rawUpdatedAt = row?.['updatedAt'] ?? row?.['updated_at'];
  const updatedAt = typeof rawUpdatedAt === 'string'
    ? rawUpdatedAt
    : rawUpdatedAt instanceof Date
      ? rawUpdatedAt.toISOString()
      : null;
  return {
    mode,
    prompt_trigger: normalizeMfaPromptTrigger(value?.['prompt_trigger']),
    prompt_cooldown_days: normalizeMfaPromptCooldownDays(value?.['prompt_cooldown_days']),
    updated_at: updatedAt,
  };
}

/** Reads GoTrue MFA factor switches; absent upstream fields mean disabled. */
export function readMfaFactorFlags(authConfig: unknown): {
  totp: { enroll_enabled: boolean; verify_enabled: boolean };
  phone: { enroll_enabled: boolean; verify_enabled: boolean };
} {
  const record = isPlainRecord(authConfig) ? authConfig : {};
  const readFlag = (key: string) => record[key] === true;
  return {
    totp: {
      enroll_enabled: readFlag(MFA_FACTOR_AUTH_CONFIG_KEYS.totpEnroll),
      verify_enabled: readFlag(MFA_FACTOR_AUTH_CONFIG_KEYS.totpVerify),
    },
    phone: {
      enroll_enabled: readFlag(MFA_FACTOR_AUTH_CONFIG_KEYS.phoneEnroll),
      verify_enabled: readFlag(MFA_FACTOR_AUTH_CONFIG_KEYS.phoneVerify),
    },
  };
}

export function readMfaMaxEnrolledFactors(authConfig: unknown): number {
  const record = isPlainRecord(authConfig) ? authConfig : {};
  const value = record[MFA_FACTOR_AUTH_CONFIG_KEYS.maxEnrolledFactors];
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100
    ? value
    : DEFAULT_MFA_MAX_ENROLLED_FACTORS;
}

/** Composes the authoritative MFA configuration response. */
export function buildMfaConfigResponse(
  authConfig: unknown,
  policyRecord: unknown,
  accountCenterMfaEnabled: boolean,
  runtimeStatus: MfaRuntimeStatus = {
    admin_sso_require_aal2: false,
    organizations_requiring_mfa_count: 0,
  },
): MfaConfigResponse {
  const factorFlags = readMfaFactorFlags(authConfig);
  const policy = readMfaPolicy(policyRecord);
  return {
    factors: {
      totp: factorFlags.totp,
      phone: factorFlags.phone,
      device_authenticator: {
        available: false,
        enroll_enabled: false,
        verify_enabled: false,
        reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.deviceAuthenticator,
      },
      offline_codes: {
        available: false,
        reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.offlineCodes,
      },
    },
    max_enrolled_factors: readMfaMaxEnrolledFactors(authConfig),
    policy: {
      mode: policy.mode,
      prompt_trigger: policy.prompt_trigger,
      prompt_cooldown_days: policy.prompt_cooldown_days,
      enforcement: 'hosted_prompt_only',
      enforced_by: 'application_aal_claim',
      updated_at: policy.updated_at ?? null,
    },
    account_center: { mfa_enabled: accountCenterMfaEnabled === true },
    runtime_status: {
      admin_sso_require_aal2: runtimeStatus.admin_sso_require_aal2 === true,
      organizations_requiring_mfa_count: Math.max(0, Math.trunc(runtimeStatus.organizations_requiring_mfa_count)),
    },
    capabilities: [
      { capability: 'mfa_totp', available: true, source: 'gotrue', reason_code: null },
      { capability: 'mfa_phone', available: true, source: 'gotrue', reason_code: null },
      {
        capability: 'mfa_device_authenticator',
        available: false,
        source: 'gotrue',
        reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.deviceAuthenticator,
      },
      {
        capability: 'mfa_offline_codes',
        available: false,
        source: 'gotrue',
        reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.offlineCodes,
      },
      {
        capability: 'mfa_global_mandatory',
        available: false,
        source: 'gotrue',
        reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.globalMandatory,
      },
    ],
  };
}

/** Returns a fail-closed descriptor when unsupported factor switches are requested. */
export function findUnsupportedMfaCapabilityRequest(
  input: UpdateMfaConfigInput,
): MfaConfigErrorDescriptor | null {
  const device = input.factors?.device_authenticator;
  if (device?.enroll_enabled !== undefined || device?.verify_enabled !== undefined) {
    return {
      status: 501,
      code: 'capability_unavailable',
      message: 'This MFA factor requires a GoTrue device authenticator ceremony and cannot be configured here.',
      details: {
        capability: 'mfa_device_authenticator',
        reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.deviceAuthenticator,
      },
    };
  }
  if (input.factors?.offline_codes?.enabled !== undefined) {
    return {
      status: 501,
      code: 'capability_unavailable',
      message: 'No authoritative GoTrue store exists for offline MFA codes.',
      details: {
        capability: 'mfa_offline_codes',
        reason_code: MFA_UNSUPPORTED_CAPABILITY_REASONS.offlineCodes,
      },
    };
  }
  return null;
}

/**
 * Maps requested factor switches onto GoTrue auth config keys and rejects
 * verify-without-enroll combinations against the effective runtime state.
 */
export function buildMfaAuthConfigPatch(
  input: UpdateMfaConfigInput,
  currentAuthConfig: unknown,
): { patch: Record<string, unknown>; error: MfaConfigErrorDescriptor | null } {
  const current = readMfaFactorFlags(currentAuthConfig);
  const patch: Record<string, unknown> = {};
  const pairs = [
    { factor: 'totp' as const, enrollKey: MFA_FACTOR_AUTH_CONFIG_KEYS.totpEnroll, verifyKey: MFA_FACTOR_AUTH_CONFIG_KEYS.totpVerify, current: current.totp },
    { factor: 'phone' as const, enrollKey: MFA_FACTOR_AUTH_CONFIG_KEYS.phoneEnroll, verifyKey: MFA_FACTOR_AUTH_CONFIG_KEYS.phoneVerify, current: current.phone },
  ];
  for (const pair of pairs) {
    const requested = input.factors?.[pair.factor];
    if (!requested) continue;
    const enrolled = requested.enroll_enabled ?? pair.current.enroll_enabled;
    const verified = requested.verify_enabled ?? pair.current.verify_enabled;
    if (verified && !enrolled) {
      return {
        patch,
        error: {
          status: 400,
          code: 'invalid_mfa_config',
          message: `${pair.factor} MFA verification cannot be enabled while enrollment is disabled.`,
        },
      };
    }
    if (requested.enroll_enabled !== undefined) patch[pair.enrollKey] = requested.enroll_enabled;
    if (requested.verify_enabled !== undefined) patch[pair.verifyKey] = requested.verify_enabled;
  }
  if (input.max_enrolled_factors !== undefined) {
    patch[MFA_FACTOR_AUTH_CONFIG_KEYS.maxEnrolledFactors] = input.max_enrolled_factors;
  }
  return { patch, error: null };
}

/** Lists GoTrue read-back mismatches for requested MFA auth config fields. */
export function findMfaAuthConfigReadBackMismatches(
  requested: Record<string, unknown>,
  runtime: unknown,
): string[] {
  const runtimeRecord = isPlainRecord(runtime) ? runtime : {};
  const booleanKeys = new Set<string>([
    MFA_FACTOR_AUTH_CONFIG_KEYS.totpEnroll,
    MFA_FACTOR_AUTH_CONFIG_KEYS.totpVerify,
    MFA_FACTOR_AUTH_CONFIG_KEYS.phoneEnroll,
    MFA_FACTOR_AUTH_CONFIG_KEYS.phoneVerify,
  ]);
  return Object.entries(requested)
    .filter(([key, value]) => {
      if (booleanKeys.has(key)) {
        // Absent boolean switches in the upstream payload mean disabled.
        return (runtimeRecord[key] === true) !== value;
      }
      return runtimeRecord[key] !== value;
    })
    .map(([key]) => key);
}
