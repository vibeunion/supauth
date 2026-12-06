import { adminEndpoints } from "@supauth/shared";
import { adminEndpointRequest } from "../admin-api.js";

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listResources">>}
 */
export function listResources(options = {}) {
  return adminEndpointRequest(adminEndpoints.listResources, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createResource">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createResource">>}
 */
export function createResource(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createResource, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getResource">["params"]["resourceId"]} resourceId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getResource">>}
 */
export function getResource(resourceId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getResource, { params: { resourceId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateResource">["params"]["resourceId"]} resourceId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateResource">["body"]} [data]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateResource">>}
 */
export function updateResource(resourceId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateResource, {
    params: { resourceId }, ...(data === undefined ? {} : { body: data }),
  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteResource">["params"]["resourceId"]} resourceId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteResource">>}
 */
export function deleteResource(resourceId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteResource, { params: { resourceId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createResourceScope">["params"]["resourceId"]} resourceId
 * @param {import("@supauth/shared").AdminEndpointInput<"createResourceScope">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createResourceScope">>}
 */
export function createResourceScope(resourceId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createResourceScope, { params: { resourceId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateResourceScope">["params"]["resourceId"]} resourceId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateResourceScope">["params"]["scopeId"]} scopeId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateResourceScope">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateResourceScope">>}
 */
export function updateResourceScope(resourceId, scopeId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateResourceScope, { params: { resourceId, scopeId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteResourceScope">["params"]["resourceId"]} resourceId
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteResourceScope">["params"]["scopeId"]} scopeId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteResourceScope">>}
 */
export function deleteResourceScope(resourceId, scopeId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteResourceScope, { params: { resourceId, scopeId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listResourceApplications">["params"]["resourceId"]} resourceId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listResourceApplications">>}
 */
export function listResourceApplications(resourceId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listResourceApplications, { params: { resourceId } }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listRoles">>}
 */
export function listRoles(options = {}) {
  return adminEndpointRequest(adminEndpoints.listRoles, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createRole">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createRole">>}
 */
export function createRole(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createRole, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getRole">["params"]["roleId"]} roleId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getRole">>}
 */
export function getRole(roleId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getRole, { params: { roleId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateRole">["params"]["roleId"]} roleId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateRole">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateRole">>}
 */
export function updateRole(roleId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateRole, { params: { roleId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteRole">["params"]["roleId"]} roleId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteRole">>}
 */
export function deleteRole(roleId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteRole, { params: { roleId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listRolePermissions">["params"]["roleId"]} roleId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listRolePermissions">>}
 */
export function listRolePermissions(roleId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listRolePermissions, { params: { roleId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createRolePermission">["params"]["roleId"]} roleId
 * @param {import("@supauth/shared").AdminEndpointInput<"createRolePermission">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createRolePermission">>}
 */
export function createRolePermission(roleId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createRolePermission, { params: { roleId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteRolePermission">["params"]["roleId"]} roleId
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteRolePermission">["params"]["permissionId"]} permissionId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteRolePermission">>}
 */
export function deleteRolePermission(roleId, permissionId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteRolePermission, { params: { roleId, permissionId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"assignRole">["params"]["roleId"]} roleId
 * @param {import("@supauth/shared").AdminEndpointInput<"assignRole">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"assignRole">>}
 */
export function assignRole(roleId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.assignRole, { params: { roleId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listRoleAssignments">["params"]["roleId"]} roleId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listRoleAssignments">>}
 */
export function listRoleAssignments(roleId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listRoleAssignments, { params: { roleId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"revokeRole">["params"]["roleId"]} roleId
 * @param {import("@supauth/shared").AdminEndpointInput<"revokeRole">["params"]["assignmentId"]} assignmentId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"revokeRole">>}
 */
export function revokeRole(roleId, assignmentId, options = {}) {
  return adminEndpointRequest(adminEndpoints.revokeRole, { params: { roleId, assignmentId } }, options);
}
