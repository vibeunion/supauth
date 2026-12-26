import {
  defineDatabaseModule,
  type FunctionDecl,
  type GrantDecl,
  type PolicyDecl,
} from '@supacloud/db/governance';

/**
 * SupaAuth 数据库治理清单。
 *
 * 维护来源是追加式迁移、`src/db/functions` 与 `src/db/policies`；本清单声明
 * 运行时需要与 PostgreSQL Catalog 对账的表、RLS 策略、RPC 函数与授权。
 * overlay 表只由 auth-server Function 通过项目角色访问，因此策略目标为专用
 * 运行时角色 `supaoauth_overlay_runtime`；`anon` / `authenticated` 默认拒绝。
 *
 * 表操作当前由 Function 内的 Drizzle SQL 直接执行，不属于
 * postrust-data-api / durable-command / governed-sql-rpc / legacy-rpc 四类
 * 公开入口，故暂不声明 operationOwnership，也不启用 ownership 强制模式。
 */
const overlayTables = [
  'account_provisioning_records',
  'api_resources',
  'api_version_log',
  'application_bindings',
  'application_consent_settings',
  'application_sign_in_experience',
  'connector_factories',
  'connectors',
  'enterprise_sso_config',
  'oauth_consent_decisions',
  'organization_template_instantiations',
  'organization_templates',
  'scopes',
  'security_config',
  'sign_in_experience',
  'tenant_configs',
] as const;

const rlsPolicySource = 'src/db/policies/supauth_overlay_rls.sql';
const rlsPolicyTests = ['src/db/policies/supauth_overlay_rls.test.sql'];

function overlayPolicy(table: (typeof overlayTables)[number]): PolicyDecl {
  return {
    name: 'supaoauth_overlay_runtime_all',
    table: `supaoauth.${table}`,
    operation: 'all',
    roles: ['supaoauth_overlay_runtime'],
    usingExpr: 'true',
    checkExpr: 'true',
    source: rlsPolicySource,
    tests: rlsPolicyTests,
  };
}

const functions: FunctionDecl[] = [
  {
    name: 'supaoauth.current_project_ref',
    signature: 'supaoauth.current_project_ref()',
    source: 'src/db/functions/current_project_ref.sql',
    security: 'invoker',
    tests: ['src/db/tests/functions/current_project_ref.test.sql'],
  },
  {
    name: 'supaoauth.current_project_claims',
    signature: 'supaoauth.current_project_claims()',
    source: 'src/db/functions/current_project_claims.sql',
    security: 'definer',
    tests: ['src/db/tests/functions/current_project_claims.test.sql'],
  },
  {
    name: 'supaoauth.current_permission_claims',
    signature: 'supaoauth.current_permission_claims(uuid)',
    source: 'src/db/functions/current_permission_claims.sql',
    security: 'definer',
    tests: ['src/db/tests/functions/current_permission_claims.test.sql'],
  },
  {
    name: 'supaoauth.authorize',
    signature: 'supaoauth.authorize(text, uuid)',
    source: 'src/db/functions/authorize.sql',
    security: 'definer',
    tests: ['src/db/tests/functions/authorize.test.sql'],
  },
  {
    name: 'supaoauth.has_permission',
    signature: 'supaoauth.has_permission(text, uuid)',
    source: 'src/db/functions/has_permission.sql',
    security: 'definer',
    tests: ['src/db/tests/functions/has_permission.test.sql'],
  },
  {
    name: 'supaoauth.has_org_permission',
    signature: 'supaoauth.has_org_permission(uuid, text)',
    source: 'src/db/functions/has_org_permission.sql',
    security: 'definer',
    tests: ['src/db/tests/functions/has_org_permission.test.sql'],
  },
  {
    name: 'supaoauth.app_has_org_permission',
    signature: 'supaoauth.app_has_org_permission(text, uuid, text)',
    source: 'src/db/functions/app_has_org_permission.sql',
    security: 'definer',
    tests: ['src/db/tests/functions/app_has_org_permission.test.sql'],
  },
];

const grants: GrantDecl[] = [
  {
    object: 'supaoauth.current_project_claims',
    privilege: 'EXECUTE',
    role: 'authenticated',
    source: 'src/db/functions/current_project_claims.sql',
  },
  {
    object: 'supaoauth.current_permission_claims',
    privilege: 'EXECUTE',
    role: 'authenticated',
    source: 'src/db/functions/current_permission_claims.sql',
  },
  {
    object: 'supaoauth.authorize',
    privilege: 'EXECUTE',
    role: 'authenticated',
    source: 'src/db/functions/authorize.sql',
  },
  {
    object: 'supaoauth.has_permission',
    privilege: 'EXECUTE',
    role: 'authenticated',
    source: 'src/db/functions/has_permission.sql',
  },
  {
    object: 'supaoauth.has_org_permission',
    privilege: 'EXECUTE',
    role: 'authenticated',
    source: 'src/db/functions/has_org_permission.sql',
  },
  {
    object: 'supaoauth.app_has_org_permission',
    privilege: 'EXECUTE',
    role: 'authenticated',
    source: 'src/db/functions/app_has_org_permission.sql',
  },
];

export default defineDatabaseModule({
  name: 'supaoauth',
  tables: overlayTables.map((table) => `supaoauth.${table}`),
  policies: overlayTables.map(overlayPolicy),
  functions,
  triggers: [],
  grants,
});
