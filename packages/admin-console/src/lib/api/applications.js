import { adminEndpoints } from "@supauth/shared";
import { adminEndpointRequest } from "../admin-api.js";

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listApplications">>}
 */
export function listApplications(options = {}) {
  return adminEndpointRequest(adminEndpoints.listApplications, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createApplication">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createApplication">>}
 */
export function createApplication(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createApplication, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getApplication">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getApplication">>}
 */
export function getApplication(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getApplication, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplication">["params"]["appId"]} appId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplication">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateApplication">>}
 */
export function updateApplication(appId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateApplication, { params: { appId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteApplication">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteApplication">>}
 */
export function deleteApplication(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteApplication, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"rotateApplicationSecret">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"rotateApplicationSecret">>}
 */
export function rotateApplicationSecret(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.rotateApplicationSecret, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getApplicationConsent">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getApplicationConsent">>}
 */
export function getApplicationConsent(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getApplicationConsent, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplicationConsent">["params"]["appId"]} appId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplicationConsent">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateApplicationConsent">>}
 */
export function updateApplicationConsent(appId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateApplicationConsent, { params: { appId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getApplicationSignInExperience">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getApplicationSignInExperience">>}
 */
export function getApplicationSignInExperience(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getApplicationSignInExperience, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplicationSignInExperience">["params"]["appId"]} appId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplicationSignInExperience">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateApplicationSignInExperience">>}
 */
export function updateApplicationSignInExperience(appId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateApplicationSignInExperience, { params: { appId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteApplicationSignInExperience">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteApplicationSignInExperience">>}
 */
export function deleteApplicationSignInExperience(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteApplicationSignInExperience, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listApplicationBindings">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listApplicationBindings">>}
 */
export function listApplicationBindings(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listApplicationBindings, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createApplicationBinding">["params"]["appId"]} appId
 * @param {import("@supauth/shared").AdminEndpointInput<"createApplicationBinding">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createApplicationBinding">>}
 */
export function createApplicationBinding(appId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createApplicationBinding, { params: { appId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteApplicationBinding">["params"]["appId"]} appId
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteApplicationBinding">["params"]["bindingId"]} bindingId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteApplicationBinding">>}
 */
export function deleteApplicationBinding(appId, bindingId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteApplicationBinding, { params: { appId, bindingId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listApplicationScopes">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listApplicationScopes">>}
 */
export function listApplicationScopes(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listApplicationScopes, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listApplicationRoles">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listApplicationRoles">>}
 */
export function listApplicationRoles(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listApplicationRoles, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listApplicationLogs">["params"]["appId"]} appId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listApplicationLogs">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listApplicationLogs">>}
 */
export function listApplicationLogs(appId, params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listApplicationLogs, { params: { appId }, query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listApplicationOrganizations">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listApplicationOrganizations">>}
 */
export function listApplicationOrganizations(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.listApplicationOrganizations, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getApplicationAccessControl">["params"]["appId"]} appId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getApplicationAccessControl">>}
 */
export function getApplicationAccessControl(appId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getApplicationAccessControl, { params: { appId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplicationAccessControl">["params"]["appId"]} appId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateApplicationAccessControl">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateApplicationAccessControl">>}
 */
export function updateApplicationAccessControl(appId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateApplicationAccessControl, { params: { appId }, body: data }, options);
}
