import { Type, type Static, JsonValueSchema, type JsonValue } from './schema.js';

export const JWT_CLAIMS_POLICY_MAX_BYTES = 4096;
export const JWT_CLAIMS_POLICY_MAX_HISTORY = 10;

export const FORBIDDEN_JWT_CLAIM_KEYS = [
  'iss',
  'aud',
  'exp',
  'iat',
  'sub',
  'role',
  'aal',
  'session_id',
  'email',
  'phone',
  'is_anonymous',
  'nbf',
  'jti',
  'app_metadata',
  'user_metadata',
  'supaoauth',
  'supaoauth:roles',
  'supaoauth:org_id',
  'supaoauth:org_role',
  'supaoauth:scopes',
  'supaoauth:permissions',
] as const;

const SAFE_CLAIM_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/;

export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export const JwtClaimsPolicySourceSchema = Type.Union([
  Type.Literal('user_metadata'),
  Type.Literal('app_metadata'),
  Type.Literal('static'),
  Type.Literal('org_role'),
]);

export type JwtClaimsPolicySource = Static<typeof JwtClaimsPolicySourceSchema>;

export const JwtClaimsPolicyRuleSchema = Type.Object({
  claim_key: Type.String({ minLength: 1, maxLength: 64 }),
  source: JwtClaimsPolicySourceSchema,
  source_path: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  static_value: Type.Optional(JsonValueSchema),
  application_ids: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { maxItems: 50 })),
});

export type JwtClaimsPolicyRule = Static<typeof JwtClaimsPolicyRuleSchema>;

export const JwtClaimsPolicyRevisionSchema = Type.Object({
  version: Type.Integer({ minimum: 1 }),
  enabled: Type.Boolean(),
  max_bytes: Type.Integer({ minimum: 256, maximum: 16384 }),
  include_organizations: Type.Boolean(),
  include_roles: Type.Boolean(),
  include_permissions: Type.Boolean(),
  rules: Type.Array(JwtClaimsPolicyRuleSchema, { maxItems: 32 }),
  updated_at: Type.String(),
});

export type JwtClaimsPolicyRevision = Static<typeof JwtClaimsPolicyRevisionSchema>;

export const JwtClaimsPolicySchema = Type.Object({
  version: Type.Integer({ minimum: 1 }),
  enabled: Type.Boolean(),
  max_bytes: Type.Integer({ minimum: 256, maximum: 16384 }),
  include_organizations: Type.Boolean(),
  include_roles: Type.Boolean(),
  include_permissions: Type.Boolean(),
  rules: Type.Array(JwtClaimsPolicyRuleSchema, { maxItems: 32 }),
  updated_at: Type.String(),
  history: Type.Array(JwtClaimsPolicyRevisionSchema, { maxItems: JWT_CLAIMS_POLICY_MAX_HISTORY }),
});

export type JwtClaimsPolicy = Static<typeof JwtClaimsPolicySchema>;

export const JwtClaimsPolicyUpdateInputSchema = Type.Object({
  enabled: Type.Boolean(),
  max_bytes: Type.Optional(Type.Integer({ minimum: 256, maximum: 16384 })),
  include_organizations: Type.Boolean(),
  include_roles: Type.Boolean(),
  include_permissions: Type.Boolean(),
  rules: Type.Array(JwtClaimsPolicyRuleSchema, { maxItems: 32 }),
  rollback_to_version: Type.Optional(Type.Integer({ minimum: 1 })),
});

export type JwtClaimsPolicyUpdateInput = Static<typeof JwtClaimsPolicyUpdateInputSchema>;

export const DEFAULT_JWT_CLAIMS_POLICY: JwtClaimsPolicy = {
  version: 1,
  enabled: false,
  max_bytes: JWT_CLAIMS_POLICY_MAX_BYTES,
  include_organizations: true,
  include_roles: true,
  include_permissions: true,
  rules: [],
  updated_at: '1970-01-01T00:00:00.000Z',
  history: [],
};

export function isForbiddenJwtClaimKey(claimKey: string): boolean {
  const normalized = claimKey.trim();
  for (const reserved of FORBIDDEN_JWT_CLAIM_KEYS) {
    if (reserved === normalized) return true;
  }
  return false;
}

export function estimateJwtClaimsPolicyBytes(policy: Pick<JwtClaimsPolicyUpdateInput, 'rules'>): number {
  const sample: Record<string, JsonValue> = {};
  for (const rule of policy.rules) {
    if (rule.source === 'static' && rule.static_value !== undefined) {
      sample[rule.claim_key] = rule.static_value;
    } else if (rule.source === 'org_role') {
      sample[rule.claim_key] = 'admin';
    } else {
      sample[rule.claim_key] = `<${rule.source}:${rule.source_path || rule.claim_key}>`;
    }
  }
  return utf8ByteLength(JSON.stringify(sample));
}

export function validateJwtClaimsPolicy(
  input: Pick<JwtClaimsPolicyUpdateInput, 'rules' | 'max_bytes'>,
): { valid: boolean; errors: string[]; estimated_bytes: number } {
  const errors: string[] = [];
  const seenKeys = new Set<string>();
  const maxBytes = input.max_bytes ?? JWT_CLAIMS_POLICY_MAX_BYTES;
  if (!Number.isInteger(maxBytes) || maxBytes < 256 || maxBytes > 16384) {
    errors.push('max_bytes must be an integer between 256 and 16384.');
  }

  for (const rule of input.rules) {
    const key = rule.claim_key.trim();
    if (!SAFE_CLAIM_KEY_PATTERN.test(key)) {
      errors.push(`Invalid claim_key "${rule.claim_key}".`);
      continue;
    }
    if (isForbiddenJwtClaimKey(key)) {
      errors.push(`Reserved Supabase/SupaOAuth claim "${key}" cannot be overridden.`);
    }
    if (seenKeys.has(key)) {
      errors.push(`Duplicate claim_key "${key}".`);
    }
    seenKeys.add(key);
    if ((rule.source === 'user_metadata' || rule.source === 'app_metadata') && !rule.source_path?.trim()) {
      errors.push(`Rule "${key}" requires source_path for ${rule.source}.`);
    }
    if (rule.source === 'static' && rule.static_value === undefined) {
      errors.push(`Rule "${key}" requires static_value for static source.`);
    }
  }

  const estimatedBytes = estimateJwtClaimsPolicyBytes(input);
  if (estimatedBytes > maxBytes) {
    errors.push(`Estimated custom claims (${estimatedBytes} bytes) exceed budget (${maxBytes} bytes).`);
  }

  return {
    valid: errors.length === 0,
    errors,
    estimated_bytes: estimatedBytes,
  };
}

function readNestedJsonValue(source: Record<string, unknown> | undefined, path: string): JsonValue | undefined {
  if (!source) return undefined;
  const parts = path.split('.').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  let current: unknown = source;
  for (const segment of parts) {
    if (typeof current !== 'object' || current === null || Array.isArray(current)) return undefined;
    if (!Object.hasOwn(current, segment)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(current, segment);
    current = descriptor ? descriptor.value : undefined;
  }
  return toSafeJsonValue(current);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toSafeJsonValue(candidate: unknown, depth = 0): JsonValue | undefined {
  if (depth > 4) return undefined;
  if (candidate === null || typeof candidate === 'string' || typeof candidate === 'boolean') return candidate;
  if (typeof candidate === 'number') return Number.isFinite(candidate) ? candidate : undefined;
  if (isUnknownArray(candidate)) {
    const out: JsonValue[] = [];
    for (const item of candidate.slice(0, 50)) {
      const normalized = toSafeJsonValue(item, depth + 1);
      if (normalized !== undefined) out.push(normalized);
    }
    return out;
  }
  if (isUnknownRecord(candidate)) {
    const out: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(candidate).slice(0, 50)) {
      const normalized = toSafeJsonValue(v, depth + 1);
      if (normalized !== undefined) out[k] = normalized;
    }
    return out;
  }
  return undefined;
}

export interface EvaluateJwtClaimsContext {
  applicationId?: string;
  userMetadata?: Record<string, unknown>;
  appMetadata?: Record<string, unknown>;
  primaryOrgRole?: string | null;
}

export function evaluateJwtClaimsPolicy(
  policy: Pick<JwtClaimsPolicy, 'enabled' | 'max_bytes' | 'rules'>,
  context: EvaluateJwtClaimsContext,
): Record<string, JsonValue> | null {
  if (!policy.enabled || policy.rules.length === 0) return null;
  const projected: Record<string, JsonValue> = {};
  for (const rule of policy.rules) {
    const key = rule.claim_key.trim();
    if (!SAFE_CLAIM_KEY_PATTERN.test(key) || isForbiddenJwtClaimKey(key)) continue;
    if (
      rule.application_ids &&
      rule.application_ids.length > 0 &&
      (!context.applicationId || !rule.application_ids.includes(context.applicationId))
    ) {
      continue;
    }

    let resolved: JsonValue | undefined;
    if (rule.source === 'static') {
      resolved = rule.static_value;
    } else if (rule.source === 'user_metadata' && rule.source_path) {
      resolved = readNestedJsonValue(context.userMetadata, rule.source_path);
    } else if (rule.source === 'app_metadata' && rule.source_path) {
      resolved = readNestedJsonValue(context.appMetadata, rule.source_path);
    } else if (rule.source === 'org_role') {
      resolved = context.primaryOrgRole ?? null;
    }

    if (resolved === undefined) continue;
    const candidate = { ...projected, [key]: resolved };
    if (utf8ByteLength(JSON.stringify(candidate)) <= policy.max_bytes) {
      projected[key] = resolved;
    }
  }
  return Object.keys(projected).length > 0 ? projected : null;
}
