<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import DataTableShell from "@svadmin/ui/components/DataTableShell.svelte";
  import DetailDrawer from "@svadmin/ui/components/DetailDrawer.svelte";
  import EmptyState from "@svadmin/ui/components/EmptyState.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import FilterToolbar from "@svadmin/ui/components/content/FilterToolbar.svelte";
  import StatusPill, { type StatusPillTone } from "@svadmin/ui/components/content/StatusPill.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { auditText, type AuditEntry } from "./audit-view.js";
  import { onMount } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { syncQueryParams } from "#lib/url-query-sync.js";
  import { auditResourcePath } from "#lib/audit-resource.js";
  import AuditLogDetail from "#lib/components/AuditLogDetail.svelte";
  import {
    auditExportStatusLabelKey,
    auditIntegrityStatusLabelKey,
  } from "#lib/audit-status.js";
  import { t } from "#lib/i18n.js";
  import {
    downloadAuditExport,
    exportAuditLogs,
    getAuditExport,
    getAuditIntegrity,
    getAuditLog,
    listAuditLogs,
  } from "#lib/api/client.js";
  import { collectionItems, errorMessage } from "#lib/resource-page.js";

  type ExportJob = AdminEndpointResult<"getAuditExport">;
  type Integrity = AdminEndpointResult<"getAuditIntegrity">;
  let entries = $state<AuditEntry[]>([]);
  let total = $state(0);
  let currentCursor = $state<string | null>(null);
  let nextCursor = $state<string | null>(null);
  let cursorHistory = $state<(string | null)[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let filter = $state({
    event_type: "",
    resource_type: "",
    resource_id: "",
    actor_id: "",
    from: "",
    to: "",
  });
  let selectedEntry = $state<AuditEntry | null>(null);
  let detailLoading = $state(false);
  let integrity = $state<Integrity | null>(null);
  let integrityError = $state<string | null>(null);
  let exportJob = $state<ExportJob | null>(null);
  let exporting = $state(false);
  let downloading = $state(false);
  let advancedFiltersOpen = $state(false);
  const AUDIT_SAVED_VIEWS_STORAGE_KEY = "supaoauth.admin.audit-saved-views.v1";

  interface SavedAuditView {
    id: string;
    name: string;
    filter: typeof filter;
    preset?: boolean;
  }

  let newSavedViewName = $state("");
  let customSavedViews = $state<SavedAuditView[]>([]);

  const presetViews = $derived<SavedAuditView[]>([
    {
      id: "preset:all",
      name: t("audit.view.all"),
      preset: true,
      filter: { event_type: "", resource_type: "", resource_id: "", actor_id: "", from: "", to: "" },
    },
    {
      id: "preset:auth-hooks",
      name: t("audit.view.authHooks"),
      preset: true,
      filter: { event_type: "auth_hook", resource_type: "auth_hook", resource_id: "", actor_id: "", from: "", to: "" },
    },
    {
      id: "preset:rbac",
      name: t("audit.view.rbac"),
      preset: true,
      filter: { event_type: "", resource_type: "role", resource_id: "", actor_id: "", from: "", to: "" },
    },
    {
      id: "preset:apps",
      name: t("audit.view.applications"),
      preset: true,
      filter: { event_type: "", resource_type: "application", resource_id: "", actor_id: "", from: "", to: "" },
    },
  ]);

  function loadCustomSavedViews() {
    try {
      const raw = globalThis.localStorage?.getItem(AUDIT_SAVED_VIEWS_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      customSavedViews = parsed.filter(
        (item): item is SavedAuditView =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.name === "string" &&
          Boolean(item.filter) &&
          typeof item.filter === "object",
      );
    } catch {
      customSavedViews = [];
    }
  }

  function persistCustomSavedViews(nextViews: SavedAuditView[]) {
    customSavedViews = nextViews;
    try {
      globalThis.localStorage?.setItem(AUDIT_SAVED_VIEWS_STORAGE_KEY, JSON.stringify(nextViews));
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }

  function saveCurrentView() {
    const name = newSavedViewName.trim();
    if (!name) return;
    const nextView: SavedAuditView = {
      id: `custom:${Date.now()}`,
      name,
      filter: { ...filter },
    };
    persistCustomSavedViews([nextView, ...customSavedViews].slice(0, 12));
    newSavedViewName = "";
  }

  function applySavedView(view: SavedAuditView) {
    filter = {
      event_type: view.filter.event_type || "",
      resource_type: view.filter.resource_type || "",
      resource_id: view.filter.resource_id || "",
      actor_id: view.filter.actor_id || "",
      from: view.filter.from || "",
      to: view.filter.to || "",
    };
    void applyFilters();
  }

  function deleteCustomSavedView(viewId: string) {
    persistCustomSavedViews(customSavedViews.filter((view) => view.id !== viewId));
  }

  const activeFilterCount = $derived(
    [
      filter.resource_type,
      filter.resource_id,
      filter.actor_id,
      filter.from,
      filter.to,
    ].filter((value) => Boolean(value.trim())).length,
  );

  function integrityTone(value: Integrity | null): StatusPillTone {
    const key = value ? auditIntegrityStatusLabelKey(value) : "";
    if (key.endsWith(".verified")) return "success";
    if (key.endsWith(".mismatch")) return "danger";
    if (key.endsWith(".reviewRequired")) return "warning";
    return "neutral";
  }

  function exportTone(status: string | undefined | null): StatusPillTone {
    if (status === "completed") return "success";
    if (status === "failed") return "danger";
    if (status === "expired") return "warning";
    if (status === "processing" || status === "queued" || status === "pending") return "info";
    return "neutral";
  }

  function resourceId(entry: AuditEntry) {
    return auditText(entry, "resource_id", "resourceId") || "-";
  }

  function entryId(entry: AuditEntry) {
    return auditText(entry, "id", "log_id", "logId");
  }

  function entryTime(entry: AuditEntry) {
    const value = auditText(entry, "created_at", "createdAt", "timestamp");
    return value ? new Date(value).toLocaleString() : "-";
  }

  function exportId(job: ExportJob | null) {
    return auditText(job, "id", "export_id", "exportId");
  }

  function exportCompleted(job: ExportJob | null) {
    return String(job?.status || "").toLowerCase() === "completed";
  }

  function checkpointSummary(checkpoint: Integrity["checkpoint"]) {
    return (
      auditText(checkpoint, "last_event_hash", "last_event_id", "checkpoint_id") ||
      "-"
    );
  }

  async function openDetail(entry: AuditEntry) {
    selectedEntry = entry;
    const id = entryId(entry);
    if (!id) return;
    detailLoading = true;
    try {
      selectedEntry = await getAuditLog(id);
    } catch (requestError) {
      error = errorMessage(requestError);
    }
    detailLoading = false;
  }

  async function loadPage(cursor: string | null) {
    loading = true;
    error = null;
    try {
      const response = await listAuditLogs({
        ...filter,
        ...(cursor ? { cursor } : {}),
        limit: 50,
      });
      entries = collectionItems<AuditEntry>(response);
      total = Number(response.total ?? entries.length);
      currentCursor = cursor;
      nextCursor = response.next_cursor || null;
    } catch (requestError) {
      error = errorMessage(requestError);
    }
    loading = false;
  }

  function load() {
    return loadPage(currentCursor);
  }

  function applyFilters() {
    // Validate time range: start must not be later than end
    if (filter.from && filter.to) {
      const fromDate = new Date(filter.from);
      const toDate = new Date(filter.to);
      if (fromDate > toDate) {
        error = t("auditLogs.timeRangeInvalid");
        return Promise.resolve();
      }
    }
    error = null;
    cursorHistory = [];
    currentCursor = null;
    syncQueryParams({
      event_type: filter.event_type.trim() || null,
      resource_type: filter.resource_type.trim() || null,
      resource_id: filter.resource_id.trim() || null,
      actor_id: filter.actor_id.trim() || null,
      from: filter.from.trim() || null,
      to: filter.to.trim() || null,
    });
    return loadPage(null);
  }

  function nextPage() {
    if (!nextCursor) return;
    cursorHistory = [...cursorHistory, currentCursor];
    return loadPage(nextCursor);
  }

  function previousPage() {
    if (cursorHistory.length === 0) return;
    const previousCursor = cursorHistory[cursorHistory.length - 1] ?? null;
    cursorHistory = cursorHistory.slice(0, -1);
    return loadPage(previousCursor);
  }

  async function resetFilters() {
    filter = {
      event_type: "",
      resource_type: "",
      resource_id: "",
      actor_id: "",
      from: "",
      to: "",
    };
    cursorHistory = [];
    currentCursor = null;
    syncQueryParams({
      event_type: null,
      resource_type: null,
      resource_id: null,
      actor_id: null,
      from: null,
      to: null,
    });
    await loadPage(null);
  }

  async function loadIntegrity() {
    integrityError = null;
    try {
      integrity = await getAuditIntegrity();
    } catch (requestError) {
      integrityError = errorMessage(requestError);
    }
  }

  async function createExport() {
    exporting = true;
    error = null;
    try {
      exportJob = await exportAuditLogs(filter);
    } catch (requestError) {
      error = errorMessage(requestError);
    }
    exporting = false;
  }

  async function refreshExport() {
    const id = exportId(exportJob);
    if (!id) return;
    error = null;
    try {
      exportJob = await getAuditExport(id);
    } catch (requestError) {
      error = errorMessage(requestError);
    }
  }

  async function downloadExport() {
    const id = exportId(exportJob);
    if (!id || !exportCompleted(exportJob)) return;
    downloading = true;
    error = null;
    try {
      const blob = await downloadAuditExport(id);
      const extension = exportJob?.format === "csv" ? "csv" : "jsonl";
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `audit-${id}.${extension}`;
      link.click();
      URL.revokeObjectURL(downloadUrl);
    } catch (requestError) {
      error = errorMessage(requestError);
    }
    downloading = false;
  }

  onMount(() => {
    const params = new URLSearchParams(window.location.search);
    filter = {
      event_type: params.get("event_type") || "",
      resource_type: params.get("resource_type") || "",
      resource_id: params.get("resource_id") || "",
      actor_id: params.get("actor_id") || "",
      from: params.get("from") || "",
      to: params.get("to") || "",
    };
    if (params.get("resource_id") || params.get("from") || params.get("to")) {
      advancedFiltersOpen = true;
    }
    loadCustomSavedViews();
    loadPage(null);
    loadIntegrity();
  });
</script>

<div class="mb-5 flex flex-wrap items-center justify-between gap-3">
  <ContentPageHeader title={t("Audit Logs")} headingLevel="h2" />
  <div class="flex flex-wrap items-center gap-2">
    <button
      disabled={exporting}
      onclick={createExport}
      class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-50 disabled:opacity-50"
      >{exporting ? t("Loading...") : t("audit.export")}</button
    >
    <button
      onclick={load}
      class="rounded-lg bg-surface-100 px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-200"
      >{t("Refresh")}</button
    >
  </div>
</div>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}

<div class="mb-4 grid gap-3 lg:grid-cols-2">
  <section class="console-card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      <span class="text-xs font-semibold uppercase tracking-wide text-surface-500">
        {t("audit.integrity")}
      </span>
      {#if integrityError}
        <StatusPill tone="danger" label={t("audit.integrityStatus.reviewRequired")} />
      {:else if integrity}
        {@const eventCount = Number(integrity.checkpoint?.event_count ?? 0)}
        <StatusPill tone={integrityTone(integrity)} label={t(auditIntegrityStatusLabelKey(integrity))} />
        <span class="text-xs text-surface-500">
          {eventCount === 1
            ? t("audit.eventCountSingular", { count: eventCount })
            : t("audit.eventCount", { count: eventCount })}
        </span>
      {:else}
        <span
          class="inline-block h-4 w-20 animate-pulse rounded bg-surface-100"
          aria-busy="true"
          aria-label={t("Loading...")}
        ></span>
      {/if}
    </div>
    {#if integrityError}
      <p class="w-full truncate text-xs text-red-700" title={integrityError}>{integrityError}</p>
    {:else if integrity?.checkpoint}
      <p class="max-w-full truncate font-mono text-[11px] text-surface-500" title={checkpointSummary(integrity.checkpoint)}>
        {checkpointSummary(integrity.checkpoint)}
      </p>
      <p class="w-full text-[11px] text-surface-500">
        {t("audit.retentionCheckpointHint", {
          sequence: String(integrity.checkpoint?.last_event_id ?? integrity.checkpoint?.event_count ?? "-"),
        })}
      </p>
    {/if}
  </section>

  <section class="console-card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      <span class="text-xs font-semibold uppercase tracking-wide text-surface-500">
        {t("audit.latestExport")}
      </span>
      <StatusPill
        tone={exportTone(exportJob?.status)}
        label={exportJob?.status ? t(auditExportStatusLabelKey(exportJob.status)) : t("common.notAvailable")}
      />
      {#if exportId(exportJob)}
        <span class="max-w-[10rem] truncate font-mono text-[11px] text-surface-500" title={exportId(exportJob)}>
          {exportId(exportJob)}
        </span>
      {/if}
    </div>
    {#if exportJob}
      <div class="flex shrink-0 items-center gap-2">
        <button
          onclick={refreshExport}
          class="rounded-lg border border-surface-300 px-2.5 py-1 text-xs font-semibold text-surface-600 hover:bg-surface-50"
          >{t("Refresh")}</button
        >
        {#if exportCompleted(exportJob)}
          <button
            disabled={downloading}
            onclick={downloadExport}
            class="rounded-lg border border-brand-300 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
            >{downloading ? t("Loading...") : t("audit.download")}</button
          >
        {/if}
      </div>
    {/if}
  </section>
</div>

<div class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-surface-200 bg-white px-4 py-2.5">
  <div class="flex flex-wrap items-center gap-1.5">
    <span class="mr-1 text-xs font-semibold text-surface-500">{t("audit.savedViews")}:</span>
    {#each presetViews as view (view.id)}
      <button
        type="button"
        onclick={() => applySavedView(view)}
        class="rounded-full border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs font-medium text-surface-700 hover:bg-surface-100"
      >
        {view.name}
      </button>
    {/each}
    {#each customSavedViews as view (view.id)}
      <span class="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800">
        <button type="button" onclick={() => applySavedView(view)} class="hover:underline">
          {view.name}
        </button>
        <button
          type="button"
          onclick={() => deleteCustomSavedView(view.id)}
          aria-label={t("Delete")}
          class="ml-0.5 text-brand-600 hover:text-brand-900"
        >×</button>
      </span>
    {/each}
  </div>
  <div class="flex items-center gap-1.5">
    <input
      bind:value={newSavedViewName}
      aria-label={t("audit.saveViewPlaceholder")}
      placeholder={t("audit.saveViewPlaceholder")}
      class="h-8 rounded-lg border border-surface-300 bg-white px-2.5 text-xs"
    />
    <button
      type="button"
      onclick={saveCurrentView}
      disabled={!newSavedViewName.trim()}
      class="h-8 rounded-lg border border-surface-300 bg-surface-50 px-2.5 text-xs font-medium text-surface-700 hover:bg-surface-100 disabled:opacity-50"
    >
      {t("audit.saveCurrentView")}
    </button>
  </div>
</div>

<form
  class="mb-4"
  onsubmit={(event) => {
    event.preventDefault();
    applyFilters();
  }}
>
  <FilterToolbar
    bind:query={filter.event_type}
    bind:advancedOpen={advancedFiltersOpen}
    placeholder={t("audit.searchPlaceholder")}
    clearLabel={t("audit.clearFilters")}
    advancedLabel={t("audit.advancedFilters")}
    {activeFilterCount}
  >
    {#snippet filters()}
      <input
        bind:value={filter.resource_type}
        aria-label={t("audit.filter.resourceType")}
        class="h-9 w-full min-w-0 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-900 placeholder:text-surface-400 sm:w-44"
        placeholder={t("audit.filter.resourceType")}
      />
      <input
        bind:value={filter.actor_id}
        aria-label={t("audit.filter.actorId")}
        class="h-9 w-full min-w-0 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-900 placeholder:text-surface-400 sm:w-44"
        placeholder={t("audit.filter.actorId")}
      />
    {/snippet}

    {#snippet actions()}
      <button
        type="submit"
        class="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700"
        >{t("Apply")}</button
      >
      <button
        type="button"
        onclick={resetFilters}
        class="rounded-lg bg-surface-100 px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-200"
        >{t("Clear filters")}</button
      >
    {/snippet}

    {#snippet advanced()}
      <div class="grid gap-3 sm:grid-cols-3">
        <label class="block">
          <span class="mb-1 block text-xs font-medium text-surface-600">{t("audit.filter.resourceId")}</span>
          <input
            bind:value={filter.resource_id}
            class="w-full rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-sm"
            placeholder={t("audit.filter.resourceId")}
          />
        </label>
        <label class="block">
          <span class="mb-1 block text-xs font-medium text-surface-600">{t("From time")}</span>
          <input
            bind:value={filter.from}
            type="datetime-local"
            class="w-full rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-sm"
          />
        </label>
        <label class="block">
          <span class="mb-1 block text-xs font-medium text-surface-600">{t("To time")}</span>
          <input
            bind:value={filter.to}
            type="datetime-local"
            class="w-full rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-sm"
          />
        </label>
      </div>
    {/snippet}
  </FilterToolbar>
</form>

{#if loading}
  <div class="space-y-3 rounded-xl border border-surface-200 bg-white p-6" aria-busy="true">
    <div class="h-5 w-48 animate-pulse rounded bg-surface-100"></div>
    <div class="h-10 animate-pulse rounded bg-surface-100"></div>
    <div class="h-10 animate-pulse rounded bg-surface-100"></div>
    <div class="h-10 animate-pulse rounded bg-surface-100"></div>
  </div>
{:else if entries.length === 0}
  <EmptyState
    title={t("No audit log entries")}
    class="rounded-xl border border-surface-200 bg-surface-50 p-8"
  >
    {#snippet extra()}
      {#if filter.event_type || activeFilterCount > 0}
        <button
          type="button"
          onclick={resetFilters}
          class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50"
        >
          {t("audit.clearFilters")}
        </button>
      {/if}
    {/snippet}
  </EmptyState>
{:else}
  <DataTableShell caption={t("audit.tableCaption")} count={total} stickyActions>
    {#snippet toolbar()}
      <span class="text-xs text-surface-500">
        {t("audit.pageNumber", { page: cursorHistory.length + 1 })}
      </span>
    {/snippet}
    <table class="min-w-[60rem] w-full text-sm">
      <thead class="border-b border-surface-200 bg-surface-50">
        <tr>
          <th class="px-4 py-3 text-left font-medium text-surface-600">{t("Time")}</th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">{t("Event")}</th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">{t("Actor")}</th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">{t("Resource")}</th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">{t("ID")}</th>
          <th class="min-w-[11rem] whitespace-nowrap px-4 py-3 text-right font-medium text-surface-600">
            {t("audit.action")}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each entries as entry (entryId(entry))}
          {@const resourceHref = auditResourcePath(entry)}
          {@const entryResourceId = resourceId(entry)}
          <tr class="border-b border-surface-100 hover:bg-surface-50/70">
            <td class="whitespace-nowrap px-4 py-3 text-xs text-surface-500">
              {entryTime(entry)}
            </td>
            <td class="px-4 py-3">
              <span class="rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                {auditText(entry, "event_type", "eventType") || "-"}
              </span>
            </td>
            <td class="px-4 py-3 text-xs text-surface-600">
              {auditText(entry, "actor_type", "actorType") || "-"}
            </td>
            <td class="px-4 py-3 text-xs text-surface-600">
              {auditText(entry, "resource_type", "resourceType") || "-"}
            </td>
            <td class="max-w-[15rem] px-4 py-3 font-mono text-xs text-surface-500">
              <div class="flex items-center gap-1.5">
                {#if resourceHref}
                  <a
                    href={resolve(resourceHref)}
                    class="truncate text-brand-700 hover:underline"
                    title={entryResourceId}
                  >
                    {entryResourceId}
                  </a>
                {:else}
                  <span class="truncate" title={entryResourceId}>{entryResourceId}</span>
                {/if}
                {#if entryResourceId !== "-"}
                  <CopyButton
                    value={entryResourceId}
                    description={t("audit.filter.resourceId")}
                  />
                {/if}
              </div>
            </td>
            <td class="min-w-[11rem] whitespace-nowrap px-4 py-3 text-right">
              <a
                href={resolve(`/audit-logs/${encodeURIComponent(entryId(entry))}`)}
                class="mr-2 inline-flex whitespace-nowrap rounded-lg border border-surface-300 px-2.5 py-1 text-xs font-semibold text-surface-600 hover:bg-surface-50"
              >
                {t("audit.openDetail")}
              </a>
              <button
                onclick={() => openDetail(entry)}
                class="inline-flex whitespace-nowrap rounded-lg border border-surface-300 px-2.5 py-1 text-xs font-semibold text-surface-600 hover:bg-surface-50"
              >
                {t("View")}
              </button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </DataTableShell>
  <div class="mt-4 flex justify-end gap-2">
    <button
      disabled={cursorHistory.length === 0 || loading}
      onclick={previousPage}
      class="rounded-lg border border-surface-300 px-3 py-1.5 text-sm font-medium text-surface-700 disabled:opacity-50"
      >{t("audit.previousPage")}</button
    >
    <button
      disabled={!nextCursor || loading}
      onclick={nextPage}
      class="rounded-lg border border-surface-300 px-3 py-1.5 text-sm font-medium text-surface-700 disabled:opacity-50"
      >{t("audit.nextPage")}</button
    >
  </div>
{/if}

<DetailDrawer
  open={Boolean(selectedEntry)}
  title={t("audit.detailTitle")}
  description={selectedEntry ? entryTime(selectedEntry) : ""}
  width="max-w-xl w-full sm:max-w-2xl"
  onClose={() => (selectedEntry = null)}
>
  {#if detailLoading}
    <div class="space-y-3" aria-busy="true" aria-label={t("Loading...")}>
      <div class="h-10 animate-pulse rounded-lg bg-surface-100"></div>
      <div class="h-24 animate-pulse rounded-lg bg-surface-100"></div>
      <div class="h-16 animate-pulse rounded-lg bg-surface-100"></div>
    </div>
  {:else if selectedEntry}
    <AuditLogDetail entry={selectedEntry} />
  {/if}
</DetailDrawer>
