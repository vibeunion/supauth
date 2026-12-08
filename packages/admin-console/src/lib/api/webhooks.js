import { adminEndpoints } from "@supauth/shared";
import { adminEndpointRequest } from "../admin-api.js";

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listWebhooks">>}
 */
export function listWebhooks(options = {}) {
  return adminEndpointRequest(adminEndpoints.listWebhooks, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createWebhook">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createWebhook">>}
 */
export function createWebhook(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createWebhook, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getWebhook">["params"]["webhookId"]} webhookId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getWebhook">>}
 */
export function getWebhook(webhookId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getWebhook, { params: { webhookId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateWebhook">["params"]["webhookId"]} webhookId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateWebhook">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateWebhook">>}
 */
export function updateWebhook(webhookId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateWebhook, { params: { webhookId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteWebhook">["params"]["webhookId"]} webhookId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteWebhook">>}
 */
export function deleteWebhook(webhookId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteWebhook, { params: { webhookId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"rotateWebhookSecret">["params"]["webhookId"]} webhookId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"rotateWebhookSecret">>}
 */
export function rotateWebhookSecret(webhookId, options = {}) {
  return adminEndpointRequest(adminEndpoints.rotateWebhookSecret, { params: { webhookId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listWebhookLogs">["params"]["webhookId"]} webhookId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listWebhookLogs">["query"]>["limit"]} [limit]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listWebhookLogs">>}
 */
export function listWebhookLogs(webhookId, limit = 50, options = {}) {
  return adminEndpointRequest(adminEndpoints.listWebhookLogs, { params: { webhookId }, query: { ...(limit ? { limit } : {}) } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"testWebhook">["params"]["webhookId"]} webhookId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"testWebhook">>}
 */
export function testWebhook(webhookId, options = {}) {
  return adminEndpointRequest(adminEndpoints.testWebhook, { params: { webhookId } }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listWebhookEvents">>}
 */
export function listWebhookEvents(options = {}) {
  return adminEndpointRequest(adminEndpoints.listWebhookEvents, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"listWebhookDeliveries">["params"]["webhookId"]} webhookId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listWebhookDeliveries">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listWebhookDeliveries">>}
 */
export function listWebhookDeliveries(webhookId, params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.listWebhookDeliveries, { params: { webhookId }, query: params }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getWebhookDelivery">["params"]["webhookId"]} webhookId
 * @param {import("@supauth/shared").AdminEndpointInput<"getWebhookDelivery">["params"]["deliveryId"]} deliveryId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getWebhookDelivery">>}
 */
export function getWebhookDelivery(webhookId, deliveryId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getWebhookDelivery, { params: { webhookId, deliveryId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"replayWebhookDelivery">["params"]["webhookId"]} webhookId
 * @param {import("@supauth/shared").AdminEndpointInput<"replayWebhookDelivery">["params"]["deliveryId"]} deliveryId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"replayWebhookDelivery">>}
 */
export function replayWebhookDelivery(webhookId, deliveryId, options = {}) {
  return adminEndpointRequest(adminEndpoints.replayWebhookDelivery, { params: { webhookId, deliveryId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getWebhookMetrics">["params"]["webhookId"]} webhookId
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"getWebhookMetrics">["query"]>} [params]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getWebhookMetrics">>}
 */
export function getWebhookMetrics(webhookId, params = {}, options = {}) {
  return adminEndpointRequest(adminEndpoints.getWebhookMetrics, { params: { webhookId }, query: params }, options);
}
