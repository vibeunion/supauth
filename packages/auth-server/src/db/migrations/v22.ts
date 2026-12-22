export const MIGRATION_V22_SQL = `-- SupaAuth overlay 表的运行时数据库访问边界。
--
-- auth-server Function 通过项目数据库角色 role_<projectRef> 直接访问 overlay；
-- 该角色被授予专用的 NOLOGIN 角色 supaoauth_overlay_runtime，RLS 策略只允许
-- 该运行时角色访问当前租户数据库中的行。anon / authenticated / PUBLIC 没有
-- 表级授权也没有匹配策略，默认拒绝；项目角色已有的操作级表授权仍由 V16 控制。
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supaoauth_overlay_runtime') THEN
    CREATE ROLE supaoauth_overlay_runtime
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE supaoauth_overlay_runtime
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

DO $$
DECLARE
  project_role TEXT := 'role_' || regexp_replace(current_database(), '^supa_', '');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = project_role) THEN
    EXECUTE format('GRANT supaoauth_overlay_runtime TO %I', project_role);
  END IF;
END
$$;

-- account_provisioning_records
ALTER TABLE supaoauth.account_provisioning_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.account_provisioning_records FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.account_provisioning_records FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.account_provisioning_records;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.account_provisioning_records
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- api_resources
ALTER TABLE supaoauth.api_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.api_resources FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.api_resources FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.api_resources;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.api_resources
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- api_version_log
ALTER TABLE supaoauth.api_version_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.api_version_log FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.api_version_log FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.api_version_log;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.api_version_log
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- application_bindings
ALTER TABLE supaoauth.application_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.application_bindings FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.application_bindings FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.application_bindings;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.application_bindings
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- application_consent_settings
ALTER TABLE supaoauth.application_consent_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.application_consent_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.application_consent_settings FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.application_consent_settings;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.application_consent_settings
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- application_sign_in_experience
ALTER TABLE supaoauth.application_sign_in_experience ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.application_sign_in_experience FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.application_sign_in_experience FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.application_sign_in_experience;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.application_sign_in_experience
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- connector_factories
ALTER TABLE supaoauth.connector_factories ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.connector_factories FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.connector_factories FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.connector_factories;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.connector_factories
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- connectors
ALTER TABLE supaoauth.connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.connectors FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.connectors FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.connectors;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.connectors
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- enterprise_sso_config
ALTER TABLE supaoauth.enterprise_sso_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.enterprise_sso_config FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.enterprise_sso_config FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.enterprise_sso_config;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.enterprise_sso_config
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- oauth_consent_decisions
ALTER TABLE supaoauth.oauth_consent_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.oauth_consent_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.oauth_consent_decisions FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.oauth_consent_decisions;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.oauth_consent_decisions
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- organization_template_instantiations
ALTER TABLE supaoauth.organization_template_instantiations ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.organization_template_instantiations FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.organization_template_instantiations FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.organization_template_instantiations;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.organization_template_instantiations
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- organization_templates
ALTER TABLE supaoauth.organization_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.organization_templates FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.organization_templates FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.organization_templates;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.organization_templates
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- scopes
ALTER TABLE supaoauth.scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.scopes FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.scopes FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.scopes;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.scopes
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- security_config
ALTER TABLE supaoauth.security_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.security_config FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.security_config FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.security_config;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.security_config
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- sign_in_experience
ALTER TABLE supaoauth.sign_in_experience ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.sign_in_experience FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.sign_in_experience FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.sign_in_experience;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.sign_in_experience
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- tenant_configs
ALTER TABLE supaoauth.tenant_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE supaoauth.tenant_configs FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE supaoauth.tenant_configs FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.tenant_configs;
CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.tenant_configs
  FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true);

-- 历史上创建过、但新项目不再创建的临时表：存在时同样纳入运行时边界。
DO $$
DECLARE
  legacy_table TEXT;
BEGIN
  FOREACH legacy_table IN ARRAY ARRAY[
    'application_secrets',
    'provisioning_records',
    'user_consents'
  ] LOOP
    IF to_regclass(format('supaoauth.%I', legacy_table)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE supaoauth.%I ENABLE ROW LEVEL SECURITY', legacy_table);
      EXECUTE format('ALTER TABLE supaoauth.%I FORCE ROW LEVEL SECURITY', legacy_table);
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE supaoauth.%I FROM PUBLIC, anon, authenticated',
        legacy_table
      );
      EXECUTE format('DROP POLICY IF EXISTS supaoauth_overlay_runtime_all ON supaoauth.%I', legacy_table);
      EXECUTE format(
        'CREATE POLICY supaoauth_overlay_runtime_all ON supaoauth.%I FOR ALL TO supaoauth_overlay_runtime USING (true) WITH CHECK (true)',
        legacy_table
      );
    END IF;
  END LOOP;
END
$$;

-- 权限投影函数统一固定空 search_path，并只向 authenticated 开放已验证的调用入口。
ALTER FUNCTION supaoauth.current_project_ref() SET search_path = '';
REVOKE ALL ON FUNCTION supaoauth.current_project_ref() FROM PUBLIC, anon;

ALTER FUNCTION supaoauth.current_project_claims() SET search_path = '';
REVOKE ALL ON FUNCTION supaoauth.current_project_claims() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supaoauth.current_project_claims() TO authenticated;

ALTER FUNCTION supaoauth.current_permission_claims(UUID) SET search_path = '';
REVOKE ALL ON FUNCTION supaoauth.current_permission_claims(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supaoauth.current_permission_claims(UUID) TO authenticated;

ALTER FUNCTION supaoauth.authorize(TEXT, UUID) SET search_path = '';
REVOKE ALL ON FUNCTION supaoauth.authorize(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supaoauth.authorize(TEXT, UUID) TO authenticated;

ALTER FUNCTION supaoauth.has_permission(TEXT, UUID) SET search_path = '';
REVOKE ALL ON FUNCTION supaoauth.has_permission(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supaoauth.has_permission(TEXT, UUID) TO authenticated;

ALTER FUNCTION supaoauth.has_org_permission(UUID, TEXT) SET search_path = '';
REVOKE ALL ON FUNCTION supaoauth.has_org_permission(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supaoauth.has_org_permission(UUID, TEXT) TO authenticated;

ALTER FUNCTION supaoauth.app_has_org_permission(TEXT, UUID, TEXT) SET search_path = '';
REVOKE ALL ON FUNCTION supaoauth.app_has_org_permission(TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supaoauth.app_has_org_permission(TEXT, UUID, TEXT) TO authenticated;
`;
