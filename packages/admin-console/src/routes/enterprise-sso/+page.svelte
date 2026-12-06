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
  import type { ConnectorView, EnterpriseSsoView, DurableMutationLocks, CollectionPayload } from "#lib/management-view-types.js";
  import { decodeSchema, Type } from "@supauth/shared";
  import { onMount } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import { t } from "#lib/i18n.js";
  import { readQueryParam, syncQueryParams } from "#lib/url-query-sync.js";
  import { createDurableMutationLockStore } from "#lib/mutation-reconciliation.js";
  import {
    completeCollectionItems,
    createKeyedSingleFlightTracker,
    createLatestRequestTracker,
    mutationOutcomeUnknown,
    errorMessage,
  } from "#lib/resource-page.js";
  import {
    listEnterpriseSSOConfigs,
    createEnterpriseSSOConfig,
    listConnectors,
  } from "#lib/api/client.js";

  let configs = $state<EnterpriseSsoView[]>([]);
  let enterpriseConnectors = $state<ConnectorView[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let showCreate = $state(false);
  let creating = $state(false);
  let ssoSearch = $state(readQueryParam("q") ?? "");
  $effect(() => {
    syncQueryParams({ q: ssoSearch.trim() || null });
  });
  const filteredConfigs = $derived(
    configs.filter((config) => {
      const term = ssoSearch.trim().toLowerCase();
      if (!term) return true;
      const haystack = [
        config.id,
        config.connectorId,
        config.connector_id,
        config.ssoProtocol,
        config.sso_protocol,
        ...(config.domains || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    }),
  );
  let mutationLocks = $state<DurableMutationLocks<"create">>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  const createOperations = createKeyedSingleFlightTracker();
  const listRequests = createLatestRequestTracker();
  const createLock = {
    action: "create",
    ownerId: "enterprise-sso",
    targetId: "new",
  } as const;
  const mutationLockStore = createDurableMutationLockStore({
    storageKey: "supaoauth.admin.enterprise-sso-mutation-locks.v1",
    allowedActions: ["create"],
    storageProvider: () => globalThis.localStorage,
  });
  let createOutcomeUnknown = $derived(
    mutationLockStore.isLocked(mutationLocks, createLock),
  );
  let form = $state(newEnterpriseSsoForm());

  function newEnterpriseSsoForm() {
    return {
      connector_id: "",
      domains: "",
      sso_protocol: "oidc",
      jit_provisioning: true,
      org_membership_mapping: "{}",
      role_mapping: "{}",
    };
  }

  function connectorRecordId(connector: ConnectorView) {
    return connector.connector_record_id || connector._meta?.id || "";
  }

  function connectorProtocol(connector: ConnectorView) {
    return connector.runtime_kind === "saml" ? "saml" : "oidc";
  }

  function completeEnterpriseConnectors(response: CollectionPayload<ConnectorView>) {
    return completeCollectionItems(response).filter(
      (connector) =>
        connector.enabled === true &&
        (connector.category || connector.type) === "enterprise_sso" &&
        ["custom_oidc", "saml"].includes(connector.runtime_kind || "") &&
        connectorRecordId(connector),
    );
  }

  function selectConnector(connectorRecordIdValue: string) {
    form.connector_id = connectorRecordIdValue;
    const connector = enterpriseConnectors.find(
      (candidate) => connectorRecordId(candidate) === connectorRecordIdValue,
    );
    form.sso_protocol = connector ? connectorProtocol(connector) : "oidc";
  }

  function configIdentity(config: EnterpriseSsoView | null) {
    return typeof config?.id === "string" ? config.id : "";
  }

  function mutationStorageFailure() {
    mutationStorageReady = false;
    mutationStorageError = t("mutation.storageUnavailable", {
      resource: t("Enterprise SSO"),
    });
  }

  function updateMutationLocks(lockCommand: () => DurableMutationLocks<"create">) {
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

  function stageCreateLock() {
    return updateMutationLocks(() =>
      mutationLockStore.stage(mutationLocks, createLock),
    );
  }

  function clearCreateLock() {
    return updateMutationLocks(() =>
      mutationLockStore.clear(mutationLocks, createLock),
    );
  }

  function mappingRecord(serializedMapping: string, fieldLabel: string) {
    try {
      const mapping: unknown = JSON.parse(serializedMapping || "{}");
      if (mapping && typeof mapping === "object" && !Array.isArray(mapping)) {
        return decodeSchema(Type.Record(Type.String(), Type.String()), mapping);
      }
    } catch {
      // 统一由下方本地化错误说明处理，避免显示浏览器原始 JSON 异常。
    }
    throw new Error(t("{field} must be a valid JSON object.", { field: fieldLabel }));
  }

  function createDraft() {
    return {
      connector_id: form.connector_id,
      domains: form.domains
        .split(",")
        .map((domain) => domain.trim())
        .filter(Boolean),
      sso_protocol: form.sso_protocol,
      jit_provisioning: form.jit_provisioning,
      org_membership_mapping: mappingRecord(
        form.org_membership_mapping,
        t("Org Mapping JSON"),
      ),
      role_mapping: mappingRecord(
        form.role_mapping,
        t("Role Mapping JSON"),
      ),
    };
  }

  function startCreate() {
    error = null;
    showCreate = true;
  }

  function cancelCreate() {
    form = newEnterpriseSsoForm();
    error = null;
    showCreate = false;
  }

  function enterpriseSsoCreationFailure(requestError: unknown) {
    if (typeof requestError === "object" && requestError !== null && "statusCode" in requestError && requestError.statusCode === 400) {
      return t("Enterprise SSO settings are invalid. Check the connector and mappings, then try again.");
    }
    return t("Enterprise SSO creation failed. Verify the connector runtime and try again.");
  }

  function completeConfigList(response: CollectionPayload<EnterpriseSsoView>) {
    const listedConfigs = completeCollectionItems(response);
    if (listedConfigs.every((config) => configIdentity(config))) return listedConfigs;
    throw new Error("Management API returned an SSO config without an identity");
  }

  async function readConfigList() {
    const request = listRequests.begin("enterprise-sso");
    try {
      const response = await listEnterpriseSSOConfigs();
      return { request, configs: completeConfigList(response), requestError: null };
    } catch (requestError) {
      return { request, configs: [], requestError };
    }
  }

  function applyConfigList(readBack: Awaited<ReturnType<typeof readConfigList>>) {
    if (!listRequests.isCurrent(readBack.request)) return false;
    if (readBack.requestError) throw readBack.requestError;
    configs = readBack.configs;
    return true;
  }

  async function load() {
    loading = true;
    error = null;
    try {
      const [readBack, connectorResponse] = await Promise.all([
        readConfigList(),
        listConnectors(),
      ]);
      enterpriseConnectors = completeEnterpriseConnectors(connectorResponse);
      if (applyConfigList(readBack)) loading = false;
    } catch (requestError) {
      error = errorMessage(requestError);
      loading = false;
    }
  }

  async function handleCreate() {
    if (creating || !mutationStorageReady || createOutcomeUnknown) return;
    const operation = createOperations.begin("create");
    if (!operation) return;
    creating = true;
    error = null;
    let creationMayHaveCommitted = false;
    try {
      const draft = createDraft();
      const beforeReadBack = await readConfigList();
      if (!createOperations.isCurrent(operation)) return;
      if (!listRequests.isCurrent(beforeReadBack.request)) return;
      if (beforeReadBack.requestError) throw beforeReadBack.requestError;
      const beforeIds = new Set(beforeReadBack.configs.map(configIdentity));
      if (!stageCreateLock()) return;
      let response = null;
      try {
        response = await createEnterpriseSSOConfig(draft);
        creationMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        creationMayHaveCommitted = true;
      }
      const readBack = await readConfigList();
      if (!createOperations.isCurrent(operation)) return;
      if (readBack.requestError) throw readBack.requestError;
      const responseId = configIdentity(response);
      const created = readBack.configs.find(
        (config) =>
          !beforeIds.has(configIdentity(config)) &&
          (!responseId || configIdentity(config) === responseId) &&
          (config.connectorId || config.connector_id) === draft.connector_id,
      );
      if (!created || !applyConfigList(readBack)) {
        error = t(
          "Enterprise SSO creation could not be reconciled. Verify the authoritative list before creating again.",
        );
        return;
      }
      if (!clearCreateLock()) return;
      form = newEnterpriseSsoForm();
      showCreate = false;
      notification.success(t("toast.created"));
    } catch (requestError) {
      if (!createOperations.isCurrent(operation)) return;
      if (creationMayHaveCommitted) {
        error = t(
          "Enterprise SSO creation outcome is unknown. Reconcile the authoritative list before trying again.",
        );
      } else {
        clearCreateLock();
        error = enterpriseSsoCreationFailure(requestError);
      }
    } finally {
      if (createOperations.finish(operation)) creating = false;
    }
  }

  async function acknowledgeUnknownCreate() {
    if (!(await confirm(t("I have reconciled the authoritative SSO configuration list.")))) {
      return;
    }
    if (!(await confirm(t("Allow another enterprise SSO configuration create?")))) return;
    clearCreateLock();
  }

  onMount(() => {
    restoreMutationLocks();
    void load();
  });
</script>

<div class="mb-5 flex flex-wrap items-start justify-between gap-4">
  <ContentPageHeader
    title={t("Enterprise SSO")}
    description={t("sso.subtitle")}
    headingLevel="h2"
  />
  {#if !showCreate}
    <button
      onclick={startCreate}
      class="shrink-0 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
    >
      + {t("New SSO")}
    </button>
  {/if}
</div>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if mutationStorageError}
  <FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if createOutcomeUnknown}
  <div
    class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    role="alert"
  >
    <p>
      {t(
        "Enterprise SSO creation has an unknown outcome. Reconcile the authoritative list before creating again.",
      )}
    </p>
    <button
      onclick={acknowledgeUnknownCreate}
      class="mt-3 font-semibold underline"
      >{t("I verified the list; allow another create")}</button
    >
  </div>
{/if}

<DetailDrawer
  open={showCreate}
  title={t("New SSO")}
  description={t("sso.subtitle")}
  width="max-w-xl w-full"
  onClose={cancelCreate}
>
  <fieldset
    class="space-y-4 border-0 p-0"
    disabled={creating}
  >
    <div>
      <label
        for="connector-id"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Enterprise Connector")}</label
      >
      <select
        id="connector-id"
        value={form.connector_id}
        onchange={(event) => selectConnector(event.currentTarget.value)}
        class="w-full rounded-lg border border-surface-300 px-3 py-2 text-sm"
      >
        <option value="">{t("Select an enabled enterprise connector...")}</option>
        {#each enterpriseConnectors as connector (connectorRecordId(connector))}
          <option value={connectorRecordId(connector)}>
            {connector.name || connector.id} · {connectorProtocol(connector).toUpperCase()}
          </option>
        {/each}
      </select>
      {#if enterpriseConnectors.length === 0}
        <p class="mt-2 text-sm text-amber-700">
          {t("Create and enable an enterprise connector before adding SSO domain routing.")}
        </p>
      {/if}
    </div>
    <div>
      <label
        for="domains"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Domains")}</label
      >
      <input
        id="domains"
        bind:value={form.domains}
        class="w-full rounded-lg border border-surface-300 px-3 py-2 text-sm"
        placeholder="example.com, company.com"
      />
    </div>
    <div class="grid grid-cols-2 gap-4">
      <div>
        <label
          for="protocol"
          class="mb-1 block text-sm font-medium text-surface-700"
          >{t("Protocol")}</label
        >
        <select
          id="protocol"
          value={form.sso_protocol}
          disabled
          class="w-full rounded-lg border border-surface-300 bg-surface-50 px-3 py-2 text-sm"
        >
          <option value="oidc">OIDC</option>
          <option value="saml">SAML</option>
        </select>
      </div>
      <label class="mt-7 flex items-center gap-2 text-sm text-surface-700">
        <input type="checkbox" bind:checked={form.jit_provisioning} />
        {t("JIT provisioning")}
      </label>
    </div>
    <div>
      <label
        for="org-map"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Org Mapping JSON")}</label
      >
      <textarea
        id="org-map"
        bind:value={form.org_membership_mapping}
        class="h-20 w-full rounded-lg border border-surface-300 px-3 py-2 font-mono text-sm"
      ></textarea>
    </div>
    <div>
      <label
        for="role-map"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Role Mapping JSON")}</label
      >
      <textarea
        id="role-map"
        bind:value={form.role_mapping}
        class="h-20 w-full rounded-lg border border-surface-300 px-3 py-2 font-mono text-sm"
      ></textarea>
    </div>
    <p class="text-sm text-surface-500">
      {t("Organization and role mappings are saved only; the runtime JIT flow does not apply them yet.")}
    </p>
    <div class="flex items-center justify-end gap-3 border-t border-surface-200 pt-4">
      <button
        type="button"
        onclick={cancelCreate}
        class="rounded-lg border border-surface-300 bg-white px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
      >
        {t("Cancel")}
      </button>
      <button
        disabled={creating ||
          !mutationStorageReady ||
          createOutcomeUnknown ||
          !form.connector_id.trim()}
        onclick={handleCreate}
        class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
        >{creating ? t("Loading...") : t("Create")}</button
      >
    </div>
  </fieldset>
</DetailDrawer>

{#if !loading && configs.length > 0}
  <div class="mb-4">
    <FilterToolbar
      bind:query={ssoSearch}
      placeholder={t("sso.searchPlaceholder")}
      clearLabel={t("audit.clearFilters")}
    />
  </div>
{/if}

{#if loading}
  <div class="space-y-3 rounded-xl border border-surface-200 bg-white p-6" aria-busy="true">
    <div class="h-5 w-44 animate-pulse rounded bg-surface-100"></div>
    <div class="h-12 animate-pulse rounded bg-surface-100"></div>
  </div>
{:else if configs.length === 0}
  <EmptyState
    title={t("No enterprise SSO configuration")}
    class="rounded-xl border border-surface-200 bg-surface-50 p-8"
  >
    {#snippet extra()}
      <button
        type="button"
        onclick={startCreate}
        class="rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
      >
        + {t("New SSO")}
      </button>
    {/snippet}
  </EmptyState>
{:else if filteredConfigs.length === 0}
  <EmptyState
    title={t("sso.searchPlaceholder")}
    class="rounded-xl border border-surface-200 bg-surface-50 p-8"
  >
    {#snippet extra()}
      <button
        type="button"
        onclick={() => (ssoSearch = "")}
        class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50"
      >
        {t("audit.clearFilters")}
      </button>
    {/snippet}
  </EmptyState>
{:else}
  <DataTableShell
    caption={t("sso.tableCaption")}
    count={filteredConfigs.length}
    stickyActions
  >
    <table class="min-w-[54rem] w-full text-sm">
      <thead class="border-b border-surface-200 bg-surface-50">
        <tr>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("Enterprise Connector")}
          </th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("Domains")}
          </th>
          <th class="px-4 py-3 text-left font-medium text-surface-600">
            {t("Protocol")} / JIT
          </th>
          <th class="min-w-[11rem] whitespace-nowrap px-4 py-3 text-right font-medium text-surface-600">
            {t("Actions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each filteredConfigs as config (config.id)}
          {@const jitOn = Boolean(config.jitProvisioning ?? config.jit_provisioning)}
          <tr class="border-b border-surface-100 hover:bg-surface-50/70">
            <td class="px-4 py-3.5 align-top">
              <a
                href={resolve(
                  `/enterprise-sso/${encodeURIComponent(config.id)}/connection`,
                )}
                class="font-mono text-sm font-semibold text-surface-900 hover:text-brand-700"
                >{config.connectorId || config.connector_id}</a
              >
              <div class="mt-1 flex items-center gap-1.5 font-mono text-xs text-surface-400">
                <span class="truncate">{config.id}</span>
                <CopyButton value={config.id} description={t("ID")} />
              </div>
            </td>
            <td class="px-4 py-3.5 align-top text-sm text-surface-600">
              {(config.domains || []).join(", ") || "-"}
            </td>
            <td class="px-4 py-3.5 align-top">
              <div class="flex flex-wrap items-center gap-2">
                <StatusPill
                  tone="info"
                  label={String(config.ssoProtocol || config.sso_protocol || "oidc").toUpperCase()}
                />
                <StatusPill
                  tone={jitOn ? "success" : "neutral"}
                  label={`JIT: ${jitOn ? t("enabled") : t("disabled")}`}
                />
              </div>
            </td>
            <td class="min-w-[11rem] whitespace-nowrap px-4 py-3.5 text-right align-top">
              <div class="inline-flex items-center gap-2">
                <a
                  href={resolve(
                    `/enterprise-sso/${encodeURIComponent(config.id)}/connection`,
                  )}
                  class="rounded-lg border border-surface-300 px-2.5 py-1 text-xs font-semibold text-surface-700 hover:bg-surface-50"
                  >{t("View")}</a
                >
                <a
                  href={resolve(
                    `/audit-logs?resource_type=enterprise_sso&resource_id=${encodeURIComponent(config.id)}`,
                  )}
                  class="rounded-lg border border-surface-200 px-2.5 py-1 text-xs font-medium text-surface-600 hover:bg-surface-50"
                  >{t("sso.auditLogs")}</a
                >
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </DataTableShell>
{/if}
