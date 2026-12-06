<script lang="ts">
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import DetailDrawer from '@svadmin/ui/components/DetailDrawer.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import FilterToolbar from '@svadmin/ui/components/content/FilterToolbar.svelte';
  import ListPagination from '@svadmin/ui/components/ListPagination.svelte';
  import { notification } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { OrganizationView, KeyedOperation, CollectionPayload } from "#lib/management-view-types.js";
  import { onMount } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import RequestState from "#lib/components/RequestState.svelte";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import {
    createOrganization,
    deleteOrganization,
    getOrganization,
    listOrganizations,
  } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { readQueryParam, syncQueryParams } from "#lib/url-query-sync.js";
  import {
    organizationDraft,
    organizationSlugIssue,
  } from "#lib/organization-form.js";
  import {
    collectionPage,
    createKeyedSingleFlightTracker,
    createLatestRequestTracker,
    emptyCollectionFallbackPage,
    mutationOutcomeUnknown,
  } from "#lib/resource-page.js";

  const ORGANIZATION_MUTATION_LOCKS_KEY =
    "supaoauth.admin.organization-mutation-locks.v1";
  const ORGANIZATION_MUTATION_ACTIONS = new Set(["create", "delete"]);
  const ORGANIZATION_MUTATION_LOCK_FIELDS = new Set([
    "action",
    "recordedAt",
    "resourceId",
  ]);

  type OrganizationMutationContext = { action: "create" | "delete"; resourceId: string };
  type OrganizationMutationLock = OrganizationMutationContext & { recordedAt: number };
  type OrganizationOperation = KeyedOperation<string, OrganizationMutationContext>;
  type OrganizationResponse = OrganizationView | { organization: OrganizationView } | null;
  let organizations = $state<OrganizationView[]>([]);
  let loading = $state(true);
  let error = $state<unknown>(null);
  let showCreate = $state(false);
  let newOrganization = $state({ name: "", slug: "", description: "" });
  let slugTouched = $state(false);
  const initialOrgSearch = readQueryParam("q") ?? "";
  let search = $state(initialOrgSearch);
  let searchDraft = $state(initialOrgSearch);
  const parsedPage = Number(readQueryParam("page"));
  let currentPage = $state(
    Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
  );
  let pageLimit = $state(25);
  let totalOrganizations = $state(0);
  let organizationMutationLocks = $state<Record<string, OrganizationMutationLock>>({});
  let organizationMutationPending = $state<Record<string, OrganizationMutationContext & { operationGeneration: number }>>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  const organizationUnverifiedMutations = $derived(
    Object.entries(organizationMutationLocks).filter(
      ([mutationKey]) => !organizationMutationPending[mutationKey],
    ),
  );
  const newOrganizationSlugIssue = $derived(
    organizationSlugIssue(newOrganization.slug.trim()),
  );
  // Show the slug validation error only after user interaction so the
  // initial render does not display a persistent required-field error.
  const visibleOrganizationSlugIssue = $derived(
    slugTouched ? newOrganizationSlugIssue : null,
  );
  const organizationRequests = createLatestRequestTracker();
  const organizationMutationTracker = createKeyedSingleFlightTracker();

  function organizationMutationKey(action: string, resourceId: string) {
    return `${action}:${resourceId}`;
  }

  function validOrganizationMutationLock(mutationKey: string, lock: unknown): lock is OrganizationMutationLock {
    if (!lock || typeof lock !== "object" || Array.isArray(lock)) return false;
    if (!("action" in lock && "resourceId" in lock && "recordedAt" in lock)) return false;
    const lockFields = Object.keys(lock);
    return (
      lockFields.length === ORGANIZATION_MUTATION_LOCK_FIELDS.size &&
      lockFields.every((field) =>
        ORGANIZATION_MUTATION_LOCK_FIELDS.has(field),
      ) &&
      typeof lock.action === "string" &&
      ORGANIZATION_MUTATION_ACTIONS.has(lock.action) &&
      typeof lock.resourceId === "string" &&
      Boolean(lock.resourceId) &&
      typeof lock.recordedAt === "number" &&
      Number.isSafeInteger(lock.recordedAt) &&
      lock.recordedAt > 0 &&
      (lock.action !== "create" || lock.resourceId === "new") &&
      mutationKey === organizationMutationKey(lock.action, lock.resourceId)
    );
  }

  function parseOrganizationMutationLocks(serializedLocks: string | null): Record<string, OrganizationMutationLock> | null {
    if (serializedLocks === null) return {};
    let storedLocks: unknown;
    try {
      storedLocks = JSON.parse(serializedLocks);
    } catch (parseError) {
      if (parseError instanceof SyntaxError) return null;
      throw parseError;
    }
    if (!storedLocks || typeof storedLocks !== "object" || Array.isArray(storedLocks)) {
      return null;
    }
    const validated: Record<string, OrganizationMutationLock> = {};
    for (const [key, lock] of Object.entries(storedLocks)) {
      if (!validOrganizationMutationLock(key, lock)) return null;
      validated[key] = lock;
    }
    return validated;
  }

  function mutationStorageFailure() {
    mutationStorageReady = false;
    mutationStorageError = t("mutation.storageUnavailable", {
      resource: t("organizations.title"),
    });
  }

  function restoreOrganizationMutationLocks() {
    try {
      const storedLocks = parseOrganizationMutationLocks(
        globalThis.localStorage.getItem(ORGANIZATION_MUTATION_LOCKS_KEY),
      );
      if (!storedLocks) return mutationStorageFailure();
      organizationMutationLocks = storedLocks;
      mutationStorageReady = true;
      mutationStorageError = null;
    } catch {
      mutationStorageFailure();
    }
  }

  function persistOrganizationMutationLocks(nextLocks: Record<string, OrganizationMutationLock>) {
    try {
      globalThis.localStorage.setItem(
        ORGANIZATION_MUTATION_LOCKS_KEY,
        JSON.stringify(nextLocks),
      );
      return true;
    } catch {
      mutationStorageFailure();
      return false;
    }
  }

  function stageOrganizationMutation(operation: OrganizationOperation) {
    const context = operation.ownerContext;
    const nextLocks = {
      ...organizationMutationLocks,
      [operation.key]: { ...context, recordedAt: Date.now() },
    };
    if (!persistOrganizationMutationLocks(nextLocks)) return false;
    organizationMutationLocks = nextLocks;
    return true;
  }

  function clearOrganizationMutationLock(context: OrganizationMutationContext) {
    const nextLocks = { ...organizationMutationLocks };
    delete nextLocks[
      organizationMutationKey(context.action, context.resourceId)
    ];
    if (!persistOrganizationMutationLocks(nextLocks)) return false;
    organizationMutationLocks = nextLocks;
    return true;
  }

  function organizationResourcePending(resourceId: string) {
    const ownsResource = (entry: OrganizationMutationContext) => entry.resourceId === resourceId;
    return Object.values(organizationMutationPending).some(ownsResource);
  }

  function organizationResourceBusy(resourceId: string) {
    const ownsResource = (entry: OrganizationMutationContext) => entry.resourceId === resourceId;
    return (
      organizationResourcePending(resourceId) ||
      Object.values(organizationMutationLocks).some(ownsResource)
    );
  }

  function beginOrganizationMutation(ownerContext: OrganizationMutationContext) {
    if (
      !mutationStorageReady ||
      organizationResourceBusy(ownerContext.resourceId)
    ) {
      return null;
    }
    const mutationKey = organizationMutationKey(
      ownerContext.action,
      ownerContext.resourceId,
    );
    const operation = organizationMutationTracker.begin(
      mutationKey,
      ownerContext,
    );
    if (!operation) return null;
    organizationMutationPending = {
      ...organizationMutationPending,
      [mutationKey]: {
        ...ownerContext,
        operationGeneration: operation.generation,
      },
    };
    return operation;
  }

  function finishOrganizationMutation(operation: OrganizationOperation) {
    organizationMutationTracker.finish(operation);
    if (
      organizationMutationPending[operation.key]?.operationGeneration !==
      operation.generation
    )
      return;
    const nextPending = { ...organizationMutationPending };
    delete nextPending[operation.key];
    organizationMutationPending = nextPending;
  }

  async function acknowledgeOrganizationMutation(lock: OrganizationMutationLock) {
    if (!mutationStorageReady) return;
    if (
      !(await confirm(
        t("mutation.verifyAuthoritative", {
          resource: t("organizations.title"),
        }),
      ))
    )
      return;
    if (!(await confirm(t("mutation.allowRetry")))) return;
    clearOrganizationMutationLock(lock);
  }

  function organizationMutationUnknown() {
    error = t("mutation.outcomeUnknown");
  }

  async function submitOrganizationMutation<T>(operation: OrganizationOperation, writeCommand: () => Promise<T>) {
    try {
      return await writeCommand();
    } catch (requestError) {
      if (mutationOutcomeUnknown(requestError)) {
        // 写入响应丢失时必须继续权威读回，不能把传输失败当作业务失败。
        return null;
      }
      clearOrganizationMutationLock(operation.ownerContext);
      throw requestError;
    }
  }

  function reportOrganizationMutationFailure(operation: OrganizationOperation, requestError: unknown) {
    if (!organizationMutationTracker.isCurrent(operation)) return;
    if (organizationMutationLocks[operation.key]) organizationMutationUnknown();
    else if (
      operation.ownerContext.action === "create" &&
      typeof requestError === "object" && requestError !== null &&
      "code" in requestError && requestError.code === "validation_error"
    ) {
      error = t("organizations.createValidationError");
    } else error = requestError;
  }

  function organizationIdentity(payload: OrganizationResponse) {
    const candidate = payload && "organization" in payload ? payload.organization : payload;
    return typeof candidate?.id === "string" ? candidate.id : "";
  }

  function validatedOrganization(payload: OrganizationResponse, expectedId: string) {
    const candidate = payload && "organization" in payload ? payload.organization : payload;
    if (
      !candidate ||
      typeof candidate !== "object" ||
      Array.isArray(candidate) ||
      organizationIdentity(candidate) !== expectedId
    ) {
      throw new Error("Management API returned an invalid organization read-back");
    }
    return candidate;
  }

  function completeOrganizationSearch(response: CollectionPayload<OrganizationView>) {
    const page = collectionPage(response);
    if (
      !page.complete ||
      !page.items.every((organization) => organizationIdentity(organization))
    ) {
      throw new Error("Management API returned an incomplete organization search");
    }
    return page.items;
  }

  async function readCompleteOrganizationSearch(name: string) {
    return completeOrganizationSearch(
      await listOrganizations({ page: 1, limit: 100, search: name }),
    );
  }

  function createdOrganizationFromReadBack(
    organizationsReadBack: OrganizationView[],
    beforeOrganizationIds: Set<string>,
    response: OrganizationResponse,
    name: string,
  ) {
    const responseId = organizationIdentity(response);
    const newMatches = organizationsReadBack.filter(
      (organization) =>
        !beforeOrganizationIds.has(organizationIdentity(organization)) &&
        organization.name === name,
    );
    if (responseId) {
      return (
        newMatches.find(
          (organization) => organizationIdentity(organization) === responseId,
        ) || null
      );
    }
    return newMatches.length === 1 ? newMatches[0] : null;
  }

  function organizationNotFound(requestError: unknown) {
    return (
      typeof requestError === "object" && requestError !== null &&
      (("statusCode" in requestError && Number(requestError.statusCode) === 404) ||
        ("code" in requestError && requestError.code === "not_found"))
    );
  }

  async function organizationDeletedFromReadBack(organizationId: string) {
    try {
      validatedOrganization(
        await getOrganization(organizationId),
        organizationId,
      );
      return false;
    } catch (requestError) {
      if (organizationNotFound(requestError)) return true;
      throw requestError;
    }
  }

  async function loadOrganizations() {
    const request = organizationRequests.begin("organizations", {
      page: currentPage,
      limit: pageLimit,
      search,
    });
    loading = true;
    error = null;
    try {
      const page = collectionPage<OrganizationView>(
        await listOrganizations(request.ownerContext),
      );
      if (!organizationRequests.isCurrent(request)) return;
      const fallbackPage = emptyCollectionFallbackPage(
        page,
        request.ownerContext.page,
      );
      if (fallbackPage) {
        currentPage = fallbackPage;
        await loadOrganizations();
        return;
      }
      organizations = page.items;
      totalOrganizations = page.total;
      currentPage = page.page;
      pageLimit = page.limit;
    } catch (requestError) {
      if (organizationRequests.isCurrent(request)) error = requestError;
    } finally {
      if (organizationRequests.isCurrent(request)) loading = false;
    }
  }

  function applySearch(event: SubmitEvent) {
    event.preventDefault();
    search = searchDraft.trim();
    currentPage = 1;
    syncQueryParams({ q: search || null, page: null });
    void loadOrganizations();
  }

  function changePage(nextPage: number) {
    currentPage = nextPage;
    syncQueryParams({
      q: search.trim() || null,
      page: nextPage > 1 ? String(nextPage) : null,
    });
    void loadOrganizations();
  }

  async function createNewOrganization() {
    const draft = organizationDraft(newOrganization);
    if (!draft.name || organizationSlugIssue(draft.slug)) return;
    const operation = beginOrganizationMutation({
      action: "create",
      resourceId: "new",
    });
    if (!operation) return;
    error = null;
    try {
      const beforeOrganizations = await readCompleteOrganizationSearch(
        draft.name,
      );
      if (!organizationMutationTracker.isCurrent(operation)) return;
      const beforeOrganizationIds = new Set(
        beforeOrganizations.map(organizationIdentity),
      );
      if (!stageOrganizationMutation(operation)) return;
      const createResponse = await submitOrganizationMutation(operation, () =>
        createOrganization(draft),
      );
      if (!organizationMutationTracker.isCurrent(operation)) return;
      const organizationsReadBack = await readCompleteOrganizationSearch(
        draft.name,
      );
      if (!organizationMutationTracker.isCurrent(operation)) return;
      const createdOrganization = createdOrganizationFromReadBack(
        organizationsReadBack,
        beforeOrganizationIds,
        createResponse,
        draft.name,
      );
      if (!createdOrganization) return organizationMutationUnknown();
      if (!clearOrganizationMutationLock(operation.ownerContext)) return;
      newOrganization = { name: "", slug: "", description: "" };
      slugTouched = false;
      showCreate = false;
      search = "";
      searchDraft = "";
      currentPage = 1;
      await loadOrganizations();
      notification.success(t("toast.created"));
    } catch (requestError) {
      reportOrganizationMutationFailure(operation, requestError);
    } finally {
      finishOrganizationMutation(operation);
    }
  }

  async function removeOrganization(organizationId: string) {
    if (!(await confirm(t("organizations.deleteConfirm")))) return;
    const operation = beginOrganizationMutation({
      action: "delete",
      resourceId: organizationId,
    });
    if (!operation) return;
    error = null;
    try {
      if (!stageOrganizationMutation(operation)) return;
      await submitOrganizationMutation(operation, () =>
        deleteOrganization(organizationId),
      );
      if (!organizationMutationTracker.isCurrent(operation)) return;
      const deletionConfirmed = await organizationDeletedFromReadBack(
        organizationId,
      );
      if (!organizationMutationTracker.isCurrent(operation)) return;
      if (!deletionConfirmed) return organizationMutationUnknown();
      if (!clearOrganizationMutationLock(operation.ownerContext)) return;
      await loadOrganizations();
      notification.success(t("toast.deleted"));
    } catch (requestError) {
      reportOrganizationMutationFailure(operation, requestError);
    } finally {
      finishOrganizationMutation(operation);
    }
  }

  onMount(() => {
    restoreOrganizationMutationLocks();
    void loadOrganizations();
  });
</script>

<div class="mb-5 flex flex-wrap items-start justify-between gap-4">
  <ContentPageHeader
    title={t("organizations.title")}
    description={t("organizations.subtitle")}
    headingLevel="h2"
  />
  {#if !showCreate}
    <button
      type="button"
      disabled={!mutationStorageReady || organizationResourceBusy("new")}
      onclick={() => (showCreate = true)}
      class="shrink-0 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
      >+ {t("organizations.new")}</button
    >
  {/if}
</div>

<form onsubmit={applySearch} class="mb-5">
  <FilterToolbar
    bind:query={searchDraft}
    placeholder={t("organizations.searchPlaceholder")}
    clearLabel={t("audit.clearFilters")}
  >
    {#snippet actions()}
      <button
        type="submit"
        class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >{t("organizations.search")}</button
      >
    {/snippet}
  </FilterToolbar>
</form>

{#if mutationStorageError}
  <FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if organizationUnverifiedMutations.length}
  <section class="console-card mb-4 border-amber-200 bg-amber-50 p-4">
    <h3 class="font-semibold text-amber-900">{t("mutation.reconcile")}</h3>
    <p class="mt-1 text-sm text-amber-800">{t("mutation.outcomeUnknown")}</p>
    <div class="mt-3 grid gap-2">
      {#each organizationUnverifiedMutations as [mutationKey, lock] (mutationKey)}
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white px-3 py-2"
        >
          <code class="break-all text-xs text-surface-700">
            {t("mutation.pending", {
              action: lock.action,
              resourceId: lock.resourceId,
            })}
          </code>
          <button
            type="button"
            disabled={!mutationStorageReady ||
              organizationResourcePending(lock.resourceId)}
            onclick={() => acknowledgeOrganizationMutation(lock)}
            class="shrink-0 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
            >{t("mutation.allowRetry")}</button
          >
        </div>
      {/each}
    </div>
  </section>
{/if}

<DetailDrawer
  open={showCreate}
  title={t("organizations.new")}
  width="max-w-lg w-full"
  onClose={() => {
    showCreate = false;
    slugTouched = false;
  }}
>
  <div class="grid gap-4 md:grid-cols-2">
    <div>
      <label
        for="org-name"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("organizations.name")}</label
      ><input
        id="org-name"
        bind:value={newOrganization.name}
        class="w-full"
        required
      />
    </div>
    <div>
      <label
        for="org-slug"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("organizations.slug")}</label
      ><input
        id="org-slug"
        bind:value={newOrganization.slug}
        class="w-full"
        required
        minlength="2"
        maxlength="120"
        pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
        oninput={() => (slugTouched = true)}
        aria-invalid={visibleOrganizationSlugIssue ? "true" : "false"}
        aria-describedby="org-slug-help org-slug-error"
      />
      <p id="org-slug-help" class="mt-1 text-xs text-surface-500">
        {t("organizations.slugHelp")}
      </p>
      {#if visibleOrganizationSlugIssue}
        <p id="org-slug-error" class="mt-1 text-xs text-red-600" role="alert">
          {t(`organizations.slugError.${visibleOrganizationSlugIssue}`)}
        </p>
      {/if}
    </div>
    <div class="md:col-span-2">
      <label
        for="org-description"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("organizations.description")}</label
      ><input
        id="org-description"
        bind:value={newOrganization.description}
        class="w-full"
      />
    </div>
  </div>
  <div class="mt-6 flex items-center justify-end gap-3 border-t border-surface-200 pt-4">
    <button
      type="button"
      onclick={() => {
        showCreate = false;
        slugTouched = false;
      }}
      class="rounded-lg border border-surface-300 px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
      >{t("common.cancel")}</button
    >
    <button
      type="button"
      disabled={!newOrganization.name.trim() ||
        Boolean(newOrganizationSlugIssue) ||
        !mutationStorageReady ||
        organizationResourceBusy("new")}
      onclick={createNewOrganization}
      class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
      >{t("organizations.create")}</button
    >
  </div>
</DetailDrawer>

<RequestState
  {loading}
  {error}
  empty={organizations.length === 0 && !showCreate}
  emptyTitle="organizations.noData"
  emptyDescription="organizations.noDataHint"
  onRetry={loadOrganizations}
>
  {#if organizations.length > 0}
    <div class="grid gap-4 lg:grid-cols-2">
      {#each organizations as organization (organization.id)}
        <article class="console-card console-card-hover p-5">
          <div class="flex items-start justify-between gap-4">
            <div class="min-w-0">
              <a
                href={resolve(
                  `/organizations/${encodeURIComponent(organization.id)}/settings`,
                )}
                class="block min-w-0"
              >
                <h3 class="truncate font-semibold text-surface-950 hover:text-brand-600">
                  {organization.name}
                </h3>
                <p class="mt-1 line-clamp-2 text-sm text-surface-500">
                  {organization.description ||
                    t("organizations.optionalDescription")}
                </p>
              </a>
              <div class="mt-3 flex flex-wrap items-center gap-3 font-mono text-xs text-surface-400">
                {#if organization.slug}
                  <span class="inline-flex items-center gap-1 rounded bg-surface-100 px-1.5 py-0.5 text-surface-600">
                    {organization.slug}
                    <CopyButton value={organization.slug} description={t("organizations.slug")} />
                  </span>
                {/if}
                <span class="inline-flex items-center gap-1">
                  <span class="truncate">{organization.id}</span>
                  <CopyButton value={organization.id} description={t("organizations.title")} />
                </span>
              </div>
              <div class="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                <a
                  href={resolve(
                    `/organizations/${encodeURIComponent(organization.id)}/members`,
                  )}
                  class="font-medium text-brand-700 hover:underline"
                >
                  {t("organizations.members")}
                </a>
                <a
                  href={resolve(
                    `/audit-logs?resource_type=organization&resource_id=${encodeURIComponent(organization.id)}`,
                  )}
                  class="font-medium text-surface-600 hover:text-surface-900 hover:underline"
                >
                  {t("organizations.auditLogs")}
                </a>
              </div>
            </div>
            <button
              type="button"
              disabled={!mutationStorageReady ||
                organizationResourceBusy(organization.id)}
              onclick={() => removeOrganization(organization.id)}
              class="text-sm font-medium text-red-600 hover:text-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >{t("organizations.delete")}</button
            >
          </div>
        </article>
      {/each}
    </div>
    <div class="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p class="text-sm text-surface-500">
        {totalOrganizations === 1
          ? t("organizations.resultCountSingular", { count: totalOrganizations })
          : t("organizations.resultCount", { count: totalOrganizations })}
      </p>
      <ListPagination
        page={currentPage}
        total={totalOrganizations}
        rangeStart={totalOrganizations === 0 || organizations.length === 0 ? 0 : (currentPage - 1) * pageLimit + 1}
        rangeEnd={totalOrganizations === 0 || organizations.length === 0 ? 0 : Math.min(totalOrganizations, (currentPage - 1) * pageLimit + organizations.length)}
        pageSize={pageLimit}
        totalPages={Math.max(1, Math.ceil(totalOrganizations / pageLimit))}
        label={t("organizations.title")}
        showSummary={false}
        disabled={loading}
        onPageChange={changePage}
        class="flex-1 sm:justify-end"
      />
    </div>
  {/if}
</RequestState>
