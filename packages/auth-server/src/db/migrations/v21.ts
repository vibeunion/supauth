export const MIGRATION_V21_SQL = `-- 将组织模板中存量权限名称统一迁移为冒号形式（resource:action）。
-- 仅转换显式已知的旧权限名；未知点号权限、非数组字段、非对象角色/作用域及缺失 name 的脏数据保持原值。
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
    CASE
      WHEN jsonb_typeof(templates.template_roles) = 'array' THEN
        COALESCE((
          SELECT jsonb_agg(
            CASE
              WHEN jsonb_typeof(role_item.value) = 'object'
                AND jsonb_typeof(role_item.value->'permissions') = 'array'
              THEN jsonb_set(role_item.value, '{permissions}', COALESCE((
                SELECT jsonb_agg(dedup.permission ORDER BY dedup.first_order)
                FROM (
                  SELECT DISTINCT ON (mapped.permission::text)
                    mapped.permission,
                    mapped.permission_order AS first_order
                  FROM (
                    SELECT
                      permission_item.ordinality AS permission_order,
                      CASE
                        WHEN jsonb_typeof(permission_item.value) = 'string' THEN
                          to_jsonb(COALESCE(
                            (
                              SELECT mapped_name.new_name
                              FROM permission_name_map mapped_name
                              WHERE mapped_name.old_name = permission_item.value #>> '{}'
                            ),
                            permission_item.value #>> '{}'
                          ))
                        ELSE permission_item.value
                      END AS permission
                    FROM jsonb_array_elements(role_item.value->'permissions')
                      WITH ORDINALITY AS permission_item(value, ordinality)
                  ) mapped
                  ORDER BY mapped.permission::text, mapped.permission_order
                ) dedup
              ), '[]'::jsonb))
              ELSE role_item.value
            END
            ORDER BY role_item.ordinality
          )
          FROM jsonb_array_elements(templates.template_roles)
            WITH ORDINALITY AS role_item(value, ordinality)
        ), '[]'::jsonb)
      ELSE templates.template_roles
    END AS template_roles,
    CASE
      WHEN jsonb_typeof(templates.template_scopes) = 'array' THEN
        COALESCE((
          SELECT jsonb_agg(
            CASE
              WHEN dedup.new_name IS NULL THEN dedup.scope_value
              ELSE jsonb_set(dedup.scope_value, '{name}', to_jsonb(dedup.new_name))
            END
            ORDER BY dedup.first_order
          )
          FROM (
            SELECT DISTINCT ON (
              CASE
                WHEN mapped.new_name IS NULL THEN '__invalid__:' || mapped.scope_order::text
                ELSE mapped.new_name
              END
            )
              mapped.new_name,
              mapped.scope_order AS first_order,
              mapped.scope_value
            FROM (
              SELECT
                scope_item.ordinality AS scope_order,
                scope_item.value AS scope_value,
                CASE
                  WHEN jsonb_typeof(scope_item.value) = 'object'
                    AND jsonb_typeof(scope_item.value->'name') = 'string'
                    AND COALESCE(scope_item.value->>'name', '') <> ''
                  THEN COALESCE(
                    (
                      SELECT mapped_name.new_name
                      FROM permission_name_map mapped_name
                      WHERE mapped_name.old_name = scope_item.value->>'name'
                    ),
                    scope_item.value->>'name'
                  )
                  ELSE NULL
                END AS new_name
              FROM jsonb_array_elements(templates.template_scopes)
                WITH ORDINALITY AS scope_item(value, ordinality)
            ) mapped
            ORDER BY
              CASE
                WHEN mapped.new_name IS NULL THEN '__invalid__:' || mapped.scope_order::text
                ELSE mapped.new_name
              END,
              mapped.scope_order
          ) dedup
        ), '[]'::jsonb)
      ELSE templates.template_scopes
    END AS template_scopes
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
