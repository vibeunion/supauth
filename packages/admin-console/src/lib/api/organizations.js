import { adminEndpoints } from "@supauth/shared";
import { adminEndpointRequest } from "../admin-api.js";

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listOrganizations">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listOrganizations">>}
 */
export function listOrganizations(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listOrganizations, { query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createOrganization">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createOrganization">>}
 */
export function createOrganization(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createOrganization, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getOrganization">["params"]["orgId"]} orgId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getOrganization">>}
 */
export function getOrganization(orgId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getOrganization, { params: { orgId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganization">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganization">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateOrganization">>}
 */
export function updateOrganization(orgId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateOrganization, { params: { orgId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteOrganization">["params"]["orgId"]} orgId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteOrganization">>}
 */
export function deleteOrganization(orgId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteOrganization, { params: { orgId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listOrganizationInvitations">["params"]["orgId"]} orgId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listOrganizationInvitations">>}
 */
export function listOrganizationInvitations(orgId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listOrganizationInvitations, { params: { orgId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createOrganizationInvitation">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"createOrganizationInvitation">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createOrganizationInvitation">>}
 */
export function createOrganizationInvitation(orgId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createOrganizationInvitation, { params: { orgId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationInvitationStatus">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationInvitationStatus">["params"]["invitationId"]} invitationId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationInvitationStatus">["params"]["action"]} action
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateOrganizationInvitationStatus">>}
 */
export function updateOrganizationInvitationStatus(orgId, invitationId, action, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateOrganizationInvitationStatus, { params: { orgId, invitationId, action } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getOrganizationJit">["params"]["orgId"]} orgId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getOrganizationJit">>}
 */
export function getOrganizationJit(orgId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getOrganizationJit, { params: { orgId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationJit">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationJit">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateOrganizationJit">>}
 */
export function updateOrganizationJit(orgId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateOrganizationJit, { params: { orgId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listOrganizationApplications">["params"]["orgId"]} orgId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listOrganizationApplications">>}
 */
export function listOrganizationApplications(orgId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listOrganizationApplications, { params: { orgId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"upsertOrganizationApplication">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"upsertOrganizationApplication">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"upsertOrganizationApplication">>}
 */
export function upsertOrganizationApplication(orgId, appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.upsertOrganizationApplication, { params: { orgId, appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteOrganizationApplication">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteOrganizationApplication">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteOrganizationApplication">>}
 */
export function deleteOrganizationApplication(orgId, appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteOrganizationApplication, { params: { orgId, appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listOrganizationMembers">["params"]["orgId"]} orgId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listOrganizationMembers">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listOrganizationMembers">>}
 */
export function listOrganizationMembers(orgId, params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listOrganizationMembers, { params: { orgId }, query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"addOrganizationMember">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"addOrganizationMember">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"addOrganizationMember">>}
 */
export function addOrganizationMember(orgId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.addOrganizationMember, { params: { orgId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationMember">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationMember">["params"]["userId"]} userId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationMember">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateOrganizationMember">>}
 */
export function updateOrganizationMember(orgId, userId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateOrganizationMember, { params: { orgId, userId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"removeOrganizationMember">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"removeOrganizationMember">["params"]["userId"]} userId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"removeOrganizationMember">>}
 */
export function removeOrganizationMember(orgId, userId, options = {}) {
  return adminEndpointRequest(adminEndpoints.removeOrganizationMember, { params: { orgId, userId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getOrganizationBranding">["params"]["orgId"]} orgId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getOrganizationBranding">>}
 */
export function getOrganizationBranding(orgId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getOrganizationBranding, { params: { orgId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationBranding">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationBranding">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateOrganizationBranding">>}
 */
export function updateOrganizationBranding(orgId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateOrganizationBranding, { params: { orgId }, body: data }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listOrgTemplates">>}
 */
export function listOrgTemplates(options = {}) {
  return adminEndpointRequest(adminEndpoints.listOrgTemplates, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createOrgTemplate">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createOrgTemplate">>}
 */
export function createOrgTemplate(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createOrgTemplate, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteOrgTemplate">["params"]["templateId"]} templateId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteOrgTemplate">>}
 */
export function deleteOrgTemplate(templateId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteOrgTemplate, { params: { templateId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"instantiateOrgTemplate">["params"]["templateId"]} templateId
 * @param {import("@supauth/shared").AdminEndpointInput<"instantiateOrgTemplate">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"instantiateOrgTemplate">>}
 */
export function instantiateOrgTemplate(templateId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.instantiateOrgTemplate, { params: { templateId }, body: data, headers: { "Idempotency-Key": globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}` } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getOrganizationMfaPolicy">["params"]["orgId"]} orgId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getOrganizationMfaPolicy">>}
 */
export function getOrganizationMfaPolicy(orgId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getOrganizationMfaPolicy, { params: { orgId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationMfaPolicy">["params"]["orgId"]} orgId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateOrganizationMfaPolicy">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateOrganizationMfaPolicy">>}
 */
export function updateOrganizationMfaPolicy(orgId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateOrganizationMfaPolicy, { params: { orgId }, body: data }, options);
}
