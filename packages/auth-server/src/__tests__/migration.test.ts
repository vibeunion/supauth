import { describe, it, expect } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import baseline from '../../../../tests/fixtures/hosted-migrations-baseline.json';
import { installMigrationPlan } from '../../../../scripts/real-contract-install.js';
import { createSupacloudAppManifest } from '../../../../scripts/supacloud-app-contract.js';
import { HOSTED_MIGRATION_CATALOG } from '../db/migrations/catalog.js';
import { HOSTED_MIGRATIONS as sourceMigrations } from '../db/migrations/index.js';
import {
  HOSTED_MIGRATIONS,
  MIGRATION_SQL,
  MIGRATION_V4_SQL,
  MIGRATION_V5_SQL,
  MIGRATION_V6_SQL,
  MIGRATION_V7_SQL,
  MIGRATION_V8_SQL,
  MIGRATION_V9_SQL,
  MIGRATION_V10_SQL,
  MIGRATION_V11_SQL,
  MIGRATION_V12_SQL,
  MIGRATION_V13_SQL,
  MIGRATION_V14_SQL,
  MIGRATION_V15_SQL,
  MIGRATION_V16_SQL,
  MIGRATION_V17_SQL,
  MIGRATION_V18_SQL,
  MIGRATION_V19_SQL,
  MIGRATION_V20_SQL,
  MIGRATION_V21_SQL,
  MIGRATION_V22_SQL,
} from '../db/migrate.js';

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const migrateSrc = readFileSync(join(__dirname2, '../db/migrate.ts'), 'utf-8');
const root = resolve(__dirname2, '../../../..');

async function bundleSource(path: string, target: 'bun' | 'browser' = 'bun') {
  const inputs: string[] = [];
  const build = await Bun.build({
    entrypoints: [resolve(root, path)],
    target,
    format: 'esm',
    plugins: [
      {
        name: 'record-migration-boundary-inputs',
        setup(builder) {
          builder.onLoad({ filter: /\.[cm]?[jt]s$/ }, (args) => {
            inputs.push(args.path);
            return undefined;
          });
        },
      },
    ],
  });
  expect(build.success).toBe(true);
  expect(build.outputs).toHaveLength(1);
  const output = build.outputs[0];
  if (!output) throw new Error(`Missing bundle: ${path}`);
  return { text: await output.text(), inputs };
}

describe('SQL source boundaries', () => {
  it('typechecks the changed SQL modules, tooling, and regression assertions', () => {
    const configPath = resolve(root, 'packages/auth-server/tsconfig.json');
    const config = ts.parseJsonSourceFileConfigFileContent(
      ts.readJsonConfigFile(configPath, ts.sys.readFile),
      ts.sys,
      dirname(configPath),
    );
    expect(config.errors).toEqual([]);
    const migrationsDir = resolve(__dirname2, '../db/migrations');
    const files = [
      fileURLToPath(import.meta.url),
      resolve(__dirname2, '../db/migrate.ts'),
      ...readdirSync(migrationsDir)
        .filter((name) => name.endsWith('.ts'))
        .map((name) => resolve(migrationsDir, name)),
      ...[
        'scripts/supacloud-app-contract.ts',
        'scripts/verify-supacloud-app-artifact.ts',
        'scripts/install-supacloud-app.ts',
        'scripts/real-contract-install.ts',
      ].map((path) => resolve(root, path)),
    ];
    // 仅检查本次 SQL 范围，不把已有框架迁移的类型问题混入本任务。
    const program = ts.createProgram(files, {
      ...config.options,
      noEmit: true,
    });
    const diagnostics = [...program.getOptionsDiagnostics()];
    for (const file of files) {
      const source = program.getSourceFile(file);
      if (!source) throw new Error(`Missing TypeScript source: ${file}`);
      diagnostics.push(
        ...program.getSyntacticDiagnostics(source),
        ...program.getSemanticDiagnostics(source),
      );
    }
    expect(
      diagnostics.map(
        (diagnostic) =>
          `${diagnostic.file?.fileName ?? 'compiler'}:${diagnostic.code}: ${ts.flattenDiagnosticMessageText(
            diagnostic.messageText,
            '\n',
          )}`,
      ),
    ).toEqual([]);
  }, 30_000);

  it('preserves pre-refactor migration bytes, ordering, and installed ledger checksums', () => {
    // 基线取自搬移前的导出值，不允许从新正文自动更新来掩盖历史改写。
    const catalog: readonly (typeof baseline)[number][] =
      HOSTED_MIGRATION_CATALOG;
    expect(catalog).toEqual(baseline);
    expect(sourceMigrations).toBe(HOSTED_MIGRATIONS);
    const rawHashes: { name: string; sha256: string }[] = sourceMigrations.map(
      ({ name, sql }) => ({
        name,
        sha256: createHash('sha256').update(sql).digest('hex'),
      }),
    );
    expect(rawHashes).toEqual(
      baseline.map(({ name, sha256 }) => ({ name, sha256 })),
    );
    const installedHashes: {
      name: string;
      version: string;
      checksum: string;
    }[] = installMigrationPlan().map(({ name, version, checksum }) => ({
      name,
      version,
      checksum,
    }));
    expect(installedHashes).toEqual(
      baseline.map(({ name, version, checksum }) => ({
        name,
        version,
        checksum,
      })),
    );
  });

  it('keeps manifest declarations identical using metadata only', () => {
    const manifest = createSupacloudAppManifest({
      functionBundle: 'function-bundle/index.ts',
      adminStaticDir: 'function-bundle/admin-console/build',
      openapiPath: 'openapi.json',
    });
    const declarations: readonly {
      name: string;
      command: string;
      database_env: string;
    }[] = manifest.migrations;
    expect(declarations).toEqual(
      baseline.map(({ name }) => ({
        name,
        command:
          'SupaCloud Management API POST /v1/projects/{projectRef}/database/query',
        database_env: 'SUPACLOUD_DATABASE_URL',
      })),
    );
  });

  it('bundles historical SQL without the database executor or runtime assets', async () => {
    const { text, inputs } = await bundleSource(
      'packages/auth-server/src/db/migrations/index.ts',
      'browser',
    );
    expect(inputs.some((path) => path.endsWith('/db/migrate.ts'))).toBe(false);
    expect(text).not.toMatch(
      /(?:from\s*|import\s*\()\s*['"](?:node:|bun:|postgres)/,
    );
    const result = Bun.spawnSync(
      [
        process.execPath,
        '--no-env-file',
        '-e',
        `${text}\nconsole.log(JSON.stringify(HOSTED_MIGRATIONS));`,
      ],
      { env: {}, cwd: root, stdout: 'pipe', stderr: 'pipe' },
    );
    expect(result.stderr.toString()).toBe('');
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout.toString()) as unknown).toEqual(
      HOSTED_MIGRATIONS,
    );
  });

  for (const path of [
    'packages/auth-server/src/db/migrations/catalog.ts',
    'packages/auth-server/src/db/schema.ts',
    'scripts/supacloud-app-contract.ts',
    'scripts/verify-supacloud-app-artifact.ts',
  ]) {
    it(`does not load historical SQL through ${path}`, async () => {
      const { inputs } = await bundleSource(path);
      expect(
        inputs.filter(
          (input) =>
            input.endsWith('/db/migrate.ts') ||
            (input.includes('/db/migrations/') &&
              !input.endsWith('/catalog.ts')),
        ),
      ).toEqual([]);
    });
  }

  it('keeps operational SQL consumers off the compatibility executor', () => {
    for (const path of [
      'scripts/install-supacloud-app.ts',
      'scripts/real-contract-install.ts',
      'packages/auth-server/src/routes/provisioning.ts',
    ]) {
      const source = readFileSync(resolve(root, path), 'utf8');
      expect(source).toContain('/db/migrations/index.js');
      expect(source).not.toContain('/db/migrate.js');
    }
    expect(migrateSrc).not.toMatch(
      /CREATE\s+(?:TABLE|SCHEMA|OR REPLACE FUNCTION)/,
    );
  });

  it('still refuses direct migration without contacting a database', () => {
    const result = Bun.spawnSync(
      [
        process.execPath,
        '--no-env-file',
        resolve(__dirname2, '../db/migrate.ts'),
      ],
      { env: {}, stdout: 'pipe', stderr: 'pipe' },
    );
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain(
      'Direct DB migration is removed',
    );
  });
});

describe('Migration V4 — SQL structure', () => {
  it('defines MIGRATION_V4_SQL constant', () => {
    expect(MIGRATION_V4_SQL).toBeString();
  });

  it('does not create a local webhook delivery table', () => {
    expect(MIGRATION_V4_SQL).not.toContain('supaoauth.webhook_deliveries');
    expect(MIGRATION_V4_SQL).not.toContain('supaoauth.webhooks');
  });

  it('creates partial unique consent index', () => {
    expect(MIGRATION_V4_SQL).toContain('uq_user_consents_active');
    expect(MIGRATION_V4_SQL).toContain('WHERE revoked_at IS NULL');
  });

  it('adds secret_hash column to application_secrets', () => {
    expect(MIGRATION_V4_SQL).toContain(
      'ALTER TABLE supaoauth.application_secrets ADD COLUMN IF NOT EXISTS secret_hash',
    );
  });

  it('wires V4 into runMigration', () => {
    expect(HOSTED_MIGRATIONS[1]).toEqual({
      name: 'supauth-overlay-hardening-v4',
      sql: MIGRATION_V4_SQL,
    });
  });
});

describe('Migration V5 — provisioning unique constraint', () => {
  it('defines MIGRATION_V5_SQL constant', () => {
    expect(MIGRATION_V5_SQL).toBeString();
  });

  it('deduplicates legacy provisioning rows before creating the unique index', () => {
    // Collapsing dupes is required so CREATE UNIQUE INDEX succeeds on tables
    // that accumulated duplicate (project_ref, step) rows pre-fix.
    expect(MIGRATION_V5_SQL).toContain(
      'DELETE FROM supaoauth.provisioning_records',
    );
    expect(MIGRATION_V5_SQL).toMatch(
      /keep\.updated_at.*keep\.id.*p\.updated_at.*p\.id/s,
    );
  });

  it('creates unique index on (project_ref, step)', () => {
    expect(MIGRATION_V5_SQL).toContain('uq_provisioning_records_project_step');
    expect(MIGRATION_V5_SQL).toContain(
      'ON supaoauth.provisioning_records (project_ref, step)',
    );
  });

  it('wires V5 into runMigration after V4', () => {
    expect(HOSTED_MIGRATIONS[2]).toEqual({
      name: 'supauth-overlay-provisioning-v5',
      sql: MIGRATION_V5_SQL,
    });
  });
});

describe('Hosted migration chain', () => {
  it('grants the Function role only explicit runtime overlay tables', () => {
    expect(MIGRATION_V7_SQL).toContain('GRANT USAGE ON SCHEMA supaoauth');
    expect(MIGRATION_V7_SQL).toContain("'api_resources'");
    expect(MIGRATION_V7_SQL).toContain("'account_provisioning_records'");
    expect(MIGRATION_V7_SQL).toContain("'oauth_consent_decisions'");
    expect(MIGRATION_V7_SQL).toContain("'api_version_log'");
    expect(MIGRATION_V7_SQL).toContain("'user_consents'");
    expect(MIGRATION_V7_SQL).not.toMatch(/GRANT\s+.*ON\s+ALL\s+TABLES/i);
    expect(MIGRATION_V7_SQL).not.toMatch(/GRANT\s+.*ON\s+ALL\s+SEQUENCES/i);
    expect(MIGRATION_V7_SQL).not.toMatch(/GRANT\s+.*ON\s+ALL\s+FUNCTIONS/i);
    expect(MIGRATION_V7_SQL).not.toMatch(
      /GRANT\s+.*\s+ON\s+(?:ALL\s+TABLES\s+IN\s+SCHEMA\s+)?auth\b/i,
    );
  });

  it('repairs historical broad grants and blocks future default privilege expansion', () => {
    expect(MIGRATION_V7_SQL).toContain(
      'REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA supaoauth',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA supaoauth',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA supaoauth',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA supaoauth REVOKE ALL PRIVILEGES ON TABLES',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA supaoauth REVOKE ALL PRIVILEGES ON SEQUENCES',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA supaoauth REVOKE ALL PRIVILEGES ON FUNCTIONS',
    );
  });

  it('keeps sensitive account claiming and append-only records explicit', () => {
    const accountGrantStart = MIGRATION_V7_SQL.indexOf(
      'read_write_tables TEXT[]',
    );
    const accountGrantEnd = MIGRATION_V7_SQL.indexOf(
      'insert_only_tables TEXT[]',
    );
    const accountGrantSql = MIGRATION_V7_SQL.slice(
      accountGrantStart,
      accountGrantEnd,
    );
    expect(accountGrantSql).toContain("'account_provisioning_records'");
    expect(accountGrantSql).not.toContain("'api_resources'");
    expect(accountGrantSql).not.toContain('DELETE');
    expect(MIGRATION_V7_SQL).toContain(
      'Account claiming reads the encrypted initial password',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'GRANT INSERT ON TABLE supaoauth.%I TO %I',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'GRANT SELECT ON TABLE supaoauth.%I TO %I',
    );
    expect(MIGRATION_V7_SQL).toContain(
      'GRANT SELECT, INSERT ON TABLE supaoauth.%I TO %I',
    );
    expect(MIGRATION_V7_SQL).not.toContain("'application_secrets'");
    expect(MIGRATION_V7_SQL).not.toContain("'webhook_deliveries'");
    expect(MIGRATION_V7_SQL).not.toContain("'webhooks'");
  });

  it('ships a forward-only repair for projects that already recorded V7', () => {
    expect(MIGRATION_V16_SQL).toBe(MIGRATION_V7_SQL);
    expect(
      HOSTED_MIGRATIONS.find(
        (migration) =>
          migration.name === 'supauth-overlay-function-access-repair-v16',
      ),
    ).toEqual({
      name: 'supauth-overlay-function-access-repair-v16',
      sql: MIGRATION_V16_SQL,
    });
  });

  it('deduplicates existing defaults before enforcing one default template', () => {
    expect(MIGRATION_V17_SQL).toContain('ROW_NUMBER() OVER');
    expect(MIGRATION_V17_SQL).toContain('rank > 1');
    expect(MIGRATION_V17_SQL).toContain(
      'uq_organization_templates_single_default',
    );
    expect(MIGRATION_V17_SQL).toContain('WHERE is_default = true');
  });

  it('persists organization template instantiation idempotency state', () => {
    expect(MIGRATION_V18_SQL).toContain('organization_template_instantiations');
    expect(MIGRATION_V18_SQL).toContain(
      'uq_org_template_instantiations_idempotency_key',
    );
    expect(MIGRATION_V18_SQL).toContain('request_hash');
    expect(MIGRATION_V18_SQL).toContain('recovery_required');
  });

  it('migrates legacy default organization template permissions to the catalog names', () => {
    expect(MIGRATION_V19_SQL).toContain(
      "WHEN 'organization.manage' THEN 'organizations.manage'",
    );
    expect(MIGRATION_V19_SQL).toContain(
      "WHEN 'resource.read' THEN 'api_resources.read'",
    );
    expect(MIGRATION_V19_SQL).toContain(
      "WHEN 'resource.write' THEN 'api_resources.manage'",
    );
    expect(MIGRATION_V19_SQL).toContain('templates.is_default = true');
    expect(MIGRATION_V19_SQL).not.toContain('templates.name =');
    expect(MIGRATION_V19_SQL).not.toContain('templates.description =');
  });

  it('migrates known organization template permissions to colon canonical syntax only', () => {
    expect(MIGRATION_V20_SQL).toContain(
      "('organization.manage', 'organizations:manage')",
    );
    expect(MIGRATION_V20_SQL).toContain(
      "('organizations.members.manage', 'organizations.members:manage')",
    );
    expect(MIGRATION_V20_SQL).toContain(
      "('resource.read', 'api_resources:read')",
    );
    expect(MIGRATION_V20_SQL).toContain(
      "('resource.write', 'api_resources:manage')",
    );
    expect(MIGRATION_V20_SQL).toContain("('users.write', 'users:manage')");
    expect(MIGRATION_V20_SQL).toContain(
      'WHERE mapped_name.old_name = permission_item.value',
    );
    expect(MIGRATION_V20_SQL).toContain('THEN jsonb_set(role_item.value');
    expect(MIGRATION_V20_SQL).not.toContain('regexp_replace');
    expect(MIGRATION_V20_SQL).not.toContain('templates.is_default = true');
  });

  it('hardens colon permission migration against malformed organization template data', () => {
    expect(MIGRATION_V21_SQL).toContain(
      "('organization.manage', 'organizations:manage')",
    );
    expect(MIGRATION_V21_SQL).toContain(
      "('resource.read', 'api_resources:read')",
    );
    expect(MIGRATION_V21_SQL).toContain(
      "('resource.write', 'api_resources:manage')",
    );
    expect(MIGRATION_V21_SQL).toContain("('users.write', 'users:manage')");
    expect(MIGRATION_V21_SQL).toContain(
      "WHERE mapped_name.old_name = permission_item.value #>> '{}'",
    );
    expect(MIGRATION_V21_SQL).toContain(
      "WHEN jsonb_typeof(templates.template_roles) = 'array'",
    );
    expect(MIGRATION_V21_SQL).toContain(
      "WHEN jsonb_typeof(templates.template_scopes) = 'array'",
    );
    expect(MIGRATION_V21_SQL).toContain(
      "AND jsonb_typeof(role_item.value->'permissions') = 'array'",
    );
    expect(MIGRATION_V21_SQL).toContain(
      "AND jsonb_typeof(scope_item.value->'name') = 'string'",
    );
    expect(MIGRATION_V21_SQL).toContain(
      'WHEN dedup.new_name IS NULL THEN dedup.scope_value',
    );
    expect(MIGRATION_V21_SQL).not.toContain('regexp_replace');
    expect(MIGRATION_V21_SQL).not.toContain('templates.is_default = true');
  });

  it('retires empty legacy webhook tables and blocks non-empty tables without CASCADE', () => {
    expect(MIGRATION_V9_SQL).toContain(
      'REVOKE ALL PRIVILEGES ON TABLE supaoauth.webhook_deliveries FROM PUBLIC',
    );
    expect(MIGRATION_V9_SQL).toContain(
      'REVOKE ALL PRIVILEGES ON TABLE supaoauth.webhooks FROM PUBLIC',
    );
    expect(MIGRATION_V9_SQL).not.toContain('RAISE EXCEPTION');
    expect(MIGRATION_V10_SQL).toContain(
      'reason_code=legacy_webhook_data_present',
    );
    expect(MIGRATION_V10_SQL).toContain('HINT =');
    expect(MIGRATION_V10_SQL).toContain(
      'DROP TABLE IF EXISTS supaoauth.webhook_deliveries;',
    );
    expect(MIGRATION_V10_SQL).toContain(
      'DROP TABLE IF EXISTS supaoauth.webhooks;',
    );
    expect(
      MIGRATION_V10_SQL.indexOf(
        'DROP TABLE IF EXISTS supaoauth.webhook_deliveries;',
      ),
    ).toBeLessThan(
      MIGRATION_V10_SQL.indexOf('DROP TABLE IF EXISTS supaoauth.webhooks;'),
    );
    expect(MIGRATION_V10_SQL).not.toMatch(/DROP TABLE[^;]+CASCADE/i);
  });

  it('keeps every forward-only migration in deterministic version order', () => {
    expect(HOSTED_MIGRATIONS).toEqual([
      { name: 'supauth-overlay-schema-v1', sql: MIGRATION_SQL },
      { name: 'supauth-overlay-hardening-v4', sql: MIGRATION_V4_SQL },
      { name: 'supauth-overlay-provisioning-v5', sql: MIGRATION_V5_SQL },
      { name: 'supauth-overlay-gotrue-authority-v6', sql: MIGRATION_V6_SQL },
      { name: 'supauth-overlay-function-access-v7', sql: MIGRATION_V7_SQL },
      { name: 'supauth-overlay-project-claims-v8', sql: MIGRATION_V8_SQL },
      {
        name: 'supauth-overlay-legacy-webhook-revoke-v9',
        sql: MIGRATION_V9_SQL,
      },
      {
        name: 'supauth-overlay-legacy-webhook-retirement-v10',
        sql: MIGRATION_V10_SQL,
      },
      {
        name: 'supauth-overlay-application-permissions-v11',
        sql: MIGRATION_V11_SQL,
      },
      {
        name: 'supauth-overlay-account-claim-state-v12',
        sql: MIGRATION_V12_SQL,
      },
      {
        name: 'supauth-overlay-rls-permission-projection-v13',
        sql: MIGRATION_V13_SQL,
      },
      {
        name: 'supauth-overlay-connector-runtime-kind-v14',
        sql: MIGRATION_V14_SQL,
      },
      {
        name: 'supauth-overlay-connector-runtime-kind-repair-v15',
        sql: MIGRATION_V15_SQL,
      },
      {
        name: 'supauth-overlay-function-access-repair-v16',
        sql: MIGRATION_V16_SQL,
      },
      {
        name: 'supauth-overlay-organization-template-default-v17',
        sql: MIGRATION_V17_SQL,
      },
      {
        name: 'supauth-overlay-organization-template-idempotency-v18',
        sql: MIGRATION_V18_SQL,
      },
      {
        name: 'supauth-overlay-organization-template-permissions-v19',
        sql: MIGRATION_V19_SQL,
      },
      {
        name: 'supauth-overlay-organization-template-permissions-v20',
        sql: MIGRATION_V20_SQL,
      },
      {
        name: 'supauth-overlay-organization-template-permissions-v21',
        sql: MIGRATION_V21_SQL,
      },
      {
        name: 'supauth-overlay-rls-runtime-hardening-v22',
        sql: MIGRATION_V22_SQL,
      },
    ]);
    expect(migrateSrc).toContain('for (const migration of HOSTED_MIGRATIONS)');
    expect(migrateSrc).toContain('await sql.unsafe(migration.sql)');
  });

  it('adds an immutable connector runtime-kind backfill and typed enterprise factory seeds', () => {
    expect(MIGRATION_V14_SQL).toContain(
      'ADD COLUMN IF NOT EXISTS runtime_kind',
    );
    expect(MIGRATION_V14_SQL).toContain(
      "provider_id = 'oidc-enterprise' THEN 'custom_oidc'",
    );
    expect(MIGRATION_V14_SQL).toContain(
      "provider_id = 'saml-enterprise' THEN 'saml'",
    );
    expect(MIGRATION_V14_SQL).toContain(
      "CHECK (runtime_kind IN ('builtin_oauth', 'custom_oidc', 'saml'))",
    );
    expect(MIGRATION_V14_SQL).toContain(
      '"identifier","name","client_id","client_secret","issuer"',
    );
    expect(MIGRATION_V14_SQL).toContain('"required":["name"]');
    expect(MIGRATION_V14_SQL).toContain(
      '"one_of":[["metadata_url","metadata_xml"]]',
    );
  });

  it('repairs legacy factory placeholders without rewriting the v14 migration', () => {
    expect(MIGRATION_V15_SQL).toContain("SET runtime_kind = 'builtin_oauth'");
    expect(MIGRATION_V15_SQL).toContain(
      "provider_id IN ('oidc-enterprise', 'saml-enterprise')",
    );
    expect(MIGRATION_V15_SQL).toContain(
      "runtime_kind IN ('custom_oidc', 'saml')",
    );
  });

  it('adds forward-only account claim proof and state columns without changing prior migrations', () => {
    expect(MIGRATION_V12_SQL).toContain(
      'ALTER TABLE supaoauth.account_provisioning_records',
    );
    expect(MIGRATION_V12_SQL).toContain('claim_proof_hash');
    expect(MIGRATION_V12_SQL).toContain('claim_state');
    expect(MIGRATION_V12_SQL).toContain('claim_operation_id');
    expect(MIGRATION_V12_SQL).toContain('claim_lease_expires_at');
    expect(MIGRATION_V12_SQL).toContain('claim_password_hash');
    expect(MIGRATION_V12_SQL).toContain(
      "initial_password_claimed THEN 'claimed'",
    );
    expect(MIGRATION_V12_SQL).toContain('claim_state IN');
    expect(MIGRATION_V12_SQL).toContain('password_update_unknown');
    expect(MIGRATION_SQL).not.toContain('claim_proof_hash');
    expect(MIGRATION_V11_SQL).not.toContain('claim_proof_hash');
  });

  it('grants only authenticated callers direct access to their own permission projection', () => {
    expect(MIGRATION_V13_SQL).toContain(
      'REVOKE ALL ON FUNCTION supaoauth.current_permission_claims(UUID) FROM PUBLIC, anon',
    );
    expect(MIGRATION_V13_SQL).toContain(
      'GRANT EXECUTE ON FUNCTION supaoauth.current_permission_claims(UUID) TO authenticated',
    );
    expect(MIGRATION_V13_SQL).toContain(
      "ALTER FUNCTION supaoauth.current_permission_claims(UUID) SET search_path = ''",
    );
  });

  it('reads only the current schema-v2 project projection and rejects legacy roots', () => {
    expect(MIGRATION_V8_SQL).toContain("current_database() ~ '^supa_.+$'");
    expect(MIGRATION_V8_SQL).toContain("namespace ->> 'schema_version' = '2'");
    expect(MIGRATION_V8_SQL).toContain(
      "namespace -> 'projects' -> project_ref",
    );
    expect(MIGRATION_V8_SQL).toContain(
      "project_ref -> 'projection_unavailable'",
    );
    expect(MIGRATION_V8_SQL).not.toContain("namespace -> 'permissions'");
    expect(MIGRATION_V8_SQL).toContain('supaoauth.current_project_claims()');
    expect(MIGRATION_V8_SQL).toContain(
      'GRANT EXECUTE ON FUNCTION supaoauth.current_project_claims() TO authenticated',
    );
  });

  it('enforces forced RLS with a runtime-only policy and hardens helper search paths', () => {
    expect(MIGRATION_V22_SQL).toContain(
      'CREATE ROLE supaoauth_overlay_runtime',
    );
    expect(MIGRATION_V22_SQL).toContain('NOBYPASSRLS');
    expect(MIGRATION_V22_SQL).toContain(
      'ALTER TABLE supaoauth.api_resources ENABLE ROW LEVEL SECURITY',
    );
    expect(MIGRATION_V22_SQL).toContain(
      'ALTER TABLE supaoauth.api_resources FORCE ROW LEVEL SECURITY',
    );
    expect(MIGRATION_V22_SQL).toContain(
      'CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.api_resources',
    );
    expect(MIGRATION_V22_SQL).toContain('FROM PUBLIC, anon, authenticated');
    expect(MIGRATION_V22_SQL).toContain(
      "ALTER FUNCTION supaoauth.current_project_claims() SET search_path = ''",
    );
    expect(MIGRATION_V22_SQL).toContain(
      "ALTER FUNCTION supaoauth.current_permission_claims(UUID) SET search_path = ''",
    );
    expect(MIGRATION_V22_SQL).not.toMatch(/GRANT\s+[^;]+\s+TO\s+PUBLIC/i);
    const policySource = readFileSync(
      join(
        root,
        'packages/auth-server/src/db/policies/supauth_overlay_rls.sql',
      ),
      'utf8',
    );
    expect(MIGRATION_V22_SQL.startsWith(policySource)).toBe(true);
  });

  it('selects schema-v2 permissions across project, application, and organization contexts', () => {
    expect(MIGRATION_V11_SQL).toContain('supaoauth.current_project_claims()');
    expect(MIGRATION_V11_SQL).toContain("auth.jwt() ->> 'client_id'");
    expect(MIGRATION_V11_SQL).toContain(
      "project_claims -> 'applications' -> trusted_application_id",
    );
    expect(MIGRATION_V11_SQL).toContain(
      "permission_claims -> 'organizations' -> target_organization_id::text",
    );
    expect(MIGRATION_V11_SQL).toContain(
      "project_claims ->> 'application_id' = trusted_application_id",
    );
  });

  it('inherits selected root permissions when an organization projection is absent', () => {
    const organizationScopeStart = MIGRATION_V11_SQL.indexOf(
      '), organization_scoped AS (',
    );
    const organizationScopeSql = MIGRATION_V11_SQL.slice(
      organizationScopeStart,
      MIGRATION_V11_SQL.indexOf('  SELECT CASE', organizationScopeStart),
    );

    expect(organizationScopeSql).toContain(
      "THEN permission_claims -> 'organizations' -> target_organization_id::text",
    );
    expect(organizationScopeSql).toContain('ELSE permission_claims');
    expect(organizationScopeSql).not.toContain("ELSE '{}'::jsonb");
  });

  it('fails closed for missing, unavailable, or truncated permission projections', () => {
    expect(MIGRATION_V11_SQL).toContain("ELSE '{}'::jsonb");
    expect(MIGRATION_V11_SQL).toContain(
      "project_claims -> 'projection_unavailable'",
    );
    expect(MIGRATION_V11_SQL).toContain(
      "application_claims -> 'permissions_truncated'",
    );
    expect(MIGRATION_V11_SQL).toContain(
      "permission_claims -> 'permissions_truncated'",
    );
    expect(MIGRATION_V11_SQL).toContain(
      'supaoauth.current_permission_claims(target_organization_id)',
    );
  });

  it('binds explicit application checks to the token or narrowed project application', () => {
    expect(MIGRATION_V11_SQL).toContain(
      "COALESCE(token_application_id, NULLIF(project_claims ->> 'application_id', '')) = client_id",
    );
    expect(MIGRATION_V11_SQL).toContain(
      'supaoauth.authorize(permission_name, organization_id)',
    );
  });
});
