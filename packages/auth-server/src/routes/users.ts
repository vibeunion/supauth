// User management routes with OpenAPI annotations


import { managementContract, decodeEndpointBody, decodeEndpointInput, decodeEndpointResponse, decodeManagementResponse, decodeManagementQuery } from '../utils/management-contract.js';
import { getSupaCloudAdapter, isSupaCloudApiError } from '../supacloud/adapter.js';
import * as auditRepo from '../repositories/audit.js';
import * as webhookDelivery from '../repositories/webhook-delivery.js';
import {
  mergeAdminUserAppMetadata,
  sanitizeAdminUserCreatePayload,
  sanitizeAdminUserUpdatePayload,
  userUpdateFailureBody,
} from './user-update-policy.js';
import {
  ApiContractError,
  capabilityUnavailable,
  cursorResponse,
  pagedResponse,
} from '../utils/api-contract.js';
import {
  passwordPolicyFromAuthConfig,
  passwordPolicyViolation,
} from '../utils/password-policy.js';
import { withoutSecrets } from '../utils/secrets.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';

const adapter = getSupaCloudAdapter();
const DEFAULT_USER_PAGE = 1;
const DEFAULT_USER_LIMIT = 50;
const MAX_USER_LIMIT = 100;

async function audit(eventType: string, resourceType: string, resourceId: string, details?: Record<string, unknown>) {
  await auditRepo.logAudit({ eventType, resourceType, resourceId, actorType: 'admin', details });
}

async function fireWebhook(eventType: string, data: Record<string, unknown>) {
  await webhookDelivery.dispatchEvent(webhookDelivery.buildEvent(eventType, data));
}

function gotrueGrantPage(upstream: unknown) {
  const page = pagedResponse(upstream);
  return { ...page, items: page.items.map((grant) => {
    if (!isRecord(grant)) {
      throw new ApiContractError(502, 'invalid_upstream_response', 'Upstream grant has an invalid shape');
    }
    return { ...grant, source: 'gotrue' };
  }) };
}

function parseUserPaginationValue(
  input: unknown,
  field: 'page' | 'limit',
  fallback: number,
  maximum: number,
): number {
  if (input === undefined) return fallback;
  const raw = typeof input === 'number' ? String(input) : input;
  const parsed = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new ApiContractError(
      400,
      'invalid_pagination',
      'Pagination parameters are outside the supported range.',
      { field, minimum: 1, maximum },
    );
  }
  return parsed;
}

function parseUserPagination(query: Record<string, unknown>) {
  return {
    page: parseUserPaginationValue(query["page"], 'page', DEFAULT_USER_PAGE, Number.MAX_SAFE_INTEGER),
    limit: parseUserPaginationValue(query["limit"], 'limit', DEFAULT_USER_LIMIT, MAX_USER_LIMIT),
  };
}

async function validateAdminCreatePassword(password: string): Promise<void> {
  let policy: ReturnType<typeof passwordPolicyFromAuthConfig>;
  try {
    policy = passwordPolicyFromAuthConfig(await adapter.getAuthConfig());
  } catch {
    throw new ApiContractError(
      503,
      'password_policy_unavailable',
      'Password policy is temporarily unavailable.',
    );
  }

  const violation = passwordPolicyViolation(password, policy);
  if (violation) {
    throw new ApiContractError(400, violation, 'Password does not satisfy the configured policy.');
  }
}

function isRecord(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate);
}

function isMissingUserDeleteError(error: unknown): boolean {
  if (!isSupaCloudApiError(error, [400, 404])) return false;
  if (error.status === 404) return true;
  let body: unknown;
  try {
    body = JSON.parse(error.body);
  } catch (parseError) {
    if (parseError instanceof SyntaxError) return false;
    throw parseError;
  }
  if (!isRecord(body)) return false;
  const nestedError = isRecord(body["error"]) ? body["error"] : {};
  return body["code"] === 'user_not_found'
    || body["error_code"] === 'user_not_found'
    || nestedError["code"] === 'user_not_found';
}

export const userRoutes = defineHttpOperations({ prefix: '/v1/users' }, {
  getRoot: defineHttpOperation('GET', '/', async ({ query: rawQuery }) => {
    const query = decodeManagementQuery('listUsers', rawQuery);
    const pagination = parseUserPagination(query);
    const users = await adapter.listUsers({
      page: pagination.page,
      limit: pagination.limit,
      search: query.search,
      email: query.email,
    });
    return decodeEndpointResponse('listUsers', pagedResponse(users, pagination));
  }, managementContract("GET", "/v1/users", {
    detail: { summary: 'List users', tags: ['Users'] },
  }, ({ query }) => { parseUserPagination(decodeManagementQuery('listUsers', query)); })),
  postRoot: defineHttpOperation('POST', '/', async ({ body, set }) => {
    const payload = sanitizeAdminUserCreatePayload(body);
    if (!payload.ok) {
      set.status = payload.status;
      return userUpdateFailureBody(payload);
    }
    if (typeof payload.data["password"] === 'string') {
      await validateAdminCreatePassword(payload.data["password"]);
    }
    const created = decodeEndpointResponse('createUser', withoutSecrets(
      await adapter.createUser(decodeEndpointBody('createUser', payload.data)),
    ));
    await audit('user.create', 'user', created.id);
    await fireWebhook('user.created', { user_id: created.id });
    return created;
  }, managementContract("POST", "/v1/users", {
    detail: { summary: 'Create a GoTrue user through SupaCloud', tags: ['Users'] },
  }, ({ body }) => {
    const input = sanitizeAdminUserCreatePayload(body);
    if (!input.ok) return Response.json(userUpdateFailureBody(input), { status: input.status });
  })),
  getByUserId: defineHttpOperation('GET', '/:userId', async ({ params }) => decodeEndpointResponse('getUser', await adapter.getUser(params.userId)), managementContract("GET", "/v1/users/:userId", {
    detail: { summary: 'Get user by ID', tags: ['Users'] },
  })),
  putByUserId: defineHttpOperation('PUT', '/:userId', async ({ params, body, set }) => {
    const payload = sanitizeAdminUserUpdatePayload(body);
    if (!payload.ok) {
      set.status = payload.status;
      return userUpdateFailureBody(payload);
    }

    const updateData = 'app_metadata' in payload.data
      ? mergeAdminUserAppMetadata(payload.data, await adapter.getUser(params.userId))
      : payload.data;
    const updated = await adapter.updateUser(params.userId, decodeEndpointBody('updateUser', updateData));
    await audit('user.update', 'user', params.userId);
    await fireWebhook('user.updated', { user_id: params.userId });
    return decodeEndpointResponse('updateUser', updated);
  }, managementContract("PUT", "/v1/users/:userId", {
    detail: { summary: 'Update user profile or metadata through SupaCloud', tags: ['Users', 'Account Center'] },
  }, ({ body }) => {
    const input = sanitizeAdminUserUpdatePayload(body);
    if (!input.ok) return Response.json(userUpdateFailureBody(input), { status: input.status });
  })),
  postByUserIdSuspend: defineHttpOperation('POST', '/:userId/suspend', async ({ params, body }) => {
    const result = body === undefined
      ? await adapter.suspendUser(params.userId)
      : await adapter.suspendUser(params.userId, decodeEndpointBody('suspendUser', body));
    await audit('user.suspend', 'user', params.userId);
    await fireWebhook('user.suspended', { user_id: params.userId });
    return decodeEndpointResponse('suspendUser', result);
  }, managementContract("POST", "/v1/users/:userId/suspend", {
    detail: { summary: 'Suspend user through SupaCloud', tags: ['Users', 'Account Center'] },
  })),
  postByUserIdUnsuspend: defineHttpOperation('POST', '/:userId/unsuspend', async ({ params }) => {
    const result = await adapter.unsuspendUser(params.userId);
    await audit('user.unsuspend', 'user', params.userId);
    await fireWebhook('user.unsuspended', { user_id: params.userId });
    return decodeManagementResponse('unsuspendUser', result);
  }, managementContract("POST", "/v1/users/:userId/unsuspend", {
    detail: { summary: 'Restore (unsuspend) user through SupaCloud', tags: ['Users', 'Account Center'] },
  })),
  deleteByUserId: defineHttpOperation('DELETE', '/:userId', async ({ params }) => {
    try {
      // SupaCloud's deletion fence makes an already-absent user look like a
      // successful idempotent delete. Read first so this compatibility route
      // preserves GoTrue's observable 404 contract for a missing user.
      await adapter.getUser(params.userId);
      await adapter.deleteUser(params.userId);
    } catch (error) {
      if (isMissingUserDeleteError(error)) {
        throw new ApiContractError(404, 'not_found', 'User was not found.');
      }
      throw error;
    }
    await audit('user.delete', 'user', params.userId);
    await fireWebhook('user.deleted', { user_id: params.userId });
  }, managementContract("DELETE", "/v1/users/:userId", {
    detail: { summary: 'Delete user', tags: ['Users'] },
  })),
  getByUserIdSessions: defineHttpOperation('GET', '/:userId/sessions', async () => {
    throw capabilityUnavailable('gotrue_admin_user_sessions');
  }, managementContract("GET", "/v1/users/:userId/sessions", {
    detail: { hide: true },
  })),
  postByUserIdSessions: defineHttpOperation('POST', '/:userId/sessions', async () => {
    throw capabilityUnavailable('gotrue_admin_user_sessions');
  }, managementContract("POST", "/v1/users/:userId/sessions", {
    detail: { hide: true },
  })),
  postByUserIdSessionsBySessionIdRevoke: defineHttpOperation('POST', '/:userId/sessions/:sessionId/revoke', async () => {
    throw capabilityUnavailable('gotrue_admin_user_sessions');
  }, managementContract("POST", "/v1/users/:userId/sessions/:sessionId/revoke", {
    detail: { hide: true },
  })),
  deleteByUserIdIdentitiesByIdentityId: defineHttpOperation('DELETE', '/:userId/identities/:identityId', async () => {
    throw capabilityUnavailable('gotrue_admin_identity_unlink');
  }, managementContract("DELETE", "/v1/users/:userId/identities/:identityId", {
    detail: { hide: true },
  })),
  postByUserIdMfaByFactorIdReset: defineHttpOperation('POST', '/:userId/mfa/:factorId/reset', async ({ params }) => {
    const result = await adapter.resetUserMfa(params.userId, params.factorId);
    await audit('user.mfa.reset', 'user', params.userId, { factor_id: params.factorId });
    return decodeEndpointResponse('resetUserMfa', result);
  }, managementContract("POST", "/v1/users/:userId/mfa/:factorId/reset", {
    detail: { summary: 'Reset user MFA factor', tags: ['Users', 'Account Center'] },
  })),
  postByUserIdActionLink: defineHttpOperation('POST', '/:userId/action-link', async ({ params, body }) => {
    const payload = decodeEndpointBody('generateUserActionLink', body);
    const result = await adapter.generateUserActionLink(params.userId, payload);
    // Do not log or persist the one-time action_link/token in audit details.
    await audit('user.action_link.generate', 'user', params.userId, { type: payload.type });
    return decodeEndpointResponse('generateUserActionLink', result);
  }, managementContract("POST", "/v1/users/:userId/action-link", {
    detail: { summary: 'Generate one-time recovery or magic link through GoTrue', tags: ['Users'] },
  })),
  getByUserIdPermissions: defineHttpOperation('GET', '/:userId/permissions', async ({ params, query }) => {
    const input = decodeEndpointInput('getUserPermissions', { params, query });
    const orgId = input.query?.org_id;
    const applicationId = input.query?.application_id;
    return decodeEndpointResponse('getUserPermissions', await adapter.resolveUserPermissions(params.userId, orgId, applicationId));
  }, managementContract("GET", "/v1/users/:userId/permissions", {
    detail: { summary: 'Resolve effective permissions for a user', tags: ['Users', 'RBAC'] },
  })),
  getByUserIdRoles: defineHttpOperation('GET', '/:userId/roles', async ({ params, query }) => {
    const applicationId = decodeEndpointInput('getUserRoles', { params, query }).query?.application_id;
    return decodeEndpointResponse('getUserRoles', pagedResponse(await adapter.getUserRoleAssignments(params.userId, applicationId)));
  }, managementContract("GET", "/v1/users/:userId/roles", {
    detail: { summary: 'Get role assignments for a user', tags: ['Users', 'RBAC'] },
  })),
  getByUserIdLogs: defineHttpOperation('GET', '/:userId/logs', async ({ params, query: rawQuery }) => {
    const query = decodeManagementQuery('listUserLogs', rawQuery);
    const logs = await adapter.queryAuditLogs({
      resource_type: 'user',
      resource_id: params.userId,
      limit: query.limit,
      cursor: query.cursor,
    });
    return decodeEndpointResponse('listUserLogs', cursorResponse(logs, { limit: query.limit }));
  }, managementContract("GET", "/v1/users/:userId/logs", {
    detail: { summary: 'List audit logs for a user', tags: ['Users', 'Audit'] },
  })),
  getByUserIdOrganizations: defineHttpOperation('GET', '/:userId/organizations', async ({ params }) => {
    return decodeEndpointResponse('listUserOrganizations', pagedResponse(await adapter.listUserOrganizations(params.userId)));
  }, managementContract("GET", "/v1/users/:userId/organizations", {
    detail: { summary: 'List business organizations for a user', tags: ['Users', 'Organizations'] },
  })),
  getByUserIdGrants: defineHttpOperation('GET', '/:userId/grants', async ({ params, query: rawQuery }) => {
    const query = decodeManagementQuery('listUserGrants', rawQuery);
    const grants = await adapter.listUserOAuthGrants(params.userId, {
      include_revoked: query.include_revoked,
    });
    return decodeManagementResponse('listUserGrants', gotrueGrantPage(grants));
  }, managementContract("GET", "/v1/users/:userId/grants", {
    detail: { summary: 'List authoritative GoTrue OAuth grants for a user', tags: ['Users', 'OAuth'] },
  })),
  deleteByUserIdGrantsByClientId: defineHttpOperation('DELETE', '/:userId/grants/:clientId', async () => {
    throw capabilityUnavailable('gotrue_admin_oauth_grants');
  }, managementContract("DELETE", "/v1/users/:userId/grants/:clientId", {
    detail: { hide: true },
  })),
});
