import { StorageBucketSchema } from '../../../shared/src/admin-models.js';
import { decodeSchema, JsonValueSchema, Type } from '../../../shared/src/schema.js';
import { ServerHookVerificationSchema } from '../../../shared/src/server-contracts.js';
import { decodeUpstream } from '../utils/upstream-contract.js';
import type { SupaCloudAdapterTransport } from './adapter-transport.js';
import { auditProofActor, type SupaCloudAuditEvent } from './bff-proof.js';
import {
  pathSegment,
  storageBucketSegment,
  storageObjectPath,
  storageSignedUrl,
  storageSignedUrlExpiry,
} from './storage-paths.js';
import {
  auditDownloadResponse,
  bffAuditExport,
  queryString,
  SupaCloudApiError,
} from './transport.js';

export interface ManagedWebhookEvent {
  id: string;
  type: string;
  occurred_at: string;
  api_version: string;
  payload: Record<string, unknown>;
}

const StorageUploadReceiptSchema = Type.Object({ Key: Type.Optional(Type.String({ minLength: 1 })) });
const StorageSignedReceiptSchema = Type.Object({ signedURL: Type.String({ minLength: 1 }) });

function requiredStorageToken(token: string): string {
  if (!token) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for Storage operations');
  return token;
}

export function createPlatformOperations(transport: SupaCloudAdapterTransport) {
  return {
    async queryAuditLogs(params: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/audit${queryString(params)}`);
    },

    async getAuditLog(logId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/audit/${pathSegment(logId)}`);
    },

    async recordAuditEvent(event: SupaCloudAuditEvent, idempotencyKey?: string) {
      const actor = auditProofActor(event);
      const payload = {
        ...event,
        actor_id: actor.actorId,
        actor_type: actor.actorType,
      };
      return transport.requestWithAuditActor(`/v1/projects/${transport.projectRef}/audit/events`, {
        method: 'POST',
        ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
        body: JSON.stringify(payload),
      }, actor);
    },

    async exportAuditLogs(params: Record<string, unknown>) {
      const auditExport = await transport.requestCapability(`/v1/projects/${transport.projectRef}/audit/exports`, 'audit_export_v1', {
        method: 'POST',
        body: JSON.stringify(params),
      });
      return bffAuditExport(auditExport);
    },

    async getAuditExport(exportId: string) {
      const auditExport = await transport.request(`/v1/projects/${transport.projectRef}/audit/exports/${pathSegment(exportId)}`);
      return bffAuditExport(auditExport);
    },

    async downloadAuditExport(exportId: string) {
      const response = await transport.fetchResponse(`/v1/projects/${transport.projectRef}/audit/exports/${pathSegment(exportId)}/download`);
      return auditDownloadResponse(response);
    },

    async getAuditIntegrity() {
      return transport.requestCapability(`/v1/projects/${transport.projectRef}/audit/integrity`, 'audit_integrity_v1');
    },

    async listWebhooks() {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks`);
    },

    async createWebhook(data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async getWebhook(webhookId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}`);
    },

    async updateWebhook(webhookId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    },

    async deleteWebhook(webhookId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}`, {
        method: 'DELETE',
      });
    },

    async rotateWebhookSecret(webhookId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}/rotate-secret`, {
        method: 'POST',
      });
    },

    async listWebhookLogs(webhookId: string, params: Record<string, unknown> = {}) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}/logs${queryString(params)}`);
    },

    async testWebhook(webhookId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}/test`, {
        method: 'POST',
        body: '{}',
      });
    },

    async enqueueWebhookEvent(event: ManagedWebhookEvent) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/events`, {
        method: 'POST',
        headers: { 'Idempotency-Key': event.id },
        body: JSON.stringify(event),
      });
    },

    async listWebhookDeliveries(webhookId: string, params: Record<string, unknown> = {}) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}/deliveries${queryString(params)}`,
        'webhook_delivery_v2',
      );
    },

    async getWebhookDelivery(webhookId: string, deliveryId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}/deliveries/${pathSegment(deliveryId)}`);
    },

    async replayWebhookDelivery(webhookId: string, deliveryId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}/deliveries/${pathSegment(deliveryId)}/replay`, {
        method: 'POST',
      });
    },

    async getWebhookMetrics(webhookId: string, params: Record<string, unknown> = {}) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/webhooks/${pathSegment(webhookId)}/metrics${queryString(params)}`,
        'supacloud_webhook_metrics_v1',
      );
    },

    async getIdentityAnalytics(params: Record<string, unknown> = {}) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/analytics/identity${queryString(params)}`,
        'supacloud_identity_analytics_v1',
      );
    },

    async listTenantMembers(params: Record<string, unknown> = {}) {
      return transport.requestCapability(`/v1/projects/${transport.projectRef}/collaborators${queryString(params)}`, 'tenant_collaborators_v1');
    },

    async updateTenantMember(memberId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/collaborators/${pathSegment(memberId)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async removeTenantMember(memberId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/collaborators/${pathSegment(memberId)}`, { method: 'DELETE' });
    },

    async listTenantInvitations(params: Record<string, unknown> = {}) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/collaborator-invitations${queryString(params)}`,
        'tenant_collaborators_v1',
      );
    },

    async createTenantInvitation(data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/collaborator-invitations`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async verifySignupInvitation(data: { invitation_id?: string; invitation_token?: string; email?: string | null }) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/invitations/verify`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async getAuthHookStatus(hookName: string) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/hooks/${pathSegment(hookName)}/status`,
        'gotrue_auth_hooks_v1',
      );
    },

    async getAuthHooks() {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/hooks`,
        'gotrue_auth_hooks_v1',
      );
    },

    async updateAuthHooks(authHooks: Record<string, unknown>) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/hooks`,
        'gotrue_auth_hooks_v1',
        { method: 'PATCH', body: JSON.stringify(authHooks) },
      );
    },

    async verifyAuthHook(hookName: string) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/hooks/${pathSegment(hookName)}/verify`,
        'gotrue_auth_hook_synthetic_verify_v1',
        { method: 'POST', body: '{}' },
      );
    },

    async verifyAuthHookMessage(hookName: string, message: {
      webhook_id: string;
      webhook_timestamp: string;
      webhook_signature: string;
      body_base64: string;
    }): Promise<{ verified: boolean; consumed: boolean; reason_code: string | null }> {
      const payload = await transport.request(
        `/v1/projects/${transport.projectRef}/auth/hooks/${pathSegment(hookName)}/messages/verify`,
        { method: 'POST', body: JSON.stringify(message) },
      );
      try {
        return decodeSchema(ServerHookVerificationSchema, payload);
      } catch {
        throw new Error('SupaCloud auth hook verification response has an invalid shape');
      }
    },

    async checkCustomDomain(domain: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/domains/${encodeURIComponent(domain)}/health`);
    },

    async listStorageBuckets() {
      const storageToken = requiredStorageToken(transport.storageToken);
      const url = `${transport.storageUrl}/storage/v1/bucket`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${storageToken}` },
      });
      if (!res.ok) throw new Error(`Storage list buckets: ${res.status}`);
      return decodeUpstream(Type.Array(StorageBucketSchema), await res.json());
    },

    async getStorageBucket(bucketId: string) {
      const storageToken = requiredStorageToken(transport.storageToken);
      const path = `/storage/v1/bucket/${bucketId}`;
      const url = `${transport.storageUrl}${path}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${storageToken}` },
      });
      if (!res.ok) {
        throw new SupaCloudApiError(res.status, await res.text(), path);
      }
      return decodeUpstream(StorageBucketSchema, await res.json());
    },

    async createStorageBucket(bucketId: string, options?: { public?: boolean; fileSizeLimit?: number }) {
      const storageToken = requiredStorageToken(transport.storageToken);
      const path = '/storage/v1/bucket';
      const url = `${transport.storageUrl}${path}`;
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
    },

    async deleteStorageBucket(bucketId: string) {
      const storageToken = requiredStorageToken(transport.storageToken);
      const url = `${transport.storageUrl}/storage/v1/bucket/${bucketId}`;
      const res = await fetch(url, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${storageToken}` },
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Storage delete bucket: ${res.status} ${body}`);
      }
      return decodeUpstream(JsonValueSchema, await res.json());
    },

    async uploadFile(bucketId: string, filePath: string, file: File | Blob, contentType: string): Promise<{ key: string; url?: string }> {
      const storageToken = requiredStorageToken(transport.storageToken);
      const path = `/storage/v1/object/${storageObjectPath(bucketId, filePath)}`;
      const url = `${transport.storageUrl}${path}`;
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
    },

    async deleteFile(bucketId: string, filePaths: string[]) {
      const storageToken = requiredStorageToken(transport.storageToken);
      const url = `${transport.storageUrl}/storage/v1/object/${storageBucketSegment(bucketId)}`;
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
    },

    async downloadFile(bucketId: string, filePath: string): Promise<Response> {
      const storageToken = requiredStorageToken(transport.storageToken);
      const url = `${transport.storageUrl}/storage/v1/object/authenticated/${storageObjectPath(bucketId, filePath)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${storageToken}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new SupaCloudApiError(res.status, body, `/storage/v1/object/authenticated/${bucketId}`);
      }
      return res;
    },

    async createSignedUrl(bucketId: string, filePath: string, expiresIn: number = 3600): Promise<string> {
      const storageToken = requiredStorageToken(transport.storageToken);
      const objectPath = storageObjectPath(bucketId, filePath);
      const safeExpiresIn = storageSignedUrlExpiry(expiresIn);
      const url = `${transport.storageUrl}/storage/v1/object/sign/${objectPath}`;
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
      return storageSignedUrl(result.signedURL, transport.storageUrl);
    },

    getPublicUrl(bucketId: string, filePath: string): string {
      return `${transport.storageUrl}/storage/v1/object/public/${storageObjectPath(bucketId, filePath)}`;
    },
  };
}
