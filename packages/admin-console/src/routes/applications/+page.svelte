<script lang="ts">
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import DataTableShell from '@svadmin/ui/components/DataTableShell.svelte';
  import DetailDrawer from '@svadmin/ui/components/DetailDrawer.svelte';
  import EmptyState from '@svadmin/ui/components/EmptyState.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import FilterToolbar from '@svadmin/ui/components/content/FilterToolbar.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { notification } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { ApplicationView, DurableMutationLocks, RotationState, ValueEvent, CollectionPayload } from "#lib/management-view-types.js";
  import { adminEndpoints, decodeSchema, type SdkEndpointInput } from "@supauth/shared";
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import { readQueryParam, syncQueryParams } from "#lib/url-query-sync.js";
  import { t } from "#lib/i18n.js";
  import { resolve } from "#lib/sveltekit-paths.js";
  import OneTimeSecret from "#lib/components/OneTimeSecret.svelte";
  import { GOTRUE_OAUTH_GRANT_TYPES } from "#lib/oauth-grant-types.js";
  import {
    createDurableMutationLockStore,
    reconciledCreatedApplication,
  } from "#lib/mutation-reconciliation.js";
  import {
    completeCollectionItems,
    createKeyedSingleFlightTracker,
    createLatestRequestTracker,
    mutationOutcomeUnknown,
    errorMessage,
  } from "#lib/resource-page.js";
  import {
    listApplications,
    createApplication,
    deleteApplication,
    getApplication,
    rotateApplicationSecret,
  } from "#lib/api/client.js";

  const CONFIDENTIAL_AUTH_METHODS = [
    "client_secret_basic",
    "client_secret_post",
  ];
  const APPLICATION_LOCK_OWNER = "applications";
  const applicationMutationLockStore = createDurableMutationLockStore({
    storageKey: "supaoauth.admin.application-mutation-locks.v2",
    allowedActions: ["clear-sign-in", "create", "delete", "rotate", "unbind"],
    storageProvider: () => globalThis.localStorage,
    legacyStorageKeys: ["supaoauth.admin.application-mutation-locks.v1"],
  });

  type ApplicationAction = "clear-sign-in" | "create" | "delete" | "rotate" | "unbind";
  type ApplicationLocks = DurableMutationLocks<ApplicationAction>;
  let applications = $state<ApplicationView[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let showCreate = $state(false);
  const initialQueryType = readQueryParam("type");
  let applicationSearch = $state(readQueryParam("q") ?? "");
  let clientTypeFilter = $state<"all" | "confidential" | "public">(
    initialQueryType === "confidential" || initialQueryType === "public"
      ? initialQueryType
      : "all",
  );
  let ownershipFilter = $state<"all" | "first_party" | "third_party">("all");
  const activeFilterCount = $derived(
    (clientTypeFilter === "all" ? 0 : 1) + (ownershipFilter === "all" ? 0 : 1),
  );

  function isThirdPartyApplication(app: ApplicationView): boolean {
    const uris = app.redirect_uris || [];
    if (uris.length === 0) return false;
    const currentHost = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
    return uris.some((uri) => {
      try {
        const parsed = new URL(uri);
        const host = parsed.hostname.toLowerCase();
        if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return false;
        return currentHost ? host !== currentHost : true;
      } catch {
        return false;
      }
    });
  }

  function redirectRiskForApp(app: ApplicationView): "danger" | "warning" | null {
    const uris = app.redirect_uris || [];
    for (const uri of uris) {
      if (uri.includes("*") || uri.includes("#")) return "danger";
      try {
        const parsed = new URL(uri);
        const isLoopback =
          parsed.hostname === "localhost" ||
          parsed.hostname === "127.0.0.1" ||
          parsed.hostname === "[::1]";
        if (parsed.protocol !== "https:" && !isLoopback) return "warning";
      } catch {
        return "danger";
      }
    }
    return null;
  }

  const appsWithRedirectRiskCount = $derived(
    applications.filter((app) => redirectRiskForApp(app) !== null).length,
  );

  const filteredApplications = $derived(
    applications.filter((app) => {
      if (
        clientTypeFilter !== "all" &&
        (app.client_type || "confidential") !== clientTypeFilter
      ) {
        return false;
      }
      if (ownershipFilter === "first_party" && isThirdPartyApplication(app)) {
        return false;
      }
      if (ownershipFilter === "third_party" && !isThirdPartyApplication(app)) {
        return false;
      }
      const term = applicationSearch.trim().toLowerCase();
      if (!term) return true;
      const haystack = [
        app.client_name,
        app.client_id,
        ...(app.redirect_uris || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    }),
  );
  let newApp = $state<{ name: string; redirect_uris: string; type: string; token_endpoint_auth_method: "none" | "client_secret_basic" | "client_secret_post" }>({
    name: "",
    redirect_uris: "",
    type: "web",
    token_endpoint_auth_method: "client_secret_basic",
  });
  let revealedSecrets = $state<Record<string, string>>({});
  let secretRotations = $state<Record<string, RotationState>>({});
  let applicationMutationLocks = $state<ApplicationLocks>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  let creating = $state(false);
  const secretRotationTracker = createKeyedSingleFlightTracker();
  const applicationCreateTracker = createKeyedSingleFlightTracker();
  const applicationListRequests = createLatestRequestTracker();

  function mutationStorageFailure() {
    mutationStorageReady = false;
    mutationStorageError = t(
      "Mutation reconciliation storage is unavailable. High-impact application actions are blocked.",
    );
  }

  function applicationMutationDescriptor(action: ApplicationAction, targetId: string) {
    return { action, ownerId: APPLICATION_LOCK_OWNER, targetId };
  }

  function updateApplicationMutationLocks(lockCommand: () => ApplicationLocks) {
    try {
      applicationMutationLocks = lockCommand();
      mutationStorageReady = true;
      mutationStorageError = null;
      return true;
    } catch {
      mutationStorageFailure();
      return false;
    }
  }

  function restoreApplicationMutationLocks() {
    updateApplicationMutationLocks(() => applicationMutationLockStore.restore());
  }

  function stageApplicationMutation(action: ApplicationAction, targetId: string) {
    return updateApplicationMutationLocks(() =>
      applicationMutationLockStore.stage(
        applicationMutationLocks,
        applicationMutationDescriptor(action, targetId),
      ),
    );
  }

  function clearApplicationMutationLock(action: ApplicationAction, targetId: string) {
    return updateApplicationMutationLocks(() =>
      applicationMutationLockStore.clear(
        applicationMutationLocks,
        applicationMutationDescriptor(action, targetId),
      ),
    );
  }

  function recordApplicationMutationUnknown(action: ApplicationAction, targetId: string) {
    if (applicationMutationLocked(action, targetId)) return true;
    return stageApplicationMutation(action, targetId);
  }

  function applicationMutationLocked(action: ApplicationAction, targetId: string) {
    return applicationMutationLockStore.isLocked(
      applicationMutationLocks,
      applicationMutationDescriptor(action, targetId),
    );
  }

  function applicationRowBlocked(appId: string) {
    return (
      !mutationStorageReady ||
      applicationMutationLocked("rotate", appId) ||
      applicationMutationLocked("delete", appId)
    );
  }

  async function acknowledgeApplicationMutation(action: ApplicationAction, appId: string) {
    if (!(await confirm(t("I have verified the authoritative application state.")))) return;
    if (!(await confirm(t("Allow this high-impact application action to run again?")))) return;
    if (!clearApplicationMutationLock(action, appId)) return;
    if (action === "rotate") {
      updateSecretRotation(appId, { outcomeUnknown: false });
    }
  }

  function secretRotationState(appId: string) {
    const currentState =
      secretRotations[appId] || { pending: false, outcomeUnknown: false };
    return {
      ...currentState,
      outcomeUnknown:
        currentState.outcomeUnknown || applicationMutationLocked("rotate", appId),
    };
  }

  function updateSecretRotation(appId: string, rotationUpdate: Partial<RotationState>) {
    secretRotations[appId] = {
      ...secretRotationState(appId),
      ...rotationUpdate,
    };
  }

  function formatClientType(type: string | undefined) {
    if (type === "public") return t("Public client");
    if (type === "confidential") return t("Confidential client");
    return type || t("Confidential client");
  }

  function authMethodLabel(method: string | undefined) {
    const protocol = method || "client_secret_basic";
    const translationKey = `application.authMethod.${protocol}`;
    const translated = t(translationKey);
    const label = translated === translationKey
      ? t("application.authMethod.unknown")
      : translated;
    return `${label} (${protocol})`;
  }

  function handleTypeChange(event: ValueEvent<HTMLSelectElement>) {
    const type = event.currentTarget.value;
    const authMethod =
      type === "spa"
        ? "none"
        : newApp.token_endpoint_auth_method === "none"
          ? "client_secret_basic"
          : newApp.token_endpoint_auth_method;

    newApp = {
      ...newApp,
      type,
      token_endpoint_auth_method: authMethod,
    };
  }

  function applicationIdentity(application: Pick<ApplicationView, "client_id" | "id"> | null) {
    const identity = application?.client_id || application?.id;
    return typeof identity === "string" ? identity : "";
  }

  function completeApplicationList(response: CollectionPayload<ApplicationView>) {
    const listedApplications = completeCollectionItems(response);
    if (listedApplications.every((application) => applicationIdentity(application))) {
      return listedApplications;
    }
    throw new Error("Management API returned an application without an identity");
  }

  async function readApplicationList() {
    const request = applicationListRequests.begin("applications");
    try {
      const response = await listApplications();
      return {
        request,
        applications: completeApplicationList(response),
        requestError: null,
      };
    } catch (requestError) {
      return { request, applications: [], requestError };
    }
  }

  function applyApplicationList(readBack: Awaited<ReturnType<typeof readApplicationList>>) {
    if (!applicationListRequests.isCurrent(readBack.request)) return false;
    if (readBack.requestError) throw readBack.requestError;
    applications = readBack.applications;
    return true;
  }

  async function load() {
    loading = true;
    error = null;
    try {
      const readBack = await readApplicationList();
      if (applyApplicationList(readBack)) loading = false;
    } catch (requestError) {
      error = errorMessage(requestError);
      loading = false;
    }
  }

  type ApplicationCreateDraft = Required<Pick<SdkEndpointInput<"createApplication">["body"],
    "client_name" | "redirect_uris" | "client_type" | "grant_types" | "token_endpoint_auth_method">>;

  function applicationCreateDraft(): ApplicationCreateDraft {
    return {
      client_name: newApp.name,
      redirect_uris: newApp.redirect_uris
        .split(",")
        .map((redirectUri) => redirectUri.trim())
        .filter(Boolean),
      client_type: newApp.type === "spa" ? "public" : "confidential",
      grant_types: decodeSchema(
        adminEndpoints.createApplication.input.properties.body.properties.grant_types,
        [...GOTRUE_OAUTH_GRANT_TYPES],
      ),
      token_endpoint_auth_method:
        newApp.type === "spa" ? "none" : newApp.token_endpoint_auth_method,
    };
  }

  function resetApplicationDraft() {
    showCreate = false;
    applicationSearch = "";
    clientTypeFilter = "all";
    newApp = {
      name: "",
      redirect_uris: "",
      type: "web",
      token_endpoint_auth_method: "client_secret_basic",
    };
  }

  async function handleCreate() {
    if (
      creating ||
      !mutationStorageReady ||
      applicationMutationLocked("create", "new")
    )
      return;
    const operation = applicationCreateTracker.begin("create");
    if (!operation) return;
    creating = true;
    error = null;
    const draft = applicationCreateDraft();
    let creationMayHaveCommitted = false;
    let creationStaged = false;
    try {
      const beforeReadBack = await readApplicationList();
      if (!applicationCreateTracker.isCurrent(operation)) return;
      if (!applicationListRequests.isCurrent(beforeReadBack.request)) return;
      if (beforeReadBack.requestError) throw beforeReadBack.requestError;
      const beforeIds = new Set(
        beforeReadBack.applications.map(applicationIdentity).filter(Boolean),
      );
      if (beforeIds.size !== beforeReadBack.applications.length) {
        throw new Error("Management API returned duplicate application identities");
      }
      if (!stageApplicationMutation("create", "new")) return;
      creationStaged = true;
      let createResponse = null;
      let createError = null;
      try {
        createResponse = await createApplication(draft);
        creationMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        creationMayHaveCommitted = true;
        createError = requestError;
      }
      if (!applicationCreateTracker.isCurrent(operation)) return;
      const readBack = await readApplicationList();
      if (!applicationCreateTracker.isCurrent(operation)) return;
      if (readBack.requestError) throw readBack.requestError;
      const created = reconciledCreatedApplication({
        beforeApplications: beforeReadBack.applications,
        afterApplications: readBack.applications,
        createResponse,
        draft,
      });
      if (!created || !applyApplicationList(readBack)) {
        recordApplicationMutationUnknown("create", "new");
        error = t(
          "Application creation could not be reconciled. Verify the authoritative list before allowing another create.",
        );
        return;
      }
      const createdId = applicationIdentity(created);
      if (draft.client_type === "confidential" && createResponse?.client_secret && createdId) {
        revealedSecrets[createdId] = createResponse.client_secret;
      } else if (createError) {
        error = t(
          "The application was created, but its one-time secret was not returned. Review the application before rotating its secret.",
        );
      }
      if (!clearApplicationMutationLock("create", "new")) {
        error = t(
          "Application creation was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
        );
        return;
      }
      resetApplicationDraft();
      notification.success(t("toast.created"));
    } catch (requestError) {
      if (!applicationCreateTracker.isCurrent(operation)) return;
      if (creationMayHaveCommitted) {
        recordApplicationMutationUnknown("create", "new");
        error = t(
          "Application creation outcome is unknown. Verify the authoritative list before trying again.",
        );
      } else if (creationStaged) {
        clearApplicationMutationLock("create", "new");
        error = errorMessage(requestError);
      } else {
        error = errorMessage(requestError);
      }
    } finally {
      if (applicationCreateTracker.finish(operation)) creating = false;
    }
  }

  async function handleRotateSecret(appId: string) {
    if (applications.find((application) => applicationIdentity(application) === appId)?.client_type === "public") return;
    const currentState = secretRotationState(appId);
    if (
      currentState.pending ||
      currentState.outcomeUnknown ||
      !mutationStorageReady
    )
      return;
    if (
      !(await confirm(
        t(
          "Rotate client secret? The old secret will be invalidated immediately.",
        ),
      ))
    )
      return;
    const operation = secretRotationTracker.begin(appId);
    if (!operation) return;
    if (!stageApplicationMutation("rotate", appId)) {
      secretRotationTracker.finish(operation);
      return;
    }
    delete revealedSecrets[appId];
    updateSecretRotation(appId, { pending: true, outcomeUnknown: false });
    error = null;
    let rotationMayHaveCommitted = false;
    try {
      const response = await rotateApplicationSecret(appId);
      rotationMayHaveCommitted = true;
      if (!secretRotationTracker.isCurrent(operation)) return;
      const applicationReadBack = await getApplication(appId);
      if (!secretRotationTracker.isCurrent(operation)) return;
      if (
        applicationIdentity(applicationReadBack) !== appId ||
        typeof response?.client_secret !== "string" ||
        !response.client_secret
      ) {
        recordApplicationMutationUnknown("rotate", appId);
        updateSecretRotation(appId, { outcomeUnknown: true });
        error = t(
          "Secret rotation could not be verified. Reconcile the credential before unlocking another rotation.",
        );
        return;
      }
      revealedSecrets[appId] = response.client_secret;
      if (!clearApplicationMutationLock("rotate", appId)) {
        updateSecretRotation(appId, { outcomeUnknown: true });
        error = t(
          "Secret rotation was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
        );
        return;
      }
      notification.success(t("toast.saved"));
    } catch (requestError) {
      if (!secretRotationTracker.isCurrent(operation)) return;
      if (rotationMayHaveCommitted || mutationOutcomeUnknown(requestError)) {
        recordApplicationMutationUnknown("rotate", appId);
        updateSecretRotation(appId, { outcomeUnknown: true });
        error = t(
          "Secret rotation outcome is unknown. Do not rotate again until an operator reconciles the credential.",
        );
      } else {
        clearApplicationMutationLock("rotate", appId);
        error = errorMessage(requestError);
      }
    } finally {
      if (secretRotationTracker.finish(operation)) {
        updateSecretRotation(appId, { pending: false });
      }
    }
  }

  async function handleDelete(id: string) {
    if (
      secretRotationTracker.isPending(id) ||
      applicationMutationLocked("delete", id) ||
      !mutationStorageReady
    )
      return;
    if (!(await confirm(t("Delete this application?")))) return;
    const operation = secretRotationTracker.begin(id, { action: "delete" });
    if (!operation) return;
    if (!stageApplicationMutation("delete", id)) {
      secretRotationTracker.finish(operation);
      return;
    }
    updateSecretRotation(id, { pending: true });
    error = null;
    let deletionMayHaveCommitted = false;
    try {
      try {
        await deleteApplication(id);
        deletionMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        deletionMayHaveCommitted = true;
      }
      if (!secretRotationTracker.isCurrent(operation)) return;
      const readBack = await readApplicationList();
      if (!secretRotationTracker.isCurrent(operation)) return;
      if (readBack.requestError) throw readBack.requestError;
      const stillPresent = readBack.applications.some(
        (application) => applicationIdentity(application) === id,
      );
      if (stillPresent || !applyApplicationList(readBack)) {
        recordApplicationMutationUnknown("delete", id);
        error = t(
          "Application deletion could not be verified. Reconcile the authoritative list before deleting again.",
        );
        return;
      }
      if (!clearApplicationMutationLock("delete", id)) {
        error = t(
          "Application deletion was verified but the reconciliation lock could not be cleared. Reconcile storage before trying again.",
        );
        return;
      }
      delete revealedSecrets[id];
      delete secretRotations[id];
      notification.success(t("toast.deleted"));
    } catch (requestError) {
      if (!secretRotationTracker.isCurrent(operation)) return;
      if (deletionMayHaveCommitted || mutationOutcomeUnknown(requestError)) {
        recordApplicationMutationUnknown("delete", id);
      } else {
        clearApplicationMutationLock("delete", id);
      }
      error = errorMessage(requestError);
    } finally {
      if (secretRotationTracker.finish(operation)) {
        updateSecretRotation(id, { pending: false });
      }
    }
  }

  let consumedCreateQuery = false;

  $effect(() => {
    syncQueryParams({
      q: applicationSearch.trim() || null,
      type: clientTypeFilter === "all" ? null : clientTypeFilter,
    });
  });

  $effect(() => {
    if (
      !consumedCreateQuery &&
      mutationStorageReady &&
      !applicationMutationLocked("create", "new") &&
      page.url.searchParams.get("create") === "1"
    ) {
      consumedCreateQuery = true;
      showCreate = true;
    }
  });

  onMount(() => {
    restoreApplicationMutationLocks();
    void load();
  });
</script>

<div class="mb-5 flex flex-wrap items-start justify-between gap-4">
  <ContentPageHeader
    title={t("Applications")}
    description={t("applications.subtitle")}
    headingLevel="h2"
  />
  <button
    onclick={() => (showCreate = true)}
    class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
  >
    {`+ ${t("New Application")}`}
  </button>
</div>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if mutationStorageError}
  <FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if applicationMutationLocked("create", "new")}
  <div
    class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    role="alert"
  >
    <p>
      {t(
        "A previous application creation has an unknown outcome. Reconcile the authoritative application list before creating again.",
      )}
    </p>
    <button
      onclick={() => acknowledgeApplicationMutation("create", "new")}
      class="mt-3 font-semibold text-amber-950 underline"
      >{t("I verified the list; allow another create")}</button
    >
  </div>
{/if}

<DetailDrawer
  open={showCreate}
  title={t("New Application")}
  description={t("applications.drawerDescription")}
  width="max-w-lg w-full"
  onClose={() => (showCreate = false)}
>
  <fieldset class="space-y-4" disabled={creating}>
    <div>
      <label
        for="app-name"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Name")}</label
      >
      <input
        id="app-name"
        bind:value={newApp.name}
        class="w-full rounded-lg border border-surface-300 px-3 py-2 text-sm"
        placeholder={t("My App")}
      />
    </div>
    <div>
      <label
        for="app-type"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Type")}</label
      >
      <select
        id="app-type"
        value={newApp.type}
        onchange={handleTypeChange}
        class="w-full rounded-lg border border-surface-300 px-3 py-2 text-sm"
      >
        <option value="web">{t("Web (Confidential)")}</option>
        <option value="spa">{t("SPA / Native (Public)")}</option>
      </select>
    </div>
    {#if newApp.type !== "spa"}
      <div>
        <label
          for="app-auth-method"
          class="mb-1 block text-sm font-medium text-surface-700"
          >{t("Token Endpoint Auth Method")}</label
        >
        <select
          id="app-auth-method"
          bind:value={newApp.token_endpoint_auth_method}
          class="w-full rounded-lg border border-surface-300 px-3 py-2 text-sm"
        >
          {#each CONFIDENTIAL_AUTH_METHODS as method (method)}
            <option value={method}>{authMethodLabel(method)}</option>
          {/each}
        </select>
        <p class="mt-2 text-xs text-surface-500">
          {t("Use")} <code>client_secret_post</code>
          {t(
            "for clients like Better Auth that send client credentials in the token request body.",
          )}
        </p>
      </div>
    {/if}
    <div>
      <label
        for="app-redirects"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Redirect URIs (comma-separated)")}</label
      >
      <input
        id="app-redirects"
        bind:value={newApp.redirect_uris}
        class="w-full rounded-lg border border-surface-300 px-3 py-2 text-sm"
        placeholder="http://localhost:3000/auth/callback"
      />
    </div>
    <div class="flex flex-wrap items-center justify-end gap-2 pt-2">
      <button
        type="button"
        onclick={() => (showCreate = false)}
        class="rounded-lg border border-surface-300 px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
        >{t("Cancel")}</button
      >
      <button
        disabled={creating ||
          !mutationStorageReady ||
          applicationMutationLocked("create", "new") ||
          !newApp.name.trim()}
        onclick={handleCreate}
        class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >{creating ? t("Loading...") : t("Create")}</button
      >
    </div>
  </fieldset>
</DetailDrawer>

{#if !loading && applications.length > 0}
  <div class="mb-4">
    <FilterToolbar
      bind:query={applicationSearch}
      placeholder={t("applications.searchPlaceholder")}
      clearLabel={t("audit.clearFilters")}
      advancedLabel={t("common.filters")}
      {activeFilterCount}
    >
      {#snippet filters()}
        <select
          bind:value={clientTypeFilter}
          aria-label={t("Type")}
          class="h-9 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-800"
        >
          <option value="all">{t("applications.filterTypeAll")}</option>
          <option value="confidential">{t("applications.filterTypeConfidential")}</option>
          <option value="public">{t("applications.filterTypePublic")}</option>
        </select>
        <select
          bind:value={ownershipFilter}
          aria-label={t("applications.filterOwnership")}
          class="h-9 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-800"
        >
          <option value="all">{t("applications.filterOwnershipAll")}</option>
          <option value="first_party">{t("applications.filterOwnershipFirstParty")}</option>
          <option value="third_party">{t("applications.filterOwnershipThirdParty")}</option>
        </select>
      {/snippet}
    </FilterToolbar>
  </div>
  {#if appsWithRedirectRiskCount > 0}
    <FeedbackNotice
      tone="warning"
      message={t("applications.redirectRiskSummary", { count: String(appsWithRedirectRiskCount) })}
      class="mb-4"
    />
  {/if}
{/if}

{#if loading}
  <div class="space-y-3 rounded-xl border border-surface-200 bg-white p-6" aria-busy="true">
    <div class="h-5 w-40 animate-pulse rounded bg-surface-100"></div>
    <div class="h-12 animate-pulse rounded bg-surface-100"></div>
    <div class="h-12 animate-pulse rounded bg-surface-100"></div>
  </div>
{:else if applications.length === 0}
  <EmptyState
    title={t("No applications yet")}
    description={t('Click "New Application" to register your first app')}
    class="rounded-xl border border-surface-200 bg-surface-50 p-8"
  >
    {#snippet extra()}
      <button
        type="button"
        onclick={() => (showCreate = true)}
        class="rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
      >
        {`+ ${t("New Application")}`}
      </button>
    {/snippet}
  </EmptyState>
{:else if filteredApplications.length === 0}
  <EmptyState
    title={t("applications.noMatches")}
    class="rounded-xl border border-surface-200 bg-surface-50 p-8"
  >
    {#snippet extra()}
      <button
        type="button"
        onclick={() => {
          applicationSearch = "";
          clientTypeFilter = "all";
        }}
        class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50"
      >
        {t("audit.clearFilters")}
      </button>
    {/snippet}
  </EmptyState>
{:else}
  <DataTableShell
    caption={t("applications.tableCaption")}
    count={filteredApplications.length}
    stickyActions
  >
    <table class="min-w-[60rem] w-full text-sm">
      <thead class="border-b border-surface-200 bg-surface-50">
        <tr>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("applications.columnName")}
          </th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("applications.columnType")}
          </th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("applications.columnRedirects")}
          </th>
          <th class="min-w-[16rem] whitespace-nowrap px-4 py-3 text-right font-medium text-surface-600">
            {t("applications.columnActions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each filteredApplications as app (app.client_id)}
          {@const redirectUris = app.redirect_uris || []}
          <tr class="border-b border-surface-100 hover:bg-surface-50/70">
            <td class="px-4 py-3.5 align-top">
              <a
                href={resolve(
                  `/applications/${encodeURIComponent(app.client_id)}/settings`,
                )}
                class="font-semibold text-surface-900 transition-colors hover:text-brand-600"
              >
                {app.client_name || app.client_id}
              </a>
              <div class="mt-1 flex items-center gap-1.5 font-mono text-xs text-surface-500">
                <span class="truncate" title={app.client_id}>{app.client_id}</span>
                <CopyButton value={app.client_id} description={t("Client ID")} />
              </div>
            </td>
            <td class="px-4 py-3.5 align-top">
              <div class="flex flex-col items-start gap-1">
                <StatusPill
                  tone={app.client_type === "public" ? "info" : "neutral"}
                  label={formatClientType(app.client_type)}
                />
                <span class="text-xs text-surface-500">
                  {authMethodLabel(app.token_endpoint_auth_method)}
                </span>
              </div>
            </td>
            <td class="max-w-[20rem] px-4 py-3.5 align-top">
              {#if redirectUris.length === 0}
                <span class="text-xs text-surface-400">-</span>
              {:else}
                <div class="flex flex-wrap items-center gap-1.5">
                  {#each redirectUris.slice(0, 2) as uri (uri)}
                    <code
                      class="max-w-[16rem] truncate rounded bg-surface-100 px-2 py-0.5 font-mono text-xs text-brand-700"
                      title={uri}
                    >
                      {uri}
                    </code>
                  {/each}
                  {#if redirectUris.length > 2}
                    <span class="rounded bg-surface-100 px-1.5 py-0.5 text-[11px] font-medium text-surface-600">
                      +{redirectUris.length - 2}
                    </span>
                  {/if}
                  {#if redirectRiskForApp(app)}
                    {@const riskTone = redirectRiskForApp(app) === "danger" ? "danger" : "warning"}
                    <StatusPill tone={riskTone} label={t("applications.redirectRiskBadge")} />
                  {/if}
                </div>
              {/if}
            </td>
            <td class="min-w-[16rem] whitespace-nowrap px-4 py-3.5 text-right align-top">
              <div class="inline-flex items-center gap-2">
                <a
                  href={resolve(
                    `/applications/${encodeURIComponent(app.client_id)}/settings`,
                  )}
                  class="rounded-lg border border-surface-300 px-2.5 py-1 text-xs font-semibold text-surface-700 hover:bg-surface-50"
                  >{t("View")}</a
                >
                <a
                  href={resolve(
                    `/audit-logs?resource_type=application&resource_id=${encodeURIComponent(app.client_id)}`,
                  )}
                  class="rounded-lg border border-surface-200 px-2.5 py-1 text-xs font-medium text-surface-600 hover:bg-surface-50"
                  >{t("applications.auditLogs")}</a
                >
                {#if app.client_type !== "public"}
                  <button
                    onclick={() => handleRotateSecret(app.client_id)}
                    disabled={secretRotationState(app.client_id).pending ||
                      applicationRowBlocked(app.client_id)}
                    class="rounded-lg border border-brand-200 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >{secretRotationState(app.client_id).pending
                      ? t("Loading...")
                      : t("application.secret.rotate")}</button
                  >
                {/if}
                <button
                  onclick={() => handleDelete(app.client_id)}
                  disabled={secretRotationState(app.client_id).pending ||
                    applicationRowBlocked(app.client_id)}
                  class="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >{t("Delete")}</button
                >
              </div>
            </td>
          </tr>
          {#if revealedSecrets[app.client_id] || secretRotationState(app.client_id).outcomeUnknown || applicationMutationLocked("delete", app.client_id)}
            <tr class="border-b border-surface-100 bg-amber-50/40">
              <td colspan="4" class="px-4 py-3">
                {#if revealedSecrets[app.client_id]}
                  <OneTimeSecret secret={revealedSecrets[app.client_id] || ""} />
                {/if}
                {#if secretRotationState(app.client_id).outcomeUnknown}
                  <div
                    class="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
                    role="alert"
                  >
                    {t(
                      "Secret rotation outcome is unknown. Do not rotate again. Verify the client credential with the token endpoint or contact an operator; this block survives reload.",
                    )}
                    <button
                      onclick={() =>
                        acknowledgeApplicationMutation("rotate", app.client_id)}
                      class="mt-2 block font-semibold underline"
                      >{t("I verified the credential; allow another rotation")}</button
                    >
                  </div>
                {/if}
                {#if applicationMutationLocked("delete", app.client_id)}
                  <div
                    class="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
                    role="alert"
                  >
                    <p>
                      {t(
                        "Application deletion outcome is unknown. Reconcile the authoritative list before deleting again.",
                      )}
                    </p>
                    <button
                      onclick={() =>
                        acknowledgeApplicationMutation("delete", app.client_id)}
                      class="mt-2 font-semibold underline"
                      >{t("I verified the application; allow another delete")}</button
                    >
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
