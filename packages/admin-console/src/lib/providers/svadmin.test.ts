import { afterEach, describe, expect, mock, test } from 'bun:test';

type AccessControlProvider = {
  options?: { buttons?: unknown; catalog?: { permissions: readonly string[] } };
  can(input: { resource: string; action: string }): Promise<unknown>;
};

let registeredProvider: AccessControlProvider | undefined;

mock.module('@svadmin/core', () => ({
  createPermissionAccessControlProvider(
    snapshot: { permissions: readonly string[] },
    options: { buttons?: unknown; catalog?: { permissions: readonly string[] } },
  ) {
    if (options.catalog) {
      if (new Set(options.catalog.permissions).size !== options.catalog.permissions.length) {
        throw new TypeError('Permission catalog contains duplicate permissions');
      }
      const allowed = new Set(options.catalog.permissions);
      for (const perm of snapshot.permissions) {
        if (!allowed.has(perm)) {
          throw new TypeError(`Permission snapshot contains grants outside the expected catalog: ${perm}`);
        }
      }
    }
    const permissions = new Set(snapshot.permissions);
    return {
      options,
      async can({ resource, action }: { resource: string; action: string }) {
        const permission = `${resource}:${action}`;
        return permissions.has(permission)
          ? { can: true }
          : { can: false, reason: `Missing permission: ${permission}` };
      },
    };
  },
  getAccessControlProvider() {
    return registeredProvider;
  },
  resetAccessControlProvider() {
    registeredProvider = undefined;
  },
  setAccessControlProvider(provider: AccessControlProvider) {
    registeredProvider = provider;
  },
}));

const { getAccessControlProvider, resetAccessControlProvider } = await import('@svadmin/core');
const {
  ADMIN_PERMISSION_APPLICATION_ID,
  ADMIN_PERMISSION_CATALOG,
  ADMIN_PERMISSION_CATALOG_VERSION,
  buildAdminAccessMap,
  createAdminPermissionSnapshot,
  registerAdminAccessControl,
} = await import('./svadmin-permissions');

afterEach(() => resetAccessControlProvider());

describe('SVAdmin integration', () => {
  test('projects colon-separated SupaOAuth grants into SVAdmin permissions including roles:read and roles:manage', () => {
    expect(createAdminPermissionSnapshot({ permissions: ['audit:read', 'roles:manage', 'tenant.members:manage'] })).toEqual({
      applicationId: ADMIN_PERMISSION_APPLICATION_ID,
      catalogVersion: ADMIN_PERMISSION_CATALOG_VERSION,
      permissions: [
        'audit:list',
        'audit:show',
        'roles:list',
        'roles:show',
        'roles:create',
        'roles:edit',
        'roles:delete',
        'tenant.members:list',
        'tenant.members:show',
        'tenant.members:create',
        'tenant.members:edit',
        'tenant.members:delete',
      ],
    });
  });

  test('maps UI actions to the least-privilege SupaOAuth grants and returns a synchronous AccessMap', async () => {
    const accessMap = await registerAdminAccessControl({
      getPermissions: async () => ({ permissions: ['applications:manage', 'roles:read'] }),
    });
    expect(accessMap).toMatchObject({
      'applications:create': true,
      'applications:delete': true,
      'applications:manage': true,
      'roles:list': true,
      'roles:show': true,
      'roles:read': true,
    });
    expect(accessMap?.['roles:create']).toBeUndefined();
    const provider = getAccessControlProvider();
    await expect(provider?.can({ resource: 'applications', action: 'list' })).resolves.toEqual({ can: true });
    await expect(provider?.can({ resource: 'applications', action: 'create' })).resolves.toEqual({ can: true });
    await expect(provider?.can({ resource: 'applications', action: 'delete' })).resolves.toEqual({ can: true });
    await expect(provider?.can({ resource: 'roles', action: 'list' })).resolves.toEqual({ can: true });
    await expect(provider?.can({ resource: 'roles', action: 'create' })).resolves.toEqual({
      can: false,
      reason: 'Missing permission: roles:create',
    });
    await expect(provider?.can({ resource: 'applications', action: 'export' })).resolves.toEqual({
      can: false,
      reason: 'Missing permission: applications:export',
    });
  });

  test('keeps sensitive fields and exports explicit', async () => {
    await registerAdminAccessControl({
      getPermissions: async () => ({ permissions: ['audit:read', 'audit:read_sensitive', 'audit:export'] }),
    });
    const provider = getAccessControlProvider();
    await expect(provider?.can({ resource: 'audit', action: 'show' })).resolves.toEqual({ can: true });
    await expect(provider?.can({ resource: 'audit', action: 'field' })).resolves.toEqual({ can: true });
    await expect(provider?.can({ resource: 'audit', action: 'export' })).resolves.toEqual({ can: true });
  });

  test('ignores legacy dot-separated and unknown permissions without granting access', async () => {
    expect(createAdminPermissionSnapshot({
      permissions: ['audit.read', 'audit:unknown', 'roles:read'],
    })).toEqual({
      applicationId: ADMIN_PERMISSION_APPLICATION_ID,
      catalogVersion: ADMIN_PERMISSION_CATALOG_VERSION,
      permissions: ['roles:list', 'roles:show'],
    });
    const accessMap = buildAdminAccessMap({ permissions: ['audit.read', 'unknown:permission', 'roles:read'] });
    expect(accessMap['audit.read']).toBeUndefined();
    expect(accessMap['unknown:permission']).toBeUndefined();
    expect(accessMap['audit:list']).toBeUndefined();
    expect(accessMap['roles:list']).toBe(true);

    await expect(registerAdminAccessControl({
      getPermissions: async () => ({ permissions: ['audit.read', 'roles:read'] }),
    })).resolves.toMatchObject({ 'roles:list': true });
    await expect(getAccessControlProvider()?.can({ resource: 'audit', action: 'show' })).resolves.toEqual({
      can: false,
      reason: 'Missing permission: audit:show',
    });
  });

  test('expands the backend wildcard into the known admin catalog and AccessMap without leaking wildcard key', () => {
    const snapshot = createAdminPermissionSnapshot({ permissions: ['*'] });
    expect(snapshot.permissions).toContain('users:list');
    expect(snapshot.permissions).toContain('roles:create');
    expect(snapshot.permissions).toContain('audit:export');
    expect(snapshot.permissions).not.toContain('*');

    const accessMap = buildAdminAccessMap({ permissions: ['*'] });
    expect(accessMap['applications:create']).toBe(true);
    expect(accessMap['roles:create']).toBe(true);
    expect(accessMap['roles:manage']).toBe(true);
    expect(accessMap['*']).toBeUndefined();
  });

  test('keeps ADMIN_PERMISSION_CATALOG deduplicated for overlapping read/write/manage grants', () => {
    expect(new Set(ADMIN_PERMISSION_CATALOG.permissions).size).toBe(
      ADMIN_PERMISSION_CATALOG.permissions.length,
    );
    expect(ADMIN_PERMISSION_CATALOG.permissions).toContain('users:list');
    expect(ADMIN_PERMISSION_CATALOG.permissions).toContain('users:delete');
    expect(ADMIN_PERMISSION_CATALOG.permissions).toContain('roles:list');
    expect(ADMIN_PERMISSION_CATALOG.permissions).toContain('roles:create');
  });

  test('registers the permission projection without replacing backend authorization and clears on null snapshot', async () => {
    await registerAdminAccessControl({ getPermissions: async () => ({ permissions: ['audit:read'] }) });
    const provider = getAccessControlProvider();
    expect(provider?.options?.buttons).toEqual({ enableAccessControl: true, hideIfUnauthorized: false });
    await expect(provider?.can({ resource: 'audit', action: 'show' })).resolves.toEqual({ can: true });
    await expect(provider?.can({ resource: 'users', action: 'list' })).resolves.toEqual({
      can: false,
      reason: 'Missing permission: users:list',
    });

    const cleared = await registerAdminAccessControl({ getPermissions: async () => null });
    expect(cleared).toBeNull();
    expect(getAccessControlProvider()).toBeUndefined();
  });
});
