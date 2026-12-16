import { describe, expect, it } from 'bun:test';
import {
  createPermissionCatalog,
  permissionCatalogDigest,
} from '../../authorization-core/src/index.js';
import {
  checkAuthorizationExplain,
  checkAuthorizationSql,
  checkPermissionCatalog,
  checkPermissionCatalogDigest,
  REQUIRED_AUTHORIZATION_DENIAL_SCENARIOS,
  REQUIRED_AUTHORIZATION_SCENARIOS,
  runAuthorizationConformance,
  type AuthorizationOutcome,
  type AuthorizationDenialScenario,
} from './index.js';

function checkCatalogShape(value: unknown) {
  return checkPermissionCatalog(value as Parameters<typeof checkPermissionCatalog>[0]);
}

function deniedOutcome(scenario: AuthorizationDenialScenario): AuthorizationOutcome {
  return { allowed: false, status: scenario === 'adapter_unavailable' ? 503 : 403 };
}

const projectionPreflightSql = `WITH projection AS (
  SELECT pg_catalog.to_regclass('authz.effective_permission_grants') AS relation_oid
), violations(rule, message) AS (
  SELECT 'projection_missing', 'projection view is required'
  FROM projection
  WHERE relation_oid IS NULL
  UNION ALL
  SELECT 'projection_kind', 'must be an ordinary view'
  FROM projection
  WHERE (SELECT relkind FROM pg_catalog.pg_class WHERE oid = relation_oid) IS DISTINCT FROM 'v'
  UNION ALL
  SELECT 'projection_columns', 'columns do not match the required contract'
  FROM projection
  WHERE ARRAY(
    SELECT attribute.attname::TEXT FROM pg_catalog.pg_attribute AS attribute
  ) IS DISTINCT FROM ARRAY['principal_kind']::TEXT[]
  UNION ALL
  SELECT 'projection_column_types', 'columns must all use TEXT'
  FROM projection
  WHERE EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute AS attribute
    WHERE attribute.atttypid <> 'pg_catalog.text'::pg_catalog.regtype
  )
  UNION ALL
  SELECT 'projection_privileges', 'must not be directly readable'
  FROM projection
  WHERE has_table_privilege('anon', relation_oid, 'SELECT')
    OR has_table_privilege('authenticated', relation_oid, 'SELECT')
)
SELECT rule, message FROM violations;`;

const installSql = `CREATE FUNCTION authorization_allowed_scope_ids(
  requested_permission TEXT,
  requested_domain_type TEXT
)
RETURNS TABLE(scope_id TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT permission_grant.domain_id FROM effective_permission_grants AS permission_grant
WHERE permission_grant.application_id = 'xigu-fa' $$;
REVOKE ALL ON SCHEMA authz FROM PUBLIC;
GRANT USAGE ON SCHEMA authz TO authenticated;
REVOKE ALL ON FUNCTION authorization_allowed_scope_ids(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION authorization_allowed_scope_ids(TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION authorization_allowed_scope_ids(TEXT, TEXT) TO authenticated;`;

const legacyCleanupSql = 'DROP FUNCTION IF EXISTS authorization_allowed_scope_ids(TEXT, TEXT, TEXT);';

const rlsSql = `CREATE POLICY invoice_update ON invoices FOR UPDATE TO authenticated
USING (organization_id IN (
  SELECT allowed_scope.scope_id::uuid
  FROM authorization_allowed_scope_ids('invoice:read', 'organization') AS allowed_scope
))
WITH CHECK (organization_id IN (
  SELECT allowed_scope.scope_id::uuid
  FROM authorization_allowed_scope_ids('invoice:update', 'organization') AS allowed_scope
));`;

function passingPlan(actualLoops = 1) {
  return [{
    Plan: {
      'Node Type': 'Seq Scan',
      Filter: '(ANY (organization_id = (hashed SubPlan 1).col1))',
      Plans: [{
        'Node Type': 'Function Scan',
        'Parent Relationship': 'SubPlan',
        'Subplan Name': 'SubPlan 1',
        'Function Name': 'authorization_allowed_scope_ids',
        'Actual Loops': actualLoops,
      }],
    },
  }];
}

describe('@supauth/authorization-conformance', () => {
  it('validates application-owned exact permission catalogs', () => {
    expect(checkPermissionCatalog({
      applicationId: 'xigu-fa', version: '2026-09-18', permissions: ['case:read', 'report:write'],
    })).toEqual({ passed: true, violations: [] });
    const report = checkPermissionCatalog({
      applicationId: '', version: 'bad version', permissions: ['case:*', 'case:*'],
    });
    expect(report.passed).toBe(false);
    expect(report.violations.map(item => item.rule)).toEqual([
      'catalog_application', 'catalog_version', 'catalog_permission_shape',
      'catalog_permission_shape', 'catalog_permission_unique',
    ]);
  });

  it('rejects malformed application IDs and verifies catalog digest contents', async () => {
    const catalog = {
      applicationId: 'xigu-fa',
      version: '2026-09-18',
      permissions: ['report:write', 'case:read'],
    };
    const malformed = checkPermissionCatalog({
      ...catalog,
      applicationId: 'xigu fa',
    });
    expect(malformed.violations.map(item => item.rule)).toEqual(['catalog_application']);
    expect(checkPermissionCatalog({
      ...catalog,
      applicationId: 'a'.repeat(513),
    }).violations.map(item => item.rule)).toEqual(['catalog_application']);
    expect(checkPermissionCatalog({
      ...catalog,
      applicationId: 'a'.repeat(512),
    }).passed).toBe(true);
    expect(checkCatalogShape({
      ...catalog,
      applicationId: 123,
    }).violations.map(item => item.rule)).toEqual(['catalog_application']);
    expect(checkCatalogShape({
      ...catalog,
      version: 123,
    }).violations.map(item => item.rule)).toEqual(['catalog_version']);
    expect(checkCatalogShape({
      ...catalog,
      digest: 123,
    }).violations.map(item => item.rule)).toEqual(['catalog_digest']);
    expect(checkCatalogShape({
      ...catalog,
      permissions: 'case:read',
    }).violations.map(item => item.rule)).toEqual(['catalog_permissions']);
    expect(checkCatalogShape({
      ...catalog,
      permissions: ['case:read', 123],
    }).violations.map(item => item.rule)).toEqual(['catalog_permission_shape']);
    const sparse = ['case:read'];
    sparse.length = 2;
    expect(checkPermissionCatalog({
      ...catalog,
      permissions: sparse,
    }).violations.map(item => item.rule)).toEqual(['catalog_permission_shape']);
    expect(checkPermissionCatalog({
      ...catalog,
      permissions: [`a:${'b'.repeat(510)}`],
    }).passed).toBe(true);
    expect(checkPermissionCatalog({
      ...catalog,
      permissions: [`a:${'b'.repeat(511)}`],
    }).violations.map(item => item.rule)).toEqual(['catalog_permission_shape']);

    // Same canonical payload as permissionCatalogDigest('xigu-fa', '2026-09-18', sorted permissions).
    const digest = 'ccebe80b1d246d049ddd522332789966b2527a3d37f81ae9d70d5a300ed0034b';
    expect(await checkPermissionCatalogDigest({ ...catalog, digest })).toEqual({ passed: true, violations: [] });
    expect(await checkPermissionCatalogDigest({
      ...catalog,
      digest: digest.toUpperCase(),
    })).toEqual({ passed: true, violations: [] });
    expect(await checkPermissionCatalogDigest({
      ...catalog,
      digest: '0'.repeat(64),
    })).toEqual({
      passed: false,
      violations: [{
        rule: 'catalog_digest_mismatch',
        message: 'Permission catalog digest does not match its contents',
      }],
    });
    expect(await checkPermissionCatalogDigest({
      ...catalog,
      digest: 'not-a-digest',
    })).toEqual({
      passed: false,
      violations: [{
        rule: 'catalog_digest',
        message: 'Permission catalog digest must be a SHA-256 hex value',
      }],
    });
    expect(await checkPermissionCatalogDigest(catalog)).toEqual({
      passed: false,
      violations: [{
        rule: 'catalog_digest_missing',
        message: 'Permission catalog digest is required for digest consistency checks',
      }],
    });
    for (const changed of [
      { ...catalog, applicationId: 'other-app' },
      { ...catalog, version: '2026-09-19' },
      { ...catalog, permissions: ['case:read'] },
    ]) {
      expect(await checkPermissionCatalogDigest({ ...changed, digest })).toEqual({
        passed: false,
        violations: [{
          rule: 'catalog_digest_mismatch',
          message: 'Permission catalog digest does not match its contents',
        }],
      });
    }
  });

  it('matches authorization-core canonical digest vectors across catalog field changes', async () => {
    const catalog = {
      applicationId: 'xigu-fa',
      version: '2026-09-18',
      permissions: ['report:write', 'case:read'],
    };
    const digest = 'ccebe80b1d246d049ddd522332789966b2527a3d37f81ae9d70d5a300ed0034b';
    expect(await permissionCatalogDigest(catalog)).toBe(digest);
    expect(await permissionCatalogDigest(createPermissionCatalog(catalog))).toBe(digest);
    expect((await checkPermissionCatalogDigest({ ...catalog, digest })).passed).toBe(true);
    for (const changed of [
      { ...catalog, applicationId: 'other-app' },
      { ...catalog, version: '2026-09-19' },
      { ...catalog, permissions: ['case:read'] },
    ]) {
      expect(await permissionCatalogDigest(changed)).not.toBe(digest);
      expect(await checkPermissionCatalogDigest({ ...changed, digest })).toEqual({
        passed: false,
        violations: [{
          rule: 'catalog_digest_mismatch',
          message: 'Permission catalog digest does not match its contents',
        }],
      });
    }
    const overlong = { ...catalog, permissions: [`a:${'b'.repeat(511)}`] };
    expect(() => createPermissionCatalog(overlong)).toThrow('Invalid permission');
    expect(checkPermissionCatalog(overlong).violations.map(item => item.rule))
      .toEqual(['catalog_permission_shape']);
  });

  it('executes every required scenario through the supplied application harness', async () => {
    const observed: string[] = [];
    const report = await runAuthorizationConformance({
      async runDenialScenario(scenario) {
        observed.push(scenario);
        return deniedOutcome(scenario);
      },
      async runRevocationVisibilityScenario() {
        observed.push('revocation_visibility');
        return { before: { allowed: true, status: 200 }, after: { allowed: false, status: 403 } };
      },
    });
    expect(report).toEqual({ passed: true, violations: [] });
    expect(observed).toEqual([...REQUIRED_AUTHORIZATION_SCENARIOS]);
  });

  it('reports unsafe outcomes and scenario runner failures', async () => {
    const report = await runAuthorizationConformance({
      async runDenialScenario(scenario) {
        if (scenario === 'cross_domain') return { allowed: true, status: 200 };
        if (scenario === 'adapter_unavailable') throw new Error('database offline');
        return deniedOutcome(scenario);
      },
      async runRevocationVisibilityScenario() {
        return { before: { allowed: false, status: 403 }, after: { allowed: false, status: 403 } };
      },
    });
    expect(report.violations.map(violation => violation.rule))
      .toEqual(['cross_domain', 'adapter_unavailable', 'revocation_visibility']);
    expect(REQUIRED_AUTHORIZATION_DENIAL_SCENARIOS).toContain('explicit_deny_precedence');
  });

  it('checks final-grant ownership, fixed application binding, and RLS shape', () => {
    expect(checkAuthorizationSql({
      projectionPreflightSql,
      installSql,
      rlsSql,
      legacyCleanupSql,
    })).toEqual({ passed: true, violations: [] });
    const unsafe = checkAuthorizationSql({
      projectionPreflightSql,
      installSql: `${installSql}\nCREATE TABLE authz.role_permissions (role_key TEXT);`,
      rlsSql: `CREATE POLICY open_access ON invoices FOR SELECT TO authenticated USING (true);`,
    });
    expect(unsafe.violations.map(violation => violation.rule)).toContain('package_owned_policy');
    expect(unsafe.violations.map(violation => violation.rule)).toContain('policy_scope_set');
    expect(unsafe.violations.map(violation => violation.rule)).toContain('permissive_policy');
  });

  it('does not accept safety keywords hidden in comments or string literals', () => {
    const report = checkAuthorizationSql({
      projectionPreflightSql: `-- pg_catalog.to_regclass effective_permission_grants\nSELECT 'violations(rule, message) SELECT rule, message FROM violations';`,
      installSql: `-- effective_permission_grants ordinary view\nSELECT 'SECURITY DEFINER SET search_path = ''';`,
      rlsSql: `/* authorization_allowed_scope_ids('invoice:read') */\nCREATE POLICY open_access ON invoices FOR SELECT TO authenticated USING (true);`,
    });
    expect(report.passed).toBe(false);
    expect(report.violations.map(violation => violation.rule)).toContain('catalog_resolution');
    expect(report.violations.map(violation => violation.rule)).toContain('hardened_helper');
  });

  it('does not accept safety keywords hidden in dollar-quoted literals', () => {
    const report = checkAuthorizationSql({
      projectionPreflightSql: `SELECT $spoof$${projectionPreflightSql}$spoof$;`,
      installSql: `SELECT $spoof$${installSql}$spoof$;`,
      rlsSql: `SELECT $$${rlsSql}$$;`,
    });
    expect(report.passed).toBe(false);
    expect(report.violations.map(violation => violation.rule)).toContain('catalog_resolution');
    expect(report.violations.map(violation => violation.rule)).toContain('rls_policy');
  });

  it('rejects procedural migrations and a mutating projection preflight', () => {
    const report = checkAuthorizationSql({
      projectionPreflightSql: `${projectionPreflightSql}\nDELETE FROM authz.effective_permission_grants;`,
      installSql: `DO $$ BEGIN NULL; END $$;\n${installSql}`,
      rlsSql: `${rlsSql}\nDO $$ BEGIN NULL; END $$;`,
      legacyCleanupSql: `DO $$ BEGIN NULL; END $$;\n${legacyCleanupSql}`,
    });
    const rules = report.violations.map(violation => violation.rule);
    expect(rules).toContain('projection_preflight_read_only');
    expect(rules).toContain('projection_preflight_statement');
    expect(rules).toContain('install_static_sql');
    expect(rules).toContain('rls_static_sql');
    expect(rules).toContain('legacy_cleanup_static_sql');
  });

  it('requires parsed JSON plans with one helper loop and a hashed subplan', () => {
    expect(checkAuthorizationExplain(passingPlan())).toEqual({ passed: true, violations: [] });
    expect(checkAuthorizationExplain(passingPlan(250_000)).violations.map(violation => violation.rule))
      .toEqual(['one_time_execution']);
    const unrelatedSubplan = passingPlan();
    const helper = unrelatedSubplan[0]?.Plan.Plans[0];
    if (!helper) throw new Error('Expected fixture helper');
    helper['Subplan Name'] = 'SubPlan 2';
    expect(checkAuthorizationExplain(unrelatedSubplan).violations.map(violation => violation.rule))
      .toEqual(['one_time_scope_plan']);
    expect(checkAuthorizationExplain('Seq Scan').violations.map(violation => violation.rule))
      .toEqual(['explain_json']);
  });

  it('rejects malformed fields, children, cycles and over-deep plans', () => {
    const helper = {
      'Function Name': 'authorization_allowed_scope_ids', 'Actual Loops': 1,
      'Parent Relationship': 'SubPlan', 'Subplan Name': 'SubPlan 1',
    };
    const cycle: Record<string, unknown> = {};
    cycle['Plans'] = [cycle];
    let deep: unknown = helper;
    for (let depth = 0; depth < 258; depth += 1) deep = { Plans: [deep] };
    for (const value of [
      [{ Plan: { Filter: ['hashed SubPlan 1'], Plans: [helper] } }],
      [{ Plan: { Filter: 'hashed SubPlan 1', Plans: [helper, 42, null] } }],
      [{ Plan: { Plans: {} } }],
      [{ Plan: { ...helper, 'Actual Loops': '1' } }],
      [{ Plan: cycle }], [{ Plan: deep }], passingPlan().concat(passingPlan()),
    ]) {
      expect(checkAuthorizationExplain(value)).toEqual({
        passed: false, violations: [{ rule: 'explain_json', message: 'EXPLAIN must use parsed FORMAT JSON output' }],
      });
    }
  });
});
