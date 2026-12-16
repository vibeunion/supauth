import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { AppPermissions, RoutePermissions } from '../../generated/permissions.js';
import { createCompiledModules } from '../../generated/application.js';
import { adminHttpAspect, readDeclaredRoutePermission } from '../app/admin-aspect.js';
import {
  compiledRoutePermission,
  isPublicAdminPath,
  requiredAdminAction,
} from '../auth/admin-permissions.js';
import { PERMISSION_CATALOG } from '../../../admin-console/src/lib/permission-catalog.js';

const NON_ADMIN_PROTOCOL_PATHS = new Set([
  'POST /v1/auth-hooks/before-user-created',
  'POST /v1/auth-hooks/custom-access-token',
  'POST /v1/organizations/:orgId/invitations/:invitationId/accept',
]);

function materializeRoutePath(pattern: string): string {
  return pattern
    .split('/')
    .map((segment, index) => {
      if (segment === '*') return 'nested/object.png';
      if (segment.startsWith(':')) {
        return segment === ':action' ? 'resend' : `sample-${index}`;
      }
      return segment;
    })
    .join('/');
}

describe('SupaCloud built-in declarative route permissions', () => {
  test('populates AppPermissions from compiled route decorators and strictly matches the Admin Console catalog', () => {
    const generatedPermissions = Object.values(AppPermissions).sort();
    expect(generatedPermissions.length).toBe(32);
    const catalogNames = PERMISSION_CATALOG.map((entry) => entry.name).sort();
    expect(new Set(catalogNames).size).toBe(catalogNames.length);
    expect(catalogNames).toEqual(generatedPermissions);
    const colonPattern = /^[a-z][a-z0-9._-]*:[a-z][a-z0-9._-]*$/;
    expect(generatedPermissions.every((permission) => colonPattern.test(permission))).toBe(true);
    const declaredPermissions = RoutePermissions
      .map((entry) => entry.permission)
      .filter((permission): permission is string => typeof permission === 'string');
    expect(declaredPermissions.length).toBeGreaterThan(0);
    expect(declaredPermissions.every((permission) => colonPattern.test(permission))).toBe(true);
    const configSource = readFileSync(new URL('../../supacloud.config.ts', import.meta.url), 'utf8');
    expect(configSource).toContain("permissions: { syntax: 'colon' }");
  });

  test('every protected /v1/* admin route binds an explicit built-in permission in RoutePermissions and matches runtime resolution', () => {
    const modules = createCompiledModules();
    const manifestByRoute = new Map(
      RoutePermissions.map((entry) => [`${entry.method} ${entry.path} ${entry.handler}`, entry]),
    );
    let protectedCount = 0;

    for (const mod of modules) {
      for (const ctrl of mod.controllers) {
        for (const route of ctrl.routes) {
          const fullPath = (`/${ctrl.path}/${route.path}`).replace(/\/+/g, '/').replace(/\/$/, '') || '/';
          const key = `${route.method} ${fullPath}`;
          const manifestEntry = manifestByRoute.get(`${route.method} ${fullPath} ${route.handler}`);
          expect(manifestEntry).toBeDefined();
          const hasAdminAspect = (route.aspects ?? []).includes(adminHttpAspect);
          const concretePath = materializeRoutePath(fullPath);

          if (
            !fullPath.startsWith('/v1/')
            || isPublicAdminPath(fullPath)
            || NON_ADMIN_PROTOCOL_PATHS.has(key)
          ) {
            expect(manifestEntry?.permission).toBeUndefined();
            expect(compiledRoutePermission(route.method, concretePath)).toBeUndefined();
            continue;
          }

          expect(hasAdminAspect).toBe(true);
          expect(manifestEntry?.permission).toBeDefined();
          expect(compiledRoutePermission(route.method, concretePath)).toBe(manifestEntry?.permission);
          expect(requiredAdminAction(route.method, concretePath)).toBe(manifestEntry?.permission ?? null);
          protectedCount += 1;
        }
      }
    }

    expect(protectedCount).toBe(215);
    const boundInManifest = RoutePermissions.filter((entry) => entry.permission !== undefined);
    expect(boundInManifest.length).toBe(protectedCount);
  });

  test('readDeclaredRoutePermission extracts clean string permissions and ignores malformed metadata', () => {
    expect(readDeclaredRoutePermission({ permission: 'roles:manage' })).toBe('roles:manage');
    expect(readDeclaredRoutePermission({ permission: '  audit:export  ' })).toBe('audit:export');
    expect(readDeclaredRoutePermission({ permission: '' })).toBeUndefined();
    expect(readDeclaredRoutePermission({})).toBeUndefined();
    expect(readDeclaredRoutePermission(null)).toBeUndefined();
  });

  test('imperative requireAdminAction calls match the route-declared permission in every management module', () => {
    const featuresDir = new URL('../app/features/', import.meta.url).pathname;
    const files = readdirSync(featuresDir).filter((file) => file.endsWith('.module.ts')).sort();
    let checked = 0;

    for (const file of files) {
      const source = readFileSync(`${featuresDir}/${file}`, 'utf8');
      const actionPermissions = new Map<string, string>();
      for (const match of source.matchAll(/class\s+(\w+)\s*\{\s*execute\([^)]*\)\s*\{([\s\S]*?)\n  \}/g)) {
        const permission = match[2]?.match(/requireAdminAction\(['"]([^'"]+)['"]\)/)?.[1];
        if (match[1] && permission) actionPermissions.set(match[1], permission);
      }
      const decoratorPattern = /@(Get|Post|Put|Patch|Delete)\(/g;
      const decoratorStarts = [...source.matchAll(decoratorPattern)].map((match) => match.index ?? 0);
      for (const [index, start] of decoratorStarts.entries()) {
        const block = source.slice(start, decoratorStarts[index + 1] ?? source.length);
        const permission = block.match(/permission:\s*"([^"]+)"/)?.[1];
        if (!permission) continue;
        const handler = block.match(/\n\s*(?:async\s+)?(\w+)\(/)?.[1];
        const actionProperty = block.match(/this\.(\w+)Action\.execute/)?.[1];
        if (!actionProperty || !handler) continue;
        const constructorType = source.match(new RegExp(`private readonly ${actionProperty}Action:\\s*(\\w+)`))?.[1];
        const actionClass = constructorType ?? `${actionProperty[0]?.toUpperCase()}${actionProperty.slice(1)}Action`;
        const declaredAction = actionPermissions.get(actionClass);
        if (!declaredAction) continue;
        expect({ file, handler, permission, actionClass, declaredAction }).toEqual({
          file,
          handler,
          permission,
          actionClass,
          declaredAction: permission,
        });
        checked += 1;
      }
    }

    expect(checked).toBe(112);
  });
});
