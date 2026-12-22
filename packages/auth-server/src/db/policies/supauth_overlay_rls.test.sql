-- @test supaoauth overlay 表启用并强制 RLS，且只声明运行时角色策略。
-- 由 supacloud-db / supacloud-compiler 做离线源契约与在线 Catalog 对账；
-- 真实 PostgreSQL 行为在 tests/integration/real-contract-postgres-overlay.test.ts 验证。
DO $$
DECLARE
  missing_tables TEXT;
  missing_policies TEXT;
BEGIN
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO missing_tables
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'supaoauth'
    AND c.relkind = 'r'
    AND c.relname IN (
      'account_provisioning_records', 'api_resources', 'api_version_log',
      'application_bindings', 'application_consent_settings',
      'application_sign_in_experience', 'connector_factories', 'connectors',
      'enterprise_sso_config', 'oauth_consent_decisions',
      'organization_template_instantiations', 'organization_templates',
      'scopes', 'security_config', 'sign_in_experience', 'tenant_configs'
    )
    AND NOT (c.relrowsecurity AND c.relforcerowsecurity);

  IF missing_tables IS NOT NULL THEN
    RAISE EXCEPTION 'overlay tables missing forced RLS: %', missing_tables;
  END IF;

  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO missing_policies
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'supaoauth'
    AND c.relkind = 'r'
    AND NOT EXISTS (
      SELECT 1
      FROM pg_policy p
      WHERE p.polrelid = c.oid
        AND p.polname = 'supaoauth_overlay_runtime_all'
        AND p.polcmd = '*'
        AND pg_get_expr(p.polqual, p.polrelid) = 'true'
        AND pg_get_expr(p.polwithcheck, p.polrelid) = 'true'
        AND pg_get_userbyid(p.polroles[1]) = 'supaoauth_overlay_runtime'
        AND p.polpermissive
    );

  IF missing_policies IS NOT NULL THEN
    RAISE EXCEPTION 'overlay tables missing runtime RLS policy: %', missing_policies;
  END IF;
END
$$;
