import { Type, type Static } from './schema.js';

export const ORG_MFA_POLICY_CONFIG_TYPE = 'organization_mfa_policy';

export const OrganizationMfaPolicySchema = Type.Object({
  organization_id: Type.String(),
  require_mfa: Type.Boolean(),
  updated_at: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});
export type OrganizationMfaPolicy = Static<typeof OrganizationMfaPolicySchema>;

export const UpdateOrganizationMfaPolicyInputSchema = Type.Object({
  require_mfa: Type.Boolean(),
}, { additionalProperties: false });
export type UpdateOrganizationMfaPolicyInput = Static<typeof UpdateOrganizationMfaPolicyInputSchema>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normalizes a tenant-config record into a canonical OrganizationMfaPolicy payload.
 */
export function readOrganizationMfaPolicy(
  organizationId: string,
  record: unknown,
): OrganizationMfaPolicy {
  const rec = isPlainRecord(record) ? record : null;
  const enabled = rec && typeof rec['enabled'] === 'boolean' ? rec['enabled'] : true;
  const val = rec && isPlainRecord(rec['value']) ? rec['value'] : rec;
  const requireMfa = Boolean(enabled && val && val['require_mfa'] === true);
  const rawUpdatedAt = rec?.['updatedAt'] ?? rec?.['updated_at'];
  const updatedAt = typeof rawUpdatedAt === 'string'
    ? rawUpdatedAt
    : rawUpdatedAt instanceof Date
      ? rawUpdatedAt.toISOString()
      : null;

  return {
    organization_id: organizationId,
    require_mfa: requireMfa,
    updated_at: updatedAt,
  };
}
