<script lang="ts">
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import DataTableShell from '@svadmin/ui/components/DataTableShell.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import MetricBlock from '@svadmin/ui/components/content/MetricBlock.svelte';
  import { notification } from '@svadmin/ui';
  import type { WebhookView, WebhookDeliveryView, WebhookAction, ResourceLoadContext, Operation, DurableMutationLocks, CollectionPayload } from "#lib/management-view-types.js";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { base, resolve } from "#lib/sveltekit-paths.js";
  import { resolveConsolePath } from "#lib/navigation.js";
  import DetailTabs from "#lib/components/DetailTabs.svelte";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import { t } from "#lib/i18n.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import {
    createDurableMutationLockStore,
    validatedWebhookCommandAck,
  } from "#lib/mutation-reconciliation.js";
  import {
    completeCursorCollectionItems,
    cursorCollectionPage,
    createKeyedSingleFlightTracker,
    createOperationTracker,
    isLatestResourceLoad,
    mutationOutcomeUnknown,
    tabFromRoute,
  } from "#lib/resource-page.js";
  import {
    getWebhook,
    getWebhookDelivery,
    getWebhookMetrics,
    listWebhookDeliveries,
    replayWebhookDelivery,
    rotateWebhookSecret,
    testWebhook,
    updateWebhook,
  } from "#lib/api/client.js";

  const tabs = [
    { value: "settings", labelKey: "detail.settings" },
    { value: "requests", labelKey: "detail.recentRequests" },
  ];
  const tabValues = tabs.map((tab) => tab.value);

  type WebhookLocks = DurableMutationLocks<WebhookAction>;
  let webhook = $state<WebhookView | null>(null);
  let webhookMetrics = $state<AdminEndpointResult<"getWebhookMetrics"> | null>(null);
  let deliveries = $state<WebhookDeliveryView[]>([]);
  let selectedDelivery = $state<WebhookDeliveryView | null>(null);
  let webhookForm = $state({ url: "", events: "", enabled: true });
  let webhookFormBaseline = $state({ url: "", events: "", enabled: true });
  let loading = $state(true);
  let saving = $state(false);
  const mutationTracker = createOperationTracker((pending) => {
    saving = pending;
  });
  let error = $state<unknown>(null);
  let webhookMutationLocks = $state<WebhookLocks>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  const replayOperations = createKeyedSingleFlightTracker();
  let webhookId = $derived(page.params.webhookId || "");
  let activeTab = $derived(
    tabFromRoute(page.params.tab, tabValues, "settings"),
  );
  let loadGeneration = 0;
  let deliveryLoadGeneration = 0;
  let loadedWebhookContext = $state<ResourceLoadContext | null>(null);
  const WEBHOOK_LOCK_OWNER = "webhooks";
  const webhookMutationLockStore = createDurableMutationLockStore({
    storageKey: "supaoauth.admin.webhook-mutation-locks.v2",
    allowedActions: ["create", "delete", "replay", "rotate", "test", "toggle"],
    storageProvider: () => globalThis.localStorage,
    legacyStorageKeys: ["supaoauth.admin.webhook-mutation-locks.v1"],
  });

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
    if (!(await confirm(t("I have reconciled the authoritative webhook state.")))) return;
    if (!(await confirm(t("Allow this high-impact webhook action to run again?")))) return;
    clearWebhookMutationLock(action, resourceId);
  }

  function replayResourceId(ownerId: string, deliveryId: string) {
    return `${ownerId}:${deliveryId}`;
  }

  function webhookIdentity(webhookResponse: Pick<WebhookView, "id"> | null) {
    return typeof webhookResponse?.id === "string" ? webhookResponse.id : "";
  }

  function deliveryIdentity(delivery: unknown) {
    if (!delivery || typeof delivery !== "object") return "";
    const identity: unknown =
      Reflect.get(delivery, "id") || Reflect.get(delivery, "delivery_id") || Reflect.get(delivery, "deliveryId");
    return typeof identity === "string" ? identity : "";
  }

  function completeDeliveryList(response: AdminEndpointResult<"listWebhookDeliveries">) {
    const listedDeliveries = completeCursorCollectionItems<WebhookDeliveryView>(response);
    if (listedDeliveries.every((entry) => deliveryIdentity(entry))) {
      return listedDeliveries;
    }
    throw new Error("Management API returned a delivery without an identity");
  }

  function currentWebhookReplayLocks() {
    const replayPrefix = `${webhookId}:`;
    return Object.values(webhookMutationLocks)
      .filter(
        (lock) =>
          lock.action === "replay" && lock.targetId.startsWith(replayPrefix),
      )
      .map((lock) => lock.targetId);
  }

  function timestamp(value: string | null | undefined) {
    return value ? new Date(value).toLocaleString() : t("common.notAvailable");
  }

  function currentLoadContext() {
    return {
      generation: loadGeneration,
      resourceId: webhookId,
      tab: activeTab,
    };
  }

  function isCurrentLoad(loadContext: ResourceLoadContext) {
    return isLatestResourceLoad(loadContext, currentLoadContext());
  }

  function currentMutationContext() {
    return loadedWebhookContext && isCurrentLoad(loadedWebhookContext)
      ? loadedWebhookContext
      : null;
  }

  function isCurrentMutation(operation: Operation<ResourceLoadContext>) {
    return (
      mutationTracker.isCurrent(operation) &&
      isCurrentLoad(operation.ownerContext)
    );
  }

  async function loadWebhook() {
    return loadWebhookData();
  }

  async function loadWebhookData() {
    const loadContext = {
      generation: loadGeneration + 1,
      resourceId: webhookId,
      tab: activeTab,
    };
    loadGeneration = loadContext.generation;
    deliveryLoadGeneration += 1;
    loadedWebhookContext = null;
    loading = true;
    error = null;
    webhook = null;
    webhookMetrics = null;
    deliveries = [];
    selectedDelivery = null;
    try {
      const webhookResponse = await getWebhook(loadContext.resourceId);
      if (!isCurrentLoad(loadContext)) return;
      webhook = webhookResponse;
      if (loadContext.tab === "requests") {
        const [deliveryResponse, metricsResponse] = await Promise.all([
          listWebhookDeliveries(loadContext.resourceId, { limit: 50 }),
          getWebhookMetrics(loadContext.resourceId, { window_hours: 24 }).catch(() => null),
        ]);
        if (!isCurrentLoad(loadContext)) return;
        deliveries = cursorCollectionPage<WebhookDeliveryView>(deliveryResponse).items;
        webhookMetrics = metricsResponse;
      }
      if (!isCurrentLoad(loadContext)) return;
      const nextWebhookForm = {
        url: webhookResponse.url || "",
        events: (webhookResponse.events || []).join(", "),
        enabled: webhookResponse.enabled ?? true,
      };
      webhookForm = nextWebhookForm;
      webhookFormBaseline = { ...nextWebhookForm };
      loadedWebhookContext = loadContext;
    } catch (requestError) {
      if (isCurrentLoad(loadContext)) error = requestError;
    } finally {
      if (isCurrentLoad(loadContext)) loading = false;
    }
  }

  async function runMutation(command: (ownerId: string) => Promise<unknown>) {
    if (saving) return;
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    try {
      await command(operation.ownerContext.resourceId);
      if (isCurrentMutation(operation)) {
        await loadWebhookData();
        notification.success(t("toast.saved"));
      }
    } catch (requestError) {
      if (isCurrentMutation(operation)) error = requestError;
    } finally {
      mutationTracker.finish(operation);
    }
  }

  let settingsDirty = $derived(
    activeTab === "settings" &&
      !loading &&
      Boolean(webhook) &&
      (webhookForm.url !== webhookFormBaseline.url ||
        webhookForm.events !== webhookFormBaseline.events ||
        webhookForm.enabled !== webhookFormBaseline.enabled),
  );

  function discardSettings() {
    webhookForm = { ...webhookFormBaseline };
    error = null;
  }

  function saveWebhook() {
    return runMutation((ownerId) =>
      updateWebhook(ownerId, {
        url: webhookForm.url,
        enabled: webhookForm.enabled,
        events: webhookForm.events
          .split(",")
          .map((eventName) => eventName.trim())
          .filter(Boolean),
      }),
    );
  }

  async function rotateSecret() {
    if (
      saving ||
      !mutationStorageReady ||
      webhookMutationLocked("rotate", webhookId)
    )
      return;
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    if (!(await confirm(t("Rotate webhook secret? The old secret will be invalidated.")))) {
      return;
    }
    const operation = mutationTracker.begin(mutationContext);
    if (!stageWebhookMutation("rotate", operation.ownerContext.resourceId)) {
      mutationTracker.finish(operation);
      return;
    }
    error = null;
    let rotationMayHaveCommitted = false;
    try {
      let response;
      try {
        response = await rotateWebhookSecret(operation.ownerContext.resourceId);
        rotationMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        rotationMayHaveCommitted = true;
        recordWebhookMutationUnknown("rotate", operation.ownerContext.resourceId);
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Webhook secret rotation outcome is unknown. Reconcile signing before rotating again.",
            ),
          );
        }
        return;
      }
      const commandAck = validatedWebhookCommandAck(
        response,
        operation.ownerContext.resourceId,
      );
      if (!commandAck) {
        recordWebhookMutationUnknown("rotate", operation.ownerContext.resourceId);
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Webhook secret rotation returned an invalid acknowledgment. Reconcile signing before rotating again.",
            ),
          );
        }
        return;
      }
      if (!clearWebhookMutationLock("rotate", operation.ownerContext.resourceId)) {
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Webhook secret rotation was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
            ),
          );
        }
        return;
      }
      if (isCurrentMutation(operation)) {
        webhook = commandAck;
        notification.success(t("toast.updated"));
      }
    } catch (requestError) {
      if (rotationMayHaveCommitted) {
        recordWebhookMutationUnknown("rotate", operation.ownerContext.resourceId);
      } else {
        clearWebhookMutationLock("rotate", operation.ownerContext.resourceId);
      }
      if (isCurrentMutation(operation)) {
        error = rotationMayHaveCommitted
          ? new Error(
              t(
                "Webhook secret rotation outcome is unknown. Reconcile signing before rotating again.",
              ),
            )
          : requestError;
      }
    } finally {
      mutationTracker.finish(operation);
    }
  }

  async function sendTestWebhook() {
    if (
      saving ||
      !mutationStorageReady ||
      webhookMutationLocked("test", webhookId)
    )
      return;
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    let testMayHaveCommitted = false;
    try {
      const beforeResponse = await listWebhookDeliveries(
        operation.ownerContext.resourceId,
        { limit: 100 },
      );
      const beforeDeliveries = completeDeliveryList(beforeResponse);
      if (!stageWebhookMutation("test", operation.ownerContext.resourceId)) return;
      let response = null;
      let testInterrupted = false;
      try {
        response = await testWebhook(operation.ownerContext.resourceId);
        testMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        testMayHaveCommitted = true;
        testInterrupted = true;
      }
      const afterResponse = await listWebhookDeliveries(
        operation.ownerContext.resourceId,
        { limit: 100 },
      );
      const afterDeliveries = completeDeliveryList(afterResponse);
      const beforeIds = new Set(beforeDeliveries.map(deliveryIdentity));
      const responseId = deliveryIdentity(response);
      const newDeliveries = afterDeliveries.filter(
        (entry) => !beforeIds.has(deliveryIdentity(entry)),
      );
      const verified = responseId
        ? newDeliveries.some((entry) => deliveryIdentity(entry) === responseId)
        : newDeliveries.length === 1;
      if (testInterrupted || !verified) {
        recordWebhookMutationUnknown("test", operation.ownerContext.resourceId);
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Webhook test outcome is unknown. Reconcile deliveries before testing again.",
            ),
          );
        }
        return;
      }
      if (!clearWebhookMutationLock("test", operation.ownerContext.resourceId)) {
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Webhook test was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
            ),
          );
        }
        return;
      }
      if (isCurrentMutation(operation) && activeTab === "requests") {
        deliveries = afterDeliveries;
      }
    } catch (requestError) {
      if (testMayHaveCommitted) {
        recordWebhookMutationUnknown("test", operation.ownerContext.resourceId);
      } else {
        clearWebhookMutationLock("test", operation.ownerContext.resourceId);
      }
      if (isCurrentMutation(operation)) {
        error = testMayHaveCommitted
          ? new Error(
              t(
                "Webhook test read-back failed. Reconcile deliveries before testing again.",
              ),
            )
          : requestError;
      }
    } finally {
      mutationTracker.finish(operation);
    }
  }

  async function replayDelivery(deliveryId: string) {
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    const mutationResourceId = replayResourceId(
      mutationContext.resourceId,
      deliveryId,
    );
    if (
      saving ||
      !mutationStorageReady ||
      webhookMutationLocked("replay", mutationResourceId)
    )
      return;
    if (!(await confirm(t("Replay this webhook delivery? This sends it again.")))) return;
    const replayOperation = replayOperations.begin(mutationResourceId);
    if (!replayOperation) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    let replayMayHaveCommitted = false;
    try {
      const beforeResponse = await listWebhookDeliveries(
        operation.ownerContext.resourceId,
        { limit: 100 },
      );
      const beforeDeliveries = completeDeliveryList(beforeResponse);
      if (!beforeDeliveries.some((entry) => deliveryIdentity(entry) === deliveryId)) {
        if (isCurrentMutation(operation)) {
          error = new Error(
            t("The selected delivery is no longer present. Refresh before replaying."),
          );
        }
        return;
      }
      if (!stageWebhookMutation("replay", mutationResourceId)) return;
      let response = null;
      let replayInterrupted = false;
      try {
        response = await replayWebhookDelivery(
          operation.ownerContext.resourceId,
          deliveryId,
        );
        replayMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        replayMayHaveCommitted = true;
        replayInterrupted = true;
      }
      const afterResponse = await listWebhookDeliveries(
        operation.ownerContext.resourceId,
        { limit: 100 },
      );
      const afterDeliveries = completeDeliveryList(afterResponse);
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
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Webhook replay outcome is unknown. Reconcile this delivery before allowing another replay.",
            ),
          );
        }
        return;
      }
      if (!clearWebhookMutationLock("replay", mutationResourceId)) {
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Webhook replay was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
            ),
          );
        }
        return;
      }
      if (isCurrentMutation(operation)) {
        deliveries = afterDeliveries;
        notification.success(t("toast.updated"));
      }
    } catch (requestError) {
      if (replayMayHaveCommitted) {
        recordWebhookMutationUnknown("replay", mutationResourceId);
      } else {
        clearWebhookMutationLock("replay", mutationResourceId);
      }
      if (isCurrentMutation(operation)) {
        error = replayMayHaveCommitted
          ? new Error(
              t(
                "Webhook replay read-back failed. Reconcile this delivery before allowing another replay.",
              ),
            )
          : requestError;
      }
    } finally {
      replayOperations.finish(replayOperation);
      mutationTracker.finish(operation);
    }
  }

  async function inspectDelivery(deliveryId: string) {
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    const inspectGeneration = deliveryLoadGeneration + 1;
    deliveryLoadGeneration = inspectGeneration;
    error = null;
    selectedDelivery = null;
    try {
      const deliveryResponse = await getWebhookDelivery(
        mutationContext.resourceId,
        deliveryId,
      );
      if (
        isCurrentLoad(mutationContext) &&
        inspectGeneration === deliveryLoadGeneration
      ) {
        selectedDelivery = deliveryResponse;
      }
    } catch (requestError) {
      if (
        isCurrentLoad(mutationContext) &&
        inspectGeneration === deliveryLoadGeneration
      ) {
        error = requestError;
      }
    }
  }

  let lastLoadKey = "";
  $effect(() => {
    const loadKey = `${webhookId}:${activeTab}`;
    if (!webhookId || loadKey === lastLoadKey) return;
    lastLoadKey = loadKey;
    void loadWebhook();
  });

  onMount(restoreWebhookMutationLocks);
</script>

<div class="mb-5">
  <a
    href={resolve("/webhooks")}
    class="text-sm font-medium text-brand-700 hover:text-brand-900"
    >← {t("Webhooks")}</a
  >
  <ContentPageHeader
    title={webhook?.url || webhookId}
    description={webhookId}
    headingLevel="h2"
    class="mt-3"
  >
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-2">
        <CopyButton value={webhookId} description={t("ID")} />
        <a
          href={resolveConsolePath(
            `/audit-logs?resource_type=webhook&resource_id=${encodeURIComponent(webhookId)}`,
            base,
          )}
          class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-50"
        >
          {t("Audit Logs")}
        </a>
      </div>
    {/snippet}
  </ContentPageHeader>
</div>

{#if mutationStorageError}
  <FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#each (["rotate", "test"] as const) as action (action)}
  {#if webhookMutationLocked(action, webhookId)}
    <div
      class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
      role="alert"
    >
      <p>
        {t(
          "A webhook action has an unknown outcome. Reconcile the authoritative webhook or delivery state before allowing it again.",
        )}
        <code class="ml-1">{action}</code>
      </p>
      <button
        onclick={() => acknowledgeWebhookMutation(action, webhookId)}
        class="mt-3 font-semibold underline"
        >{t("I reconciled the state; allow this action again")}</button
      >
    </div>
  {/if}
{/each}

{#each currentWebhookReplayLocks() as replayId (replayId)}
  <div
    class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    role="alert"
  >
    <p>
      {t(
        "A webhook replay has an unknown outcome. Reconcile the delivery before allowing another replay.",
      )}
    </p>
    <button
      onclick={() => acknowledgeWebhookMutation("replay", replayId)}
      class="mt-3 font-semibold underline"
      >{t("I reconciled the delivery; allow replay again")}</button
    >
  </div>
{/each}

<DetailTabs
  {tabs}
  {activeTab}
  basePath={`/webhooks/${encodeURIComponent(webhookId)}`}
/>

<RequestState {loading} {error} onRetry={loadWebhook}>
  {#if activeTab === "settings"}
    <div class="space-y-5">
      <section class="console-card p-6">
        <h3 class="text-lg font-semibold text-surface-900">
          {t("detail.settings")}
        </h3>
        <div class="mt-4 space-y-4">
          <div>
            <label
              for="webhook-url"
              class="mb-1 block text-sm font-medium text-surface-700"
              >{t("URL")}</label
            ><input
              id="webhook-url"
              bind:value={webhookForm.url}
              class="w-full"
            />
          </div>
          <div>
            <label
              for="webhook-events"
              class="mb-1 block text-sm font-medium text-surface-700"
              >{t("Events (comma-separated)")}</label
            ><input
              id="webhook-events"
              bind:value={webhookForm.events}
              class="w-full"
            />
          </div>
          <label
            class="flex items-center justify-between rounded-lg border border-surface-200 p-4"
            ><span class="font-medium text-surface-900">{t("Active")}</span
            ><input type="checkbox" bind:checked={webhookForm.enabled} /></label
          >
        </div>
        <button
          disabled={saving || !webhookForm.url.trim()}
          onclick={saveWebhook}
          class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >{saving ? t("Saving...") : t("Save")}</button
        >
      </section>
      <section class="console-card p-6">
        <h3 class="font-semibold text-surface-900">{t("Signing")}</h3>
        <p class="mt-2 text-sm text-surface-500">
          {t(
            "Secrets are encrypted by SupaCloud and are never returned to the browser.",
          )}
        </p>
        <button
          disabled={saving ||
            !mutationStorageReady ||
            webhookMutationLocked("rotate", webhookId)}
          onclick={rotateSecret}
          class="mt-4 rounded-lg border border-surface-300 px-3 py-2 text-sm font-medium text-surface-700 disabled:opacity-50"
          >{t("Rotate Secret")}</button
        >
      </section>
      <button
        disabled={saving ||
          !mutationStorageReady ||
          webhookMutationLocked("test", webhookId)}
        onclick={sendTestWebhook}
        class="rounded-lg border border-brand-300 px-3 py-2 text-sm font-semibold text-brand-700 disabled:opacity-50"
        >{t("Test")}</button
      >
    </div>
  {:else}
    {#if webhookMetrics}
      <div class="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricBlock
          label={t("webhooks.metricsSuccessRate")}
          value={`${Math.round(webhookMetrics.success_rate * 100)}%`}
          detail={`${webhookMetrics.delivered_count}/${webhookMetrics.total_deliveries}`}
        />
        <MetricBlock label={t("webhooks.metricsDelivered")} value={webhookMetrics.delivered_count} />
        <MetricBlock
          label={t("webhooks.metricsFailed")}
          value={webhookMetrics.failed_count + webhookMetrics.dead_lettered_count}
          detail={`DLQ: ${webhookMetrics.dead_lettered_count}`}
        />
        <MetricBlock
          label={t("webhooks.metricsP95")}
          value={`${webhookMetrics.p95_latency_ms} ms`}
          detail={`avg ${webhookMetrics.avg_latency_ms} ms`}
        />
      </div>
    {:else}
      <FeedbackNotice tone="info" message={t("webhooks.metricsUnavailable")} class="mb-4" />
    {/if}
    <RequestState empty={deliveries.length === 0} emptyTitle="No deliveries">
      <div class="space-y-4">
        <DataTableShell caption={t("Deliveries")} count={deliveries.length} stickyActions>
          <table class="min-w-[44rem] w-full text-sm">
            <thead
              ><tr
                ><th>{t("Time")}</th><th>{t("Event")}</th><th>{t("Status")}</th
                ><th></th></tr
              ></thead
            ><tbody
              >{#each deliveries as delivery (delivery.id)}<tr
                  ><td
                    >{timestamp(delivery.created_at || delivery.createdAt)}</td
                  ><td>{delivery.event_type || delivery.eventType}</td><td
                    >{delivery.status_code ||
                      delivery.statusCode ||
                      delivery.status}</td
                  ><td class="text-right"
                    ><button
                      onclick={() => inspectDelivery(delivery.id)}
                      class="text-sm font-medium text-brand-700"
                      >{t("View")}</button
                    ><button
                      disabled={saving ||
                        !mutationStorageReady ||
                        webhookMutationLocked(
                          "replay",
                          replayResourceId(webhookId, delivery.id),
                        )}
                      onclick={() => replayDelivery(delivery.id)}
                      class="ml-3 text-sm font-medium text-red-600 disabled:opacity-50"
                      >{t("Replay")}</button
                    ></td
                  ></tr
                >{/each}</tbody
            >
          </table>
        </DataTableShell>
        {#if selectedDelivery}<section class="console-card p-5">
            <h3 class="font-semibold text-surface-900">
              {t("Delivery detail")}
            </h3>
            <pre
              class="mt-4 max-h-96 overflow-auto rounded-lg bg-surface-950 p-4 text-xs text-surface-100">{JSON.stringify(
                selectedDelivery,
                null,
                2,
              )}</pre>
          </section>{/if}
      </div>
    </RequestState>
  {/if}
</RequestState>

{#if activeTab === "settings"}
  <UnsavedChangesBar
    dirty={settingsDirty}
    {saving}
    disabled={!webhookForm.url.trim()}
    onSave={saveWebhook}
    onDiscard={discardSettings}
  />
{/if}
