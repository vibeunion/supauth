<script lang="ts">
  import { CopyButton, DataTableShell, DetailDrawer, FeedbackNotice, FilterToolbar, StatusPill } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { WebhookView, WebhookDeliveryView, WebhookAction, DurableMutationLocks, KeyedOperation, CollectionPayload, WebhookEventCatalogEntry } from "#lib/management-view-types.js";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { onMount } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import RequestState from "#lib/components/RequestState.svelte";
  import { t } from "#lib/i18n.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import { toggleWebhookCommand } from "#lib/webhook-toggle-command.js";
  import {
    createDurableMutationLockStore,
    reconciledCreatedWebhook,
    validatedWebhookCommandAck,
  } from "#lib/mutation-reconciliation.js";
  import {
    completeCollectionItems,
    completeCursorCollectionItems,
    cursorCollectionPage,
    createKeyedSingleFlightTracker,
    createLatestRequestTracker,
    mutationOutcomeUnknown,
    errorMessage,
  } from "#lib/resource-page.js";
  import {
    listWebhooks,
    createWebhook,
    deleteWebhook,
    updateWebhook,
    rotateWebhookSecret,
    listWebhookDeliveries,
    listWebhookEvents,
    listWebhookLogs,
    testWebhook,
    replayWebhookDelivery,
  } from "#lib/api/client.js";
  import {
    normalizedWebhookSelection,
    webhookEventChoices,
  } from "#lib/webhook-form.js";

  type WebhookOperation = KeyedOperation<string, { action: string; webhookId: string }>;
  type WebhookLocks = DurableMutationLocks<WebhookAction>;
  type DiagnosticState = {
    logs: WebhookDeliveryView[]; last: WebhookDeliveryView | null; failures: number;
    loading: boolean; loaded: boolean; pending: boolean; status: string;
  };
  let webhooks = $state<WebhookView[]>([]);
  let availableEvents = $state<string[]>([]);
  let availableEventCatalog = $state<WebhookEventCatalogEntry[]>([]);
  let loading = $state(true);
  let loadError = $state<unknown>(null);
  let error = $state<string | null>(null);
  let showCreate = $state(false);
  let newWebhook = $state<{ url: string; events: string[]; enabled: boolean }>({ url: "", events: [], enabled: true });
  let diagnostics = $state<Record<string, DiagnosticState>>({});
  let webhookMutationLocks = $state<WebhookLocks>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  let creating = $state(false);
  let pageDisposed = false;
  let webhookSearch = $state("");
  let webhookStatusFilter = $state<"all" | "active" | "disabled">("all");
  const activeWebhookFilterCount = $derived(webhookStatusFilter === "all" ? 0 : 1);
  const filteredWebhooks = $derived(
    webhooks.filter((wh) => {
      if (webhookStatusFilter === "active" && !wh.enabled) return false;
      if (webhookStatusFilter === "disabled" && wh.enabled) return false;
      const term = webhookSearch.trim().toLowerCase();
      if (!term) return true;
      const haystack = [wh.url, wh.id, ...(wh.events || [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    }),
  );
  let selectableEvents = $derived(
    webhookEventChoices(availableEventCatalog, availableEvents),
  );
  const diagnosticRequests = createLatestRequestTracker();
  const webhookOperations = createKeyedSingleFlightTracker();
  const webhookListRequests = createLatestRequestTracker();
  const webhookCreateOperations = createKeyedSingleFlightTracker();
  const WEBHOOK_LOCK_OWNER = "webhooks";
  const webhookMutationLockStore = createDurableMutationLockStore({
    storageKey: "supaoauth.admin.webhook-mutation-locks.v2",
    allowedActions: ["create", "delete", "replay", "rotate", "test", "toggle"],
    storageProvider: () => globalThis.localStorage,
    legacyStorageKeys: ["supaoauth.admin.webhook-mutation-locks.v1"],
  });
  const WEBHOOK_ROW_ACTIONS: WebhookAction[] = ["delete", "rotate", "test", "toggle"];

  function mutationStorageFailure() {
    mutationStorageReady = false;
    mutationStorageError = t(
      "Mutation reconciliation storage is unavailable. High-impact webhook actions are blocked.",
    );
  }

  function webhookMutationDescriptor(action: WebhookAction, targetId: string) {
    return { action, ownerId: WEBHOOK_LOCK_OWNER, targetId };
  }

  function updateWebhookMutationLocks(lockCommand: () => WebhookLocks) {
    try {
      webhookMutationLocks = lockCommand();
      mutationStorageReady = true;
      mutationStorageError = null;
      return true;
    } catch {
      mutationStorageFailure();
      return false;
    }
  }

  function restoreWebhookMutationLocks() {
    updateWebhookMutationLocks(() => webhookMutationLockStore.restore());
  }

  function stageWebhookMutation(action: WebhookAction, targetId: string) {
    return updateWebhookMutationLocks(() =>
      webhookMutationLockStore.stage(
        webhookMutationLocks,
        webhookMutationDescriptor(action, targetId),
      ),
    );
  }

  function clearWebhookMutationLock(action: WebhookAction, targetId: string) {
    return updateWebhookMutationLocks(() =>
      webhookMutationLockStore.clear(
        webhookMutationLocks,
        webhookMutationDescriptor(action, targetId),
      ),
    );
  }

  function recordWebhookMutationUnknown(action: WebhookAction, targetId: string) {
    if (webhookMutationLocked(action, targetId)) return true;
    return stageWebhookMutation(action, targetId);
  }

  function webhookMutationLocked(action: WebhookAction, targetId: string) {
    return webhookMutationLockStore.isLocked(
      webhookMutationLocks,
      webhookMutationDescriptor(action, targetId),
    );
  }

  async function acknowledgeWebhookMutation(action: WebhookAction, resourceId: string) {
    if (!(await confirm(t("webhooks.confirmReviewedState")))) return;
    if (!(await confirm(t("webhooks.confirmRetry")))) return;
    clearWebhookMutationLock(action, resourceId);
  }

  function replayResourceId(whId: string, deliveryId: string) {
    return `${whId}:${deliveryId}`;
  }

  function webhookIdentity(webhook: Pick<WebhookView, "id"> | null) {
    return typeof webhook?.id === "string" ? webhook.id : "";
  }

  function completeWebhookList(response: CollectionPayload<WebhookView>) {
    const listedWebhooks = completeCollectionItems(response);
    if (listedWebhooks.every((entry) => webhookIdentity(entry))) return listedWebhooks;
    throw new Error("Management API returned a webhook without an identity");
  }

  function deliveryIdentity(delivery: unknown) {
    const identity = getField(delivery, "id", "delivery_id", "deliveryId");
    return typeof identity === "string" ? identity : "";
  }

  function completeDeliveryList(response: AdminEndpointResult<"listWebhookDeliveries">) {
    const listedDeliveries = completeCursorCollectionItems<WebhookDeliveryView>(response);
    if (listedDeliveries.every((entry) => deliveryIdentity(entry))) {
      return listedDeliveries;
    }
    throw new Error("Management API returned a delivery without an identity");
  }

  async function readWebhookList() {
    const request = webhookListRequests.begin("webhooks");
    try {
      const response = await listWebhooks();
      return { request, response, webhooks: completeWebhookList(response), requestError: null };
    } catch (requestError) {
      return { request, response: null, webhooks: [], requestError };
    }
  }

  function applyWebhookList(readBack: Pick<
    Awaited<ReturnType<typeof readWebhookList>>, "request" | "webhooks" | "requestError"
  >) {
    if (!webhookListRequests.isCurrent(readBack.request)) return false;
    if (readBack.requestError) throw readBack.requestError;
    webhooks = readBack.webhooks;
    reconcileDiagnosticState();
    return true;
  }

  function diagnosticState(whId: string): DiagnosticState {
    return (
      diagnostics[whId] || {
        logs: [],
        last: null,
        failures: 0,
        loading: false,
        loaded: false,
        pending: false,
        status: "",
      }
    );
  }

  function updateDiagnostic(whId: string, diagnosticUpdate: Partial<DiagnosticState>) {
    diagnostics[whId] = {
      ...diagnosticState(whId),
      ...diagnosticUpdate,
    };
  }

  function webhookPending(whId: string) {
    return diagnosticState(whId).pending;
  }

  function beginWebhookOperation(whId: string, action: string, operationKey = whId) {
    const operation = webhookOperations.begin(operationKey, {
      action,
      webhookId: whId,
    });
    if (!operation) return null;
    updateDiagnostic(whId, { pending: true, status: t("Loading...") });
    return operation;
  }

  function finishWebhookOperation(operation: WebhookOperation) {
    if (!webhookOperations.finish(operation)) return;
    const whId = operation.ownerContext.webhookId;
    if (diagnostics[whId]) {
      updateDiagnostic(whId, { pending: false });
    }
  }

  function getField(record: unknown, ...keys: string[]): unknown {
    for (const key of keys) {
      const value: unknown = record && typeof record === "object" ? Reflect.get(record, key) : null;
      if (value !== undefined && value !== null) return value;
    }
    return null;
  }

  function deliverySucceeded(log: WebhookDeliveryView) {
    const explicit = getField(log, "success", "ok", "delivered");
    if (typeof explicit === "boolean") return explicit;
    const rawStatus = getField(
      log,
      "status_code",
      "statusCode",
      "http_status",
      "httpStatus",
      "status",
    );
    if (typeof rawStatus === "string" && /fail|error|timeout/i.test(rawStatus))
      return false;
    if (
      typeof rawStatus === "string" &&
      /success|delivered|ok/i.test(rawStatus)
    )
      return true;
    const status = Number(rawStatus);
    if (Number.isFinite(status)) return status >= 200 && status < 400;
    return !getField(log, "error", "error_message", "errorMessage");
  }

  function deliveryStatus(log: WebhookDeliveryView | null) {
    if (!log) return t("No deliveries");
    const status = getField(
      log,
      "status_code",
      "statusCode",
      "http_status",
      "httpStatus",
      "status",
    );
    if (status !== null) return String(status);
    return deliverySucceeded(log) ? t("delivered") : t("failed");
  }

  function formatTime(value: unknown) {
    return value && (typeof value === "string" || typeof value === "number")
      ? new Date(value).toLocaleString() : t("Never delivered");
  }

  function logSignatureState(log: WebhookDeliveryView | null) {
    if (!log) return t("Not reported");
    const state = getField(
      log,
      "signature_status",
      "signatureStatus",
      "signature_verification",
      "signatureVerification",
    );
    if (state) return String(state);
    const verified = getField(
      log,
      "signature_verified",
      "signatureVerified",
      "signature_valid",
      "signatureValid",
    );
    if (verified === true) return t("Verified");
    if (verified === false) return t("Failed");
    const signed = getField(log, "signed", "has_signature", "hasSignature");
    if (signed === true) return t("Signed");
    if (signed === false) return t("Unsigned");
    return t("Not reported");
  }

  function summarizeDiagnostics(logs: WebhookDeliveryView[]) {
    const items = Array.isArray(logs) ? logs : [];
    const last = items[0] || null;
    const failures = items.filter((log) => !deliverySucceeded(log)).length;
    return { logs: items, last, failures };
  }

  function signingState(wh: WebhookView) {
    if (
      wh.has_secret === true ||
      wh.hasSecret === true ||
      wh.secret_configured === true ||
      wh.signing_key_id ||
      wh.signingKeyId
    )
      return t("Signing configured");
    return t("Signing not reported");
  }

  function canRetryLast(whId: string) {
    const last = diagnostics[whId]?.last;
    return Boolean(last && !deliverySucceeded(last));
  }

  function replayResourceIdForLast(whId: string) {
    const last = diagnosticState(whId).last;
    const deliveryId = getField(last, "id", "delivery_id", "deliveryId");
    return typeof deliveryId === "string" && deliveryId ? replayResourceId(whId, deliveryId) : "";
  }

  function replayLastLocked(whId: string) {
    const resourceId = replayResourceIdForLast(whId);
    return resourceId ? webhookMutationLocked("replay", resourceId) : false;
  }

  function webhookUnknownLocks(whId: string) {
    const actionLocks = WEBHOOK_ROW_ACTIONS.filter((action) =>
      webhookMutationLocked(action, whId),
    ).map((action) => ({ action, resourceId: whId }));
    const replayPrefix = `${whId}:`;
    for (const lock of Object.values(webhookMutationLocks)) {
      if (lock.action !== "replay" || !lock.targetId.startsWith(replayPrefix)) {
        continue;
      }
      actionLocks.push({
        action: "replay",
        resourceId: lock.targetId,
      });
    }
    return actionLocks;
  }

  function webhookStillPresent(whId: string) {
    return webhooks.some((webhook) => webhook.id === whId);
  }

  function diagnosticRequestIsCurrent(request: KeyedOperation<string, null>, operation: WebhookOperation) {
    return (
      diagnosticRequests.isCurrent(request) &&
      webhookOperations.isCurrent(operation) &&
      webhookStillPresent(request.key)
    );
  }

  async function fetchWebhookDiagnostics(whId: string, operation: WebhookOperation) {
    const request = diagnosticRequests.begin(whId);
    updateDiagnostic(whId, { loading: true });
    try {
      const response = await listWebhookLogs(whId, 5);
      if (!diagnosticRequestIsCurrent(request, operation)) return false;
      updateDiagnostic(whId, {
        ...summarizeDiagnostics(cursorCollectionPage<WebhookDeliveryView>(response).items),
        loaded: true,
        loading: false,
        status:
          operation.ownerContext?.action === "diagnostics"
            ? ""
            : diagnosticState(whId).status,
      });
      return true;
    } catch (requestError) {
      if (!diagnosticRequestIsCurrent(request, operation)) return false;
      updateDiagnostic(whId, { loading: false, status: errorMessage(requestError) });
      return false;
    }
  }

  async function loadWebhookDiagnostics(whId: string, parentOperation: WebhookOperation | null = null) {
    if (!parentOperation && webhookPending(whId)) return false;
    const operation =
      parentOperation || beginWebhookOperation(whId, "diagnostics");
    if (!operation) return false;
    const loaded = await fetchWebhookDiagnostics(whId, operation);
    if (!parentOperation) finishWebhookOperation(operation);
    return loaded;
  }

  function reconcileDiagnosticState() {
    const activeWebhookIds = new Set(webhooks.map((webhook) => webhook.id));
    for (const whId of Object.keys(diagnostics)) {
      if (activeWebhookIds.has(whId)) continue;
      diagnosticRequests.invalidate(whId);
      webhookOperations.invalidate(whId);
      delete diagnostics[whId];
    }
  }

  async function load() {
    const request = webhookListRequests.begin("webhooks");
    loading = true;
    loadError = null;
    error = null;
    try {
      const [webhookResponse, eventsRes] = await Promise.all([
        listWebhooks(),
        listWebhookEvents(),
      ]);
      const readBack = {
        request,
        webhooks: completeWebhookList(webhookResponse),
        requestError: null,
      };
      if (!applyWebhookList(readBack)) return;
      availableEvents = eventsRes.events || [];
      availableEventCatalog = Array.isArray(eventsRes.catalog)
        ? eventsRes.catalog
        : [];
    } catch (requestError) {
      if (webhookListRequests.isCurrent(request)) loadError = requestError;
    } finally {
      if (webhookListRequests.isCurrent(request)) loading = false;
    }
  }

  async function handleCreate() {
    if (
      creating ||
      !mutationStorageReady ||
      webhookMutationLocked("create", "new")
    )
      return;
    const operation = webhookCreateOperations.begin("create");
    if (!operation) return;
    creating = true;
    error = null;
    let creationMayHaveCommitted = false;
    try {
      const selectedEvents = normalizedWebhookSelection(
        newWebhook.events,
        selectableEvents.map((event) => event.type),
      );
      if (!selectedEvents) {
        error = t("webhooks.selectEventRequired");
        return;
      }
      const draft = {
        url: newWebhook.url.trim(),
        events: selectedEvents,
        enabled: newWebhook.enabled,
      };
      const beforeReadBack = await readWebhookList();
      if (!webhookCreateOperations.isCurrent(operation)) return;
      if (!webhookListRequests.isCurrent(beforeReadBack.request)) return;
      if (beforeReadBack.requestError) throw beforeReadBack.requestError;
      const beforeIds = new Set(beforeReadBack.webhooks.map(webhookIdentity));
      if (beforeIds.size !== beforeReadBack.webhooks.length) {
        throw new Error("Management API returned duplicate webhook identities");
      }
      if (!stageWebhookMutation("create", "new")) return;
      creationMayHaveCommitted = false;
      let response = null;
      let creationInterrupted = false;
      try {
        response = await createWebhook(draft);
        creationMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        creationMayHaveCommitted = true;
        creationInterrupted = true;
      }
      const readBack = await readWebhookList();
      if (!webhookCreateOperations.isCurrent(operation)) return;
      if (readBack.requestError) throw readBack.requestError;
      const responseId = webhookIdentity(response);
      const created = !creationInterrupted &&
        responseId &&
        !beforeIds.has(responseId)
        ? reconciledCreatedWebhook({
            beforeWebhooks: beforeReadBack.webhooks,
            afterWebhooks: readBack.webhooks,
            createResponse: response,
            draft,
          })
        : null;
      if (!created || !applyWebhookList(readBack)) {
        recordWebhookMutationUnknown("create", "new");
        error = null;
        return;
      }
      if (!clearWebhookMutationLock("create", "new")) {
        error = t(
          "webhooks.creationLockClearFailed",
        );
        return;
      }
      showCreate = false;
      newWebhook = { url: "", events: [], enabled: true };
    } catch (requestError) {
      if (!webhookCreateOperations.isCurrent(operation)) return;
      if (creationMayHaveCommitted) {
        recordWebhookMutationUnknown("create", "new");
        error = null;
      } else {
        clearWebhookMutationLock("create", "new");
        // Show the API error message when available so the user knows why
        error = typeof requestError === "object" && requestError !== null &&
          "message" in requestError && requestError.message
          ? `${t("webhooks.createFailed")} (${errorMessage(requestError)})`
          : t("webhooks.createFailed");
      }
    } finally {
      if (webhookCreateOperations.finish(operation)) creating = false;
    }
  }

  async function handleDelete(id: string) {
    if (
      webhookPending(id) ||
      !mutationStorageReady ||
      webhookMutationLocked("delete", id)
    )
      return;
    if (!(await confirm(t("Delete this webhook?")))) return;
    const operation = beginWebhookOperation(id, "delete");
    if (!operation) return;
    if (!stageWebhookMutation("delete", id)) {
      finishWebhookOperation(operation);
      return;
    }
    let deletionMayHaveCommitted = false;
    try {
      try {
        await deleteWebhook(id);
        deletionMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        deletionMayHaveCommitted = true;
      }
      const readBack = await readWebhookList();
      if (!webhookOperations.isCurrent(operation)) return;
      if (readBack.requestError) throw readBack.requestError;
      const stillPresent = readBack.webhooks.some(
        (entry) => webhookIdentity(entry) === id,
      );
      if (stillPresent || !applyWebhookList(readBack)) {
        recordWebhookMutationUnknown("delete", id);
        error = t(
          "Webhook deletion could not be verified. Reconcile the authoritative list before deleting again.",
        );
        return;
      }
      if (!clearWebhookMutationLock("delete", id)) {
        error = t(
          "Webhook deletion was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
        );
        return;
      }
      diagnosticRequests.invalidate(id);
      delete diagnostics[id];
    } catch (requestError) {
      if (!webhookOperations.isCurrent(operation)) return;
      if (deletionMayHaveCommitted) {
        recordWebhookMutationUnknown("delete", id);
        error = t(
          "Webhook deletion read-back failed. Reconcile the authoritative list before deleting again.",
        );
      } else {
        clearWebhookMutationLock("delete", id);
        error = errorMessage(requestError);
      }
    } finally {
      finishWebhookOperation(operation);
    }
  }

  async function handleToggle(wh: WebhookView) {
    const targetId = wh.id;
    const expectedEnabled = !wh.enabled;
    if (
      pageDisposed ||
      webhookPending(targetId) ||
      !mutationStorageReady ||
      webhookMutationLocked("toggle", targetId)
    )
      return;
    const operation = beginWebhookOperation(targetId, "toggle");
    if (!operation) return;
    if (!stageWebhookMutation("toggle", targetId)) {
      finishWebhookOperation(operation);
      return;
    }
    const observation: { readBack: Awaited<ReturnType<typeof readWebhookList>> | null } = { readBack: null };
    try {
      const outcome = await toggleWebhookCommand(
        { params: { webhookId: targetId }, body: { enabled: expectedEnabled } },
        {
          write: ({ id, expectedEnabled }) => updateWebhook(
            id, { enabled: expectedEnabled }, { authenticationRetry: "never" },
          ),
          read: async () => {
            const readBack = await readWebhookList();
            observation.readBack = readBack;
            if (readBack.response === null) throw readBack.requestError;
            return readBack.response;
          },
        },
      );
      if (pageDisposed || !webhookOperations.isCurrent(operation)) return;
      const readBack = observation.readBack;
      if (readBack && !webhookListRequests.isCurrent(readBack.request)) return;
      if (outcome.kind === "invalid") {
        clearWebhookMutationLock("toggle", targetId);
        error = errorMessage(outcome.error);
        return;
      }
      if (outcome.kind !== "confirmed" || !readBack) {
        recordWebhookMutationUnknown("toggle", targetId);
        error = t(
          outcome.kind === "unknown" && outcome.readError !== null
            ? "Webhook status read-back failed. Reconcile the authoritative list before toggling again."
            : "Webhook status update could not be verified. Reconcile the authoritative list before toggling again.",
        );
        return;
      }
      if (!applyWebhookList({ ...readBack, webhooks: outcome.authority })) return;
      if (!clearWebhookMutationLock("toggle", targetId)) {
        error = t(
          "Webhook status was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
        );
        return;
      }
    } catch (requestError) {
      if (pageDisposed || !webhookOperations.isCurrent(operation)) return;
      recordWebhookMutationUnknown("toggle", targetId);
      error = t(
        "Webhook status read-back failed. Reconcile the authoritative list before toggling again.",
      );
    } finally {
      if (!pageDisposed) finishWebhookOperation(operation);
    }
  }

  async function handleRotateSecret(whId: string) {
    if (
      webhookPending(whId) ||
      !mutationStorageReady ||
      webhookMutationLocked("rotate", whId)
    )
      return;
    if (
      !(await confirm(t("Rotate webhook secret? The old secret will be invalidated.")))
    )
      return;
    const operation = beginWebhookOperation(whId, "rotate");
    if (!operation) return;
    if (!stageWebhookMutation("rotate", whId)) {
      finishWebhookOperation(operation);
      return;
    }
    let rotationMayHaveCommitted = false;
    try {
      let response;
      try {
        response = await rotateWebhookSecret(whId);
        rotationMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        rotationMayHaveCommitted = true;
        recordWebhookMutationUnknown("rotate", whId);
        error = t(
          "Webhook secret rotation outcome is unknown. Reconcile signing before rotating again.",
        );
        return;
      }
      const commandAck = validatedWebhookCommandAck(response, whId);
      if (!commandAck) {
        recordWebhookMutationUnknown("rotate", whId);
        error = t(
          "Webhook secret rotation returned an invalid acknowledgment. Reconcile signing before rotating again.",
        );
        return;
      }
      if (!clearWebhookMutationLock("rotate", whId)) {
        error = t(
          "Webhook secret rotation was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
        );
        return;
      }
      webhooks = webhooks.map((entry) =>
        webhookIdentity(entry) === whId ? commandAck : entry,
      );
    } catch (requestError) {
      if (!webhookOperations.isCurrent(operation)) return;
      if (rotationMayHaveCommitted) {
        recordWebhookMutationUnknown("rotate", whId);
        error = t(
          "Webhook secret rotation outcome is unknown. Reconcile signing before rotating again.",
        );
      } else {
        clearWebhookMutationLock("rotate", whId);
        error = errorMessage(requestError);
      }
    } finally {
      finishWebhookOperation(operation);
    }
  }

  async function handleTest(whId: string) {
    if (
      webhookPending(whId) ||
      !mutationStorageReady ||
      webhookMutationLocked("test", whId)
    )
      return;
    const operation = beginWebhookOperation(whId, "test");
    if (!operation) return;
    let testMayHaveCommitted = false;
    try {
      const beforeResponse = await listWebhookDeliveries(whId, { limit: 100 });
      const beforeDeliveries = completeDeliveryList(beforeResponse);
      if (!stageWebhookMutation("test", whId)) return;
      let response = null;
      let testInterrupted = false;
      try {
        response = await testWebhook(whId);
        testMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        testMayHaveCommitted = true;
        testInterrupted = true;
      }
      const afterResponse = await listWebhookDeliveries(whId, { limit: 100 });
      const afterDeliveries = completeDeliveryList(afterResponse);
      if (!webhookOperations.isCurrent(operation)) return;
      const beforeIds = new Set(beforeDeliveries.map(deliveryIdentity));
      const responseId = deliveryIdentity(response);
      const newDeliveries = afterDeliveries.filter(
        (entry) => !beforeIds.has(deliveryIdentity(entry)),
      );
      const verified = responseId
        ? newDeliveries.some((entry) => deliveryIdentity(entry) === responseId)
        : newDeliveries.length === 1;
      if (testInterrupted || !verified) {
        recordWebhookMutationUnknown("test", whId);
        updateDiagnostic(whId, {
          status: t(
            "Webhook test outcome is unknown. Reconcile deliveries before testing again.",
          ),
        });
        return;
      }
      if (!webhookOperations.isCurrent(operation)) return;
      if (!(await loadWebhookDiagnostics(whId, operation))) {
        recordWebhookMutationUnknown("test", whId);
        return;
      }
      if (!webhookOperations.isCurrent(operation)) return;
      if (!clearWebhookMutationLock("test", whId)) {
        updateDiagnostic(whId, {
          status: t(
            "Webhook test was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
          ),
        });
        return;
      }
      updateDiagnostic(whId, {
        status: t("Test delivered"),
      });
    } catch (requestError) {
      if (webhookOperations.isCurrent(operation)) {
        if (testMayHaveCommitted) recordWebhookMutationUnknown("test", whId);
        else clearWebhookMutationLock("test", whId);
        updateDiagnostic(whId, {
          status: testMayHaveCommitted
            ? t(
                "Webhook test read-back failed. Reconcile deliveries before testing again.",
              )
            : errorMessage(requestError),
          loading: false,
        });
      }
    } finally {
      finishWebhookOperation(operation);
    }
  }

  async function handleReplayLast(whId: string) {
    if (webhookPending(whId)) return;
    const last = diagnosticState(whId).last;
    const deliveryId = getField(last, "id", "delivery_id", "deliveryId");
    if (typeof deliveryId !== "string" || !deliveryId) {
      updateDiagnostic(whId, { status: t("No delivery log to replay") });
      return;
    }
    const mutationResourceId = replayResourceId(whId, deliveryId);
    if (
      !mutationStorageReady ||
      webhookMutationLocked("replay", mutationResourceId)
    )
      return;
    if (!(await confirm(t("Replay this webhook delivery? This sends it again.")))) return;
    const operation = beginWebhookOperation(
      whId,
      "replay",
      mutationResourceId,
    );
    if (!operation) return;
    let replayMayHaveCommitted = false;
    try {
      const beforeResponse = await listWebhookDeliveries(whId, { limit: 100 });
      const beforeDeliveries = completeDeliveryList(beforeResponse);
      if (!beforeDeliveries.some((entry) => deliveryIdentity(entry) === deliveryId)) {
        updateDiagnostic(whId, {
          status: t(
            "The selected delivery is no longer present. Refresh logs before replaying.",
          ),
        });
        return;
      }
      if (!stageWebhookMutation("replay", mutationResourceId)) return;
      let response = null;
      let replayInterrupted = false;
      try {
        response = await replayWebhookDelivery(whId, deliveryId);
        replayMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        replayMayHaveCommitted = true;
        replayInterrupted = true;
      }
      const afterResponse = await listWebhookDeliveries(whId, { limit: 100 });
      const afterDeliveries = completeDeliveryList(afterResponse);
      if (!webhookOperations.isCurrent(operation)) return;
      const replayedDeliveryId = deliveryIdentity(response);
      const beforeIds = new Set(beforeDeliveries.map(deliveryIdentity));
      const replayVerified =
        replayedDeliveryId &&
        !beforeIds.has(replayedDeliveryId) &&
        afterDeliveries.some(
          (entry) => deliveryIdentity(entry) === replayedDeliveryId,
        );
      if (replayInterrupted || !replayVerified) {
        recordWebhookMutationUnknown("replay", mutationResourceId);
        updateDiagnostic(whId, {
          status: t(
            "Webhook replay outcome is unknown. Reconcile this delivery before allowing another replay.",
          ),
        });
        return;
      }
      if (!(await loadWebhookDiagnostics(whId, operation))) {
        recordWebhookMutationUnknown("replay", mutationResourceId);
        updateDiagnostic(whId, {
          status: t(
            "Webhook replay post-write diagnostics failed. Reconcile this delivery before allowing another replay.",
          ),
        });
        return;
      }
      if (!clearWebhookMutationLock("replay", mutationResourceId)) {
        updateDiagnostic(whId, {
          status: t(
            "Webhook replay was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
          ),
        });
        return;
      }
      updateDiagnostic(whId, {
        status: t("Replay queued"),
      });
    } catch (requestError) {
      if (webhookOperations.isCurrent(operation)) {
        if (replayMayHaveCommitted) {
          recordWebhookMutationUnknown("replay", mutationResourceId);
        } else {
          clearWebhookMutationLock("replay", mutationResourceId);
        }
        updateDiagnostic(whId, {
          status: replayMayHaveCommitted
            ? t(
                "Webhook replay read-back failed. Reconcile this delivery before allowing another replay.",
              )
            : errorMessage(requestError),
          loading: false,
        });
      }
    } finally {
      finishWebhookOperation(operation);
    }
  }

  async function handleRefreshDiagnostics(whId: string) {
    await loadWebhookDiagnostics(whId);
  }

  onMount(() => {
    restoreWebhookMutationLocks();
    void load();
    return () => {
      pageDisposed = true;
    };
  });
</script>

<div class="flex items-center justify-between mb-6">
  <ContentPageHeader title={t("Webhooks")} headingLevel="h2" />
  {#if !showCreate}
    <button
      onclick={() => (showCreate = true)}
      class="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700"
    >
      + {t("New Webhook")}
    </button>
  {/if}
</div>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if mutationStorageError}
  <FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if webhookMutationLocked("create", "new")}
  <div
    class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    role="alert"
  >
    <p>
      {t("webhooks.creationNeedsReview")}
    </p>
    <button
      onclick={() => acknowledgeWebhookMutation("create", "new")}
      class="mt-3 font-semibold text-amber-950 underline"
      >{t("webhooks.creationAllowRetry")}</button
    >
  </div>
{/if}

<DetailDrawer
  open={showCreate}
  title={t("New Webhook")}
  width="max-w-xl w-full"
  onClose={() => (showCreate = false)}
>
  <fieldset class="space-y-4" disabled={creating}>
    <div>
      <label
        for="new-webhook-url"
        class="block text-sm font-medium text-surface-700 mb-1"
        >{t("URL")}</label
      >
      <input
        id="new-webhook-url"
        bind:value={newWebhook.url}
        class="w-full px-3 py-2 border border-surface-300 rounded-lg text-sm"
        placeholder="https://example.com/webhook"
      />
    </div>
    <div>
      <p class="block text-sm font-medium text-surface-700 mb-2">
        {t("webhooks.events")}
      </p>
      <div class="grid gap-2 md:grid-cols-2">
        {#each selectableEvents as event (event.type)}
          <label
            class="flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 {newWebhook.events.includes(event.type)
              ? 'border-brand-300 bg-brand-50'
              : 'border-surface-200 bg-white'}"
          >
            <input
              type="checkbox"
              value={event.type}
              bind:group={newWebhook.events}
              class="mt-0.5"
            />
            <span class="min-w-0">
              <code class="text-xs font-semibold text-surface-800">{event.type}</code>
              <span class="mt-0.5 block text-xs text-surface-500">
                {t(`webhooks.event.${event.type}`)}
              </span>
            </span>
          </label>
        {/each}
      </div>
    </div>
    <aside class="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
      <p class="font-semibold">{t("webhooks.signingTitle")}</p>
      <p class="mt-1 leading-6">{t("webhooks.signingDescription")}</p>
      <p class="mt-2 font-mono text-xs">webhook-id · webhook-timestamp · webhook-signature</p>
    </aside>
    <div class="flex items-center justify-end gap-3 border-t border-surface-200 pt-4">
      <button
        type="button"
        onclick={() => (showCreate = false)}
        class="rounded-lg border border-surface-300 px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
      >{t("Cancel")}</button>
      <button
        disabled={creating ||
          !mutationStorageReady ||
          webhookMutationLocked("create", "new") ||
          !newWebhook.url.trim() ||
          newWebhook.events.length === 0}
        onclick={handleCreate}
        class="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >{creating ? t("Loading...") : t("Create")}</button
      >
    </div>
  </fieldset>
</DetailDrawer>

{#if !loading && webhooks.length > 0}
  <div class="mb-4">
    <FilterToolbar
      bind:query={webhookSearch}
      placeholder={t("webhooks.searchPlaceholder")}
      clearLabel={t("audit.clearFilters")}
      activeFilterCount={activeWebhookFilterCount}
    >
      {#snippet filters()}
        <select
          bind:value={webhookStatusFilter}
          aria-label={t("Last status")}
          class="h-9 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-800"
        >
          <option value="all">{t("webhooks.filterAll")}</option>
          <option value="active">{t("Active")}</option>
          <option value="disabled">{t("Disabled")}</option>
        </select>
      {/snippet}
    </FilterToolbar>
  </div>
{/if}

<RequestState
  {loading}
  error={loadError}
  onRetry={load}
  empty={webhooks.length === 0}
  emptyTitle="No webhooks configured"
  emptyDescription="Webhooks notify external systems on events like user.created, application.created"
>
  {#if filteredWebhooks.length === 0}
    <div class="rounded-xl border border-surface-200 bg-surface-50 p-8 text-center">
      <p class="text-sm text-surface-500">{t("webhooks.noMatches")}</p>
      <button
        type="button"
        onclick={() => {
          webhookSearch = "";
          webhookStatusFilter = "all";
        }}
        class="mt-3 rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50"
      >
        {t("audit.clearFilters")}
      </button>
    </div>
  {:else}
  <DataTableShell
    caption={t("webhooks.tableCaption")}
    count={filteredWebhooks.length}
    stickyActions
  >
    <table class="min-w-[64rem] w-full text-sm">
      <thead class="border-b border-surface-200 bg-surface-50">
        <tr>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("webhooks.columnEndpoint")}
          </th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("webhooks.columnHealth")}
          </th>
          <th class="min-w-[24rem] whitespace-nowrap px-4 py-3 text-right font-medium text-surface-600">
            {t("webhooks.columnActions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each filteredWebhooks as wh (wh.id)}
          <tr class="border-b border-surface-100 hover:bg-surface-50/70">
            <td class="max-w-[26rem] px-4 py-3.5 align-top">
              <div class="flex items-start gap-2">
                <a
                  href={resolve(`/webhooks/${encodeURIComponent(wh.id)}/settings`)}
                  class="font-mono text-sm font-medium text-surface-900 break-all hover:text-brand-700"
                  >{wh.url}</a
                >
                <CopyButton value={wh.url} description={t("URL")} />
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-1.5">
                {#each wh.events || [] as evt (evt)}
                  <span
                    class="rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700"
                    >{evt}</span
                  >
                {/each}
              </div>
              <div class="mt-2 flex items-center gap-3 text-xs text-surface-500">
                <span class="font-mono">{wh.id}</span>
                <a
                  href={resolve(
                    `/audit-logs?resource_type=webhook&resource_id=${encodeURIComponent(wh.id)}`,
                  )}
                  class="font-medium text-brand-700 hover:underline"
                >
                  {t("webhooks.auditLogs")}
                </a>
              </div>
            </td>
            <td class="px-4 py-3.5 align-top text-xs text-surface-600">
              <div class="space-y-1">
                <p>
                  <span class="font-medium text-surface-700">{t("Last status")}:</span>
                  {diagnosticState(wh.id).loaded
                    ? deliveryStatus(diagnosticState(wh.id).last)
                    : t("Not reported")}
                </p>
                <p>
                  <span class="font-medium text-surface-700">{t("Last delivery")}:</span>
                  {diagnosticState(wh.id).loaded
                    ? formatTime(
                        getField(
                          diagnosticState(wh.id).last,
                          "created_at",
                          "createdAt",
                          "delivered_at",
                          "deliveredAt",
                        ),
                      )
                    : t("Not reported")}
                </p>
                <p>
                  <span class="font-medium text-surface-700">{t("Recent failures")}:</span>
                  {diagnosticState(wh.id).loading
                    ? t("Loading...")
                    : diagnosticState(wh.id).loaded
                      ? diagnosticState(wh.id).failures
                      : t("Not reported")}
                </p>
                <p>
                  <span class="font-medium text-surface-700">{t("Signing")}:</span>
                  {signingState(wh)}
                  {#if wh.signing_key_id || wh.signingKeyId}
                    <code class="ml-1 rounded bg-surface-100 px-1 py-0.5 text-[11px] text-surface-500">
                      {wh.signing_key_id || wh.signingKeyId}
                    </code>
                  {/if}
                </p>
                <p class="text-surface-500">
                  {t("Signature check:")}
                  {diagnosticState(wh.id).loaded
                    ? logSignatureState(diagnosticState(wh.id).last)
                    : t("Not reported")}
                </p>
              </div>
            </td>
            <td class="min-w-[24rem] whitespace-nowrap px-4 py-3.5 text-right align-top">
              <div class="inline-flex flex-wrap items-center justify-end gap-2">
                <StatusPill
                  label={wh.enabled ? t("Active") : t("Disabled")}
                  tone={wh.enabled ? "success" : "neutral"}
                />
                <fieldset
                  class="contents"
                  disabled={!mutationStorageReady ||
                    webhookMutationLocked("toggle", wh.id)}
                >
                  <button
                    onclick={() => handleToggle(wh)}
                    disabled={webhookPending(wh.id)}
                    class="rounded-lg border border-brand-200 px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {wh.enabled ? t("Disable") : t("Enable")}
                  </button>
                </fieldset>
                <fieldset
                  class="contents"
                  disabled={!mutationStorageReady ||
                    webhookMutationLocked("test", wh.id)}
                >
                  <button
                    onclick={() => handleTest(wh.id)}
                    disabled={webhookPending(wh.id)}
                    class="rounded-lg border border-surface-300 px-2 py-1 text-xs font-medium text-surface-700 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >{t("Test")}</button
                  >
                </fieldset>
                <button
                  onclick={() => handleRefreshDiagnostics(wh.id)}
                  disabled={webhookPending(wh.id)}
                  class="rounded-lg border border-surface-300 px-2 py-1 text-xs font-medium text-surface-700 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >{webhookPending(wh.id)
                    ? t("Loading...")
                    : t("Refresh logs")}</button
                >
                <fieldset
                  class="contents"
                  disabled={!mutationStorageReady ||
                    replayLastLocked(wh.id)}
                >
                  <button
                    onclick={() => handleReplayLast(wh.id)}
                    disabled={webhookPending(wh.id)}
                    class="rounded-lg border px-2 py-1 text-xs font-medium {canRetryLast(wh.id)
                      ? 'border-red-200 text-red-600 hover:bg-red-50'
                      : 'border-surface-300 text-surface-700 hover:bg-surface-50'} disabled:cursor-not-allowed disabled:opacity-50"
                    >{canRetryLast(wh.id)
                      ? t("Retry failed")
                      : t("Replay last")}</button
                  >
                </fieldset>
                <fieldset
                  class="contents"
                  disabled={!mutationStorageReady ||
                    webhookMutationLocked("rotate", wh.id)}
                >
                  <button
                    onclick={() => handleRotateSecret(wh.id)}
                    disabled={webhookPending(wh.id)}
                    class="rounded-lg border border-surface-300 px-2 py-1 text-xs font-medium text-surface-700 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >{t("Rotate Secret")}</button
                  >
                </fieldset>
                <fieldset
                  class="contents"
                  disabled={!mutationStorageReady ||
                    webhookMutationLocked("delete", wh.id)}
                >
                  <button
                    onclick={() => handleDelete(wh.id)}
                    disabled={webhookPending(wh.id)}
                    class="rounded-lg border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >{t("Delete")}</button
                  >
                </fieldset>
              </div>
            </td>
          </tr>
          {#if webhookUnknownLocks(wh.id).length > 0 || diagnostics[wh.id]}
            <tr class="border-b border-surface-100 bg-surface-50/70">
              <td colspan="3" class="px-4 py-3">
                {#each webhookUnknownLocks(wh.id) as unknownLock (`${unknownLock.action}:${unknownLock.resourceId}`)}
                  <div
                    class="mb-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
                    role="alert"
                  >
                    <p>
                      {t(
                        "A webhook action has an unknown outcome. Reconcile the authoritative webhook or delivery state before allowing it again.",
                      )}
                      <code class="ml-1">{unknownLock.action}</code>
                    </p>
                    <button
                      onclick={() =>
                        acknowledgeWebhookMutation(
                          unknownLock.action,
                          unknownLock.resourceId,
                        )}
                      class="mt-2 font-semibold underline"
                      >{t("I reconciled the state; allow this action again")}</button
                    >
                  </div>
                {/each}
                {#if diagnostics[wh.id]}
                  <div
                    class="rounded-lg border border-surface-200 bg-white p-3"
                  >
                    <p class="text-xs font-medium text-surface-700">
                      {t("Diagnostic:")}
                      {diagnosticState(wh.id).status}
                    </p>
                    {#each diagnosticState(wh.id).logs as log, index (log.id || `${wh.id}-${index}`)}
                      <p class="mt-1 text-xs text-surface-500">
                        {log.eventType ||
                          log.event_type ||
                          log.event ||
                          t("unknown event")} · {formatTime(
                          log.createdAt || log.created_at,
                        )} · {deliverySucceeded(log) ? t("delivered") : t("failed")}
                      </p>
                    {/each}
                  </div>
                {/if}
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  </DataTableShell>
  {/if}
</RequestState>
