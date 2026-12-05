// SupaCloud adapter — server-side only, holds master token
// All SupaCloud Management API calls go through this module.
// P0-26: Supports per-request projectRef override for multi-project safety.

import { getConfig } from '../config/index.js';
import { runtimeEnv } from '../config/platform-env.js';
import { capabilityUnavailable } from '../utils/api-contract.js';
import { definedFields } from '../utils/defined-fields.js';
import { decodeSchema, Type, JsonValueSchema } from '../../../shared/src/schema.js';
import { StorageBucketSchema } from '../../../shared/src/admin-models.js';
import { decodeUpstream } from '../utils/upstream-contract.js';
import { ServerHookVerificationSchema } from '../../../shared/src/server-contracts.js';
import {
  DELEGATED_HEADER_NAMES,
  adminProofActor,
  auditProofActor,
  bffProofHeaders,
  type BffActorContext,
  type SupaCloudAuditEvent,
} from './bff-proof.js';
import {
  pathSegment,
  storageBucketSegment,
  storageObjectPath,
  storageSignedUrl,
  storageSignedUrlExpiry,
} from './storage-paths.js';
import {
  RETRYABLE_METHODS,
  RETRYABLE_STATUSES,
  SUPABASE_RUNTIME_ROUTE_PROBES,
  SupaCloudApiError,
  TRANSIENT_MAX_ATTEMPTS,
  auditDownloadResponse,
  bffAuditExport,
  isSupaCloudApiError,
  parseRetryAfter,
  queryString,
  resolveProjectUrl,
  retryDelayMs,
  runtimeApiUrl,
  runtimeAuthorizationRequest,
  safeRuntimeAuthorizationUrl,
  sleep,
  storageFallbackUrl,
  type ConnectorRuntimeKind,
} from './transport.js';

export { SupaCloudApiError, isSupaCloudApiError, type ConnectorRuntimeKind };

const StorageUploadReceiptSchema = Type.Object({ Key: Type.Optional(Type.String({ minLength: 1 })) });
const StorageSignedReceiptSchema = Type.Object({ signedURL: Type.String({ minLength: 1 }) });

export interface AdapterOptions {
  /** Override the default PROJECT_REF for this adapter instance */
  projectRef?: string;
  /** Explicit runtime URL for this project. */
  runtimeUrl?: string;
  /** Explicit storage URL for this project. */
  storageUrl?: string;
  /** Project-matched Storage service-role key for a cross-project adapter. */
  storageServiceRoleKey?: string;
}

export interface AdapterTargetInfo {
  projectRef: string;
  runtimeUrl: string;
  storageUrl: string;
  runtimeProjectScoped: boolean;
  storageProjectScoped: boolean;
}

export interface ManagedWebhookEvent {
  id: string;
  type: string;
  occurred_at: string;
  api_version: string;
  payload: Record<string, unknown>;
}

interface OrganizationJitSettings {
  enabled: boolean;
  domains: string[];
}

export class SupaCloudAdapter {
  private apiUrl: string;
  private masterToken: string;
  private projectRef: string;
  private storageUrl: string;
  private storageToken: string;
  private runtimeUrl: string;
  private runtimeProjectScoped: boolean;
  private storageProjectScoped: boolean;

  constructor(options?: AdapterOptions) {
    const config = getConfig();
    this.apiUrl = config.supacloudApiUrl;
    this.masterToken = config.supacloudMasterToken;
    // Per-instance projectRef: explicit override > env default
    this.projectRef = options?.projectRef || config.projectRef;
    this.storageToken = options?.storageServiceRoleKey
      || (this.projectRef === config.projectRef ? config.supabaseServiceRoleKey : '');
    const runtimeTemplate = runtimeEnv('SUPACLOUD_RUNTIME_URL_TEMPLATE');

    const runtimeTarget = resolveProjectUrl(definedFields({
      explicitUrl: options?.runtimeUrl,
      baseUrl: config.oauthRuntimeUrl,
      template: runtimeTemplate,
      defaultProjectRef: config.projectRef,
      targetProjectRef: this.projectRef,
    }));
    const configuredStorageUrl = runtimeEnv('SUPACLOUD_STORAGE_URL');
    const configuredStorageTemplate = runtimeEnv('SUPACLOUD_STORAGE_URL_TEMPLATE');
    const projectApiUrl = runtimeEnv('SUPABASE_URL');
    const fallbackStorageTemplate = !configuredStorageUrl
      && !configuredStorageTemplate
      && !projectApiUrl
      && runtimeTemplate
      ? storageFallbackUrl(runtimeTemplate)
      : undefined;
    const storageTarget = resolveProjectUrl(definedFields({
      explicitUrl: options?.storageUrl,
      baseUrl: configuredStorageUrl || projectApiUrl || storageFallbackUrl(config.oauthRuntimeUrl),
      template: configuredStorageTemplate || fallbackStorageTemplate,
      defaultProjectRef: config.projectRef,
      targetProjectRef: this.projectRef,
    }));

    this.runtimeUrl = runtimeTarget.url;
    this.storageUrl = storageTarget.url;
    this.runtimeProjectScoped = runtimeTarget.projectScoped;
    this.storageProjectScoped = storageTarget.projectScoped;
  }

  /** The projectRef this adapter instance is bound to. */
  getProjectRef(): string {
    return this.projectRef;
  }

  getTargetInfo(): AdapterTargetInfo {
    return {
      projectRef: this.projectRef,
      runtimeUrl: this.runtimeUrl,
      storageUrl: this.storageUrl,
      runtimeProjectScoped: this.runtimeProjectScoped,
      storageProjectScoped: this.storageProjectScoped,
    };
  }

  private requestHeaders(
    outboundUrl: string,
    options: RequestInit,
    auditActor?: BffActorContext,
  ): Headers {
    const headers = new Headers(options.headers);
    for (const name of DELEGATED_HEADER_NAMES) headers.delete(name);
    headers.set('Content-Type', 'application/json');
    headers.set('Authorization', `Bearer ${this.masterToken}`);
    const proofActor = adminProofActor() || auditActor;
    if (!proofActor) return headers;

    const proofHeaders = bffProofHeaders({
      method: options.method || 'GET',
      outboundUrl,
      ...proofActor,
      body: options.body,
    });
    for (const [name, value] of Object.entries(proofHeaders)) headers.set(name, value);
    return headers;
  }

  private bearerHeaders(authorization: string): Headers {
    const token = authorization.match(/^Bearer +([^\s]+)$/i)?.[1];
    if (!token) {
      throw new Error('A GoTrue user bearer token is required');
    }
    return new Headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    });
  }

  private async fetchResponse(
    path: string,
    options: RequestInit = {},
    userAuthorization?: string,
    auditActor?: BffActorContext,
  ): Promise<Response> {
    const method = (options.method ?? 'GET').toUpperCase();
    const maxAttempts = RETRYABLE_METHODS.has(method) && options.body == null
      ? TRANSIENT_MAX_ATTEMPTS
      : 1;
    const outboundUrl = `${this.apiUrl}${path}`;
    for (let attempt = 1; ; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30_000);
      let res: Response;
      try {
        res = await fetch(outboundUrl, {
          ...options,
          headers: userAuthorization
            ? this.bearerHeaders(userAuthorization)
            : this.requestHeaders(outboundUrl, options, auditActor),
          signal: controller.signal,
        });
      } catch (error) {
        // 传输层失败保持原样抛出：审计/回滚路径需要区分「未知结果」与明确的 HTTP 状态。
        if (attempt < maxAttempts) continue;
        throw error;
      } finally {
        clearTimeout(timeout);
      }
      if (res.ok) return res;
      const body = await res.text();
      const retryAfterSeconds = parseRetryAfter(res.headers.get('retry-after'));
      if (attempt < maxAttempts && RETRYABLE_STATUSES.has(res.status)) {
        await sleep(retryDelayMs(attempt, retryAfterSeconds));
        continue;
      }
      throw new SupaCloudApiError(res.status, body, path, retryAfterSeconds);
    }
  }

  private async request(path: string, options: RequestInit = {}): Promise<unknown> {
    const response = await this.fetchResponse(path, options);
    return this.responsePayload(response);
  }

  private async requestAsGoTrueUser(
    path: string,
    authorization: string,
    options: RequestInit,
  ): Promise<unknown> {
    const response = await this.fetchResponse(path, options, authorization);
    return this.responsePayload(response);
  }

  private async requestWithAuditActor(
    path: string,
    options: RequestInit,
    actor: BffActorContext,
  ): Promise<unknown> {
    const response = await this.fetchResponse(path, options, undefined, actor);
    return this.responsePayload(response);
  }

  private async responsePayload(response: Response): Promise<unknown> {
    if (response.status === 204) return null;
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  }

  private async requestCapability(path: string, capability: string, options: RequestInit = {}) {
    try {
      return await this.request(path, options);
    } catch (error) {
      if (isSupaCloudApiError(error, [404, 501])) throw capabilityUnavailable(capability);
      throw error;
    }
  }

  // ─── Project ──────────────────────────────────────────────────────

  async getProject() {
    return this.request(`/v1/projects/${this.projectRef}`);
  }

  async getCapabilities() {
    return this.requestCapability(`/v1/projects/${this.projectRef}/capabilities`, 'project_capabilities_v1');
  }

  async runDatabaseMigration(name: string, sql: string) {
    return this.request(`/v1/projects/${this.projectRef}/database/migrations`, {
      method: 'POST',
      body: JSON.stringify({ name, sql }),
    });
  }

  async verifyGatewayRoutes(): Promise<{
    ok: boolean;
    probes: Array<{ name: string; path: string; status: number | null; ok: boolean; error?: string }>;
  }> {
    const probes = await Promise.all(
      SUPABASE_RUNTIME_ROUTE_PROBES.map((probe) =>
        this.probeRuntimeRoute(probe.name, probe.path, probe.acceptedStatuses),
      ),
    );
    return { ok: probes.every((probe) => probe.ok), probes };
  }

  private async probeRuntimeRoute(
    name: string,
    path: string,
    acceptedStatuses: readonly number[],
  ): Promise<{ name: string; path: string; status: number | null; ok: boolean; error?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${this.runtimeUrl}${path}`, { signal: controller.signal });
      const body = await res.text().catch(() => '');
      const kongRouteMiss = body.includes('no Route matched with those values');
      const upstreamFailure = res.status === 502 || res.status === 503 || res.status === 504;
      const ok = acceptedStatuses.includes(res.status) && !kongRouteMiss && !upstreamFailure;
      return definedFields({
        name,
        path,
        status: res.status,
        ok,
        error: ok
          ? undefined
          : `expected HTTP status in [${acceptedStatuses.join(', ')}], got HTTP ${res.status}${body ? `: ${body.slice(0, 240)}` : ''}`,
      });
    } catch (e) {
      return {
        name,
        path,
        status: null,
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  // ─── Auth config ──────────────────────────────────────────────────

  async getAuthConfig() {
    return this.request(`/v1/projects/${this.projectRef}/config/auth`);
  }

  async updateAuthConfig(data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/config/auth`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // ─── OAuth server ─────────────────────────────────────────────────

  async getOAuthServerStatus() {
    return this.request(`/v1/projects/${this.projectRef}/auth/oauth-server`);
  }

  // ─── OAuth clients ────────────────────────────────────────────────

  async listOAuthClients() {
    return this.request(`/v1/projects/${this.projectRef}/auth/oauth-clients`);
  }

  async createOAuthClient(data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/auth/oauth-clients`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getOAuthClient(clientId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/oauth-clients/${pathSegment(clientId)}`);
  }

  async updateOAuthClient(clientId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/auth/oauth-clients/${pathSegment(clientId)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteOAuthClient(clientId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/oauth-clients/${pathSegment(clientId)}`, {
      method: 'DELETE',
    });
  }

  async regenerateClientSecret(clientId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/oauth-clients/${pathSegment(clientId)}/regenerate-secret`, {
      method: 'POST',
    });
  }

  // ─── SSO Providers ────────────────────────────────────────────────

  async listProviders() {
    return this.request(`/v1/projects/${this.projectRef}/auth/providers`);
  }

  async getProvider(providerId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/providers/${pathSegment(providerId)}`);
  }

  async updateProvider(providerId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/auth/providers/${pathSegment(providerId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async createCustomOidcProvider(data: Record<string, unknown>) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/custom-providers`,
      'gotrue_custom_oidc_providers_v1',
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async getCustomOidcProvider(identifier: string) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/custom-providers/${pathSegment(identifier)}`,
      'gotrue_custom_oidc_providers_v1',
    );
  }

  async updateCustomOidcProvider(identifier: string, data: Record<string, unknown>) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/custom-providers/${pathSegment(identifier)}`,
      'gotrue_custom_oidc_providers_v1',
      { method: 'PUT', body: JSON.stringify(data) },
    );
  }

  async deleteCustomOidcProvider(identifier: string) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/custom-providers/${pathSegment(identifier)}`,
      'gotrue_custom_oidc_providers_v1',
      { method: 'DELETE' },
    );
  }

  async createSamlProvider(data: Record<string, unknown>) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/sso/providers`,
      'gotrue_saml_providers_v1',
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async getSamlProvider(providerId: string) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/sso/providers/${pathSegment(providerId)}`,
      'gotrue_saml_providers_v1',
    );
  }

  async updateSamlProvider(providerId: string, data: Record<string, unknown>) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/sso/providers/${pathSegment(providerId)}`,
      'gotrue_saml_providers_v1',
      { method: 'PUT', body: JSON.stringify(data) },
    );
  }

  async deleteSamlProvider(providerId: string) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/sso/providers/${pathSegment(providerId)}`,
      'gotrue_saml_providers_v1',
      { method: 'DELETE' },
    );
  }

  async preflightProviderAuthorization(providerId: string, runtimeKind: ConnectorRuntimeKind) {
    const authorizationUrl = await this.runtimeProviderAuthorizationUrl(providerId, runtimeKind);
    return {
      status: 'reachable',
      check_kind: 'runtime_configuration',
      runtime_kind: runtimeKind,
      authorization_url: authorizationUrl,
    };
  }

  async startSamlProviderAuthorization(providerId: string, redirectTo: string) {
    return this.runtimeProviderAuthorizationUrl(providerId, 'saml', redirectTo);
  }

  private async runtimeProviderAuthorizationUrl(
    providerId: string,
    runtimeKind: ConnectorRuntimeKind,
    redirectTo?: string,
  ) {
    const request = runtimeAuthorizationRequest(providerId, runtimeKind, redirectTo);
    const response = await fetch(runtimeApiUrl(this.runtimeUrl, request.path), {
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

  // ─── Users ────────────────────────────────────────────────────────

  async listUsers(params: Record<string, unknown> = {}) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users${queryString(params)}`);
  }

  async createUser(data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getUser(userId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users/${userId}`);
  }

  async deleteUser(userId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users/${userId}`, {
      method: 'DELETE',
    });
  }

  async updateUser(userId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async suspendUser(userId: string, data: Record<string, unknown> = {}) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users/${userId}/suspend`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async unsuspendUser(userId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users/${userId}/unsuspend`, {
      method: 'POST',
    });
  }

  async revokeUserSession(_userId: string, _sessionId: string) {
    throw capabilityUnavailable('gotrue_admin_user_sessions');
  }

  async unlinkUserIdentity(_userId: string, _identityId: string) {
    throw capabilityUnavailable('gotrue_admin_identity_unlink');
  }

  async resetUserMfa(userId: string, factorId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users/${userId}/mfa/${factorId}/reset`, {
      method: 'POST',
    });
  }

  async listUserSessions(_userId: string) {
    throw capabilityUnavailable('gotrue_admin_user_sessions');
  }

  async getUserRoleAssignments(userId: string, applicationId?: string) {
    return this.request(
      `/v1/projects/${this.projectRef}/auth/users/${pathSegment(userId)}/roles${queryString({ application_id: applicationId })}`,
    );
  }

  async resolveUserPermissions(userId: string, orgId?: string, applicationId?: string) {
    return this.request(
      `/v1/projects/${this.projectRef}/auth/users/${pathSegment(userId)}/permissions${queryString({
        org_id: orgId,
        application_id: applicationId,
      })}`,
    );
  }

  async listUserOrganizations(userId: string) {
    return this.request(`/v1/projects/${this.projectRef}/auth/users/${pathSegment(userId)}/organizations`);
  }

  async listUserOAuthGrants(userId: string, params: { include_revoked?: unknown } = {}) {
    return this.request(
      `/v1/projects/${pathSegment(this.projectRef)}/auth/users/${pathSegment(userId)}/grants${queryString({ include_revoked: params.include_revoked })}`,
    );
  }

  async revokeUserOAuthGrant(_userId: string, _clientId: string) {
    throw capabilityUnavailable('gotrue_admin_oauth_grants');
  }

  async listApplicationOAuthGrants(_applicationId: string) {
    throw capabilityUnavailable('gotrue_admin_oauth_grants');
  }

  // ─── Organizations ────────────────────────────────────────────────

  async listOrganizations(params: Record<string, unknown> = {}) {
    return this.request(`/v1/projects/${this.projectRef}/organizations${queryString(params)}`);
  }

  async createOrganization(data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/organizations`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getOrganization(orgId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}`);
  }

  async updateOrganization(orgId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteOrganization(orgId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}`, {
      method: 'DELETE',
    });
  }

  async addOrganizationMember(orgId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/members`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async listOrganizationMembers(orgId: string, params: Record<string, unknown> = {}) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/members${queryString(params)}`);
  }

  async removeOrganizationMember(orgId: string, memberKey: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/members/${pathSegment(memberKey)}`, {
      method: 'DELETE',
    });
  }

  async updateOrganizationMember(orgId: string, memberKey: string, data: { role: string }) {
    return this.requestCapability(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/members/${pathSegment(memberKey)}`, 'business_organization_member_roles_v1', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async getOrgRoleAssignments(orgId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/roles`);
  }

  async listOrganizationInvitations(orgId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/invitations`);
  }

  async createOrganizationInvitation(orgId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/invitations`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async acceptOrganizationInvitation(
    orgId: string,
    invitationId: string,
    data: { token: string },
    userAuthorization: string,
  ) {
    const invitationPath = `/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/invitations/${pathSegment(invitationId)}`;
    return this.requestAsGoTrueUser(`${invitationPath}/accept`, userAuthorization, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async revokeOrganizationInvitation(orgId: string, invitationId: string) {
    const invitationPath = `/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/invitations/${pathSegment(invitationId)}`;
    return this.request(invitationPath, { method: 'DELETE' });
  }

  async getOrganizationJitSettings(orgId: string): Promise<unknown> {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/jit`);
  }

  async updateOrganizationJitSettings(orgId: string, data: OrganizationJitSettings) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/jit`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async reconcileOrganizationJitMemberships(userId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/jit/reconcile`, {
      method: 'POST',
      body: JSON.stringify({ user_id: userId }),
    });
  }

  async listOrganizationApplications(orgId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/applications`);
  }

  async bindOrganizationApplication(orgId: string, appId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/applications`, {
      method: 'POST',
      body: JSON.stringify({ application_id: appId }),
    });
  }

  async deleteOrganizationApplication(orgId: string, appId: string) {
    return this.request(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/applications/${pathSegment(appId)}`, {
      method: 'DELETE',
    });
  }

  async getOrganizationBranding(orgId: string) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/branding`,
      'business_organization_branding_v1',
    );
  }

  async updateOrganizationBranding(orgId: string, data: Record<string, unknown>) {
    return this.requestCapability(`/v1/projects/${this.projectRef}/organizations/${pathSegment(orgId)}/branding`, 'business_organization_branding_v1', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // ─── RBAC ─────────────────────────────────────────────────────────

  async listRoles() {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles`);
  }

  async createRole(data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getRole(roleId: string) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}`);
  }

  async updateRole(roleId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteRole(roleId: string) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}`, {
      method: 'DELETE',
    });
  }

  async listRolePermissions(roleId: string) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}/permissions`);
  }

  async createPermission(roleId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}/permissions`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deletePermission(roleId: string, permissionId: string) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}/permissions/${pathSegment(permissionId)}`, {
      method: 'DELETE',
    });
  }

  async assignRole(roleId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}/assign`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async listRoleAssignments(roleId: string, params: Record<string, unknown> = {}) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}/assign${queryString(params)}`);
  }

  async revokeRole(roleId: string, assignmentId: string) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/roles/${pathSegment(roleId)}/assign/${pathSegment(assignmentId)}`, {
      method: 'DELETE',
    });
  }

  async listApplicationRoleAssignments(applicationId: string) {
    return this.request(`/v1/projects/${this.projectRef}/rbac/applications/${pathSegment(applicationId)}/roles`);
  }

  async listApplicationOrganizations(applicationId: string) {
    return this.listOrganizations({ application_id: applicationId });
  }

  // ─── Audit ────────────────────────────────────────────────────────

  async queryAuditLogs(params: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/audit${queryString(params)}`);
  }

  async getAuditLog(logId: string) {
    return this.request(`/v1/projects/${this.projectRef}/audit/${pathSegment(logId)}`);
  }

  async recordAuditEvent(event: SupaCloudAuditEvent, idempotencyKey?: string) {
    const actor = auditProofActor(event);
    const payload = {
      ...event,
      actor_id: actor.actorId,
      actor_type: actor.actorType,
    };
    return this.requestWithAuditActor(`/v1/projects/${this.projectRef}/audit/events`, {
      method: 'POST',
      ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
      body: JSON.stringify(payload),
    }, actor);
  }

  async exportAuditLogs(params: Record<string, unknown>) {
    const auditExport = await this.requestCapability(`/v1/projects/${this.projectRef}/audit/exports`, 'audit_export_v1', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return bffAuditExport(auditExport);
  }

  async getAuditExport(exportId: string) {
    const auditExport = await this.request(`/v1/projects/${this.projectRef}/audit/exports/${pathSegment(exportId)}`);
    return bffAuditExport(auditExport);
  }

  async downloadAuditExport(exportId: string) {
    const response = await this.fetchResponse(`/v1/projects/${this.projectRef}/audit/exports/${pathSegment(exportId)}/download`);
    return auditDownloadResponse(response);
  }

  async getAuditIntegrity() {
    return this.requestCapability(`/v1/projects/${this.projectRef}/audit/integrity`, 'audit_integrity_v1');
  }

  // ─── Webhooks ─────────────────────────────────────────────────────

  async listWebhooks() {
    return this.request(`/v1/projects/${this.projectRef}/webhooks`);
  }

  async createWebhook(data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getWebhook(webhookId: string) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}`);
  }

  async updateWebhook(webhookId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteWebhook(webhookId: string) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}`, {
      method: 'DELETE',
    });
  }

  async rotateWebhookSecret(webhookId: string) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}/rotate-secret`, {
      method: 'POST',
    });
  }

  async listWebhookLogs(webhookId: string, params: Record<string, unknown> = {}) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}/logs${queryString(params)}`);
  }

  async testWebhook(webhookId: string) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}/test`, {
      method: 'POST',
      body: '{}',
    });
  }

  async enqueueWebhookEvent(event: ManagedWebhookEvent) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/events`, {
      method: 'POST',
      headers: { 'Idempotency-Key': event.id },
      body: JSON.stringify(event),
    });
  }

  async listWebhookDeliveries(webhookId: string, params: Record<string, unknown> = {}) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}/deliveries${queryString(params)}`,
      'webhook_delivery_v2',
    );
  }

  async getWebhookDelivery(webhookId: string, deliveryId: string) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}/deliveries/${pathSegment(deliveryId)}`);
  }

  async replayWebhookDelivery(webhookId: string, deliveryId: string) {
    return this.request(`/v1/projects/${this.projectRef}/webhooks/${pathSegment(webhookId)}/deliveries/${pathSegment(deliveryId)}/replay`, {
      method: 'POST',
    });
  }

  async listTenantMembers(params: Record<string, unknown> = {}) {
    return this.requestCapability(`/v1/projects/${this.projectRef}/collaborators${queryString(params)}`, 'tenant_collaborators_v1');
  }

  async updateTenantMember(memberId: string, data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/collaborators/${pathSegment(memberId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async removeTenantMember(memberId: string) {
    return this.request(`/v1/projects/${this.projectRef}/collaborators/${pathSegment(memberId)}`, { method: 'DELETE' });
  }

  async listTenantInvitations(params: Record<string, unknown> = {}) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/collaborator-invitations${queryString(params)}`,
      'tenant_collaborators_v1',
    );
  }

  async createTenantInvitation(data: Record<string, unknown>) {
    return this.request(`/v1/projects/${this.projectRef}/collaborator-invitations`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async verifySignupInvitation(data: { invitation_id?: string; invitation_token?: string; email?: string | null }) {
    return this.request(`/v1/projects/${this.projectRef}/auth/invitations/verify`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getAuthHookStatus(hookName: string) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/hooks/${pathSegment(hookName)}/status`,
      'gotrue_auth_hooks_v1',
    );
  }

  async getAuthHooks() {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/hooks`,
      'gotrue_auth_hooks_v1',
    );
  }

  async updateAuthHooks(authHooks: Record<string, unknown>) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/hooks`,
      'gotrue_auth_hooks_v1',
      { method: 'PATCH', body: JSON.stringify(authHooks) },
    );
  }

  async verifyAuthHook(hookName: string) {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/auth/hooks/${pathSegment(hookName)}/verify`,
      'gotrue_auth_hook_synthetic_verify_v1',
      { method: 'POST', body: '{}' },
    );
  }

  async verifyAuthHookMessage(hookName: string, message: {
    webhook_id: string;
    webhook_timestamp: string;
    webhook_signature: string;
    body_base64: string;
  }): Promise<{ verified: boolean; consumed: boolean; reason_code: string | null }> {
    const payload = await this.request(
      `/v1/projects/${this.projectRef}/auth/hooks/${pathSegment(hookName)}/messages/verify`,
      { method: 'POST', body: JSON.stringify(message) },
    );
    try {
      return decodeSchema(ServerHookVerificationSchema, payload);
    } catch {
      throw new Error('SupaCloud auth hook verification response has an invalid shape');
    }
  }

  async checkCustomDomain(domain: string) {
    return this.request(`/v1/projects/${this.projectRef}/domains/${encodeURIComponent(domain)}/health`);
  }

  // ─── Storage ──────────────────────────────────────────────────────
  // Uses Supabase Storage API via Kong or direct URL.
  // The project service-role key gives full bucket access.

  async listStorageBuckets() {
    const storageToken = this.requiredStorageToken();
    const url = `${this.storageUrl}/storage/v1/bucket`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${storageToken}` },
    });
    if (!res.ok) throw new Error(`Storage list buckets: ${res.status}`);
    return decodeUpstream(Type.Array(StorageBucketSchema), await res.json());
  }

  async getStorageBucket(bucketId: string) {
    const storageToken = this.requiredStorageToken();
    const path = `/storage/v1/bucket/${bucketId}`;
    const url = `${this.storageUrl}${path}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${storageToken}` },
    });
    if (!res.ok) {
      throw new SupaCloudApiError(res.status, await res.text(), path);
    }
    return decodeUpstream(StorageBucketSchema, await res.json());
  }

  async createStorageBucket(bucketId: string, options?: { public?: boolean; fileSizeLimit?: number }) {
    const storageToken = this.requiredStorageToken();
    const path = '/storage/v1/bucket';
    const url = `${this.storageUrl}${path}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${storageToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: bucketId,
        name: bucketId,
        public: options?.public ?? false,
        file_size_limit: options?.fileSizeLimit,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new SupaCloudApiError(res.status, body, path);
    }
    return decodeUpstream(StorageBucketSchema, await res.json());
  }

  async deleteStorageBucket(bucketId: string) {
    const storageToken = this.requiredStorageToken();
    const url = `${this.storageUrl}/storage/v1/bucket/${bucketId}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${storageToken}` },
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Storage delete bucket: ${res.status} ${body}`);
    }
    return decodeUpstream(JsonValueSchema, await res.json());
  }

  /**
   * Upload a file to Supabase Storage.
   * Returns the public URL if the bucket is public, or the key path.
   */
  async uploadFile(bucketId: string, filePath: string, file: File | Blob, contentType: string): Promise<{ key: string; url?: string }> {
    const storageToken = this.requiredStorageToken();
    const path = `/storage/v1/object/${storageObjectPath(bucketId, filePath)}`;
    const url = `${this.storageUrl}${path}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${storageToken}`,
        'Content-Type': contentType,
        'x-upsert': 'true',
      },
      body: file,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new SupaCloudApiError(res.status, body, path);
    }
    const result = decodeUpstream(StorageUploadReceiptSchema, await res.json());
    const key = result.Key ?? `${bucketId}/${filePath}`;
    return { key };
  }

  /**
   * Delete a file from Supabase Storage.
   */
  async deleteFile(bucketId: string, filePaths: string[]) {
    const storageToken = this.requiredStorageToken();
    const url = `${this.storageUrl}/storage/v1/object/${storageBucketSegment(bucketId)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${storageToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes: filePaths }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Storage delete: ${res.status} ${body}`);
    }
    return decodeUpstream(JsonValueSchema, await res.json());
  }

  async downloadFile(bucketId: string, filePath: string): Promise<Response> {
    const storageToken = this.requiredStorageToken();
    const url = `${this.storageUrl}/storage/v1/object/authenticated/${storageObjectPath(bucketId, filePath)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${storageToken}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new SupaCloudApiError(res.status, body, `/storage/v1/object/authenticated/${bucketId}`);
    }
    return res;
  }

  /**
   * Get a signed URL for private bucket access.
   */
  async createSignedUrl(bucketId: string, filePath: string, expiresIn: number = 3600): Promise<string> {
    const storageToken = this.requiredStorageToken();
    const objectPath = storageObjectPath(bucketId, filePath);
    const safeExpiresIn = storageSignedUrlExpiry(expiresIn);
    const url = `${this.storageUrl}/storage/v1/object/sign/${objectPath}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${storageToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: safeExpiresIn }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Storage sign URL: ${res.status} ${body}`);
    }
    const result = decodeUpstream(StorageSignedReceiptSchema, await res.json());
    return storageSignedUrl(result.signedURL, this.storageUrl);
  }

  /**
   * Get the public URL for a file in a public bucket.
   */
  getPublicUrl(bucketId: string, filePath: string): string {
    return `${this.storageUrl}/storage/v1/object/public/${storageObjectPath(bucketId, filePath)}`;
  }

  private requiredStorageToken(): string {
    if (!this.storageToken) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for Storage operations');
    return this.storageToken;
  }
}

// Singleton (default projectRef from env)
let _adapter: SupaCloudAdapter | null = null;

/** Get or create the default singleton adapter (uses env PROJECT_REF). */
export function getSupaCloudAdapter(): SupaCloudAdapter {
  if (!_adapter) _adapter = new SupaCloudAdapter();
  return _adapter;
}

/** Create an adapter bound to a specific projectRef (for multi-project safety). */
export function getSupaCloudAdapterForProject(projectRef: string, options?: Omit<AdapterOptions, 'projectRef'>): SupaCloudAdapter {
  return new SupaCloudAdapter({ ...options, projectRef });
}
