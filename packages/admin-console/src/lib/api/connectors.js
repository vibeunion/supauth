import { adminEndpoints } from "@supauth/shared";
import { adminEndpointRequest } from "../admin-api.js";

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listConnectors">>}
 */
export function listConnectors(options = {}) {
  return adminEndpointRequest(adminEndpoints.listConnectors, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getConnector">["params"]["connectorId"]} connectorId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getConnector">>}
 */
export function getConnector(connectorId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getConnector, { params: { connectorId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateConnector">["params"]["connectorId"]} connectorId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateConnector">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateConnector">>}
 */
export function updateConnector(connectorId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateConnector, { params: { connectorId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"testConnector">["params"]["connectorId"]} connectorId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"testConnector">>}
 */
export function testConnector(connectorId, options = {}) {
  return adminEndpointRequest(adminEndpoints.testConnector, { params: { connectorId } }, options);
}

/**
 * @param {NonNullable<import("@supauth/shared").AdminEndpointInput<"listConnectorFactories">["query"]>["category"]} [category]
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listConnectorFactories">>}
 */
export function listConnectorFactories(category, options = {}) {
  return adminEndpointRequest(adminEndpoints.listConnectorFactories, { query: { ...(category === undefined ? {} : { category: category }) } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"upsertConnectorFactory">["params"]["factoryId"]} factoryId
 * @param {import("@supauth/shared").AdminEndpointInput<"upsertConnectorFactory">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"upsertConnectorFactory">>}
 */
export function upsertConnectorFactory(factoryId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.upsertConnectorFactory, { params: { factoryId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createConnectorFromFactory">["params"]["factoryId"]} factoryId
 * @param {import("@supauth/shared").AdminEndpointInput<"createConnectorFromFactory">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createConnectorFromFactory">>}
 */
export function createConnectorFromFactory(factoryId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createConnectorFromFactory, { params: { factoryId }, body: data }, options);
}

/**
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"listEnterpriseSSOConfigs">>}
 */
export function listEnterpriseSSOConfigs(options = {}) {
  return adminEndpointRequest(adminEndpoints.listEnterpriseSSOConfigs, {  }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"getEnterpriseSSOConfig">["params"]["configId"]} configId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"getEnterpriseSSOConfig">>}
 */
export function getEnterpriseSSOConfig(configId, options = {}) {
  return adminEndpointRequest(adminEndpoints.getEnterpriseSSOConfig, { params: { configId } }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"createEnterpriseSSOConfig">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"createEnterpriseSSOConfig">>}
 */
export function createEnterpriseSSOConfig(data, options = {}) {
  return adminEndpointRequest(adminEndpoints.createEnterpriseSSOConfig, { body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"updateEnterpriseSSOConfig">["params"]["configId"]} configId
 * @param {import("@supauth/shared").AdminEndpointInput<"updateEnterpriseSSOConfig">["body"]} data
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"updateEnterpriseSSOConfig">>}
 */
export function updateEnterpriseSSOConfig(configId, data, options = {}) {
  return adminEndpointRequest(adminEndpoints.updateEnterpriseSSOConfig, { params: { configId }, body: data }, options);
}

/**
 * @param {import("@supauth/shared").AdminEndpointInput<"deleteEnterpriseSSOConfig">["params"]["configId"]} configId
 * @param {import("../admin-api.js").AdminRequestOptions} [options]
 * @returns {Promise<import("@supauth/shared").AdminEndpointResult<"deleteEnterpriseSSOConfig">>}
 */
export function deleteEnterpriseSSOConfig(configId, options = {}) {
  return adminEndpointRequest(adminEndpoints.deleteEnterpriseSSOConfig, { params: { configId } }, options);
}
