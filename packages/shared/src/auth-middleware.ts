import { decodeJwtPayloadUnsafe, parseBearerToken } from './mcp-auth.js';

export interface SupaoauthAuthContext {
  userId: string;
  email: string | null;
  role: string | null;
  roles: string[];
  permissions: string[];
  organizations: Array<{
    id: string;
    role: string | null;
    permissions: string[];
  }>;
  primaryOrgId: string | null;
  aal: string | null;
  scopes: string[];
  claims: Record<string, unknown>;
}

export type VerifyAccessTokenFn = (
  token: string,
) => Promise<Record<string, unknown> | null> | Record<string, unknown> | null;

export interface RequireAuthOptions {
  authorizationHeader?: string | null;
  token?: string | null;
  verifyToken?: VerifyAccessTokenFn;
  requiredPermissions?: string[];
  requiredRoles?: string[];
  organizationId?: string;
}

export type RequireAuthResult =
  | { ok: true; context: SupaoauthAuthContext }
  | { ok: false; status: 401 | 403; error: string; message: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function stringList(value: unknown): string[] {
  if (!isUnknownArray(value)) return [];
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim()) items.push(entry.trim());
  }
  return [...new Set(items)];
}

/**
 * Extracts normalized user, role, permission, and organization projections from a decoded JWT payload.
 */
export function extractAuthContext(claims: Record<string, unknown>): SupaoauthAuthContext {
  const userId = typeof claims['sub'] === 'string' ? claims['sub'] : '';
  const email = typeof claims['email'] === 'string' ? claims['email'] : null;
  const role = typeof claims['role'] === 'string' ? claims['role'] : null;
  const aal = typeof claims['aal'] === 'string' ? claims['aal'] : null;
  const scopes = typeof claims['scope'] === 'string'
    ? claims['scope'].split(/\s+/).filter(Boolean)
    : [];

  const appMeta = isPlainRecord(claims['app_metadata']) ? claims['app_metadata'] : null;
  const ns = appMeta && isPlainRecord(appMeta['supaoauth'])
    ? appMeta['supaoauth']
    : isPlainRecord(claims['supaoauth'])
      ? claims['supaoauth']
      : null;

  const permissions = ns ? stringList(ns['permissions']) : stringList(claims['permissions']);
  const roles = ns ? stringList(ns['roles']) : stringList(claims['roles']);
  const primaryOrgId = ns && typeof ns['primaryOrgId'] === 'string'
    ? ns['primaryOrgId']
    : typeof claims['org_id'] === 'string'
      ? claims['org_id']
      : null;

  const rawOrgs = ns && isUnknownArray(ns['organizations']) ? ns['organizations'] : [];
  const organizations: SupaoauthAuthContext['organizations'] = [];
  for (const entry of rawOrgs) {
    if (!isPlainRecord(entry) || typeof entry['id'] !== 'string') continue;
    organizations.push({
      id: entry['id'],
      role: typeof entry['role'] === 'string' ? entry['role'] : null,
      permissions: stringList(entry['permissions']),
    });
  }

  return {
    userId,
    email,
    role,
    roles,
    permissions,
    organizations,
    primaryOrgId,
    aal,
    scopes,
    claims,
  };
}

/**
 * Checks whether an auth context holds a required permission globally or within the specified organization.
 */
export function hasPermission(
  context: SupaoauthAuthContext,
  permission: string,
  organizationId?: string,
): boolean {
  if (organizationId) {
    const org = context.organizations.find((item) => item.id === organizationId);
    if (!org) return false;
    return org.permissions.includes(permission) || context.permissions.includes(permission);
  }
  if (context.permissions.includes(permission)) return true;
  return context.organizations.some((item) => item.permissions.includes(permission));
}

export function hasAnyPermission(
  context: SupaoauthAuthContext,
  permissions: readonly string[],
  organizationId?: string,
): boolean {
  return permissions.some((permission) => hasPermission(context, permission, organizationId));
}

export function hasRole(
  context: SupaoauthAuthContext,
  roleName: string,
  organizationId?: string,
): boolean {
  if (organizationId) {
    const org = context.organizations.find((item) => item.id === organizationId);
    return org?.role === roleName;
  }
  return context.roles.includes(roleName) || context.organizations.some((item) => item.role === roleName);
}

/**
 * Framework-agnostic request auth verifier for Next.js / SvelteKit / Hono / Elysia / Express.
 * When `verifyToken` is provided, signature and issuer checks run through it before claim decoding.
 */
export async function requireAuth(options: RequireAuthOptions): Promise<RequireAuthResult> {
  const token = options.token?.trim() || parseBearerToken(options.authorizationHeader ?? null);
  if (!token) {
    return { ok: false, status: 401, error: 'missing_token', message: 'Missing Bearer access token' };
  }

  let claims: Record<string, unknown> | null;
  if (options.verifyToken) {
    claims = await options.verifyToken(token);
  } else {
    claims = decodeJwtPayloadUnsafe(token);
  }
  if (!claims || typeof claims['sub'] !== 'string' || !claims['sub']) {
    return { ok: false, status: 401, error: 'invalid_token', message: 'Invalid or expired access token' };
  }

  const context = extractAuthContext(claims);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof claims['exp'] === 'number' && claims['exp'] <= nowSeconds) {
    return { ok: false, status: 401, error: 'token_expired', message: 'Access token has expired' };
  }

  if (options.requiredRoles && options.requiredRoles.length > 0) {
    const roleOk = options.requiredRoles.some((r) => hasRole(context, r, options.organizationId));
    if (!roleOk) {
      return { ok: false, status: 403, error: 'insufficient_role', message: 'Required role is missing' };
    }
  }

  if (options.requiredPermissions && options.requiredPermissions.length > 0) {
    const missing = options.requiredPermissions.filter((perm) => !hasPermission(context, perm, options.organizationId));
    if (missing.length > 0) {
      return {
        ok: false,
        status: 403,
        error: 'insufficient_permission',
        message: `Missing required permissions: ${missing.join(', ')}`,
      };
    }
  }

  return { ok: true, context };
}
