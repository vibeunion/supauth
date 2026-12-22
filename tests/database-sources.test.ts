import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import databaseModule from '../packages/auth-server/src/db/modules.js';
import { HOSTED_MIGRATION_CATALOG } from '../packages/auth-server/src/db/migrations/catalog.js';
import { HOSTED_MIGRATIONS } from '../packages/auth-server/src/db/migrations/index.js';

const migrationsDir = join(
  import.meta.dir,
  '..',
  'packages',
  'auth-server',
  'src',
  'db',
  'migrations-sql',
);

describe('database source contracts', () => {
  test('SQL migration snapshots stay identical to the hosted migration ledger', () => {
    expect(HOSTED_MIGRATIONS).toHaveLength(HOSTED_MIGRATION_CATALOG.length);

    for (const [index, migration] of HOSTED_MIGRATIONS.entries()) {
      const catalog = HOSTED_MIGRATION_CATALOG[index];
      expect(catalog).toBeDefined();
      if (catalog === undefined) continue;
      const version = catalog.version.padStart(4, '0');
      const file = join(migrationsDir, `${version}_${migration.name}.sql`);
      expect(readFileSync(file, 'utf8')).toBe(migration.sql);
    }
  });

  test('database module declares runtime-only RLS policies, functions, and grants', () => {
    const authServerDir = join(import.meta.dir, '..', 'packages', 'auth-server');
    expect(databaseModule.tables).toHaveLength(16);
    expect(databaseModule.policies).toHaveLength(16);
    expect(new Set(databaseModule.policies.map((policy) => policy.table))).toEqual(
      new Set(databaseModule.tables),
    );
    for (const policy of databaseModule.policies) {
      expect(policy).toMatchObject({
        name: 'supaoauth_overlay_runtime_all',
        operation: 'all',
        roles: ['supaoauth_overlay_runtime'],
        usingExpr: 'true',
        checkExpr: 'true',
        source: 'src/db/policies/supauth_overlay_rls.sql',
      });
      expect(policy.tests).toEqual(['src/db/policies/supauth_overlay_rls.test.sql']);
    }
    expect(databaseModule.functions.map((fn) => fn.name).sort()).toEqual([
      'supaoauth.app_has_org_permission',
      'supaoauth.authorize',
      'supaoauth.current_permission_claims',
      'supaoauth.current_project_claims',
      'supaoauth.current_project_ref',
      'supaoauth.has_org_permission',
      'supaoauth.has_permission',
    ]);
    expect(databaseModule.grants.map((grant) => grant.object).sort()).toEqual([
      'supaoauth.app_has_org_permission',
      'supaoauth.authorize',
      'supaoauth.current_permission_claims',
      'supaoauth.current_project_claims',
      'supaoauth.has_org_permission',
      'supaoauth.has_permission',
    ]);
    for (const grant of databaseModule.grants) {
      expect(grant).toMatchObject({ privilege: 'EXECUTE', role: 'authenticated' });
    }
    const policySql = readFileSync(
      join(authServerDir, 'src/db/policies/supauth_overlay_rls.sql'),
      'utf8',
    );
    expect(policySql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(policySql).toContain('FORCE ROW LEVEL SECURITY');
    expect(policySql).not.toMatch(/GRANT[^;]*TO\s+PUBLIC/i);
    for (const fn of databaseModule.functions) {
      const source = readFileSync(join(authServerDir, fn.source), 'utf8');
      expect(source).toContain("SET search_path = ''");
      expect(source).not.toMatch(/GRANT[^;]*TO\s+PUBLIC/i);
    }
  });
});