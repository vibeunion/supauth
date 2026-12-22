import { adminEndpoints } from "@supauth/shared";
import { adminEndpointRequest, adminUploadRequest } from "../admin-api.js";

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getOAuthServerStatus">>}
 */
export function getOAuthServerStatus(options = {}) {
  return adminEndpointRequest(adminEndpoints.getOAuthServerStatus, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getProject">>}
 */
export function getProject(options = {}) {
  return adminEndpointRequest(adminEndpoints.getProject, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getDiscovery">>}
 */
export function getDiscovery(options = {}) {
  return adminEndpointRequest(adminEndpoints.getDiscovery, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getJWKS">>}
 */
export function getJWKS(options = {}) {
  return adminEndpointRequest(adminEndpoints.getJWKS, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getCapabilities">>}
 */
export function getCapabilities(options = {}) {
  return adminEndpointRequest(adminEndpoints.getCapabilities, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getSignInExperience">>}
 */
export function getSignInExperience(options = {}) {
  return adminEndpointRequest(adminEndpoints.getSignInExperience, {  }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"resolveSignInExperience">["query"]>["application_id"]} [applicationId]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"resolveSignInExperience">>}
 */
export function resolveSignInExperience(applicationId, options = {}) {
  return adminEndpointRequest(adminEndpoints.resolveSignInExperience, { query: { ...(applicationId === undefined ? {} : { application_id: applicationId }) } }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"resolvePublicSignInExperience">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"resolvePublicSignInExperience">>}
 */
export function resolvePublicSignInExperience(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.resolvePublicSignInExperience, { query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateSignInExperience">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateSignInExperience">>}
 */
export function updateSignInExperience(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateSignInExperience, { body: data }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getSignInExperienceLegal">>}
 */
export function getSignInExperienceLegal(options = {}) {
  return adminEndpointRequest(adminEndpoints.getSignInExperienceLegal, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateSignInExperienceLegal">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateSignInExperienceLegal">>}
 */
export function updateSignInExperienceLegal(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateSignInExperienceLegal, { body: data }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getCustomUiStatus">>}
 */
export function getCustomUiStatus(options = {}) {
  return adminEndpointRequest(adminEndpoints.getCustomUiStatus, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteCustomUiAssets">>}
 */
export function deleteCustomUiAssets(options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteCustomUiAssets, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getAuthConfig">>}
 */
export function getAuthConfig(options = {}) {
  return adminEndpointRequest(adminEndpoints.getAuthConfig, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getAuthConfigRuntimeConsistency">>}
 */
export function getAuthConfigRuntimeConsistency(options = {}) {
  return adminEndpointRequest(adminEndpoints.getAuthConfigRuntimeConsistency, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getMfaConfig">>}
 */
export function getMfaConfig(options = {}) {
  return adminEndpointRequest(adminEndpoints.getMfaConfig, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateMfaConfig">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateMfaConfig">>}
 */
export function updateMfaConfig(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateMfaConfig, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateAuthConfig">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateAuthConfig">>}
 */
export function updateAuthConfig(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateAuthConfig, { body: data }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getCompatibilityReport">>}
 */
export function getCompatibilityReport(options = {}) {
  return adminEndpointRequest(adminEndpoints.getCompatibilityReport, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getCustomAccessTokenHookStatus">>}
 */
export function getCustomAccessTokenHookStatus(options = {}) {
  return adminEndpointRequest(adminEndpoints.getCustomAccessTokenHookStatus, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getCustomAccessTokenHookConfig">>}
 */
export function getCustomAccessTokenHookConfig(options = {}) {
  return adminEndpointRequest(adminEndpoints.getCustomAccessTokenHookConfig, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateCustomAccessTokenHookConfig">["body"]} hookConfig
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateCustomAccessTokenHookConfig">>}
 */
export function updateCustomAccessTokenHookConfig(hookConfig, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateCustomAccessTokenHookConfig, { body: hookConfig }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getCustomAccessTokenPolicy">>}
 */
export function getCustomAccessTokenPolicy(options = {}) {
  return adminEndpointRequest(adminEndpoints.getCustomAccessTokenPolicy, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateCustomAccessTokenPolicy">["body"]} policy
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateCustomAccessTokenPolicy">>}
 */
export function updateCustomAccessTokenPolicy(policy, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateCustomAccessTokenPolicy, { body: policy }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"verifyCustomAccessTokenHook">>}
 */
export function verifyCustomAccessTokenHook(options = {}) {
  return adminEndpointRequest(adminEndpoints.verifyCustomAccessTokenHook, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getBeforeUserCreatedHookStatus">>}
 */
export function getBeforeUserCreatedHookStatus(options = {}) {
  return adminEndpointRequest(adminEndpoints.getBeforeUserCreatedHookStatus, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"verifyBeforeUserCreatedHook">>}
 */
export function verifyBeforeUserCreatedHook(options = {}) {
  return adminEndpointRequest(adminEndpoints.verifyBeforeUserCreatedHook, {  }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listTenantConfigs">["query"]>["type"]} [type]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listTenantConfigs">>}
 */
export function listTenantConfigs(type, options = {}) {
  return adminEndpointRequest(adminEndpoints.listTenantConfigs, { query: { ...(type === undefined ? {} : { type: type }) } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"upsertTenantConfig">["params"]["type"]} type
 * @param {import("@supauth/shared").AdminEndpointInput<"upsertTenantConfig">["params"]["key"]} key
 * @param {import("@supauth/shared").AdminEndpointInput<"upsertTenantConfig">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"upsertTenantConfig">>}
 */
export function upsertTenantConfig(type, key, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.upsertTenantConfig, { params: { type, key }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteTenantConfig">["params"]["type"]} type
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteTenantConfig">["params"]["key"]} key
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteTenantConfig">>}
 */
export function deleteTenantConfig(type, key, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteTenantConfig, { params: { type, key } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"checkTenantDomain">["params"]["domain"]} domain
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"checkTenantDomain">>}
 */
export function checkTenantDomain(domain, options = {}) {
  return adminEndpointRequest(adminEndpoints.checkTenantDomain, { params: { domain } }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listAuditLogs">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listAuditLogs">>}
 */
export function listAuditLogs(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listAuditLogs, { query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getAuditLog">["params"]["logId"]} logId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getAuditLog">>}
 */
export function getAuditLog(logId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getAuditLog, { params: { logId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"exportAuditLogs">["body"]} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"exportAuditLogs">>}
 */
export function exportAuditLogs(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.exportAuditLogs, { body: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getAuditExport">["params"]["exportId"]} exportId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getAuditExport">>}
 */
export function getAuditExport(exportId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getAuditExport, { params: { exportId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"downloadAuditExport">["params"]["exportId"]} exportId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<Blob>}
 */
export function downloadAuditExport(exportId, options = {}) {
  return adminEndpointRequest(adminEndpoints.downloadAuditExport, { params: { exportId } }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getAuditIntegrity">>}
 */
export function getAuditIntegrity(options = {}) {
  return adminEndpointRequest(adminEndpoints.getAuditIntegrity, {  }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listStorageBuckets">>}
 */
export function listStorageBuckets(options = {}) {
  return adminEndpointRequest(adminEndpoints.listStorageBuckets, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createStorageBucket">["params"]["bucketId"]} bucketId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createStorageBucket">>}
 */
export function createStorageBucket(bucketId, options = {}) {
  return adminEndpointRequest(adminEndpoints.createStorageBucket, { params: { bucketId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"uploadFile">["params"]["bucketId"]} bucketId
 * @param {import("@supauth/shared").AdminEndpointInput<"uploadFile">["params"]["filePath"]} filePath
 * @param {Blob} file
 * @param {import("@supauth/shared").AdminEndpointInput<"uploadFile">["headers"]["Content-Type"]} contentType
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"uploadFile">>}
 */
export function uploadFile(bucketId, filePath, file, contentType, options = {}) {
  return adminUploadRequest(adminEndpoints.uploadFile, { params: { bucketId, filePath }, headers: { "Content-Type": contentType } }, file, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getSignedUrl">["params"]["bucketId"]} bucketId
 * @param {import("@supauth/shared").AdminEndpointInput<"getSignedUrl">["params"]["filePath"]} filePath
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"getSignedUrl">["query"]>["expires"]} [expiresIn]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getSignedUrl">>}
 */
export function getSignedUrl(bucketId, filePath, expiresIn, options = {}) {
  return adminEndpointRequest(adminEndpoints.getSignedUrl, { params: { bucketId, filePath }, query: { expires: expiresIn || 3600 } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteFile">["params"]["bucketId"]} bucketId
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteFile">["params"]["filePath"]} filePath
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteFile">>}
 */
export function deleteFile(bucketId, filePath, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteFile, { params: { bucketId, filePath } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"uploadAvatar">["params"]["userId"]} userId
 * @param {Blob} file
 * @param {import("@supauth/shared").AdminEndpointInput<"uploadAvatar">["headers"]["Content-Type"]} contentType
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"uploadAvatar">>}
 */
export function uploadAvatar(userId, file, contentType, options = {}) {
  return adminUploadRequest(adminEndpoints.uploadAvatar, { params: { userId }, headers: { "Content-Type": contentType } }, file, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"uploadBranding">["params"]["assetType"]} assetType
 * @param {Blob} file
 * @param {import("@supauth/shared").AdminEndpointInput<"uploadBranding">["headers"]["Content-Type"]} contentType
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"uploadBranding">>}
 */
export function uploadBranding(assetType, file, contentType, options = {}) {
  return adminUploadRequest(adminEndpoints.uploadBranding, { params: { assetType }, headers: { "Content-Type": contentType } }, file, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getBrandingAsset">["params"]["assetType"]} assetType
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<Blob>}
 */
export function getBrandingAsset(assetType, options = {}) {
  return adminEndpointRequest(adminEndpoints.getBrandingAsset, { params: { assetType } }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getSecurityConfig">>}
 */
export function getSecurityConfig(options = {}) {
  return adminEndpointRequest(adminEndpoints.getSecurityConfig, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateSecurityConfig">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateSecurityConfig">>}
 */
export function updateSecurityConfig(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateSecurityConfig, { body: data }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getSecurityStatus">>}
 */
export function getSecurityStatus(options = {}) {
  return adminEndpointRequest(adminEndpoints.getSecurityStatus, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getProvisioningStatus">["params"]["projectRef"]} projectRef
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getProvisioningStatus">>}
 */
export function getProvisioningStatus(projectRef, options = {}) {
  return adminEndpointRequest(adminEndpoints.getProvisioningStatus, { params: { projectRef } }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"getIdentityAnalytics">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getIdentityAnalytics">>}
 */
export function getIdentityAnalytics(params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.getIdentityAnalytics, { query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"reconcileProject">["params"]["projectRef"]} projectRef
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"reconcileProject">>}
 */
export function reconcileProject(projectRef, options = {}) {
  return adminEndpointRequest(adminEndpoints.reconcileProject, { params: { projectRef } }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getSignInExperienceTheme">>}
 */
export function getSignInExperienceTheme(options = {}) {
  return adminEndpointRequest(adminEndpoints.getSignInExperienceTheme, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateSignInExperienceTheme">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateSignInExperienceTheme">>}
 */
export function updateSignInExperienceTheme(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateSignInExperienceTheme, { body: data }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getSecurityHeadersPolicy">>}
 */
export function getSecurityHeadersPolicy(options = {}) {
  return adminEndpointRequest(adminEndpoints.getSecurityHeadersPolicy, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateSecurityHeadersPolicy">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateSecurityHeadersPolicy">>}
 */
export function updateSecurityHeadersPolicy(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateSecurityHeadersPolicy, { body: data }, options);
}
