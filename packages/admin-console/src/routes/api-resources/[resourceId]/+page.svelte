<script lang="ts">
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import { notification } from "@svadmin/ui";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import type { ResourceView, ResourceApplicationView, ResourceLoadContext, Operation, DurableMutationLocks } from "#lib/management-view-types.js";
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { base, resolve } from "#lib/sveltekit-paths.js";
  import { resolveConsolePath } from "#lib/navigation.js";
  import DetailTabs from "#lib/components/DetailTabs.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import { t } from "#lib/i18n.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import { createDurableMutationLockStore } from "#lib/mutation-reconciliation.js";
  import {
    collectionItems,
    createOperationTracker,
    isLatestResourceLoad,
    mutationOutcomeUnknown,
    tabFromRoute,
  } from "#lib/resource-page.js";
  import {
    createResourceScope,
    deleteResourceScope,
    getResource,
    listResourceApplications,
    updateResource,
    updateResourceScope,
  } from "#lib/api/client.js";

  const tabs = [
    { value: "general", labelKey: "detail.general" },
    { value: "permissions", labelKey: "detail.permissions" },
  ];
  const tabValues = tabs.map((tab) => tab.value);

  let resource = $state<ResourceView | null>(null);
  let applications = $state<ResourceApplicationView[]>([]);
  let resourceForm = $state({ name: "", indicator: "" });
  let resourceFormBaseline = $state({ name: "", indicator: "" });
  let newScope = $state({ name: "", description: "" });
  let loading = $state(true);
  let saving = $state(false);
  const mutationTracker = createOperationTracker((pending) => {
    saving = pending;
  });
  let error = $state<unknown>(null);
  let mutationLocks = $state<DurableMutationLocks<"delete-scope">>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  const mutationLockStore = createDurableMutationLockStore({
    storageKey: "supaoauth.admin.api-resource-mutation-locks.v1",
    allowedActions: ["delete-scope"],
    storageProvider: () => globalThis.localStorage,
  });
  let resourceId = $derived(page.params.resourceId || "");
  let activeTab = $derived(tabFromRoute(page.params.tab, tabValues, "general"));
  let loadGeneration = 0;
  let loadedResourceContext = $state<ResourceLoadContext | null>(null);

  function currentLoadContext() {
    return {
      generation: loadGeneration,
      resourceId,
      tab: activeTab,
    };
  }

  function isCurrentLoad(loadContext: ResourceLoadContext) {
    return isLatestResourceLoad(loadContext, currentLoadContext());
  }

  function currentMutationContext() {
    return loadedResourceContext && isCurrentLoad(loadedResourceContext)
      ? loadedResourceContext
      : null;
  }

  function isCurrentMutation(operation: Operation<ResourceLoadContext>) {
    return (
      mutationTracker.isCurrent(operation) &&
      isCurrentLoad(operation.ownerContext)
    );
  }

  function mutationStorageFailure() {
    mutationStorageReady = false;
    mutationStorageError = t("mutation.storageUnavailable", {
      resource: t("API Resources"),
    });
  }

  function updateMutationLocks(lockCommand: () => DurableMutationLocks<"delete-scope">) {
    try {
      mutationLocks = lockCommand();
      mutationStorageReady = true;
      mutationStorageError = null;
      return true;
    } catch {
      mutationStorageFailure();
      return false;
    }
  }

  function restoreMutationLocks() {
    updateMutationLocks(() => mutationLockStore.restore());
  }

  function scopeLock(scopeId: string, ownerId = resourceId) {
    return { action: "delete-scope" as const, ownerId, targetId: scopeId };
  }

  function stageScopeDelete(scopeId: string, ownerId: string) {
    return updateMutationLocks(() =>
      mutationLockStore.stage(mutationLocks, scopeLock(scopeId, ownerId)),
    );
  }

  function clearScopeDelete(scopeId: string, ownerId = resourceId) {
    return updateMutationLocks(() =>
      mutationLockStore.clear(mutationLocks, scopeLock(scopeId, ownerId)),
    );
  }

  function scopeDeleteUnknown(scopeId: string) {
    return Boolean(
      resourceId &&
        scopeId &&
        mutationLockStore.isLocked(mutationLocks, scopeLock(scopeId)),
    );
  }

  async function acknowledgeScopeDelete(scopeId: string) {
    if (!(await confirm(t("I have reconciled the authoritative scope list.")))) return;
    if (!(await confirm(t("Allow this scope deletion to run again?")))) return;
    clearScopeDelete(scopeId);
  }

  function verifiedResourceScopes(resourceResponse: ResourceView, ownerId: string) {
    if (resourceResponse?.id !== ownerId || !Array.isArray(resourceResponse.scopes)) {
      throw new Error("Management API returned an invalid API resource read-back");
    }
    if (resourceResponse.scopes.some((scope) => typeof scope?.id !== "string")) {
      throw new Error("Management API returned a scope without an identity");
    }
    return resourceResponse.scopes;
  }

  async function loadResource() {
    return loadResourceData();
  }

  async function loadResourceData() {
    const loadContext = {
      generation: loadGeneration + 1,
      resourceId,
      tab: activeTab,
    };
    loadGeneration = loadContext.generation;
    loadedResourceContext = null;
    loading = true;
    error = null;
    resource = null;
    applications = [];
    try {
      const resourceResponse = await getResource(loadContext.resourceId);
      if (!isCurrentLoad(loadContext)) return;
      resource = resourceResponse;
      if (loadContext.tab === "permissions") {
        const applicationResponse = await listResourceApplications(
          loadContext.resourceId,
        );
        if (!isCurrentLoad(loadContext)) return;
        applications = collectionItems<ResourceApplicationView>(applicationResponse);
      }
      if (!isCurrentLoad(loadContext)) return;
      const nextForm = {
        name: resourceResponse.name || "",
        indicator: resourceResponse.indicator || "",
      };
      resourceForm = nextForm;
      resourceFormBaseline = { ...nextForm };
      loadedResourceContext = loadContext;
    } catch (requestError) {
      if (isCurrentLoad(loadContext)) error = requestError;
    } finally {
      if (isCurrentLoad(loadContext)) loading = false;
    }
  }

  async function runMutation(command: (context: ResourceLoadContext, operation: Operation<ResourceLoadContext>) => Promise<unknown>) {
    if (saving) return;
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    try {
      await command(operation.ownerContext, operation);
      if (isCurrentMutation(operation)) {
        await loadResourceData();
        notification.success(t("toast.saved"));
      }
    } catch (requestError) {
      if (isCurrentMutation(operation)) error = requestError;
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function addScope() {
    return runMutation(async (mutationContext, operation) => {
      await createResourceScope(mutationContext.resourceId, newScope);
      if (isCurrentMutation(operation)) {
        newScope = { name: "", description: "" };
      }
    });
  }

  async function deleteScope(scopeId: string) {
    if (saving || !mutationStorageReady) return;
    if (scopeDeleteUnknown(scopeId)) return;
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    if (!(await confirm(t("Delete this API resource scope?")))) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    let deletionMayHaveCommitted = false;
    try {
      if (!stageScopeDelete(scopeId, operation.ownerContext.resourceId)) return;
      try {
        await deleteResourceScope(operation.ownerContext.resourceId, scopeId);
        deletionMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        deletionMayHaveCommitted = true;
      }
      const readBack = await getResource(operation.ownerContext.resourceId);
      const scopes = verifiedResourceScopes(
        readBack,
        operation.ownerContext.resourceId,
      );
      if (scopes.some((scope) => scope.id === scopeId)) {
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Scope deletion could not be verified. Reconcile the authoritative scope list before deleting again.",
            ),
          );
        }
        return;
      }
      if (!clearScopeDelete(scopeId, operation.ownerContext.resourceId)) return;
      if (isCurrentMutation(operation)) {
        resource = readBack;
        notification.success(t("toast.deleted"));
      }
    } catch (requestError) {
      if (isCurrentMutation(operation)) {
        error = deletionMayHaveCommitted
          ? new Error(
              t(
                "Scope deletion read-back failed. Reconcile the authoritative scope list before deleting again.",
              ),
            )
          : requestError;
      }
      if (!deletionMayHaveCommitted) {
        clearScopeDelete(scopeId, operation.ownerContext.resourceId);
      }
    } finally {
      mutationTracker.finish(operation);
    }
  }

  let generalDirty = $derived(
    activeTab === "general" &&
      !loading &&
      Boolean(resource) &&
      (resourceForm.name !== resourceFormBaseline.name ||
        resourceForm.indicator !== resourceFormBaseline.indicator),
  );

  function saveGeneral() {
    return runMutation((mutationContext) =>
      updateResource(mutationContext.resourceId, resourceForm),
    );
  }

  function discardGeneral() {
    resourceForm = { ...resourceFormBaseline };
    error = null;
  }

  let lastLoadKey = "";
  $effect(() => {
    const loadKey = `${resourceId}:${activeTab}`;
    if (!resourceId || loadKey === lastLoadKey) return;
    lastLoadKey = loadKey;
    void loadResource();
  });
  onMount(restoreMutationLocks);
</script>

<div class="mb-5">
  <a
    href={resolve("/api-resources")}
    class="text-sm font-medium text-brand-700 hover:text-brand-900"
    >← {t("API Resources")}</a
  >
  <ContentPageHeader
    title={resource?.name || resourceId}
    description={resource?.indicator || resourceId}
    headingLevel="h2"
    class="mt-3"
  >
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-2">
        <CopyButton
          value={resource?.indicator || resourceId}
          description={t("Indicator (audience URL)")}
        />
        <a
          href={resolveConsolePath(
            `/audit-logs?resource_type=api_resource&resource_id=${encodeURIComponent(resourceId)}`,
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

<DetailTabs
  {tabs}
  {activeTab}
  basePath={`/api-resources/${encodeURIComponent(resourceId)}`}
/>

<RequestState {loading} {error} onRetry={loadResource}>
  {#if activeTab === "general"}
    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("detail.general")}
      </h3>
      <div class="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <label
            for="resource-name"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Name")}</label
          ><input
            id="resource-name"
            bind:value={resourceForm.name}
            class="w-full"
          />
        </div>
        <div>
          <label
            for="resource-indicator"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Indicator (audience URL)")}</label
          ><input
            id="resource-indicator"
            bind:value={resourceForm.indicator}
            class="w-full"
          />
        </div>
      </div>
      <button
        disabled={saving ||
          !resourceForm.name.trim() ||
          !resourceForm.indicator.trim()}
        onclick={() =>
          runMutation((mutationContext) =>
            updateResource(mutationContext.resourceId, resourceForm),
          )}
        class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >{saving ? t("Saving...") : t("Save")}</button
      >
    </section>
  {:else}
    <div class="space-y-5">
      <section class="console-card p-5">
        <h3 class="font-semibold text-surface-900">{t("New Scope")}</h3>
        <div class="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <input
            bind:value={newScope.name}
            aria-label={t("Name")}
            placeholder="read:orders"
          /><input
            bind:value={newScope.description}
            aria-label={t("Description")}
            placeholder={t("Description")}
          /><button
            disabled={saving || !newScope.name.trim()}
            onclick={addScope}
            class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >{t("Add")}</button
          >
        </div>
      </section>
      <RequestState
        empty={(resource?.scopes || []).length === 0}
        emptyTitle="No permissions"
        ><div class="space-y-3">
          {#each resource?.scopes || [] as scope (scope.id)}<div
              class="console-card flex items-start justify-between gap-4 p-4"
            >
              <div>
                <p class="font-mono text-sm font-semibold text-surface-900">
                  {scope.name}
                </p>
                <p class="mt-1 text-sm text-surface-500">
                  {scope.description || ""}
                </p>
              </div>
              <div class="flex gap-3">
                <button
                  disabled={saving || !mutationStorageReady}
                  onclick={() =>
                    runMutation((mutationContext) =>
                      updateResourceScope(mutationContext.resourceId, scope.id, {
                        name: scope.name,
                        ...(scope.description == null ? {} : { description: scope.description }),
                      }),
                    )}
                  class="text-sm text-brand-700">{t("Save")}</button
                ><button
                  disabled={saving ||
                    !mutationStorageReady ||
                    scopeDeleteUnknown(scope.id)}
                  onclick={() => deleteScope(scope.id)}
                  class="text-sm text-red-600 disabled:opacity-50"
                  >{t("Delete")}</button
                >
              </div>
            </div>
            {#if scopeDeleteUnknown(scope.id)}
              <div
                class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
                role="alert"
              >
                <p>
                  {t(
                    "Scope deletion outcome is unknown. Reconcile the authoritative scope list before deleting again.",
                  )}
                </p>
                <button
                  onclick={() => acknowledgeScopeDelete(scope.id)}
                  class="mt-2 font-semibold underline"
                  >{t("I verified the scope list; allow delete again")}</button
                >
              </div>
            {/if}
          {/each}
        </div></RequestState
      >
      <section class="console-card p-5">
        <h3 class="font-semibold text-surface-900">{t("Applications")}</h3>
        <p class="mt-1 text-sm text-surface-500">
          {t("Applications using this resource cannot be deleted silently.")}
        </p>
        <div class="mt-4 space-y-2">
          {#each applications as application (application.client_id || application.application_id || application.applicationId)}<a
              href={resolve(
                `/applications/${encodeURIComponent(application.client_id || application.application_id || application.applicationId || "")}/settings`,
              )}
              class="block rounded-lg bg-surface-50 px-3 py-2 font-mono text-sm text-brand-700"
              >{application.client_name ||
                application.client_id ||
                application.application_id || application.applicationId}</a
            >{/each}
        </div>
      </section>
    </div>
  {/if}
</RequestState>

{#if activeTab === "general"}
  <UnsavedChangesBar
    dirty={generalDirty}
    {saving}
    disabled={!resourceForm.name.trim() || !resourceForm.indicator.trim()}
    onSave={saveGeneral}
    onDiscard={discardGeneral}
  />
{/if}
