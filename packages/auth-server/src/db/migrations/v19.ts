export const MIGRATION_V19_SQL = `
WITH role_permission_rewrites AS (
  SELECT
    role_item.ordinality,
    role_item.value,
    COALESCE(
      jsonb_agg(
        to_jsonb(
          CASE permission_item.value
            WHEN 'organization.manage' THEN 'organizations.manage'
            WHEN 'organization.members.manage' THEN 'organizations.members.manage'
            WHEN 'organization.settings.manage' THEN 'organizations.settings.manage'
            WHEN 'resource.read' THEN 'api_resources.read'
            WHEN 'resource.write' THEN 'api_resources.manage'
            ELSE permission_item.value
          END
        )
        ORDER BY permission_item.ordinality
      ) FILTER (WHERE permission_item.value IS NOT NULL),
      '[]'::jsonb
    ) AS permissions
  FROM jsonb_array_elements(
    (SELECT template_roles FROM supaoauth.organization_templates WHERE is_default = true)
  ) WITH ORDINALITY AS role_item(value, ordinality)
  LEFT JOIN LATERAL jsonb_array_elements_text(COALESCE(role_item.value->'permissions', '[]'::jsonb))
    WITH ORDINALITY AS permission_item(value, ordinality) ON true
  GROUP BY role_item.ordinality, role_item.value
),
role_rewrites AS (
  SELECT
    ordinality,
    jsonb_set(value, '{permissions}', permissions) AS value
  FROM role_permission_rewrites
),
scope_rewrites AS (
  SELECT
    scope_item.ordinality,
    CASE scope_item.value->>'name'
      WHEN 'organization.manage' THEN 'organizations.manage'
      WHEN 'organization.members.manage' THEN 'organizations.members.manage'
      WHEN 'organization.settings.manage' THEN 'organizations.settings.manage'
      WHEN 'resource.read' THEN 'api_resources.read'
      WHEN 'resource.write' THEN 'api_resources.manage'
      ELSE scope_item.value->>'name'
    END AS name,
    CASE scope_item.value->>'name'
      WHEN 'organization.manage' THEN 'Manage organization settings'
      WHEN 'organization.members.manage' THEN 'Manage organization members'
      WHEN 'organization.settings.manage' THEN 'Manage organization configuration'
      WHEN 'resource.read' THEN 'Read API resources'
      WHEN 'resource.write' THEN 'Manage API resources'
      ELSE scope_item.value->>'description'
    END AS description
  FROM jsonb_array_elements(
    (SELECT template_scopes FROM supaoauth.organization_templates WHERE is_default = true)
  ) WITH ORDINALITY AS scope_item(value, ordinality)
),
new_roles AS (
  SELECT COALESCE(jsonb_agg(value ORDER BY ordinality), '[]'::jsonb) AS roles
  FROM role_rewrites
),
new_scopes AS (
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('name', name, 'description', description) ORDER BY ordinality),
    '[]'::jsonb
  ) AS scopes
  FROM scope_rewrites
)
UPDATE supaoauth.organization_templates AS templates
SET template_roles = new_roles.roles,
    template_scopes = new_scopes.scopes,
    updated_at = now()
FROM new_roles, new_scopes
WHERE templates.is_default = true
  AND (
    templates.template_roles::text LIKE '%"organization.manage"%'
    OR templates.template_roles::text LIKE '%"resource.read"%'
    OR templates.template_roles::text LIKE '%"resource.write"%'
  );
`;
