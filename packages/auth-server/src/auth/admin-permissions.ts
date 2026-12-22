import type { Static } from '../../../shared/src/schema.js';
import type { AdminPrincipalSchema } from '../../../shared/src/admin-auth-contracts.js';
import { createRoutePermissionResolver, permissionGrantSatisfies } from '@supacloud/app';
import { RoutePermissions } from '../../generated/permissions.js';

export type AdminPrincipal = Static<typeof AdminPrincipalSchema>;

const RESOURCE_PERMISSIONS: Record<string, string> = {
  applications: 'applications',
  users: 'users',
  organizations: 'organizations',
  roles: 'roles',
  resources: 'api_resources',
  connectors: 'connectors',
  webhooks: 'webhooks',
  audit: 'audit',
  consents: 'consents',
  'security-config': 'security',
  'sign-in-experience': 'security',
  'auth-config': 'security',
  'mfa-config': 'security',
  tenant: 'tenant.members',
  'tenant-config': 'tenant_config',
  'enterprise-sso': 'connectors',
  'org-templates': 'organizations',
  'auth-hooks': 'security',
  'account-provisioning': 'account_center',
  'my-account': 'account_center',
  passkeys: 'account_center',
  capabilities: 'tenant_config',
  compatibility: 'operations',
  'api-versions': 'operations',
  'admin-tools': 'operations',
  provisioning: 'operations',
  'rbac-bridge': 'operations',
  'route-gate': 'operations',
  sync: 'operations',
};

const resolveCompiledRoutePermission = createRoutePermissionResolver(RoutePermissions);

/**
 * Resolves the built-in SupaCloud route permission compiled into `generated/permissions.ts`.
 * Returns `undefined` when the route has no declared permission or is not in the compiled table.
 */
export function compiledRoutePermission(method: string, pathname: string): string | undefined {
  return resolveCompiledRoutePermission(method, pathname)?.permission;
}

export function isPublicAdminPath(pathname: string): boolean {
  return pathname === '/v1/health'
    || pathname.startsWith('/v1/runtime')
    || pathname === '/v1/auth'
    || pathname.startsWith('/v1/auth/')
    || pathname.startsWith('/v1/public')
    || pathname.startsWith('/swagger');
}

function fallbackAdminAction(method: string, pathname: string): string {
  if ((method === 'GET' || method === 'POST') && (pathname === '/v1/audit/export' || pathname === '/v1/audit/export/')) return 'audit:export';
  if (method === 'GET' && /^\/v1\/audit\/export\/[^/]+(?:\/download)?$/.test(pathname)) return 'audit:export';
  if (method === 'GET' && /^\/v1\/audit\/(?!export(?:\/|$)|integrity\/?$)[^/]+\/?$/.test(pathname)) {
    return 'audit:read_sensitive';
  }
  if (method === 'POST' && /\/v1\/webhooks\/[^/]+\/deliveries\/[^/]+\/replay$/.test(pathname)) {
    return 'webhooks:replay';
  }
  if (!['GET', 'HEAD'].includes(method) && /^\/v1\/organizations\/[^/]+\/(?:members|invitations)(?:\/|$)/.test(pathname)) {
    return 'organizations.members:manage';
  }
  if (!['GET', 'HEAD'].includes(method) && /^\/v1\/organizations\/[^/]+\/(?:applications|branding|jit|mfa-policy)(?:\/|$)/.test(pathname)) {
    return 'organizations.settings:manage';
  }

  const resource = pathname.split('/')[2];
  const permissionPrefix = RESOURCE_PERMISSIONS[resource ?? ''] || 'operations';
  return `${permissionPrefix}:${method === 'GET' || method === 'HEAD' ? 'read' : 'manage'}`;
}

export function requiredAdminAction(method: string, pathname: string): string | null {
  if (!pathname.startsWith('/v1/') || isPublicAdminPath(pathname)) return null;
  const normalizedMethod = method === 'HEAD' ? 'GET' : method.toUpperCase();
  const compiled = compiledRoutePermission(normalizedMethod, pathname);
  if (compiled !== undefined) return compiled;
  return fallbackAdminAction(normalizedMethod, pathname);
}

export function principalHasAction(principal: AdminPrincipal, action: string): boolean {
  // 与 @supauth/authorization-core 一致：显式原子能力集合，不隐式推导 manage -> read。
  return permissionGrantSatisfies(principal.permissions, action);
}
