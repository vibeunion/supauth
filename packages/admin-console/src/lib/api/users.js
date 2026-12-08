import { adminEndpoints } from "@supauth/shared";
import { adminEndpointRequest } from "../admin-api.js";

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listUsers">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listUsers">>}
 */
export function listUsers(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listUsers, { query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createUser">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createUser">>}
 */
export function createUser(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createUser, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getUser">["params"]["userId"]} userId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getUser">>}
 */
export function getUser(userId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getUser, { params: { userId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateUser">["params"]["userId"]} userId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateUser">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateUser">>}
 */
export function updateUser(userId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateUser, { params: { userId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"suspendUser">["params"]["userId"]} userId
 * @param {import("@supauth/shared").AdminEndpointInput<"suspendUser">["body"]} [data]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"suspendUser">>}
 */
export function suspendUser(userId, data = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.suspendUser, { params: { userId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"unsuspendUser">["params"]["userId"]} userId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"unsuspendUser">>}
 */
export function unsuspendUser(userId, options = {}) {
  return adminEndpointRequest(adminEndpoints.unsuspendUser, { params: { userId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteUser">["params"]["userId"]} userId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteUser">>}
 */
export function deleteUser(userId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteUser, { params: { userId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getUserPermissions">["params"]["userId"]} userId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"getUserPermissions">["query"]>["org_id"]} [orgId]
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"getUserPermissions">["query"]>["application_id"]} [applicationId]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getUserPermissions">>}
 */
export function getUserPermissions(userId, orgId, applicationId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getUserPermissions, { params: { userId }, query: { ...(orgId === undefined ? {} : { org_id: orgId }), ...(applicationId === undefined ? {} : { application_id: applicationId }) } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getUserRoles">["params"]["userId"]} userId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"getUserRoles">["query"]>["application_id"]} [applicationId]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getUserRoles">>}
 */
export function getUserRoles(userId, applicationId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getUserRoles, { params: { userId }, query: { ...(applicationId === undefined ? {} : { application_id: applicationId }) } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"resetUserMfa">["params"]["userId"]} userId
 * @param {import("@supauth/shared").AdminEndpointInput<"resetUserMfa">["params"]["factorId"]} factorId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"resetUserMfa">>}
 */
export function resetUserMfa(userId, factorId, options = {}) {
  return adminEndpointRequest(adminEndpoints.resetUserMfa, { params: { userId, factorId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listUserLogs">["params"]["userId"]} userId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listUserLogs">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listUserLogs">>}
 */
export function listUserLogs(userId, params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listUserLogs, { params: { userId }, query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listUserOrganizations">["params"]["userId"]} userId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listUserOrganizations">>}
 */
export function listUserOrganizations(userId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listUserOrganizations, { params: { userId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listUserGrants">["params"]["userId"]} userId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listUserGrants">>}
 */
export function listUserGrants(userId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listUserGrants, { params: { userId } }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listTenantMembers">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listTenantMembers">>}
 */
export function listTenantMembers(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listTenantMembers, { query: params }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listTenantInvitations">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listTenantInvitations">>}
 */
export function listTenantInvitations(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listTenantInvitations, { query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createTenantInvitation">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createTenantInvitation">>}
 */
export function createTenantInvitation(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createTenantInvitation, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateTenantMember">["params"]["memberId"]} memberId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateTenantMember">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateTenantMember">>}
 */
export function updateTenantMember(memberId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateTenantMember, { params: { memberId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"removeTenantMember">["params"]["memberId"]} memberId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"removeTenantMember">>}
 */
export function removeTenantMember(memberId, options = {}) {
  return adminEndpointRequest(adminEndpoints.removeTenantMember, { params: { memberId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"generateUserActionLink">["params"]["userId"]} userId
 * @param {import("@supauth/shared").AdminEndpointInput<"generateUserActionLink">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"generateUserActionLink">>}
 */
export function generateUserActionLink(userId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.generateUserActionLink, { params: { userId }, body: data }, options);
}
