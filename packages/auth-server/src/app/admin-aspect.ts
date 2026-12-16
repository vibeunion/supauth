import { readRoutePermissionMetadata } from '@supacloud/app';
import { authorizeAdminRequest } from '../auth/index.js';
import { principalHasAction } from '../auth/admin-permissions.js';
import { currentAdminRequestContext } from '../auth/request-context.js';
import { ApiContractError } from '../utils/api-contract.js';

export function readDeclaredRoutePermission(metadata: unknown): string | undefined {
  return readRoutePermissionMetadata(metadata).permission;
}

export async function adminHttpAspect(
  context: { request?: Request; metadata?: unknown },
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  if (!context.request) throw new ApiContractError(401, 'unauthorized', 'Authentication required');
  const routePermission = readRoutePermissionMetadata(context.metadata);
  const denied = await authorizeAdminRequest(context.request, {
    declaredPermission: routePermission.permission,
    routeAuth: routePermission.auth,
  });
  return denied ?? await next();
}

export function requireAdminAction(action: string): void {
  const context = currentAdminRequestContext();
  if (!context) throw new ApiContractError(401, 'unauthorized', 'Authentication required');
  if (!principalHasAction(context.principal, action)) {
    throw new ApiContractError(403, 'insufficient_permissions', 'Permission denied', {
      required_action: action,
    });
  }
}
