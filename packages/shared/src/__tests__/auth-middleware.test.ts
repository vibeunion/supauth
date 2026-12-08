import { describe, expect, it } from 'bun:test';
import {
  extractAuthContext,
  hasAnyPermission,
  hasPermission,
  hasRole,
  requireAuth,
} from '../auth-middleware.js';

function fakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.sig`;
}

describe('auth middleware RBAC & org helper', () => {
  it('extracts permissions, roles, and organizations from app_metadata.supaoauth', () => {
    const ctx = extractAuthContext({
      sub: 'user-1',
      email: 'alice@example.com',
      role: 'authenticated',
      aal: 'aal2',
      scope: 'openid profile email',
      app_metadata: {
        supaoauth: {
          permissions: ['docs:read'],
          roles: ['editor'],
          primaryOrgId: 'org-1',
          organizations: [
            { id: 'org-1', role: 'admin', permissions: ['billing:manage'] },
          ],
        },
      },
    });
    expect(ctx.userId).toBe('user-1');
    expect(ctx.primaryOrgId).toBe('org-1');
    expect(hasPermission(ctx, 'billing:manage', 'org-1')).toBe(true);
    expect(hasPermission(ctx, 'billing:manage', 'org-2')).toBe(false);
    expect(hasAnyPermission(ctx, ['missing:perm', 'docs:read'])).toBe(true);
    expect(hasRole(ctx, 'admin', 'org-1')).toBe(true);
    expect(hasRole(ctx, 'editor')).toBe(true);
  });

  it('enforces verification, expiration, roles, and permissions in requireAuth', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const validClaims = {
      sub: 'user-2',
      exp: futureExp,
      app_metadata: {
        supaoauth: {
          roles: ['operator'],
          permissions: ['orders:read'],
          organizations: [{ id: 'org-a', role: 'owner', permissions: ['orders:write'] }],
        },
      },
    };
    const token = fakeJwt(validClaims);

    const missing = await requireAuth({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.status).toBe(401);

    const denied = await requireAuth({
      authorizationHeader: `Bearer ${token}`,
      verifyToken: () => validClaims,
      requiredPermissions: ['orders:write'],
      organizationId: 'org-b',
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);

    const allowed = await requireAuth({
      authorizationHeader: `Bearer ${token}`,
      verifyToken: () => validClaims,
      requiredRoles: ['owner'],
      requiredPermissions: ['orders:write'],
      organizationId: 'org-a',
    });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.context.userId).toBe('user-2');
  });
});
