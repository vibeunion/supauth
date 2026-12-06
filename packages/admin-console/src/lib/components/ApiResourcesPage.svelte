<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import DataTableShell from "@svadmin/ui/components/DataTableShell.svelte";
  import DetailDrawer from "@svadmin/ui/components/DetailDrawer.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import FilterToolbar from "@svadmin/ui/components/content/FilterToolbar.svelte";
  import StatusPill from "@svadmin/ui/components/content/StatusPill.svelte";
  import { notification } from "@svadmin/ui";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import RequestState from "#lib/components/RequestState.svelte";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { collectionItems, errorMessage } from "#lib/resource-page.js";
  import { resolveConsolePath } from "#lib/navigation.js";
  import { readQueryParam, syncQueryParams } from "#lib/url-query-sync.js";
  import { onMount } from "svelte";
  import { base } from "#lib/sveltekit-paths.js";
  import { t } from "#lib/i18n.js";
  import {
    listResources,
    createResource,
    deleteResource,
  } from "#lib/api/client.js";

  let resources = $state<AdminEndpointResult<"listResources">["items"]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let showCreate = $state(false);
  let resourceSearch = $state(readQueryParam("q") ?? "");
  let newResource = $state({ name: "", indicator: "", scopes: "" });

  $effect(() => {
    syncQueryParams({
      q: resourceSearch.trim() || null,
    });
  });

  const filteredResources = $derived.by(() => {
    const query = resourceSearch.trim().toLowerCase();
    if (!query) return resources;
    return resources.filter((resource) => {
      const name = String(resource.name ?? "").toLowerCase();
      const indicator = String(resource.indicator ?? "").toLowerCase();
      const id = String(resource.id ?? "").toLowerCase();
      const scopes = Array.isArray(resource.scopes)
        ? resource.scopes
            .map((s) => `${s.name ?? ""} ${s.description ?? ""}`)
            .join(" ")
            .toLowerCase()
        : "";
      return (
        name.includes(query) ||
        indicator.includes(query) ||
        id.includes(query) ||
        scopes.includes(query)
      );
    });
  });

  async function load() {
    loading = true;
    try {
      const res = await listResources();
      resources = collectionItems<AdminEndpointResult<"listResources">["items"][number]>(res);
    } catch (e) {
      error = errorMessage(e);
    }
    loading = false;
  }

  async function handleCreate() {
    try {
      await createResource({
        name: newResource.name,
        indicator: newResource.indicator,
        scopes: newResource.scopes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => ({ name: s })),
      });
      showCreate = false;
      newResource = { name: "", indicator: "", scopes: "" };
      await load();
      notification.success(t("toast.saved"));
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function handleDelete(id: string) {
    if (!(await confirm(t("Delete this resource?")))) return;
    try {
      await deleteResource(id);
      await load();
      notification.success(t("toast.deleted"));
    } catch (e) {
      error = errorMessage(e);
    }
  }

  onMount(load);
</script>

<ContentPageHeader
  title={t("API Resources")}
  description={t("apiResources.subtitle")}
  headingLevel="h2"
  class="mb-6"
>
  {#snippet actions()}
    <button
      type="button"
      onclick={() => (showCreate = !showCreate)}
      class="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700"
    >
      {showCreate ? t("Cancel") : `+ ${t("New Resource")}`}
    </button>
  {/snippet}
</ContentPageHeader>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}

<DetailDrawer
  open={showCreate}
  title={t("New API Resource")}
  description={t("Define resources and scopes to control API access")}
  onClose={() => (showCreate = false)}
>
  <form
    onsubmit={(e) => {
      e.preventDefault();
      handleCreate();
    }}
    class="space-y-4"
  >
    <div>
      <label
        for="res-name"
        class="block text-sm font-medium text-surface-700 mb-1"
        >{t("Name")}</label
      >
      <input
        id="res-name"
        bind:value={newResource.name}
        required
        class="w-full px-3 py-2 border border-surface-300 rounded-lg text-sm"
        placeholder={t("My API")}
      />
    </div>
    <div>
      <label
        for="res-indicator"
        class="block text-sm font-medium text-surface-700 mb-1"
        >{t("Indicator (audience URL)")}</label
      >
      <input
        id="res-indicator"
        bind:value={newResource.indicator}
        required
        class="w-full px-3 py-2 border border-surface-300 rounded-lg text-sm"
        placeholder="https://api.example.com"
      />
    </div>
    <div>
      <label
        for="res-scopes"
        class="block text-sm font-medium text-surface-700 mb-1"
        >{t("Scopes (comma-separated)")}</label
      >
      <input
        id="res-scopes"
        bind:value={newResource.scopes}
        class="w-full px-3 py-2 border border-surface-300 rounded-lg text-sm"
        placeholder="read, write, admin"
      />
    </div>
    <div class="flex items-center justify-end gap-3 pt-2">
      <button
        type="button"
        onclick={() => (showCreate = false)}
        class="px-4 py-2 border border-surface-300 text-surface-700 rounded-lg text-sm font-medium hover:bg-surface-50"
      >
        {t("Cancel")}
      </button>
      <button
        type="submit"
        class="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700"
      >
        {t("Create")}
      </button>
    </div>
  </form>
</DetailDrawer>

<div class="mb-4">
  <FilterToolbar
    bind:query={resourceSearch}
    placeholder={t("apiResources.searchPlaceholder")}
    clearLabel={t("audit.clearFilters")}
  />
</div>

<RequestState
  {loading}
  {error}
  empty={!loading && filteredResources.length === 0}
  emptyTitle={t("No API resources defined")}
  onRetry={load}
>
  <DataTableShell
    caption={t("apiResources.tableCaption")}
    count={filteredResources.length}
    stickyActions
  >
    <table class="min-w-[56rem] w-full text-sm">
      <thead>
        <tr class="border-b border-surface-200 bg-surface-50">
          <th class="px-5 py-3 text-left text-xs font-medium uppercase text-surface-500">
            {t("Name")}
          </th>
          <th class="px-5 py-3 text-left text-xs font-medium uppercase text-surface-500">
            {t("Indicator (audience URL)")}
          </th>
          <th class="px-5 py-3 text-left text-xs font-medium uppercase text-surface-500">
            {t("Scopes")}
          </th>
          <th class="px-5 py-3 text-right text-xs font-medium uppercase text-surface-500">
            {t("Actions")}
          </th>
        </tr>
      </thead>
      <tbody class="divide-y divide-surface-100 bg-white">
        {#each filteredResources as resource (resource.id)}
          {@const scopes = resource.scopes ?? []}
          <tr class="hover:bg-surface-50">
            <td class="px-5 py-4 align-top">
              <a
                href={resolveConsolePath(
                  `/api-resources/${encodeURIComponent(resource.id)}/general`,
                  base,
                )}
                class="font-semibold text-surface-900 hover:text-brand-700 hover:underline"
                >{resource.name}</a
              >
              <div class="mt-1 flex items-center gap-1.5 text-xs text-surface-400 font-mono">
                <span>{resource.id}</span>
                <CopyButton value={resource.id} description={t("ID")} />
              </div>
            </td>
            <td class="px-5 py-4 align-top">
              <div class="flex items-center gap-2">
                <code class="text-xs font-mono text-brand-700 bg-surface-100 px-2 py-1 rounded break-all"
                  >{resource.indicator}</code
                >
                <CopyButton value={resource.indicator} description={t("Indicator (audience URL)")} />
              </div>
            </td>
            <td class="px-5 py-4 align-top">
              {#if scopes.length > 0}
                <div class="flex flex-wrap items-center gap-1.5">
                  {#each scopes.slice(0, 3) as scope (scope.id)}
                    <StatusPill tone="info" label={scope.name} />
                  {/each}
                  {#if scopes.length > 3}
                    <StatusPill tone="neutral" label={`+${scopes.length - 3}`} />
                  {/if}
                </div>
              {:else}
                <span class="text-xs text-surface-400">0</span>
              {/if}
            </td>
            <td class="px-5 py-4 align-top text-right whitespace-nowrap">
              <div class="inline-flex items-center justify-end gap-3">
                <a
                  href={resolveConsolePath(
                    `/api-resources/${encodeURIComponent(resource.id)}/general`,
                    base,
                  )}
                  class="text-sm text-brand-600 hover:text-brand-800"
                >
                  {t("Configure")}
                </a>
                <a
                  href={resolveConsolePath(
                    `/audit-logs?resource_type=api_resource&resource_id=${encodeURIComponent(resource.id)}`,
                    base,
                  )}
                  class="text-sm text-surface-600 hover:text-surface-900"
                >
                  {t("Audit Logs")}
                </a>
                <button
                  type="button"
                  onclick={() => handleDelete(resource.id)}
                  class="text-sm text-red-500 hover:text-red-700"
                  >{t("Delete")}</button
                >
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </DataTableShell>
</RequestState>
