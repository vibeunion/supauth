// Connector management routes with OpenAPI annotations

import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import * as connectorRepo from '../repositories/connectors.js';
import { ApiContractError, pagedResponse } from '../utils/api-contract.js';
import { withoutSecrets } from '../utils/secrets.js';
import { configurationContract, decodeConfigurationInput, decodeConfigurationResponse } from '../utils/configuration-contract.js';
import { BuiltinOAuthProvidersSchema } from '../../../shared/src/server-configuration.js';
import { definedFields } from '../utils/defined-fields.js';
import { decodeProviderReadback } from '../utils/upstream-contract.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';
import {
  auditCommittedConnectorFactory,
  authoritativeConnector,
  builtinConnectorUpdateRequest,
  connectorRuntimeKind,
  customOidcFactoryRequest,
  enterpriseConnectorEnabledUpdate,
  instantiateConnectorFactory,
  mergeProvidersWithConnectorConfigs,
  notifyCommittedConnectorUpdate,
  providerInfo,
  samlFactoryRequest,
  updateBuiltinConnectorRuntime,
  updateConnectorEnabledState,
  updateConnectorRuntime,
  verifiedConnectorState,
  type FactoryInfo,
  type ProviderInfo,
} from './connectors-helpers.js';

export {
  auditCommittedConnectorFactory,
  customOidcFactoryRequest,
  enterpriseConnectorEnabledUpdate,
  instantiateConnectorFactory,
  mergeProvidersWithConnectorConfigs,
  notifyCommittedConnectorUpdate,
  samlFactoryRequest,
  updateBuiltinConnectorRuntime,
  updateConnectorEnabledState,
  verifiedConnectorState,
  type FactoryInfo,
  type ProviderInfo,
};

const adapter = getSupaCloudAdapter();

export const connectorRoutes = defineHttpOperations({ prefix: '/v1/connectors' }, {
  getRoot: defineHttpOperation('GET', '/', async () => {
    decodeConfigurationInput('listConnectors', {});
    const [upstreamProviders, connectorConfigs] = await Promise.all([
      adapter.listProviders(),
      connectorRepo.listConnectorConfigs(),
    ]);
    const providers = decodeConfigurationResponse(BuiltinOAuthProvidersSchema, pagedResponse(upstreamProviders).items);
    return pagedResponse(withoutSecrets(mergeProvidersWithConnectorConfigs(providers, connectorConfigs)));
  }, configurationContract('listConnectors', {
    detail: { summary: 'List connectors (identity providers)', tags: ['Connectors'] },
  })),
  getFactories: defineHttpOperation('GET', '/factories', async ({ query }) => {
    const input = decodeConfigurationInput('listConnectorFactories', { query });
    const items = await tenantConfigRepo.listConnectorFactories(input.query?.category);
    return { items, total: items.length };
  }, configurationContract('listConnectorFactories', {
    detail: { summary: 'List connector factory catalog', tags: ['Connectors', 'Connector Factory'] },
  })),
  putFactoriesByFactoryId: defineHttpOperation('PUT', '/factories/:factoryId', async ({ params, body }) => {
    const { body: data } = decodeConfigurationInput('upsertConnectorFactory', { params, body });
    return tenantConfigRepo.upsertConnectorFactory(params.factoryId, definedFields({
      name: data.name,
      protocol: data.protocol,
      category: data.category,
      configSchema: data.config_schema ?? undefined,
      enabled: data.enabled ?? undefined,
    }));
  }, configurationContract('upsertConnectorFactory', {
    detail: { summary: 'Create or update connector factory definition', tags: ['Connectors', 'Connector Factory'] },
  })),
  postFromFactoryByFactoryId: defineHttpOperation('POST', '/from-factory/:factoryId', async ({ params, body }) => {
    const factory = await tenantConfigRepo.getConnectorFactory(params.factoryId);
    if (!factory) throw new ApiContractError(404, 'connector_factory_not_found', 'Connector factory was not found');
    if (!factory.enabled) throw new ApiContractError(409, 'connector_factory_disabled', 'Connector factory is disabled');
    if (!['oidc', 'saml'].includes(factory.protocol)) {
      throw new ApiContractError(501, 'connector_factory_runtime_unavailable', 'Connector factory has no runtime adapter');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiContractError(400, 'invalid_connector_factory_input', 'Connector factory input must be an object');
    }
    if (factory.protocol === 'oidc') customOidcFactoryRequest(Object.fromEntries(Object.entries(body)));
    else samlFactoryRequest(Object.fromEntries(Object.entries(body)));
    const { body: data } = decodeConfigurationInput('createConnectorFromFactory', { params, body });
    const connector = await instantiateConnectorFactory(factory, data);
    await auditCommittedConnectorFactory(params.factoryId);
    return connector;
  }, configurationContract('createConnectorFromFactory', {
    detail: { summary: 'Instantiate or update connector from factory', tags: ['Connectors', 'Connector Factory'] },
  })),
  getByConnectorId: defineHttpOperation('GET', '/:connectorId', async ({ params }) => {
    decodeConfigurationInput('getConnector', { params });
    const config = await connectorRepo.getConnectorConfig(params.connectorId);
    return verifiedConnectorState(params.connectorId, config);
  }, configurationContract('getConnector', {
    detail: { summary: 'Get connector by ID', tags: ['Connectors'] },
  })),
  getByConnectorIdAuthorizationUri: defineHttpOperation('GET', '/:connectorId/authorization-uri', async ({ params, query }) => {
    const input = decodeConfigurationInput('getConnectorAuthorizationUri', { params, query });
    const config = await connectorRepo.getConnectorConfig(params.connectorId);
    const payload = await authoritativeConnector(
      params.connectorId,
      connectorRuntimeKind(config),
    );
    if (payload === null) return new Response('Not found', { status: 404 });
    const provider = decodeProviderReadback(payload, params.connectorId);
    const authorizationEndpoint = provider.authorization_endpoint || provider.authorizationEndpoint;
    if (!authorizationEndpoint) {
      return {
        connector_id: params.connectorId,
        status: 'unavailable',
        reason: 'authorization_endpoint_missing',
      };
    }
    const url = new URL(String(authorizationEndpoint));
    if (input.query?.redirect_uri) url.searchParams.set('redirect_uri', input.query.redirect_uri);
    if (input.query?.state) url.searchParams.set('state', input.query.state);
    if (input.query?.scope) url.searchParams.set('scope', input.query.scope);
    return {
      connector_id: params.connectorId,
      authorization_uri: url.toString(),
    };
  }, configurationContract('getConnectorAuthorizationUri', {
    detail: { summary: 'Build connector authorization URI preflight', tags: ['Connectors', 'Connector Factory'] },
  })),
  patchByConnectorId: defineHttpOperation('PATCH', '/:connectorId', async ({ params, body }) => {
    const existingConfig = await connectorRepo.getConnectorConfig(params.connectorId);
    const runtimeKind = connectorRuntimeKind(existingConfig);
    if (body && typeof body === 'object' && 'enabled' in body
      && body.enabled !== undefined && typeof body.enabled !== 'boolean') {
      throw new ApiContractError(400, 'invalid_connector_enabled_state', 'Connector enabled state must be a boolean');
    }
    if (body && typeof body === 'object' && runtimeKind !== 'builtin_oauth'
      && Object.keys(body).some(field => field !== 'enabled')) {
      throw new ApiContractError(400, 'enterprise_connector_update_requires_factory', 'Enterprise connector settings must use their typed runtime contract');
    }
    if (runtimeKind === 'builtin_oauth' && body && typeof body === 'object'
      && 'client_id' in body) builtinConnectorUpdateRequest(body);
    const { body: data } = decodeConfigurationInput('updateConnector', { params, body });
    if (typeof data.enabled === 'boolean') {
      if (runtimeKind === 'builtin_oauth') builtinConnectorUpdateRequest(data);
      const updated = await updateConnectorEnabledState({
        providerId: params.connectorId,
        runtimeKind,
        enabled: data.enabled,
        existingConfig,
      });
      await notifyCommittedConnectorUpdate(params.connectorId);
      return updated;
    }
    const upstream = await updateConnectorRuntime(params.connectorId, runtimeKind, data);
    const updated = providerInfo(upstream, params.connectorId);
    await notifyCommittedConnectorUpdate(params.connectorId);
    const config = await connectorRepo.getConnectorConfig(params.connectorId);
    return withoutSecrets(mergeProvidersWithConnectorConfigs([updated], config ? [config] : [])[0]);
  }, configurationContract('updateConnector', {
    detail: { summary: 'Update connector configuration', tags: ['Connectors'] },
  })),
  postByConnectorIdTest: defineHttpOperation('POST', '/:connectorId/test', async ({ params }) => {
    decodeConfigurationInput('testConnector', { params });
    const connectorConfig = await connectorRepo.getConnectorConfig(params.connectorId);
    const runtimeKind = connectorRuntimeKind(connectorConfig);
    return adapter.preflightProviderAuthorization(params.connectorId, runtimeKind);
  }, configurationContract('testConnector', {
    detail: { summary: 'Check connector runtime configuration', tags: ['Connectors'] },
  })),
});
