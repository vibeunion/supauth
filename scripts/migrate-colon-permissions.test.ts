import { describe, expect, test } from 'bun:test';
import {
  CANONICAL_PERMISSIONS,
  LEGACY_PERMISSION_MAP,
  canonicalCatalogDigest,
  migrateColonPermissions,
  migratePermissionNames,
  planCatalogMigration,
  planRoleMigration,
  planTemplateMigration,
  type CatalogRegistrationInput,
  type MigrationTransport,
  type RoleMigrationInput,
} from './migrate-colon-permissions-core.js';
import { createHttpMigrationTransport, createSupaCloudMigrationTransport } from './migrate-colon-permissions.js';

describe('colon permission migration core', () => {
  test('covers every canonical permission plus explicit legacy aliases', () => {
    for (const canonical of CANONICAL_PERMISSIONS) {
      const separator = canonical.indexOf(':');
      expect(separator).toBeGreaterThan(0);
      const legacy = `${canonical.slice(0, separator)}.${canonical.slice(separator + 1)}`;
      expect(LEGACY_PERMISSION_MAP.get(legacy)).toBe(canonical);
    }
    expect(LEGACY_PERMISSION_MAP.get('organization.manage')).toBe('organizations:manage');
    expect(LEGACY_PERMISSION_MAP.get('resource.write')).toBe('api_resources:manage');
    expect(LEGACY_PERMISSION_MAP.get('users.write')).toBe('users:manage');
    expect(LEGACY_PERMISSION_MAP.get('unknown.permission')).toBeUndefined();
  });

  test('migrates dot names and reports conflicts without rewriting unknown permissions', () => {
    const result = migratePermissionNames([
      'audit.read',
      'organizations.members.manage',
      'tenant.members.read',
      'audit.read_sensitive',
      'audit:read',
      'resource.write',
      'custom.permission',
    ], 'test');
    expect(result.permissions).toEqual([
      'audit:read',
      'organizations.members:manage',
      'tenant.members:read',
      'audit:read_sensitive',
      'api_resources:manage',
      'custom.permission',
    ]);
    expect(result.replacements).toEqual([
      { from: 'audit.read', to: 'audit:read' },
      { from: 'organizations.members.manage', to: 'organizations.members:manage' },
      { from: 'tenant.members.read', to: 'tenant.members:read' },
      { from: 'audit.read_sensitive', to: 'audit:read_sensitive' },
      { from: 'resource.write', to: 'api_resources:manage' },
    ]);
    expect(result.changed).toBe(true);
    expect(result.issues.map((issue) => issue.code)).toEqual(['CONFLICT', 'UNKNOWN_PERMISSION']);
    expect(result.issues.find((issue) => issue.code === 'UNKNOWN_PERMISSION')).toMatchObject({
      permission: 'custom.permission',
    });
  });

  test('reports invalid and unknown canonical permission entries and stays idempotent for known inputs', () => {
    expect(migratePermissionNames(['audit:read', 'audit:read_sensitive'], 'test')).toMatchObject({
      permissions: ['audit:read', 'audit:read_sensitive'],
      changed: false,
      issues: [],
    });
    expect(migratePermissionNames(['Audit:Read', 'audit read'], 'test').issues.map((issue) => issue.code)).toEqual([
      'INVALID_PERMISSION',
      'INVALID_PERMISSION',
    ]);
    const unknown = migratePermissionNames(['audit:read', 'custom:permission'], 'test');
    expect(unknown.permissions).toEqual(['audit:read', 'custom:permission']);
    expect(unknown.issues.map((issue) => issue.code)).toEqual(['UNKNOWN_PERMISSION']);
    expect(unknown.issues[0]).toMatchObject({ permission: 'custom:permission' });
  });

  test('plans role permission creates and deletes, and removes legacy duplicates on conflict', () => {
    const role: RoleMigrationInput = {
      id: 'role-1',
      name: 'admin',
      permissions: [
        { id: 'p1', name: 'audit.read' },
        { id: 'p2', name: 'roles.manage' },
        { id: 'p3', name: 'users.manage' },
        { id: 'p4', name: 'users:manage' },
        { id: 'p5', name: 'custom.permission' },
      ],
    };
    const plan = planRoleMigration(role);
    expect(plan.creates).toEqual(['audit:read', 'roles:manage']);
    expect(plan.deletes).toEqual([
      { permissionId: 'p1', name: 'audit.read', reason: 'migrated' },
      { permissionId: 'p2', name: 'roles.manage', reason: 'migrated' },
      { permissionId: 'p3', name: 'users.manage', reason: 'conflict' },
    ]);
    expect(plan.issues.map((issue) => issue.code)).toEqual(['UNKNOWN_PERMISSION', 'CONFLICT']);
    expect(plan.changed).toBe(true);

    const canonicalRole: RoleMigrationInput = {
      id: 'role-2',
      name: 'member',
      permissions: [{ id: 'p1', name: 'audit:read' }],
    };
    expect(planRoleMigration(canonicalRole)).toMatchObject({
      creates: [],
      deletes: [],
      changed: false,
      issues: [],
    });
  });

  test('plans organization template role permissions and scopes with conflict dedupe', () => {
    const template = {
      id: 'tpl-1',
      name: 'Default Organization',
      template_roles: [
        {
          name: 'owner',
          permissions: [
            'organization.manage',
            'organizations.members.manage',
            'resource.read',
            'resource.write',
            'api_resources.manage',
            'custom.permission',
          ],
        },
        { name: 'member', permissions: ['api_resources.read'] },
      ],
      template_scopes: [
        { name: 'organization.members.manage', description: 'Manage organization members' },
        { name: 'resource.write', description: 'Manage API resources' },
        { name: 'api_resources.manage', description: 'Duplicate target' },
      ],
    };
    const plan = planTemplateMigration(template);
    expect(plan.template_roles).toEqual([
      {
        name: 'owner',
        permissions: [
          'organizations:manage',
          'organizations.members:manage',
          'api_resources:read',
          'api_resources:manage',
          'custom.permission',
        ],
      },
      { name: 'member', permissions: ['api_resources:read'] },
    ]);
    expect(plan.template_scopes).toEqual([
      { name: 'organizations.members:manage', description: 'Manage organization members' },
      { name: 'api_resources:manage', description: 'Manage API resources' },
    ]);
    expect(plan.changed).toBe(true);
    expect(plan.rolesChanged).toBe(true);
    expect(plan.scopesChanged).toBe(true);
    expect(plan.issues.map((issue) => issue.code)).toEqual([
      'CONFLICT',
      'UNKNOWN_PERMISSION',
      'CONFLICT',
    ]);

    const secondPass = planTemplateMigration({
      ...template,
      template_roles: plan.template_roles,
      template_scopes: plan.template_scopes,
    });
    expect(secondPass.changed).toBe(false);
    expect(secondPass.issues.map((issue) => issue.code)).toEqual(['UNKNOWN_PERMISSION']);
  });

  test('plans permission catalog migration with canonical digest', () => {
    const plan = planCatalogMigration('supaoauth-admin-console', {
      version: '1',
      digest: 'old-digest',
      permissions: ['users.manage', 'audit.read', 'audit:read'],
      deprecated: { 'audit.read': 'audit:read' },
    });
    expect(plan.permissions).toEqual(['audit:read', 'users:manage']);
    expect(plan.digest).toBe(canonicalCatalogDigest('1', ['audit:read', 'users:manage']));
    expect(plan.changed).toBe(true);
    expect(plan.replacements).toEqual([
      { from: 'users.manage', to: 'users:manage' },
      { from: 'audit.read', to: 'audit:read' },
    ]);
    expect(plan.issues.map((issue) => issue.code)).toEqual(['CONFLICT']);
    expect(plan.deprecated).toEqual({ 'audit.read': 'audit:read' });

    const unchanged = planCatalogMigration('supaoauth-admin-console', {
      version: '1',
      digest: canonicalCatalogDigest('1', ['audit:read']),
      permissions: ['audit:read'],
    });
    expect(unchanged.changed).toBe(false);
    expect(unchanged.issues).toEqual([]);
  });

  test('applies migrations in create-then-delete order and is idempotent on rerun', async () => {
    const calls: string[] = [];
    let rolePermissions = [{ id: 'p1', name: 'audit.read' }];
    let template = {
      id: 'tpl-1',
      name: 'Default',
      template_roles: [{ name: 'owner', permissions: ['resource.read'] }],
      template_scopes: [{ name: 'resource.read', description: 'Read' }],
    } as Record<string, unknown>;
    let catalog: Record<string, unknown> = {
      version: '1',
      digest: 'old',
      permissions: ['audit.read'],
    };
    const transport: MigrationTransport = {
      async listRoles() {
        return [{ id: 'role-1', name: 'admin', permissions: rolePermissions }];
      },
      async createRolePermission(roleId, name) {
        calls.push(`create:${roleId}:${name}`);
        rolePermissions = [...rolePermissions, { id: `new-${name}`, name }];
      },
      async deleteRolePermission(roleId, permissionId) {
        calls.push(`delete:${roleId}:${permissionId}`);
        rolePermissions = rolePermissions.filter((entry) => entry.id !== permissionId);
      },
      async listOrgTemplates() {
        return [template];
      },
      async updateOrgTemplate(templateId, input) {
        calls.push(`template:${templateId}`);
        template = { ...template, ...input };
      },
      async getCatalog() {
        return catalog;
      },
      async putCatalog(applicationId, input: CatalogRegistrationInput) {
        calls.push(`catalog:${applicationId}`);
        catalog = { application_id: applicationId, ...input };
      },
    };

    const dryRun = await migrateColonPermissions(transport, {
      dryRun: true,
      allowUnknown: false,
      catalogApplicationId: 'supaoauth-admin-console',
    });
    expect(dryRun.blocked).toBe(false);
    expect(dryRun.applied).toBe(false);
    expect(dryRun.summary).toMatchObject({
      roles_changed: 1,
      role_permissions_created: 1,
      role_permissions_deleted: 1,
      templates_changed: 1,
      catalogs_changed: 1,
    });
    expect(calls).toEqual([]);

    const applied = await migrateColonPermissions(transport, {
      dryRun: false,
      allowUnknown: false,
      catalogApplicationId: 'supaoauth-admin-console',
    });
    expect(applied.applied).toBe(true);
    expect(calls).toEqual([
      'create:role-1:audit:read',
      'delete:role-1:p1',
      'template:tpl-1',
      'catalog:supaoauth-admin-console',
    ]);
    expect(rolePermissions).toEqual([{ id: 'new-audit:read', name: 'audit:read' }]);
    expect(template['template_roles']).toEqual([{ name: 'owner', permissions: ['api_resources:read'] }]);
    expect(catalog['permissions']).toEqual(['audit:read']);

    calls.length = 0;
    const rerun = await migrateColonPermissions(transport, {
      dryRun: false,
      allowUnknown: false,
      catalogApplicationId: 'supaoauth-admin-console',
    });
    expect(rerun.applied).toBe(true);
    expect(calls).toEqual([]);
    expect(rerun.summary).toMatchObject({
      roles_changed: 0,
      templates_changed: 0,
      catalogs_changed: 0,
    });
  });

  test('blocks apply on unknown canonical names unless explicitly allowed', async () => {
    const calls: string[] = [];
    const transport: MigrationTransport = {
      async listRoles() {
        return [{ id: 'role-1', name: 'admin', permissions: [{ id: 'p1', name: 'custom:permission' }] }];
      },
      async createRolePermission(roleId, name) {
        calls.push(`create:${roleId}:${name}`);
      },
      async deleteRolePermission(roleId, permissionId) {
        calls.push(`delete:${roleId}:${permissionId}`);
      },
      async listOrgTemplates() {
        return [];
      },
      async updateOrgTemplate() {
        calls.push('template');
      },
    };
    const blocked = await migrateColonPermissions(transport, { dryRun: false, allowUnknown: false });
    expect(blocked.blocked).toBe(true);
    expect(blocked.applied).toBe(false);
    expect(blocked.summary.unknown).toBe(1);
    expect(calls).toEqual([]);
    const allowed = await migrateColonPermissions(transport, { dryRun: true, allowUnknown: true });
    expect(allowed.blocked).toBe(false);
    expect(allowed.summary.unknown).toBe(1);
  });

  test('blocks apply on unknown legacy names unless explicitly allowed', async () => {
    const calls: string[] = [];
    const transport: MigrationTransport = {
      async listRoles() {
        return [{
          id: 'role-1',
          name: 'admin',
          permissions: [
            { id: 'p1', name: 'audit.read' },
            { id: 'p2', name: 'custom.permission' },
          ],
        }];
      },
      async createRolePermission(roleId, name) {
        calls.push(`create:${roleId}:${name}`);
      },
      async deleteRolePermission(roleId, permissionId) {
        calls.push(`delete:${roleId}:${permissionId}`);
      },
      async listOrgTemplates() {
        return [];
      },
      async updateOrgTemplate() {
        calls.push('template');
      },
    };

    const blocked = await migrateColonPermissions(transport, { dryRun: false, allowUnknown: false });
    expect(blocked.blocked).toBe(true);
    expect(blocked.applied).toBe(false);
    expect(blocked.summary.unknown).toBe(1);
    expect(calls).toEqual([]);

    const allowed = await migrateColonPermissions(transport, { dryRun: false, allowUnknown: true });
    expect(allowed.blocked).toBe(false);
    expect(allowed.applied).toBe(true);
    expect(calls).toEqual(['create:role-1:audit:read', 'delete:role-1:p1']);
  });
});

function createMockFetch(
  handler: (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => Promise<Response>,
): typeof fetch {
  return Object.assign(handler, { preconnect: () => {} });
}

describe('http migration transport', () => {
  test('reads roles and templates and writes through the admin API', async () => {
    const requests: Array<{ method: string; url: string; body?: unknown }> = [];
    const fetchImpl = createMockFetch(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      requests.push({ method, url, ...(body === undefined ? {} : { body }) });
      if (url.endsWith('/v1/roles')) {
        return new Response(JSON.stringify({
          items: [{
            id: 'role-1',
            name: 'admin',
            permissions: [{ id: 'p1', name: 'audit.read' }],
          }],
        }), { status: 200 });
      }
      if (url.endsWith('/v1/roles/role-1/permissions')) {
        return new Response(JSON.stringify({ id: 'p1', name: 'audit:read' }), { status: 201 });
      }
      if (url.endsWith('/v1/org-templates')) {
        return new Response(JSON.stringify({
          items: [{ id: 'tpl-1', name: 'Default', template_roles: [], template_scopes: [] }],
        }), { status: 200 });
      }
      if (url.endsWith('/v1/org-templates/tpl-1')) {
        return new Response(JSON.stringify({ id: 'tpl-1' }), { status: 200 });
      }
      if (method === 'DELETE') return new Response('', { status: 204 });
      return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
    });
    const transport = createHttpMigrationTransport({
      baseUrl: 'http://localhost:4010',
      token: 'test-admin-token',
      fetchImpl,
    });
    const roles = await transport.listRoles();
    expect(roles).toEqual([{
      id: 'role-1',
      name: 'admin',
      permissions: [{ id: 'p1', name: 'audit.read' }],
    }]);
    expect(await transport.listOrgTemplates?.()).toEqual([
      { id: 'tpl-1', name: 'Default', template_roles: [], template_scopes: [] },
    ]);
    await transport.createRolePermission('role-1', 'audit:read');
    await transport.deleteRolePermission('role-1', 'p1');
    await transport.updateOrgTemplate?.('tpl-1', { template_roles: [], template_scopes: [] });
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://localhost:4010/v1/roles',
      'GET http://localhost:4010/v1/org-templates',
      'POST http://localhost:4010/v1/roles/role-1/permissions',
      'DELETE http://localhost:4010/v1/roles/role-1/permissions/p1',
      'PUT http://localhost:4010/v1/org-templates/tpl-1',
    ]);
  });

  test('supports missing catalog detection and registration through the management API', async () => {
    const requests: Array<{ method: string; url: string; body?: unknown }> = [];
    const fetchImpl = createMockFetch(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      requests.push({ method, url, ...(body === undefined ? {} : { body }) });
      if (method === 'GET') return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const transport = createHttpMigrationTransport({
      baseUrl: 'http://localhost:4010',
      token: 'test-admin-token',
      fetchImpl,
      catalog: {
        baseUrl: 'http://localhost:9090',
        token: 'test-management-token',
        projectRef: 'abcdefghijklmnopqrst',
      },
    });
    expect(await transport.getCatalog?.('supaoauth-admin-console')).toBeNull();
    await transport.putCatalog?.('supaoauth-admin-console', {
      version: '1',
      digest: 'a'.repeat(64),
      permissions: ['audit:read'],
      deprecated: { 'audit.read': 'audit:read' },
    });
    expect(requests).toEqual([
      {
        method: 'GET',
        url: 'http://localhost:9090/v1/projects/abcdefghijklmnopqrst/rbac/catalogs/supaoauth-admin-console',
      },
      {
        method: 'PUT',
        url: 'http://localhost:9090/v1/projects/abcdefghijklmnopqrst/rbac/catalogs/supaoauth-admin-console',
        body: {
          version: '1',
          digest: 'a'.repeat(64),
          permissions: ['audit:read'],
          deprecated: { 'audit.read': 'audit:read' },
        },
      },
    ]);
  });

  test('migrates project RBAC roles and catalog directly through the management API', async () => {
    const requests: Array<{ method: string; url: string; body?: unknown }> = [];
    let rolePermissions = [{ id: 'p1', name: 'audit.read' }];
    let catalog: Record<string, unknown> | null = null;
    const fetchImpl = createMockFetch(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      requests.push({ method, url, ...(body === undefined ? {} : { body }) });
      if (method === 'GET' && url.endsWith('/rbac/roles')) {
        return new Response(JSON.stringify({
          items: [{ id: 'role-1', name: 'admin', permissions: rolePermissions }],
        }), { status: 200 });
      }
      if (method === 'POST' && url.endsWith('/rbac/roles/role-1/permissions')) {
        const parsed = body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
        rolePermissions = [...rolePermissions, { id: 'new-audit:read', name: String(parsed['name']) }];
        return new Response(JSON.stringify({ id: 'new-audit:read', name: parsed['name'] }), { status: 201 });
      }
      if (method === 'DELETE' && url.endsWith('/rbac/roles/role-1/permissions/p1')) {
        rolePermissions = rolePermissions.filter((entry) => entry.id !== 'p1');
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      if (method === 'GET' && url.endsWith('/rbac/catalogs/supaoauth-admin-console')) {
        if (!catalog) return new Response(JSON.stringify({ message: 'Permission catalog not found' }), { status: 404 });
        return new Response(JSON.stringify(catalog), { status: 200 });
      }
      if (method === 'PUT' && url.endsWith('/rbac/catalogs/supaoauth-admin-console')) {
        catalog = body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
        return new Response(JSON.stringify(catalog), { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
    });
    const transport = createSupaCloudMigrationTransport({
      baseUrl: 'http://localhost:9090',
      token: 'test-management-token',
      projectRef: 'abcdefghijklmnopqrst',
      fetchImpl,
    });
    const report = await migrateColonPermissions(transport, {
      dryRun: false,
      allowUnknown: false,
      skipTemplates: true,
      catalogApplicationId: 'supaoauth-admin-console',
    });
    expect(report.applied).toBe(true);
    expect(report.templates_skipped).toBe(true);
    expect(report.templates).toEqual([]);
    expect(report.summary).toMatchObject({
      roles_changed: 1,
      role_permissions_created: 1,
      role_permissions_deleted: 1,
      catalogs_changed: 0,
    });
    expect(rolePermissions).toEqual([{ id: 'new-audit:read', name: 'audit:read' }]);
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://localhost:9090/v1/projects/abcdefghijklmnopqrst/rbac/roles',
      'GET http://localhost:9090/v1/projects/abcdefghijklmnopqrst/rbac/catalogs/supaoauth-admin-console',
      'POST http://localhost:9090/v1/projects/abcdefghijklmnopqrst/rbac/roles/role-1/permissions',
      'DELETE http://localhost:9090/v1/projects/abcdefghijklmnopqrst/rbac/roles/role-1/permissions/p1',
    ]);
  });
});
