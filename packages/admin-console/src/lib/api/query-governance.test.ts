import { describe, expect, test } from 'bun:test';
import { writable } from 'svelte/store';
import {
  SUPAUTH_ADMIN_QUERY_TAGS,
  createSupAuthAdminCommandScope,
  createSupAuthAdminQueryKeys,
  invalidateSupAuthAdminTags,
  resolveSupAuthAdminDenial,
} from './query-governance';

describe('SupAuth Admin Console @supacloud/query & @supacloud/app-svelte convergence', () => {
  test('isolates query keys across project, tenant and actor scopes and invalidates matching tags only', async () => {
    const scopeA = { projectRef: 'proj-a', tenantId: 'org-1', actorId: 'admin-1' };
    const scopeB = { projectRef: 'proj-b', tenantId: 'org-1', actorId: 'admin-1' };
    const keysA = createSupAuthAdminQueryKeys(scopeA);
    const keysB = createSupAuthAdminQueryKeys(scopeB);

    expect(keysA.applications({ page: 1 })).not.toEqual(keysB.applications({ page: 1 }));
    expect(keysA.roleDetail('role-owner')).not.toEqual(keysB.roleDetail('role-owner'));

    const matched: string[] = [];
    await invalidateSupAuthAdminTags(
      {
        async invalidateQueries(filters) {
          const hitA = filters.predicate?.({
            queryKey: keysA.applicationDetail('app-1'),
            meta: {
              tags: [
                SUPAUTH_ADMIN_QUERY_TAGS.applications,
                SUPAUTH_ADMIN_QUERY_TAGS.applicationDetail('app-1'),
              ],
            },
          });
          const hitB = filters.predicate?.({
            queryKey: keysB.applicationDetail('app-1'),
            meta: {
              tags: [
                SUPAUTH_ADMIN_QUERY_TAGS.applications,
                SUPAUTH_ADMIN_QUERY_TAGS.applicationDetail('app-1'),
              ],
            },
          });
          if (hitA) matched.push('proj-a:app-1');
          if (hitB) matched.push('proj-b:app-1');
        },
      },
      [SUPAUTH_ADMIN_QUERY_TAGS.applicationDetail('app-1')],
      scopeA,
    );

    expect(matched).toEqual(['proj-a:app-1']);
  });

  test('rotates command scope on target/navigation transitions and formats ReBAC v1.1 denial diagnostics', () => {
    const target = writable('org:1/role:editor');
    let onNavigateInvalidate: (() => void) | undefined;
    const scope = createSupAuthAdminCommandScope({
      target,
      onNavigate(invalidate) {
        onNavigateInvalidate = invalidate;
      },
    });

    const first = scope.begin('rbac:role.update');
    expect(first.isCurrent()).toBe(true);
    target.set('org:1/role:admin');
    expect(first.isCurrent()).toBe(false);
    expect(first.signal.aborted).toBe(true);

    const second = scope.begin('rbac:role.update');
    expect(second.isCurrent()).toBe(true);
    onNavigateInvalidate?.();
    expect(second.isCurrent()).toBe(false);

    const denial = resolveSupAuthAdminDenial(
      {
        error: {
          code: 'permission_denied',
          explanation: {
            allowed: false,
            status: 403,
            denyReason: 'missing_resource_relation',
            permission: 'applications:secret.rotate',
            domainType: 'application',
            domainId: 'app-client-1',
            resourceExistsInTenant: true,
            permissions: [],
            capabilities: {},
            activeRoles: ['developer'],
            matchedRelations: [],
            requiredRelations: ['app_owner'],
            requiredRoles: ['tenant_admin'],
            grantableByRoles: ['tenant_admin'],
            grantableByRelations: ['app_owner'],
            permissionCatalogVersion: 'supauth-2026.12',
            permissionCatalogDigest: 'f'.repeat(64),
          },
        },
      },
      { requestId: 'req-supauth-403' },
    );

    expect(denial).not.toBeNull();
    expect(denial?.view.grantableByRelationBadges).toEqual(['app_owner']);
    expect(denial?.view.permissionCatalogVersion).toBe('supauth-2026.12');
    expect(denial?.ticket).toContain('req-supauth-403');
    expect(denial?.ticket).toContain('可委托审批关系: app_owner');
    expect(denial?.ticket).toContain('权限目录版本: supauth-2026.12');
  });
});
