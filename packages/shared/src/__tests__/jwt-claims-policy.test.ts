import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_JWT_CLAIMS_POLICY,
  evaluateJwtClaimsPolicy,
  validateJwtClaimsPolicy,
} from '../jwt-claims-policy.js';

describe('JWT claims policy', () => {
  test('rejects reserved Supabase/SupaOAuth claim keys and byte overflow', () => {
    const reserved = validateJwtClaimsPolicy({
      max_bytes: 4096,
      rules: [{ claim_key: 'role', source: 'static', static_value: 'service_role' }],
    });
    expect(reserved.valid).toBe(false);
    expect(reserved.errors.some((e) => e.includes('Reserved'))).toBe(true);

    const overflow = validateJwtClaimsPolicy({
      max_bytes: 256,
      rules: [
        { claim_key: 'huge', source: 'static', static_value: 'x'.repeat(300) },
      ],
    });
    expect(overflow.valid).toBe(false);
    expect(overflow.estimated_bytes).toBeGreaterThan(256);
  });

  test('evaluates user_metadata, app_metadata, static, and org_role scoped by application_ids', () => {
    const claims = evaluateJwtClaimsPolicy(
      {
        ...DEFAULT_JWT_CLAIMS_POLICY,
        enabled: true,
        rules: [
          { claim_key: 'department', source: 'user_metadata', source_path: 'org.department' },
          { claim_key: 'plan', source: 'app_metadata', source_path: 'tier' },
          { claim_key: 'tenant_role', source: 'org_role' },
          { claim_key: 'app_tag', source: 'static', static_value: 'only-a', application_ids: ['app-a'] },
          { claim_key: 'other_tag', source: 'static', static_value: 'only-b', application_ids: ['app-b'] },
        ],
      },
      {
        applicationId: 'app-a',
        userMetadata: { org: { department: 'security' } },
        appMetadata: { tier: 'enterprise' },
        primaryOrgRole: 'owner',
      },
    );
    expect(claims).toEqual({
      department: 'security',
      plan: 'enterprise',
      tenant_role: 'owner',
      app_tag: 'only-a',
    });
  });
});
