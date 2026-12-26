// SupaCloud adapter — server-side only, holds master token
// All SupaCloud Management API calls go through this module.
// P0-26: Supports per-request projectRef override for multi-project safety.

import { getConfig, type ServerConfig } from '../config/index.js';
import { runtimeEnv } from '../config/platform-env.js';
import { capabilityUnavailable } from '../utils/api-contract.js';
import { definedFields } from '../utils/defined-fields.js';
import {
  createDirectoryOperations,
  type OrganizationJitSettings,
} from './adapter-directory.js';
import {
  createPlatformOperations,
  type ManagedWebhookEvent,
} from './adapter-platform.js';
import { createProviderOperations } from './adapter-providers.js';
import type { SupaCloudAdapterTransport } from './adapter-transport.js';
import {
  DELEGATED_HEADER_NAMES,
  adminProofActor,
  bffProofHeaders,
  type BffActorContext,
  type SupaCloudAuditEvent,
} from './bff-proof.js';
import {
  RETRYABLE_METHODS,
  RETRYABLE_STATUSES,
  SUPABASE_RUNTIME_ROUTE_PROBES,
  SupaCloudApiError,
  TRANSIENT_MAX_ATTEMPTS,
  isSupaCloudApiError,
  parseRetryAfter,
  resolveProjectUrl,
  retryDelayMs,
  sleep,
  storageFallbackUrl,
  type ConnectorRuntimeKind,
} from './transport.js';

export {
  SupaCloudApiError,
  isSupaCloudApiError,
  type ConnectorRuntimeKind,
  type ManagedWebhookEvent,
};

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

export class SupaCloudAdapter {
  private apiUrl: string;
  private masterToken: string;
  private projectRef: string;
  private storageUrl: string;
  private storageToken: string;
  private runtimeUrl: string;
  private runtimeProjectScoped: boolean;
  private storageProjectScoped: boolean;
  private readonly providers: ReturnType<typeof createProviderOperations>;
  private readonly directory: ReturnType<typeof createDirectoryOperations>;
  private readonly platform: ReturnType<typeof createPlatformOperations>;

  constructor(options?: AdapterOptions) {
    const config = getConfig();
    this.apiUrl = config.supacloudApiUrl;
    this.masterToken = config.supacloudMasterToken;
    // Per-instance projectRef: explicit override > env default
    this.projectRef = options?.projectRef || config.projectRef;
    this.storageToken =
      options?.storageServiceRoleKey ||
      (this.projectRef === config.projectRef
        ? config.supabaseServiceRoleKey
        : '');
    const runtimeTemplate = runtimeEnv('SUPACLOUD_RUNTIME_URL_TEMPLATE');

    const runtimeTarget = resolveProjectUrl(
      definedFields({
        explicitUrl: options?.runtimeUrl,
        baseUrl: config.oauthRuntimeUrl,
        template: runtimeTemplate,
        defaultProjectRef: config.projectRef,
        targetProjectRef: this.projectRef,
      }),
    );
    const configuredStorageUrl = runtimeEnv('SUPACLOUD_STORAGE_URL');
    const configuredStorageTemplate = runtimeEnv(
      'SUPACLOUD_STORAGE_URL_TEMPLATE',
    );
    const projectApiUrl = runtimeEnv('SUPABASE_URL');
    const fallbackStorageTemplate =
      !configuredStorageUrl &&
      !configuredStorageTemplate &&
      !projectApiUrl &&
      runtimeTemplate
        ? storageFallbackUrl(runtimeTemplate)
        : undefined;
    const storageTarget = resolveProjectUrl(
      definedFields({
        explicitUrl: options?.storageUrl,
        baseUrl:
          configuredStorageUrl ||
          projectApiUrl ||
          storageFallbackUrl(config.oauthRuntimeUrl),
        template: configuredStorageTemplate || fallbackStorageTemplate,
        defaultProjectRef: config.projectRef,
        targetProjectRef: this.projectRef,
      }),
    );

    this.runtimeUrl = runtimeTarget.url;
    this.storageUrl = storageTarget.url;
    this.runtimeProjectScoped = runtimeTarget.projectScoped;
    this.storageProjectScoped = storageTarget.projectScoped;

    const adapter = this;
    const transport: SupaCloudAdapterTransport = {
      get projectRef() {
        return adapter.projectRef;
      },
      get runtimeUrl() {
        return adapter.runtimeUrl;
      },
      get storageUrl() {
        return adapter.storageUrl;
      },
      get storageToken() {
        return adapter.storageToken;
      },
      request: (path, requestOptions) => this.request(path, requestOptions),
      requestCapability: (path, capability, requestOptions) =>
        this.requestCapability(path, capability, requestOptions),
      requestAsGoTrueUser: (path, authorization, requestOptions) =>
        this.requestAsGoTrueUser(path, authorization, requestOptions),
      requestWithAuditActor: (path, requestOptions, actor) =>
        this.requestWithAuditActor(path, requestOptions, actor),
      fetchResponse: (path, requestOptions, userAuthorization, auditActor) =>
        this.fetchResponse(path, requestOptions, userAuthorization, auditActor),
    };
    this.providers = createProviderOperations(transport);
    this.directory = createDirectoryOperations(transport);
    this.platform = createPlatformOperations(transport);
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
    for (const [name, value] of Object.entries(proofHeaders))
      headers.set(name, value);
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
    const maxAttempts =
      RETRYABLE_METHODS.has(method) && options.body == null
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

  private async request(
    path: string,
    options: RequestInit = {},
  ): Promise<unknown> {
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

  private async requestCapability(
    path: string,
    capability: string,
    options: RequestInit = {},
  ) {
    try {
      return await this.request(path, options);
    } catch (error) {
      if (isSupaCloudApiError(error, [404, 501]))
        throw capabilityUnavailable(capability);
      throw error;
    }
  }

  // ─── Project & Auth config ────────────────────────────────────────

  async getProject() {
    return this.request(`/v1/projects/${this.projectRef}`);
  }

  async getCapabilities() {
    return this.requestCapability(
      `/v1/projects/${this.projectRef}/capabilities`,
      'project_capabilities_v1',
    );
  }

  async runDatabaseMigration(name: string, sql: string) {
    return this.request(`/v1/projects/${this.projectRef}/database/migrations`, {
      method: 'POST',
      body: JSON.stringify({ name, sql }),
    });
  }

  async verifyGatewayRoutes(): Promise<{
    ok: boolean;
    probes: Array<{
      name: string;
      path: string;
      status: number | null;
      ok: boolean;
      error?: string;
    }>;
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
  ): Promise<{
    name: string;
    path: string;
    status: number | null;
    ok: boolean;
    error?: string;
  }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${this.runtimeUrl}${path}`, {
        signal: controller.signal,
      });
      const body = await res.text().catch(() => '');
      const kongRouteMiss = body.includes('no Route matched with those values');
      const upstreamFailure =
        res.status === 502 || res.status === 503 || res.status === 504;
      const ok =
        acceptedStatuses.includes(res.status) &&
        !kongRouteMiss &&
        !upstreamFailure;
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

  private async requestAuthConfig(options: RequestInit = {}) {
    try {
      return await this.request(
        `/v1/projects/${this.projectRef}/auth/config`,
        options,
      );
    } catch (error) {
      // 兼容尚未切换到 /auth/config 的旧版控制面；仅在明确 404 时回退旧路径。
      if (isSupaCloudApiError(error, [404])) {
        return this.request(
          `/v1/projects/${this.projectRef}/config/auth`,
          options,
        );
      }
      throw error;
    }
  }

  async getAuthConfig() {
    return this.requestAuthConfig();
  }

  async updateAuthConfig(data: Record<string, unknown>) {
    return this.requestAuthConfig({
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // ─── OAuth & Providers ────────────────────────────────────────────

  getOAuthServerStatus() {
    return this.providers.getOAuthServerStatus();
  }
  listOAuthClients() {
    return this.providers.listOAuthClients();
  }
  createOAuthClient(data: Record<string, unknown>) {
    return this.providers.createOAuthClient(data);
  }
  getOAuthClient(clientId: string) {
    return this.providers.getOAuthClient(clientId);
  }
  updateOAuthClient(clientId: string, data: Record<string, unknown>) {
    return this.providers.updateOAuthClient(clientId, data);
  }
  deleteOAuthClient(clientId: string) {
    return this.providers.deleteOAuthClient(clientId);
  }
  regenerateClientSecret(clientId: string) {
    return this.providers.regenerateClientSecret(clientId);
  }
  listProviders() {
    return this.providers.listProviders();
  }
  getProvider(providerId: string) {
    return this.providers.getProvider(providerId);
  }
  updateProvider(providerId: string, data: Record<string, unknown>) {
    return this.providers.updateProvider(providerId, data);
  }
  createCustomOidcProvider(data: Record<string, unknown>) {
    return this.providers.createCustomOidcProvider(data);
  }
  getCustomOidcProvider(identifier: string) {
    return this.providers.getCustomOidcProvider(identifier);
  }
  updateCustomOidcProvider(identifier: string, data: Record<string, unknown>) {
    return this.providers.updateCustomOidcProvider(identifier, data);
  }
  deleteCustomOidcProvider(identifier: string) {
    return this.providers.deleteCustomOidcProvider(identifier);
  }
  createSamlProvider(data: Record<string, unknown>) {
    return this.providers.createSamlProvider(data);
  }
  getSamlProvider(providerId: string) {
    return this.providers.getSamlProvider(providerId);
  }
  updateSamlProvider(providerId: string, data: Record<string, unknown>) {
    return this.providers.updateSamlProvider(providerId, data);
  }
  deleteSamlProvider(providerId: string) {
    return this.providers.deleteSamlProvider(providerId);
  }
  preflightProviderAuthorization(
    providerId: string,
    runtimeKind: ConnectorRuntimeKind,
  ) {
    return this.providers.preflightProviderAuthorization(
      providerId,
      runtimeKind,
    );
  }
  startSamlProviderAuthorization(providerId: string, redirectTo: string) {
    return this.providers.startSamlProviderAuthorization(
      providerId,
      redirectTo,
    );
  }

  // ─── Users, Organizations & RBAC ──────────────────────────────────

  listUsers(params: Record<string, unknown> = {}) {
    return this.directory.listUsers(params);
  }
  createUser(data: Record<string, unknown>) {
    return this.directory.createUser(data);
  }
  getUser(userId: string) {
    return this.directory.getUser(userId);
  }
  deleteUser(userId: string) {
    return this.directory.deleteUser(userId);
  }
  updateUser(userId: string, data: Record<string, unknown>) {
    return this.directory.updateUser(userId, data);
  }
  suspendUser(userId: string, data: Record<string, unknown> = {}) {
    return this.directory.suspendUser(userId, data);
  }
  unsuspendUser(userId: string) {
    return this.directory.unsuspendUser(userId);
  }
  revokeUserSession(userId: string, sessionId: string) {
    return this.directory.revokeUserSession(userId, sessionId);
  }
  unlinkUserIdentity(userId: string, identityId: string) {
    return this.directory.unlinkUserIdentity(userId, identityId);
  }
  resetUserMfa(userId: string, factorId: string) {
    return this.directory.resetUserMfa(userId, factorId);
  }
  generateUserActionLink(userId: string, data: Record<string, unknown>) {
    return this.directory.generateUserActionLink(userId, data);
  }
  listUserSessions(userId: string) {
    return this.directory.listUserSessions(userId);
  }
  getUserRoleAssignments(userId: string, applicationId?: string) {
    return this.directory.getUserRoleAssignments(userId, applicationId);
  }
  resolveUserPermissions(
    userId: string,
    orgId?: string,
    applicationId?: string,
  ) {
    return this.directory.resolveUserPermissions(userId, orgId, applicationId);
  }
  listUserOrganizations(userId: string) {
    return this.directory.listUserOrganizations(userId);
  }
  listUserOAuthGrants(
    userId: string,
    params: { include_revoked?: unknown } = {},
  ) {
    return this.directory.listUserOAuthGrants(userId, params);
  }
  revokeUserOAuthGrant(userId: string, clientId: string) {
    return this.directory.revokeUserOAuthGrant(userId, clientId);
  }
  listApplicationOAuthGrants(applicationId: string) {
    return this.directory.listApplicationOAuthGrants(applicationId);
  }
  listOrganizations(params: Record<string, unknown> = {}) {
    return this.directory.listOrganizations(params);
  }
  createOrganization(data: Record<string, unknown>) {
    return this.directory.createOrganization(data);
  }
  getOrganization(orgId: string) {
    return this.directory.getOrganization(orgId);
  }
  updateOrganization(orgId: string, data: Record<string, unknown>) {
    return this.directory.updateOrganization(orgId, data);
  }
  deleteOrganization(orgId: string) {
    return this.directory.deleteOrganization(orgId);
  }
  addOrganizationMember(orgId: string, data: Record<string, unknown>) {
    return this.directory.addOrganizationMember(orgId, data);
  }
  listOrganizationMembers(orgId: string, params: Record<string, unknown> = {}) {
    return this.directory.listOrganizationMembers(orgId, params);
  }
  removeOrganizationMember(orgId: string, memberKey: string) {
    return this.directory.removeOrganizationMember(orgId, memberKey);
  }
  updateOrganizationMember(
    orgId: string,
    memberKey: string,
    data: { role: string },
  ) {
    return this.directory.updateOrganizationMember(orgId, memberKey, data);
  }
  getOrgRoleAssignments(orgId: string) {
    return this.directory.getOrgRoleAssignments(orgId);
  }
  listOrganizationInvitations(orgId: string) {
    return this.directory.listOrganizationInvitations(orgId);
  }
  createOrganizationInvitation(orgId: string, data: Record<string, unknown>) {
    return this.directory.createOrganizationInvitation(orgId, data);
  }
  acceptOrganizationInvitation(
    orgId: string,
    invitationId: string,
    data: { token: string },
    userAuthorization: string,
  ) {
    return this.directory.acceptOrganizationInvitation(
      orgId,
      invitationId,
      data,
      userAuthorization,
    );
  }
  revokeOrganizationInvitation(orgId: string, invitationId: string) {
    return this.directory.revokeOrganizationInvitation(orgId, invitationId);
  }
  getOrganizationJitSettings(orgId: string): Promise<unknown> {
    return this.directory.getOrganizationJitSettings(orgId);
  }
  updateOrganizationJitSettings(orgId: string, data: OrganizationJitSettings) {
    return this.directory.updateOrganizationJitSettings(orgId, data);
  }
  reconcileOrganizationJitMemberships(userId: string) {
    return this.directory.reconcileOrganizationJitMemberships(userId);
  }
  listOrganizationApplications(orgId: string) {
    return this.directory.listOrganizationApplications(orgId);
  }
  bindOrganizationApplication(orgId: string, appId: string) {
    return this.directory.bindOrganizationApplication(orgId, appId);
  }
  deleteOrganizationApplication(orgId: string, appId: string) {
    return this.directory.deleteOrganizationApplication(orgId, appId);
  }
  getOrganizationBranding(orgId: string) {
    return this.directory.getOrganizationBranding(orgId);
  }
  updateOrganizationBranding(orgId: string, data: Record<string, unknown>) {
    return this.directory.updateOrganizationBranding(orgId, data);
  }
  listRoles() {
    return this.directory.listRoles();
  }
  createRole(data: Record<string, unknown>) {
    return this.directory.createRole(data);
  }
  getRole(roleId: string) {
    return this.directory.getRole(roleId);
  }
  updateRole(roleId: string, data: Record<string, unknown>) {
    return this.directory.updateRole(roleId, data);
  }
  deleteRole(roleId: string) {
    return this.directory.deleteRole(roleId);
  }
  listRolePermissions(roleId: string) {
    return this.directory.listRolePermissions(roleId);
  }
  createPermission(roleId: string, data: Record<string, unknown>) {
    return this.directory.createPermission(roleId, data);
  }
  deletePermission(roleId: string, permissionId: string) {
    return this.directory.deletePermission(roleId, permissionId);
  }
  assignRole(roleId: string, data: Record<string, unknown>) {
    return this.directory.assignRole(roleId, data);
  }
  listRoleAssignments(roleId: string, params: Record<string, unknown> = {}) {
    return this.directory.listRoleAssignments(roleId, params);
  }
  revokeRole(roleId: string, assignmentId: string) {
    return this.directory.revokeRole(roleId, assignmentId);
  }
  listApplicationRoleAssignments(applicationId: string) {
    return this.directory.listApplicationRoleAssignments(applicationId);
  }
  listApplicationOrganizations(applicationId: string) {
    return this.listOrganizations({ application_id: applicationId });
  }

  // ─── Audit, Webhooks, Collaborators, Hooks, Domains & Storage ─────

  queryAuditLogs(params: Record<string, unknown>) {
    return this.platform.queryAuditLogs(params);
  }
  getAuditLog(logId: string) {
    return this.platform.getAuditLog(logId);
  }
  recordAuditEvent(event: SupaCloudAuditEvent, idempotencyKey?: string) {
    return this.platform.recordAuditEvent(event, idempotencyKey);
  }
  exportAuditLogs(params: Record<string, unknown>) {
    return this.platform.exportAuditLogs(params);
  }
  getAuditExport(exportId: string) {
    return this.platform.getAuditExport(exportId);
  }
  downloadAuditExport(exportId: string) {
    return this.platform.downloadAuditExport(exportId);
  }
  getAuditIntegrity() {
    return this.platform.getAuditIntegrity();
  }
  listWebhooks() {
    return this.platform.listWebhooks();
  }
  createWebhook(data: Record<string, unknown>) {
    return this.platform.createWebhook(data);
  }
  getWebhook(webhookId: string) {
    return this.platform.getWebhook(webhookId);
  }
  updateWebhook(webhookId: string, data: Record<string, unknown>) {
    return this.platform.updateWebhook(webhookId, data);
  }
  deleteWebhook(webhookId: string) {
    return this.platform.deleteWebhook(webhookId);
  }
  rotateWebhookSecret(webhookId: string) {
    return this.platform.rotateWebhookSecret(webhookId);
  }
  listWebhookLogs(webhookId: string, params: Record<string, unknown> = {}) {
    return this.platform.listWebhookLogs(webhookId, params);
  }
  testWebhook(webhookId: string) {
    return this.platform.testWebhook(webhookId);
  }
  enqueueWebhookEvent(event: ManagedWebhookEvent) {
    return this.platform.enqueueWebhookEvent(event);
  }
  listWebhookDeliveries(
    webhookId: string,
    params: Record<string, unknown> = {},
  ) {
    return this.platform.listWebhookDeliveries(webhookId, params);
  }
  getWebhookDelivery(webhookId: string, deliveryId: string) {
    return this.platform.getWebhookDelivery(webhookId, deliveryId);
  }
  replayWebhookDelivery(webhookId: string, deliveryId: string) {
    return this.platform.replayWebhookDelivery(webhookId, deliveryId);
  }
  getWebhookMetrics(webhookId: string, params: Record<string, unknown> = {}) {
    return this.platform.getWebhookMetrics(webhookId, params);
  }
  getIdentityAnalytics(params: Record<string, unknown> = {}) {
    return this.platform.getIdentityAnalytics(params);
  }
  listTenantMembers(params: Record<string, unknown> = {}) {
    return this.platform.listTenantMembers(params);
  }
  updateTenantMember(memberId: string, data: Record<string, unknown>) {
    return this.platform.updateTenantMember(memberId, data);
  }
  removeTenantMember(memberId: string) {
    return this.platform.removeTenantMember(memberId);
  }
  listTenantInvitations(params: Record<string, unknown> = {}) {
    return this.platform.listTenantInvitations(params);
  }
  createTenantInvitation(data: Record<string, unknown>) {
    return this.platform.createTenantInvitation(data);
  }
  verifySignupInvitation(data: {
    invitation_id?: string;
    invitation_token?: string;
    email?: string | null;
  }) {
    return this.platform.verifySignupInvitation(data);
  }
  getAuthHookStatus(hookName: string) {
    return this.platform.getAuthHookStatus(hookName);
  }
  getAuthHooks() {
    return this.platform.getAuthHooks();
  }
  updateAuthHooks(authHooks: Record<string, unknown>) {
    return this.platform.updateAuthHooks(authHooks);
  }
  verifyAuthHook(hookName: string) {
    return this.platform.verifyAuthHook(hookName);
  }
  verifyAuthHookMessage(
    hookName: string,
    message: {
      webhook_id: string;
      webhook_timestamp: string;
      webhook_signature: string;
      body_base64: string;
    },
  ) {
    return this.platform.verifyAuthHookMessage(hookName, message);
  }
  checkCustomDomain(domain: string) {
    return this.platform.checkCustomDomain(domain);
  }
  listStorageBuckets() {
    return this.platform.listStorageBuckets();
  }
  getStorageBucket(bucketId: string) {
    return this.platform.getStorageBucket(bucketId);
  }
  createStorageBucket(
    bucketId: string,
    options?: { public?: boolean; fileSizeLimit?: number },
  ) {
    return this.platform.createStorageBucket(bucketId, options);
  }
  deleteStorageBucket(bucketId: string) {
    return this.platform.deleteStorageBucket(bucketId);
  }
  uploadFile(
    bucketId: string,
    filePath: string,
    file: File | Blob,
    contentType: string,
  ) {
    return this.platform.uploadFile(bucketId, filePath, file, contentType);
  }
  deleteFile(bucketId: string, filePaths: string[]) {
    return this.platform.deleteFile(bucketId, filePaths);
  }
  downloadFile(bucketId: string, filePath: string) {
    return this.platform.downloadFile(bucketId, filePath);
  }
  createSignedUrl(
    bucketId: string,
    filePath: string,
    expiresIn: number = 3600,
  ) {
    return this.platform.createSignedUrl(bucketId, filePath, expiresIn);
  }
  getPublicUrl(bucketId: string, filePath: string): string {
    return this.platform.getPublicUrl(bucketId, filePath);
  }
}

// Singleton (default projectRef from env)
let _adapter: SupaCloudAdapter | null = null;
let _adapterConfig: ServerConfig | null = null;

/** Get or create the default singleton adapter (uses env PROJECT_REF). */
export function getSupaCloudAdapter(): SupaCloudAdapter {
  const config = getConfig();
  if (!_adapter || _adapterConfig !== config) {
    _adapter = new SupaCloudAdapter();
    _adapterConfig = config;
  }
  return _adapter;
}

/** Create an adapter bound to a specific projectRef (for multi-project safety). */
export function getSupaCloudAdapterForProject(
  projectRef: string,
  options?: Omit<AdapterOptions, 'projectRef'>,
): SupaCloudAdapter {
  return new SupaCloudAdapter({ ...options, projectRef });
}
