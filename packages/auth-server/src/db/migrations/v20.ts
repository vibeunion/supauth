export const MIGRATION_V20_SQL = `-- 将组织模板中存量权限名称统一迁移为冒号形式（resource:action）。
-- 仅转换显式已知的旧权限名；未知点号权限保留原值，交由 migrate:colon-permissions 报告人工处理。
WITH permission_name_map(old_name, new_name) AS (
  VALUES
    ('account_center.manage', 'account_center:manage'),
    ('account_center.read', 'account_center:read'),
    ('api_resources.manage', 'api_resources:manage'),
    ('api_resources.read', 'api_resources:read'),
    ('applications.manage', 'applications:manage'),
    ('applications.read', 'applications:read'),
    ('audit.export', 'audit:export'),
    ('audit.read', 'audit:read'),
    ('audit.read_sensitive', 'audit:read_sensitive'),
    ('connectors.manage', 'connectors:manage'),
    ('connectors.read', 'connectors:read'),
    ('consents.manage', 'consents:manage'),
    ('consents.read', 'consents:read'),
    ('operations.manage', 'operations:manage'),
    ('operations.read', 'operations:read'),
    ('organizations.members.manage', 'organizations.members:manage'),
    ('organizations.settings.manage', 'organizations.settings:manage'),
    ('organizations.manage', 'organizations:manage'),
    ('organizations.read', 'organizations:read'),
    ('roles.manage', 'roles:manage'),
    ('roles.read', 'roles:read'),
    ('security.manage', 'security:manage'),
    ('security.read', 'security:read'),
    ('tenant.members.manage', 'tenant.members:manage'),
    ('tenant.members.read', 'tenant.members:read'),
    ('tenant_config.manage', 'tenant_config:manage'),
    ('tenant_config.read', 'tenant_config:read'),
    ('users.manage', 'users:manage'),
    ('users.read', 'users:read'),
    ('webhooks.manage', 'webhooks:manage'),
    ('webhooks.read', 'webhooks:read'),
    ('webhooks.replay', 'webhooks:replay'),
    ('organization.manage', 'organizations:manage'),
    ('organization.members.manage', 'organizations.members:manage'),
    ('organization.settings.manage', 'organizations.settings:manage'),
    ('resource.read', 'api_resources:read'),
    ('resource.write', 'api_resources:manage'),
    ('users.write', 'users:manage')
),
templates_prepared AS (
  SELECT
    templates.id,
    COALESCE((
      SELECT jsonb_agg(
        CASE
          WHEN jsonb_typeof(role_item.value) = 'object' AND role_item.value ? 'permissions'
          THEN jsonb_set(role_item.value, '{permissions}', COALESCE((
            SELECT jsonb_agg(to_jsonb(dedup.permission) ORDER BY dedup.first_order)
            FROM (
              SELECT DISTINCT ON (mapped.permission)
                mapped.permission,
                mapped.permission_order AS first_order
              FROM (
                SELECT
                  permission_item.ordinality AS permission_order,
                  COALESCE(
                    (
                      SELECT mapped_name.new_name
                      FROM permission_name_map mapped_name
                      WHERE mapped_name.old_name = permission_item.value
                    ),
                    permission_item.value
                  ) AS permission
                FROM jsonb_array_elements_text(
                  CASE
                    WHEN jsonb_typeof(role_item.value->'permissions') = 'array'
                    THEN role_item.value->'permissions'
                    ELSE '[]'::jsonb
                  END
                ) WITH ORDINALITY AS permission_item(value, ordinality)
              ) mapped
              ORDER BY mapped.permission, mapped.permission_order
            ) dedup
          ), '[]'::jsonb))
          ELSE role_item.value
        END
        ORDER BY role_item.ordinality
      )
      FROM jsonb_array_elements(COALESCE(templates.template_roles, '[]'::jsonb))
        WITH ORDINALITY AS role_item(value, ordinality)
    ), '[]'::jsonb) AS template_roles,
    COALESCE((
      SELECT jsonb_agg(
        CASE
          WHEN jsonb_typeof(dedup.scope_value) = 'object'
          THEN jsonb_set(
            dedup.scope_value,
            '{name}',
            to_jsonb(dedup.new_name)
          )
          ELSE dedup.scope_value
        END
        ORDER BY dedup.first_order
      )
      FROM (
        SELECT DISTINCT ON (mapped.new_name)
          mapped.new_name,
          mapped.scope_order AS first_order,
          mapped.scope_value
        FROM (
          SELECT
            scope_item.ordinality AS scope_order,
            scope_item.value AS scope_value,
            COALESCE(
              (
                SELECT mapped_name.new_name
                FROM permission_name_map mapped_name
                WHERE mapped_name.old_name = scope_item.value->>'name'
              ),
              COALESCE(scope_item.value->>'name', '')
            ) AS new_name
          FROM jsonb_array_elements(COALESCE(templates.template_scopes, '[]'::jsonb))
            WITH ORDINALITY AS scope_item(value, ordinality)
        ) mapped
        ORDER BY mapped.new_name, mapped.scope_order
      ) dedup
    ), '[]'::jsonb) AS template_scopes
  FROM supaoauth.organization_templates AS templates
)
UPDATE supaoauth.organization_templates AS templates
SET template_roles = prepared.template_roles,
    template_scopes = prepared.template_scopes,
    updated_at = now()
FROM templates_prepared AS prepared
WHERE templates.id = prepared.id
  AND (
    templates.template_roles IS DISTINCT FROM prepared.template_roles
    OR templates.template_scopes IS DISTINCT FROM prepared.template_scopes
  );
`;
