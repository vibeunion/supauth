import { randomUUID } from 'node:crypto';
import * as auditRepo from '../repositories/audit.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import { getSupaCloudAdapter, isSupaCloudApiError } from '../supacloud/adapter.js';
import { ApiContractError, isRecord } from '../utils/api-contract.js';
import {
  CUSTOM_UI_CLEANUP_CONFIG_KEY,
  CUSTOM_UI_CONFIG_KEY,
  CUSTOM_UI_CONFIG_TYPE,
  CUSTOM_UI_STORAGE_BUCKET,
  customUiManifestFromConfig,
  customUiStatusFromConfig,
  parseCustomUiCleanupQueue,
  type CustomUiAuditEventType,
  type CustomUiAuditPendingEvent,
  type CustomUiCleanupBatch,
  type CustomUiCleanupQueue,
  type CustomUiManifest,
} from '../utils/custom-ui-assets.js';

type CustomUiConfigRecord = NonNullable<Awaited<ReturnType<typeof tenantConfigRepo.getTenantConfig>>>;

interface CustomUiState {
  configRecord: CustomUiConfigRecord;
  manifest: CustomUiManifest;
}

const CLEANUP_QUEUE_CAS_ATTEMPTS = 3;
const CLEANUP_READ_BATCH_SIZE = 20;
const RESERVED_CLEANUP_STALE_MS = 10 * 60 * 1000;
const UPLOAD_OUTCOME_QUIET_MS = 10 * 60 * 1000;
const AUDIT_DELIVERY_STALE_MS = 10 * 60 * 1000;
const AUDIT_READ_BACK_LIMIT = 500;

function customUiUnavailable(code: string, message: string) {
  return new ApiContractError(503, code, message);
}

function configRevision(configRecord: CustomUiConfigRecord | null) {
  return configRecord
    ? {
      id: configRecord.id,
      updatedAt: configRecord.updatedAt,
      value: configRecord.value,
      enabled: configRecord.enabled,
    }
    : null;
}

async function readCustomUiConfig(key = CUSTOM_UI_CONFIG_KEY): Promise<CustomUiConfigRecord | null> {
  try {
    return await tenantConfigRepo.getTenantConfig(CUSTOM_UI_CONFIG_TYPE, key);
  } catch {
    throw customUiUnavailable('custom_ui_config_unavailable', 'Custom UI configuration is temporarily unavailable.');
  }
}

export async function customUiStatus() {
  const status = customUiStatusFromConfig(await readCustomUiConfig());
  if (status) return status;
  throw new ApiContractError(409, 'custom_ui_manifest_invalid', 'The current Custom UI manifest is invalid.');
}

async function storageObjectIsMissing(objectKey: string): Promise<boolean> {
  try {
    const response = await getSupaCloudAdapter().downloadFile(CUSTOM_UI_STORAGE_BUCKET, objectKey);
    if (response.status === 404) return true;
    return false;
  } catch (error) {
    return isSupaCloudApiError(error, [404]);
  }
}

async function storageObjectsAreMissing(objectKeys: string[]): Promise<boolean> {
  for (let offset = 0; offset < objectKeys.length; offset += CLEANUP_READ_BATCH_SIZE) {
    const batch = objectKeys.slice(offset, offset + CLEANUP_READ_BATCH_SIZE);
    const missing = await Promise.all(batch.map(storageObjectIsMissing));
    if (missing.some(isMissing => !isMissing)) return false;
  }
  return true;
}

async function removeStorageObjects(objectKeys: string[]): Promise<boolean> {
  if (!objectKeys.length) return true;
  let deleteRequestFailed = false;
  try {
    await getSupaCloudAdapter().deleteFile(CUSTOM_UI_STORAGE_BUCKET, objectKeys);
  } catch {
    deleteRequestFailed = true;
  }
  const removed = await storageObjectsAreMissing(objectKeys);
  if (!removed) {
    console.error(JSON.stringify({
      level: 'error',
      msg: 'custom_ui_storage_cleanup_pending',
      object_count: objectKeys.length,
      delete_request_failed: deleteRequestFailed,
    }));
  }
  return removed;
}

function previousObjectKeys(manifest: CustomUiManifest | null): string[] {
  if (!manifest) return [];
  return [...new Set([
    ...manifest.files.map(file => file.object_key),
    ...manifest.cleanup_pending_object_keys,
  ])];
}

function pendingAuditEvent(
  eventType: CustomUiAuditEventType,
  manifest: CustomUiManifest,
  cleanupPending: boolean,
  identity: auditRepo.PersistedAdminAuditIdentity,
): CustomUiAuditPendingEvent {
  return {
    event_id: randomUUID(),
    event_type: eventType,
    created_at: new Date().toISOString(),
    actor_id: identity.actorId,
    actor_type: 'admin',
    request_id: identity.requestId,
    authorization_source: identity.authorizationSource,
    delivery_state: 'ready',
    file_count: manifest.files.length,
    content_sha256: manifest.content_sha256,
    cleanup_pending: cleanupPending,
  };
}

function manifestWithPendingAudit(
  manifest: CustomUiManifest,
  eventType: CustomUiAuditEventType,
  cleanupPending: boolean,
  identity: auditRepo.PersistedAdminAuditIdentity,
): CustomUiManifest {
  return { ...manifest, audit_pending_event: pendingAuditEvent(eventType, manifest, cleanupPending, identity) };
}

async function recordCustomUiAudit(event: CustomUiAuditPendingEvent, manifest: CustomUiManifest) {
  return auditRepo.logPersistedAdminAudit({
    actorId: event.actor_id,
    requestId: event.request_id,
    authorizationSource: event.authorization_source,
  }, {
    idempotencyKey: event.event_id,
    eventType: event.event_type,
    resourceType: 'custom_ui_assets',
    resourceId: manifest.assets_id,
    details: {
      event_id: event.event_id,
      file_count: event.file_count,
      content_sha256: event.content_sha256,
      cleanup_pending: event.cleanup_pending,
    },
  });
}

async function writeAuditDeliveryState(
  configRecord: CustomUiConfigRecord,
  manifest: CustomUiManifest,
  deliveryState: CustomUiAuditPendingEvent['delivery_state'],
) {
  const event = manifest.audit_pending_event;
  if (!event) return null;
  const nextManifest = {
    ...manifest,
    audit_pending_event: { ...event, delivery_state: deliveryState },
  };
  try {
    const updated = await tenantConfigRepo.compareAndSwapTenantConfig(
      CUSTOM_UI_CONFIG_TYPE,
      CUSTOM_UI_CONFIG_KEY,
      configRevision(configRecord),
      { value: { ...nextManifest }, enabled: configRecord.enabled },
    );
    return updated ? { configRecord: updated, manifest: nextManifest } : null;
  } catch {
    return null;
  }
}

async function clearDeliveredAudit(configRecord: CustomUiConfigRecord, manifest: CustomUiManifest) {
  const clearedManifest = { ...manifest, audit_pending_event: null };
  try {
    const updated = await tenantConfigRepo.compareAndSwapTenantConfig(
      CUSTOM_UI_CONFIG_TYPE,
      CUSTOM_UI_CONFIG_KEY,
      configRevision(configRecord),
      { value: { ...clearedManifest }, enabled: configRecord.enabled },
    );
    if (updated) return { configRecord: updated, manifest: clearedManifest, pending: false };
  } catch {
    return { configRecord, manifest, pending: true };
  }
  return { configRecord, manifest, pending: true };
}

function auditDeliveryLeaseIsStale(configRecord: CustomUiConfigRecord) {
  // The CAS write timestamp is the lease; the event timestamp remains immutable for replay.
  const leaseTimestamp = configRecord.updatedAt.getTime();
  return Number.isFinite(leaseTimestamp)
    && Date.now() - leaseTimestamp >= AUDIT_DELIVERY_STALE_MS;
}

function auditDeliveryCanProgress(
  configRecord: CustomUiConfigRecord,
  event: CustomUiAuditPendingEvent,
) {
  if (event.delivery_state === 'ready') return true;
  return (event.delivery_state === 'sending' || event.delivery_state === 'delivery_unknown')
    && auditDeliveryLeaseIsStale(configRecord);
}

function auditReadBackItems(response: unknown): Record<string, unknown>[] | null {
  if (!isRecord(response)) return null;
  const envelope = response;
  const items = envelope["items"];
  const total = envelope["total"];
  if (!Array.isArray(items) || typeof total !== 'number' || !Number.isInteger(total)) return null;
  if (total < 0 || total > AUDIT_READ_BACK_LIMIT) return null;
  if (items.length !== total || envelope["next_cursor"] !== null) return null;
  if (!items.every(isRecord)) return null;
  return items;
}

function auditReadBackMatches(
  candidate: Record<string, unknown>,
  event: CustomUiAuditPendingEvent,
  manifest: CustomUiManifest,
) {
  const details = candidate["details"];
  if (!isRecord(details)) return false;
  const detailRecord = details;
  return candidate["event_type"] === event.event_type
    && candidate["actor_id"] === event.actor_id
    && candidate["actor_type"] === event.actor_type
    && candidate["resource_type"] === 'custom_ui_assets'
    && candidate["resource_id"] === manifest.assets_id
    && candidate["request_id"] === event.request_id
    && candidate["source"] === 'supauth'
    && candidate["method"] === 'EVENT'
    && candidate["status"] === 200
    && detailRecord["event_id"] === event.event_id
    && detailRecord["file_count"] === event.file_count
    && detailRecord["content_sha256"] === event.content_sha256
    && detailRecord["cleanup_pending"] === event.cleanup_pending;
}

async function auditDeliveryHasUniqueReadBack(
  event: CustomUiAuditPendingEvent,
  manifest: CustomUiManifest,
) {
  try {
    const response = await auditRepo.queryAuditLogs({
      eventType: event.event_type,
      resourceType: 'custom_ui_assets',
      resourceId: manifest.assets_id,
      actorId: event.actor_id,
      limit: AUDIT_READ_BACK_LIMIT,
      offset: 0,
    });
    const items = auditReadBackItems(response);
    if (!items) return false;
    return items.filter(item => auditReadBackMatches(item, event, manifest)).length === 1;
  } catch {
    // A failed or unauthorized read-back cannot prove delivery, so retain the outbox.
    return false;
  }
}

async function recoverStaleAuditDelivery(
  configRecord: CustomUiConfigRecord,
  manifest: CustomUiManifest,
) {
  const event = manifest.audit_pending_event;
  if (!event || !(await auditDeliveryHasUniqueReadBack(event, manifest))) {
    return { configRecord, manifest, pending: true };
  }
  const delivered = await writeAuditDeliveryState(configRecord, manifest, 'delivered');
  return delivered
    ? clearDeliveredAudit(delivered.configRecord, delivered.manifest)
    : { configRecord, manifest, pending: true };
}

async function flushPendingAudit(configRecord: CustomUiConfigRecord, manifest: CustomUiManifest) {
  const event = manifest.audit_pending_event;
  if (!event) return { configRecord, manifest, pending: false };
  if (event.delivery_state === 'delivered') return clearDeliveredAudit(configRecord, manifest);
  if (!auditDeliveryCanProgress(configRecord, event)) {
    return { configRecord, manifest, pending: true };
  }
  if (event.delivery_state !== 'ready') return recoverStaleAuditDelivery(configRecord, manifest);
  const claimed = await writeAuditDeliveryState(configRecord, manifest, 'sending');
  if (!claimed) return { configRecord, manifest, pending: true };
  const claimedEvent = claimed.manifest.audit_pending_event;
  if (!claimedEvent) return { ...claimed, pending: true };
  let delivery: 'delivered' | 'rejected';
  try {
    delivery = await recordCustomUiAudit(claimedEvent, claimed.manifest);
  } catch {
    const unknown = await writeAuditDeliveryState(claimed.configRecord, claimed.manifest, 'delivery_unknown');
    return { ...(unknown || claimed), pending: true };
  }
  if (delivery === 'rejected') {
    const ready = await writeAuditDeliveryState(claimed.configRecord, claimed.manifest, 'ready');
    return { ...(ready || claimed), pending: true };
  }
  const delivered = await writeAuditDeliveryState(claimed.configRecord, claimed.manifest, 'delivered');
  if (!delivered) return { ...claimed, pending: true };
  return clearDeliveredAudit(delivered.configRecord, delivered.manifest);
}

async function requirePendingAuditDelivery(configRecord: CustomUiConfigRecord, manifest: CustomUiManifest) {
  const flushed = await flushPendingAudit(configRecord, manifest);
  if (flushed.pending) {
    throw customUiUnavailable('custom_ui_audit_pending', 'A committed Custom UI audit event is still pending delivery.');
  }
  return flushed;
}

function emptyCleanupQueue(): CustomUiCleanupQueue {
  return { schema_version: 1, batches: [] };
}

function cleanupQueueFromConfig(configRecord: CustomUiConfigRecord | null) {
  if (!configRecord) return emptyCleanupQueue();
  if (!configRecord.enabled) {
    throw new ApiContractError(409, 'custom_ui_cleanup_queue_invalid', 'The Custom UI cleanup queue is disabled.');
  }
  const queue = parseCustomUiCleanupQueue(configRecord.value);
  if (!queue) throw new ApiContractError(409, 'custom_ui_cleanup_queue_invalid', 'The Custom UI cleanup queue is invalid.');
  return queue;
}

async function writeCleanupQueue(
  previousConfig: CustomUiConfigRecord | null,
  queue: CustomUiCleanupQueue,
) {
  return tenantConfigRepo.compareAndSwapTenantConfig(
    CUSTOM_UI_CONFIG_TYPE,
    CUSTOM_UI_CLEANUP_CONFIG_KEY,
    configRevision(previousConfig),
    { value: { ...queue }, enabled: true },
  );
}

async function mutateCleanupQueue(
  mutate: (queue: CustomUiCleanupQueue) => CustomUiCleanupQueue | null,
): Promise<boolean> {
  for (let attempt = 0; attempt < CLEANUP_QUEUE_CAS_ATTEMPTS; attempt += 1) {
    const previousConfig = await readCustomUiConfig(CUSTOM_UI_CLEANUP_CONFIG_KEY);
    const queue = mutate(cleanupQueueFromConfig(previousConfig));
    if (!queue) return false;
    try {
      if (await writeCleanupQueue(previousConfig, queue)) return true;
    } catch {
      throw customUiUnavailable('custom_ui_config_unavailable', 'Custom UI cleanup state could not be persisted.');
    }
  }
  return false;
}

async function updateCleanupBatch(
  assetsId: string,
  update: (batch: CustomUiCleanupBatch) => CustomUiCleanupBatch | null | undefined,
) {
  return mutateCleanupQueue((queue) => {
    let changed = false;
    const batches = queue.batches.flatMap((batch) => {
      if (batch.assets_id !== assetsId) return [batch];
      const updated = update(batch);
      if (updated === undefined) return [batch];
      changed = true;
      return updated ? [updated] : [];
    });
    return changed ? { ...queue, batches } : null;
  });
}

function claimedCleanupBatch(batch: CustomUiCleanupBatch, claimToken: string): CustomUiCleanupBatch {
  return {
    assets_id: batch.assets_id,
    created_at: batch.created_at,
    state: 'cleanup_claimed',
    ...(batch.lease_token !== undefined ? { lease_token: batch.lease_token } : {}),
    claim_token: claimToken,
    claimed_at: new Date().toISOString(),
    object_keys: batch.object_keys,
  };
}

async function removeClaimedCleanupBatch(assetsId: string, claimToken: string) {
  return updateCleanupBatch(assetsId, batch => (
    batch.state === 'cleanup_claimed' && batch.claim_token === claimToken ? null : undefined
  ));
}

async function releaseCleanupClaim(assetsId: string, claimToken: string) {
  return updateCleanupBatch(assetsId, (batch) => {
    if (batch.state !== 'cleanup_claimed' || batch.claim_token !== claimToken) return undefined;
    return {
      assets_id: batch.assets_id,
      created_at: batch.created_at,
      state: 'pending',
      ...(batch.lease_token !== undefined ? { lease_token: batch.lease_token } : {}),
      object_keys: batch.object_keys,
    };
  });
}

function cleanupBatchIsOlderThan(batch: CustomUiCleanupBatch, intervalMs: number) {
  const timestamp = batch.state === 'cleanup_claimed'
    ? batch.claimed_at
    : batch.outcome_unknown_at || batch.created_at;
  if (!timestamp) return false;
  return Date.now() - Date.parse(timestamp) >= intervalMs;
}

function sameCleanupBatchOwner(current: CustomUiCleanupBatch, expected: CustomUiCleanupBatch) {
  if (current.state !== expected.state || current.created_at !== expected.created_at) return false;
  if (current.state === 'cleanup_claimed') return current.claim_token === expected.claim_token;
  if (current.state === 'upload_outcome_unknown') {
    return current.lease_token === expected.lease_token
      && current.outcome_unknown_at === expected.outcome_unknown_at;
  }
  return current.lease_token === expected.lease_token;
}

async function claimRetryCleanupBatch(batch: CustomUiCleanupBatch) {
  if (batch.state === 'reserved' && !cleanupBatchIsOlderThan(batch, RESERVED_CLEANUP_STALE_MS)) return null;
  if (batch.state === 'cleanup_claimed' && !cleanupBatchIsOlderThan(batch, RESERVED_CLEANUP_STALE_MS)) return null;
  if (batch.state === 'upload_outcome_unknown'
    && !cleanupBatchIsOlderThan(batch, UPLOAD_OUTCOME_QUIET_MS)) return null;
  const claimToken = randomUUID();
  const claimed = await updateCleanupBatch(batch.assets_id, current => (
    sameCleanupBatchOwner(current, batch) ? claimedCleanupBatch(current, claimToken) : undefined
  ));
  return claimed ? claimToken : null;
}

async function removeActiveCleanupReservation(batch: CustomUiCleanupBatch) {
  return updateCleanupBatch(batch.assets_id, current => (
    current.state === 'reserved' && sameCleanupBatchOwner(current, batch) ? null : undefined
  ));
}

async function retryCleanupQueue(activeManifest: CustomUiManifest | null) {
  const queueConfig = await readCustomUiConfig(CUSTOM_UI_CLEANUP_CONFIG_KEY);
  const queue = cleanupQueueFromConfig(queueConfig);
  for (const batch of queue.batches) {
    if (batch.assets_id === activeManifest?.assets_id) {
      if (batch.state === 'reserved') await removeActiveCleanupReservation(batch);
      continue;
    }
    const claimToken = await claimRetryCleanupBatch(batch);
    if (!claimToken) continue;
    if (await removeStorageObjects(batch.object_keys)) {
      await removeClaimedCleanupBatch(batch.assets_id, claimToken);
    } else {
      await releaseCleanupClaim(batch.assets_id, claimToken);
    }
  }
}

async function writeCustomUiManifest(
  configRecord: CustomUiConfigRecord,
  manifest: CustomUiManifest,
  enabled: boolean,
) {
  try {
    return await tenantConfigRepo.compareAndSwapTenantConfig(
      CUSTOM_UI_CONFIG_TYPE,
      CUSTOM_UI_CONFIG_KEY,
      configRevision(configRecord),
      { value: { ...manifest }, enabled },
    );
  } catch {
    throw customUiUnavailable('custom_ui_config_unavailable', 'Custom UI state could not be updated.');
  }
}

async function deleteDeactivatedConfig(configRecord: CustomUiConfigRecord) {
  try {
    const revision = configRevision(configRecord);
    if (revision === null) throw new Error('Custom UI revision is missing');
    return await tenantConfigRepo.deleteTenantConfigIfRevision(
      CUSTOM_UI_CONFIG_TYPE,
      CUSTOM_UI_CONFIG_KEY,
      revision,
    );
  } catch {
    throw customUiUnavailable('custom_ui_config_unavailable', 'Custom UI cleanup could not be finalized.');
  }
}

function concurrentDeletionError() {
  return new ApiContractError(409, 'custom_ui_changed_retry', 'Custom UI assets changed concurrently; retry deletion.');
}

async function deletionBaseState(): Promise<CustomUiState | null> {
  const configRecord = await readCustomUiConfig();
  if (!configRecord) return null;
  const parsedManifest = customUiManifestFromConfig(configRecord);
  if (!parsedManifest) throw new ApiContractError(409, 'custom_ui_manifest_invalid', 'The current Custom UI manifest is invalid.');
  const flushed = await requirePendingAuditDelivery(configRecord, parsedManifest);
  const normalizedManifest = !flushed.configRecord.enabled && flushed.manifest.lifecycle_state === 'active'
    ? { ...flushed.manifest, lifecycle_state: 'cleanup_pending' as const }
    : flushed.manifest;
  await retryCleanupQueue(flushed.configRecord.enabled ? normalizedManifest : null);
  return { configRecord: flushed.configRecord, manifest: normalizedManifest };
}

async function removeCompletedCustomUiState(state: CustomUiState) {
  if (!await deleteDeactivatedConfig(state.configRecord)) throw concurrentDeletionError();
  return { status: 'deleted', deleted_file_count: state.manifest.files.length };
}

function deactivationAuditPendingResponse() {
  return {
    status: 'deactivated',
    deleted_file_count: 0,
    cleanup_pending: true,
    audit_pending: true,
  };
}

function deletionAuditPendingResponse(fileCount: number) {
  return {
    status: 'deleted',
    deleted_file_count: fileCount,
    cleanup_pending: false,
    audit_pending: true,
  };
}

async function deactivateCustomUiState(
  state: CustomUiState,
  identity: auditRepo.PersistedAdminAuditIdentity,
) {
  if (!state.configRecord.enabled) return { state, response: null };
  const deactivating = manifestWithPendingAudit(
    { ...state.manifest, lifecycle_state: 'cleanup_pending' },
    'sign_in_experience.custom_ui_delete_pending',
    true,
    identity,
  );
  const deactivated = await writeCustomUiManifest(state.configRecord, deactivating, false);
  if (!deactivated) throw concurrentDeletionError();
  const audit = await flushPendingAudit(deactivated, deactivating);
  return {
    state: { configRecord: audit.configRecord, manifest: audit.manifest },
    response: audit.pending ? deactivationAuditPendingResponse() : null,
  };
}

async function recordCompletedDeletion(
  state: CustomUiState,
  identity: auditRepo.PersistedAdminAuditIdentity,
) {
  const deletedManifest = manifestWithPendingAudit(
    { ...state.manifest, lifecycle_state: 'objects_deleted', cleanup_pending_object_keys: [] },
    'sign_in_experience.custom_ui_deleted',
    false,
    identity,
  );
  const objectsDeleted = await writeCustomUiManifest(state.configRecord, deletedManifest, false);
  if (!objectsDeleted) throw concurrentDeletionError();
  const audit = await flushPendingAudit(objectsDeleted, deletedManifest);
  return {
    state: { configRecord: audit.configRecord, manifest: audit.manifest },
    response: audit.pending ? deletionAuditPendingResponse(state.manifest.files.length) : null,
  };
}

async function deleteStoredCustomUi(
  state: CustomUiState,
  identity: auditRepo.PersistedAdminAuditIdentity,
) {
  if (state.manifest.lifecycle_state !== 'cleanup_pending') {
    throw new ApiContractError(409, 'custom_ui_manifest_invalid', 'The current Custom UI lifecycle state is invalid.');
  }
  if (!await removeStorageObjects(previousObjectKeys(state.manifest))) {
    throw customUiUnavailable('custom_ui_cleanup_pending', 'Custom UI is disabled; stored asset cleanup must be retried.');
  }
  const completed = await recordCompletedDeletion(state, identity);
  return completed.response || removeCompletedCustomUiState(completed.state);
}

export async function deleteCustomUiAssets() {
  const auditIdentity = auditRepo.currentAdminAuditIdentity();
  const initialState = await deletionBaseState();
  if (!initialState) {
    await retryCleanupQueue(null);
    return { status: 'deleted', deleted_file_count: 0 };
  }
  if (initialState.manifest.lifecycle_state === 'objects_deleted') {
    return removeCompletedCustomUiState(initialState);
  }
  const deactivated = await deactivateCustomUiState(initialState, auditIdentity);
  if (deactivated.response) return deactivated.response;
  return deleteStoredCustomUi(deactivated.state, auditIdentity);
}
