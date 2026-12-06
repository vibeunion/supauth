import { pathSegment } from './storage-paths.js';
import {
  runtimeApiUrl,
  runtimeAuthorizationRequest,
  safeRuntimeAuthorizationUrl,
  type ConnectorRuntimeKind,
} from './transport.js';
import type { SupaCloudAdapterTransport } from './adapter-transport.js';

async function runtimeProviderAuthorizationUrl(
  runtimeUrl: string,
  providerId: string,
  runtimeKind: ConnectorRuntimeKind,
  redirectTo?: string,
) {
  const request = runtimeAuthorizationRequest(providerId, runtimeKind, redirectTo);
  const response = await fetch(runtimeApiUrl(runtimeUrl, request.path), {
    ...request.init,
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok && (response.status < 300 || response.status >= 400)) {
    throw new Error(`Authentication runtime preflight failed with HTTP ${response.status}`);
  }
  const payload: unknown = response.status >= 300 ? null : await response.json();
  return safeRuntimeAuthorizationUrl(response, payload);
}

export function createProviderOperations(transport: SupaCloudAdapterTransport) {
  return {
    async getOAuthServerStatus() {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/oauth-server`);
    },

    async listOAuthClients() {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/oauth-clients`);
    },

    async createOAuthClient(data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/oauth-clients`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async getOAuthClient(clientId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/oauth-clients/${pathSegment(clientId)}`);
    },

    async updateOAuthClient(clientId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/oauth-clients/${pathSegment(clientId)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    },

    async deleteOAuthClient(clientId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/oauth-clients/${pathSegment(clientId)}`, {
        method: 'DELETE',
      });
    },

    async regenerateClientSecret(clientId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/oauth-clients/${pathSegment(clientId)}/regenerate-secret`, {
        method: 'POST',
      });
    },

    async listProviders() {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/providers`);
    },

    async getProvider(providerId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/providers/${pathSegment(providerId)}`);
    },

    async updateProvider(providerId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/providers/${pathSegment(providerId)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async createCustomOidcProvider(data: Record<string, unknown>) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/custom-providers`,
        'gotrue_custom_oidc_providers_v1',
        { method: 'POST', body: JSON.stringify(data) },
      );
    },

    async getCustomOidcProvider(identifier: string) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/custom-providers/${pathSegment(identifier)}`,
        'gotrue_custom_oidc_providers_v1',
      );
    },

    async updateCustomOidcProvider(identifier: string, data: Record<string, unknown>) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/custom-providers/${pathSegment(identifier)}`,
        'gotrue_custom_oidc_providers_v1',
        { method: 'PUT', body: JSON.stringify(data) },
      );
    },

    async deleteCustomOidcProvider(identifier: string) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/custom-providers/${pathSegment(identifier)}`,
        'gotrue_custom_oidc_providers_v1',
        { method: 'DELETE' },
      );
    },

    async createSamlProvider(data: Record<string, unknown>) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/sso/providers`,
        'gotrue_saml_providers_v1',
        { method: 'POST', body: JSON.stringify(data) },
      );
    },

    async getSamlProvider(providerId: string) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/sso/providers/${pathSegment(providerId)}`,
        'gotrue_saml_providers_v1',
      );
    },

    async updateSamlProvider(providerId: string, data: Record<string, unknown>) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/sso/providers/${pathSegment(providerId)}`,
        'gotrue_saml_providers_v1',
        { method: 'PUT', body: JSON.stringify(data) },
      );
    },

    async deleteSamlProvider(providerId: string) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/sso/providers/${pathSegment(providerId)}`,
        'gotrue_saml_providers_v1',
        { method: 'DELETE' },
      );
    },

    async preflightProviderAuthorization(providerId: string, runtimeKind: ConnectorRuntimeKind) {
      const authorizationUrl = await runtimeProviderAuthorizationUrl(transport.runtimeUrl, providerId, runtimeKind);
      return {
        status: 'reachable',
        check_kind: 'runtime_configuration',
        runtime_kind: runtimeKind,
        authorization_url: authorizationUrl,
      };
    },

    async startSamlProviderAuthorization(providerId: string, redirectTo: string) {
      return runtimeProviderAuthorizationUrl(transport.runtimeUrl, providerId, 'saml', redirectTo);
    },
  };
}
