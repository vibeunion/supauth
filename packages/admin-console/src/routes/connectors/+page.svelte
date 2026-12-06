<script lang="ts">
  import DetailDrawer from '@svadmin/ui/components/DetailDrawer.svelte';
  import EmptyState from '@svadmin/ui/components/EmptyState.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import FilterToolbar from '@svadmin/ui/components/content/FilterToolbar.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { notification } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { ConnectorView, ConnectorFactoryView, DurableMutationLocks, CollectionPayload, KeyedOperation } from "#lib/management-view-types.js";
  import { adminEndpoints, decodeSchema, Type } from "@supauth/shared";
  import { onMount } from "svelte";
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
    createConnectorFromFactory,
    getConnector,
    listConnectors,
    updateConnector,
    testConnector,
    listConnectorFactories,
  } from "#lib/api/client.js";

  let connectors = $state<ConnectorView[]>([]);
  let factories = $state<ConnectorFactoryView[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let testing = $state<string | null>(null);
  let runtimeCheckStatus = $state<{ tone: "success" | "error"; message: string } | null>(null);
  let selectedFactory = $state<ConnectorFactoryView | null>(null);
  let factoryForm = $state<Record<string, string>>({});
  let creatingFactory = $state(false);
  const initialConnectorStatus = readQueryParam("status");
  let connectorSearch = $state(readQueryParam("q") ?? "");
  let connectorStatusFilter = $state<"all" | "enabled" | "disabled">(
    initialConnectorStatus === "enabled" || initialConnectorStatus === "disabled"
      ? initialConnectorStatus
      : "all",
  );
  $effect(() => {
    syncQueryParams({
      q: connectorSearch.trim() || null,
      status: connectorStatusFilter === "all" ? null : connectorStatusFilter,
    });
  });
  const activeConnectorFilterCount = $derived(connectorStatusFilter === "all" ? 0 : 1);
  const filteredConnectors = $derived(
    connectors.filter((connector) => {
      if (connectorStatusFilter === "enabled" && !connector.enabled) return false;
      if (connectorStatusFilter === "disabled" && connector.enabled) return false;
      const term = connectorSearch.trim().toLowerCase();
      if (!term) return true;
      return `${connector.id} ${connector.name || ""} ${connectorDisplayName(connector.id)}`
        .toLowerCase()
        .includes(term);
    }),
  );
  type ConnectorLocks = DurableMutationLocks<"create" | "toggle">;
  let mutationLocks = $state<ConnectorLocks>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  const connectorListRequests = createLatestRequestTracker();
  const factoryCreateOperations = createKeyedSingleFlightTracker();
  const connectorToggleOperations = createKeyedSingleFlightTracker();
  const factoryCreateLock = {
    action: "create",
    ownerId: "connectors",
    targetId: "new",
  } as const;
  const connectorMutationLockStore = createDurableMutationLockStore({
    storageKey: "supaoauth.admin.connector-factory-mutation-locks.v1",
    allowedActions: ["create", "toggle"],
    storageProvider: () => globalThis.localStorage,
  });
  let factoryCreateOutcomeUnknown = $derived(
    connectorMutationLockStore.isLocked(mutationLocks, factoryCreateLock),
  );
  let connectorToggleOutcomeUnknown = $derived(
    Object.values(mutationLocks).some((lock) => lock.action === "toggle"),
  );

  const chinaConnectors = [
    "wechat",
    "wechat_miniprogram",
    "wechat_mp",
    "qq",
    "weibo",
    "alipay",
    "dingtalk",
    "douyin",
    "baidu",
    "huawei",
    "xiaomi",
    "kuaishou",
    "bilibili",
  ];

  // Map raw connector IDs to localized brand names for display.
  const connectorBrandMap: Record<string, string> = {
    wechat: "connector.brand.wechat",
    wechat_miniprogram: "connector.brand.wechat_miniprogram",
    wechat_mp: "connector.brand.wechat_mp",
    qq: "connector.brand.qq",
    weibo: "connector.brand.weibo",
    alipay: "connector.brand.alipay",
    dingtalk: "connector.brand.dingtalk",
    douyin: "connector.brand.douyin",
    baidu: "connector.brand.baidu",
    huawei: "connector.brand.huawei",
    xiaomi: "connector.brand.xiaomi",
    kuaishou: "connector.brand.kuaishou",
    bilibili: "connector.brand.bilibili",
  };

  function connectorDisplayName(connectorId: string) {
    const key = connectorBrandMap[connectorId];
    return key ? t(key) : connectorId;
  }

  // Map raw factory field names to localized labels.
  const factoryFieldLabelMap: Record<string, string> = {
    name: "connector.field.name",
    domains: "connector.field.domains",
    metadata_url: "connector.field.metadata_url",
    metadata_xml: "connector.field.metadata_xml",
    name_id_format: "connector.field.name_id_format",
    client_id: "connector.field.client_id",
    client_secret: "connector.field.client_secret",
    scopes: "connector.field.scopes",
    redirect_uri: "connector.field.redirect_uri",
    issuer: "connector.field.issuer",
  };

  function factoryFieldLabel(fieldName: string) {
    const key = factoryFieldLabelMap[fieldName];
    return key ? t(key) : fieldName;
  }

  function factoryFieldIssue(factory: ConnectorFactoryView, fieldName: string) {
    const conflictingGroup = (factorySchema(factory).one_of || []).find(
      (group) =>
        group.includes(fieldName) &&
        group.filter((candidate) => String(factoryForm[candidate] || "").trim())
          .length > 1,
    );
    return conflictingGroup ? t("connector.metadataExclusiveError") : null;
  }

  function connectorRecordId(connector: ConnectorView | null) {
    return typeof connector?.connector_record_id === "string"
      ? connector.connector_record_id
      : "";
  }

  function completeConnectorList(response: CollectionPayload<ConnectorView>) {
    const listedConnectors = completeCollectionItems(response);
    if (listedConnectors.every((connector) => typeof connector?.id === "string")) {
      return listedConnectors;
    }
    throw new Error("Management API returned a connector without an identity");
  }

  async function readConnectorList() {
    const request = connectorListRequests.begin("connectors");
    try {
      const response = await listConnectors();
      return { request, connectors: completeConnectorList(response), requestError: null };
    } catch (requestError) {
      return { request, connectors: [], requestError };
    }
  }

  function applyConnectorList(readBack: Awaited<ReturnType<typeof readConnectorList>>) {
    if (!connectorListRequests.isCurrent(readBack.request)) return false;
    if (readBack.requestError) throw readBack.requestError;
    connectors = readBack.connectors;
    return true;
  }

  async function load() {
    loading = true;
    error = null;
    try {
      const [readBack, factoryResponse] = await Promise.all([
        readConnectorList(),
        listConnectorFactories(),
      ]);
      if (!applyConnectorList(readBack)) return;
      factories = completeCollectionItems<ConnectorFactoryView>(factoryResponse);
      await reconcilePersistedToggleLocks();
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      loading = false;
    }
  }

  function connectorToggleLock(connectorId: string) {
    return { action: "toggle" as const, ownerId: "connectors", targetId: connectorId };
  }

  function connectorToggleLocked(connectorId: string) {
    return connectorMutationLockStore.isLocked(
      mutationLocks,
      connectorToggleLock(connectorId),
    );
  }

  function connectorTogglePending(connectorId: string) {
    return connectorToggleOperations.isPending(connectorId);
  }

  function connectorConfigurationRequired(connector: ConnectorView) {
    return connector?.runtime_kind === "builtin_oauth" &&
      connector?.configuration_required === true;
  }

  function stageConnectorToggleLock(connectorId: string) {
    return updateMutationLocks(() =>
      connectorMutationLockStore.stage(
        mutationLocks,
        connectorToggleLock(connectorId),
      ),
    );
  }

  function clearConnectorToggleLock(connectorId: string) {
    return updateMutationLocks(() =>
      connectorMutationLockStore.clear(
        mutationLocks,
        connectorToggleLock(connectorId),
      ),
    );
  }

  async function submitConnectorToggle(connectorId: string, enabled: boolean) {
    try {
      await updateConnector(connectorId, { enabled });
    } catch (requestError) {
      if (typeof requestError === "object" && requestError !== null && "code" in requestError && requestError.code === "connector_update_outcome_unknown") {
        throw requestError;
      }
      if (!mutationOutcomeUnknown(requestError)) throw requestError;
    }
  }

  function connectorToggleFailure(requestError: unknown) {
    if (typeof requestError === "object" && requestError !== null && "code" in requestError && requestError.code === "connector_configuration_required") {
      return t("connector.configurationRequired");
    }
    if (typeof requestError === "object" && requestError !== null && "statusCode" in requestError && requestError.statusCode === 400) {
      return t("Connector status update was rejected. Refresh and review the connector settings.");
    }
    return t("Connector status update failed. Verify the authentication runtime and try again.");
  }

  async function reconcileSubmittedToggle(connectorId: string, expectedEnabled: boolean, operation: KeyedOperation<string, null>) {
    const readBack = await readConnectorList();
    if (!connectorToggleOperations.isCurrent(operation)) return;
    if (readBack.requestError) throw readBack.requestError;
    const updated = readBack.connectors.find((entry) => entry.id === connectorId);
    if (updated?.enabled !== expectedEnabled || !applyConnectorList(readBack)) {
      throw new Error("Connector status update did not match authoritative readback");
    }
    if (!clearConnectorToggleLock(connectorId)) {
      throw new Error("Connector status reconciliation lock could not be cleared");
    }
  }

  function reportConnectorToggleFailure(connectorId: string, submitted: boolean, requestError: unknown) {
    const updateMayHaveCommitted = submitted || mutationOutcomeUnknown(requestError);
    if (!updateMayHaveCommitted) clearConnectorToggleLock(connectorId);
    error = updateMayHaveCommitted
      ? t("Connector status update could not be verified. Reconcile the authoritative state before toggling again.")
      : connectorToggleFailure(requestError);
  }

  async function handleToggle(connector: ConnectorView) {
    if (!mutationStorageReady || connectorToggleLocked(connector.id)) return;
    if (!connector.enabled && connectorConfigurationRequired(connector)) {
      error = t("connector.configurationRequired");
      return;
    }
    const operation = connectorToggleOperations.begin(connector.id);
    if (!operation) return;
    if (!stageConnectorToggleLock(connector.id)) {
      connectorToggleOperations.finish(operation);
      return;
    }
    const expectedEnabled = !connector.enabled;
    let submitted = false;
    try {
      await submitConnectorToggle(connector.id, expectedEnabled);
      submitted = true;
      await reconcileSubmittedToggle(connector.id, expectedEnabled, operation);
      if (connectorToggleOperations.isCurrent(operation)) {
        notification.success(t("toast.updated"));
      }
    } catch (requestError) {
      if (!connectorToggleOperations.isCurrent(operation)) return;
      reportConnectorToggleFailure(connector.id, submitted, requestError);
    } finally {
      connectorToggleOperations.finish(operation);
    }
  }

  async function handleTest(connectorId: string) {
    testing = connectorId;
    runtimeCheckStatus = null;
    try {
      await testConnector(connectorId);
      runtimeCheckStatus = {
        tone: "success",
        message: t("Connector runtime configuration check passed."),
      };
    } catch (requestError) {
      runtimeCheckStatus = {
        tone: "error",
        message: typeof requestError === "object" && requestError !== null && "statusCode" in requestError && requestError.statusCode === 404
          ? t("Connector runtime check is unavailable. Ask an administrator to verify the runtime route.")
          : t("Connector runtime configuration check failed. Verify the provider settings and try again."),
      };
    }
    testing = null;
  }

  const factoryConfigSchema = Type.Object({
    required: Type.Optional(Type.Array(Type.String())),
    secret_fields: Type.Optional(Type.Array(Type.String())),
    optional: Type.Optional(Type.Array(Type.String())),
    one_of: Type.Optional(Type.Array(Type.Array(Type.String()))),
    notes: Type.Optional(Type.String()),
  });

  function factorySchema(factory: ConnectorFactoryView | null) {
    return decodeSchema(factoryConfigSchema, factory?.configSchema || factory?.config_schema || {});
  }

  function factoryFields(factory: ConnectorFactoryView | null) {
    const schema = factorySchema(factory);
    return [
      ...new Set([
        ...(schema.required || []),
        ...(schema.secret_fields || []),
        ...(schema.optional || []),
        ...(schema.one_of || []).flat(),
      ]),
    ];
  }

  function configureFactory(factory: ConnectorFactoryView) {
    error = null;
    selectedFactory = factory;
    factoryForm = Object.fromEntries(
      factoryFields(factory).map((fieldName) => [fieldName, ""]),
    );
  }

  function cancelFactoryConfiguration() {
    selectedFactory = null;
    factoryForm = {};
    error = null;
  }

  function updateMutationLocks(lockCommand: () => ConnectorLocks) {
    try {
      mutationLocks = lockCommand();
      mutationStorageReady = true;
      mutationStorageError = null;
      return true;
    } catch {
      mutationStorageReady = false;
      mutationStorageError = t("mutation.storageUnavailable", {
        resource: t("Connectors"),
      });
      return false;
    }
  }

  function restoreMutationLocks() {
    updateMutationLocks(() => connectorMutationLockStore.restore());
  }

  function stageFactoryCreateLock() {
    return updateMutationLocks(() =>
      connectorMutationLockStore.stage(mutationLocks, factoryCreateLock),
    );
  }

  function clearFactoryCreateLock() {
    return updateMutationLocks(() =>
      connectorMutationLockStore.clear(mutationLocks, factoryCreateLock),
    );
  }

  async function reconcilePersistedToggleLocks() {
    const persistedToggles = Object.values(mutationLocks).filter(
      (lock) => lock.action === "toggle" && lock.ownerId === "connectors",
    );
    for (const lock of persistedToggles) {
      try {
        const state = await getConnector(lock.targetId);
        const listed = connectors.find((connector) => connector.id === lock.targetId);
        if (!state || !listed) continue;
        const providerStateMatches = listed.runtime_kind !== "builtin_oauth"
          || listed.provider_enabled === state.provider_enabled;
        if (listed.enabled === state.enabled && providerStateMatches) {
          clearConnectorToggleLock(lock.targetId);
        }
      } catch {
        error = t("Connector status readback failed. The reconciliation lock remains active.");
      }
    }
  }

  async function acknowledgeUnknownFactoryCreate() {
    if (!(await confirm(t("I have reconciled the current connector list.")))) return;
    if (!(await confirm(t("Allow another connector factory create?")))) return;
    clearFactoryCreateLock();
  }

  function factoryCreationFailure(requestError: unknown) {
    if (typeof requestError === "object" && requestError !== null && "code" in requestError && requestError.code === "connector_creation_outcome_unknown") {
      return t("Connector creation outcome is unknown. Verify the current connector list before trying again.");
    }
    if (typeof requestError === "object" && requestError !== null && "statusCode" in requestError && requestError.statusCode === 400) {
      return t("Connector settings are invalid. Check the required fields and try again.");
    }
    if (typeof requestError === "object" && requestError !== null && "code" in requestError && requestError.code === "connector_runtime_unavailable") {
      return t("connector.runtimeUnavailable");
    }
    return t("Connector creation failed. Verify the authentication runtime capability and try again.");
  }

  function factoryRuntimeKind(factory: ConnectorFactoryView) {
    return factory.protocol === "saml" ? "saml" : "custom_oidc";
  }

  function reconciledFactoryConnector({ beforeConnectors, afterConnectors, response, factory, draft }: {
    beforeConnectors: ConnectorView[];
    afterConnectors: ConnectorView[];
    response: ConnectorView | null;
    factory: ConnectorFactoryView;
    draft: { name: string };
  }) {
    const responseRecordId = connectorRecordId(response);
    if (!responseRecordId) return null;
    const beforeRecordIds = new Set(beforeConnectors.map(connectorRecordId).filter(Boolean));
    if (beforeRecordIds.has(responseRecordId)) return null;
    return afterConnectors.find((connector) =>
      connectorRecordId(connector) === responseRecordId &&
      connector.runtime_kind === factoryRuntimeKind(factory) &&
      connector.name === draft.name &&
      connector.enabled === true
    ) || null;
  }

  function factoryDraft(factory: ConnectorFactoryView) {
    const schema = factorySchema(factory);
    const missingField = (schema.required || []).find(
      (fieldName) => !String(factoryForm[fieldName] || "").trim(),
    );
    if (missingField) {
      return {
        draft: null,
        errorMessage: t("Required connector field is missing: {field}", {
          field: missingField,
        }),
      };
    }
    const invalidAlternative = (schema.one_of || []).find(
      (fieldNames) =>
        fieldNames.filter((fieldName) =>
          String(factoryForm[fieldName] || "").trim()
        ).length !== 1,
    );
    if (invalidAlternative) {
      return {
        draft: null,
        errorMessage: t("Exactly one connector field is required: {fields}", {
          fields: invalidAlternative.join(" / "),
        }),
      };
    }
    return {
      draft: decodeSchema(
        adminEndpoints.createConnectorFromFactory.input.properties.body,
        { ...factoryForm, enabled: true },
      ),
      errorMessage: null,
    };
  }

  async function saveFactoryConnector() {
    if (creatingFactory || !mutationStorageReady || factoryCreateOutcomeUnknown) return;
    const operation = factoryCreateOperations.begin("create");
    if (!operation) return;
    creatingFactory = true;
    error = null;
    let creationMayHaveCommitted = false;
    try {
      const factory = selectedFactory;
      if (!factory) return;
      const factoryId = factory.factoryId || factory.factory_id;
      if (!factoryId) throw new Error("Connector factory has no runtime identity");
      const draftState = factoryDraft(factory);
      if (!draftState.draft) {
        error = draftState.errorMessage;
        return;
      }
      const draft = draftState.draft;
      const beforeReadBack = await readConnectorList();
      if (!factoryCreateOperations.isCurrent(operation)) return;
      if (beforeReadBack.requestError) throw beforeReadBack.requestError;
      if (!stageFactoryCreateLock()) return;
      let response = null;
      let creationInterrupted = false;
      try {
        response = await createConnectorFromFactory(
          factoryId,
          draft,
        );
        creationMayHaveCommitted = true;
      } catch (requestError) {
        if (typeof requestError === "object" && requestError !== null && "code" in requestError && requestError.code === "connector_runtime_unavailable") {
          throw requestError;
        }
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        creationMayHaveCommitted = true;
        creationInterrupted = true;
      }
      const readBack = await readConnectorList();
      if (!factoryCreateOperations.isCurrent(operation)) return;
      if (readBack.requestError) throw readBack.requestError;
      const created = creationInterrupted
        ? null
        : reconciledFactoryConnector({
            beforeConnectors: beforeReadBack.connectors,
            afterConnectors: readBack.connectors,
            response,
            factory,
            draft,
          });
      if (!created || !applyConnectorList(readBack)) {
        error = t("Connector creation could not be reconciled. Verify the current connector list before creating again.");
        return;
      }
      if (!clearFactoryCreateLock()) {
        error = t("Connector creation was verified but the reconciliation lock could not be cleared.");
        return;
      }
      selectedFactory = null;
      factoryForm = {};
      notification.success(t("toast.created"));
    } catch (requestError) {
      if (!factoryCreateOperations.isCurrent(operation)) return;
      error = creationMayHaveCommitted
        ? t("Connector creation outcome is unknown. Verify the current connector list before trying again.")
        : factoryCreationFailure(requestError);
      if (!creationMayHaveCommitted) clearFactoryCreateLock();
    } finally {
      if (factoryCreateOperations.finish(operation)) creatingFactory = false;
    }
  }

  onMount(() => {
    restoreMutationLocks();
    void load();
  });
</script>

<div class="flex items-center justify-between mb-6">
  <ContentPageHeader title={t("Connectors")} headingLevel="h2" />
</div>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if mutationStorageError}
  <FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if factoryCreateOutcomeUnknown}
  <div class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
    <p>
      {t("A previous connector creation has an unknown outcome. Reconcile the current connector list before creating again.")}
    </p>
    <button onclick={acknowledgeUnknownFactoryCreate} class="mt-3 font-semibold underline">
      {t("I verified the list; allow another create")}
    </button>
  </div>
{/if}

{#if connectorToggleOutcomeUnknown}
  <div class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
    {t("A previous connector status update has an unknown outcome. Locked connectors will be released only after authoritative runtime and local state agree.")}
  </div>
{/if}

<div aria-live="polite" aria-atomic="true">
  {#if runtimeCheckStatus}
    <div
      class="mb-4 rounded-lg border p-4 text-sm {runtimeCheckStatus.tone ===
      'success'
        ? 'border-green-200 bg-green-50 text-green-800'
        : 'border-red-200 bg-red-50 text-red-700'}"
    >
      {runtimeCheckStatus.message}
    </div>
  {/if}
</div>

{#if loading}
  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
    <div class="h-28 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
    <div class="h-28 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
    <div class="h-28 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
  </div>
{:else}
  <h3 class="text-lg font-semibold text-surface-800 mb-3">
    {t("Factory Catalog")}
  </h3>
  <div class="grid grid-cols-3 gap-3 mb-8">
    {#each factories as factory (factory.id)}
      <div class="bg-white rounded-lg border border-surface-200 p-4">
        <p class="font-medium text-surface-900">{factory.name}</p>
        <p class="text-xs text-surface-500 mt-1">
          {factory.factoryId || factory.factory_id} · {factory.protocol} · {factory.category}
        </p>
        <button
          disabled={!factory.enabled}
          onclick={() => configureFactory(factory)}
          class="mt-3 text-xs font-semibold text-brand-700 disabled:text-surface-400"
          >{factory.enabled ? t("connector.factory.configure") : t("connector.factory.unavailable")}</button
        >
      </div>
    {/each}
    {#if factories.length === 0}
      <div
        class="bg-surface-50 rounded-lg border border-surface-200 p-4 text-sm text-surface-500"
      >
        {t("No factory definitions yet.")}
      </div>
    {/if}
  </div>

  <DetailDrawer
    open={selectedFactory !== null}
    title={selectedFactory?.name || t("connector.factory.configure")}
    description={selectedFactory
      ? factorySchema(selectedFactory).notes ||
        t("Configure the inbound identity provider with the typed factory schema.")
      : ""}
    width="max-w-xl w-full"
    onClose={cancelFactoryConfiguration}
  >
    {#if selectedFactory}
      <div class="grid gap-4 md:grid-cols-2">
        {#if (factorySchema(selectedFactory).one_of || []).length > 0}
          <div class="md:col-span-2">
            <p class="text-sm font-medium text-surface-700">
              {t("connector.metadataExclusiveHint")}
            </p>
          </div>
        {/if}
        {#each factoryFields(selectedFactory) as fieldName (fieldName)}
          {@const secretField = (
            factorySchema(selectedFactory).secret_fields || []
          ).includes(fieldName)}
          {@const fieldIssue = factoryFieldIssue(selectedFactory, fieldName)}
          <div>
            <label
              for={`connector-${fieldName}`}
              class="mb-1 block text-sm font-medium text-surface-700"
              >{factoryFieldLabel(fieldName)}</label
            ><input
              id={`connector-${fieldName}`}
              type={secretField ? "password" : "text"}
              bind:value={factoryForm[fieldName]}
              autocomplete={secretField ? "new-password" : "off"}
              class="w-full"
              aria-invalid={fieldIssue ? "true" : "false"}
              aria-describedby={fieldIssue ? `connector-${fieldName}-error` : undefined}
            />
            {#if fieldIssue}
              <p id={`connector-${fieldName}-error`} class="mt-1 text-xs text-red-600" role="alert">
                {fieldIssue}
              </p>
            {:else}
              <p class="mt-1 text-xs text-surface-400">
                {secretField
                  ? t("Secret is sent once and is never returned by the API.")
                  : (factorySchema(selectedFactory).one_of || []).some(
                        (group) => group.includes(fieldName),
                      )
                    ? t("connector.metadataExclusive")
                    : (factorySchema(selectedFactory).required || []).includes(
                          fieldName,
                        )
                      ? t("Required")
                      : t("Optional")}
              </p>
            {/if}
          </div>
        {/each}
      </div>
      <div class="mt-6 flex items-center justify-end gap-3 border-t border-surface-200 pt-4">
        <button
          type="button"
          onclick={cancelFactoryConfiguration}
          class="rounded-lg border border-surface-300 px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
          >{t("Cancel")}</button
        >
        <button
          disabled={creatingFactory || !mutationStorageReady || factoryCreateOutcomeUnknown}
          onclick={saveFactoryConnector}
          class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >{creatingFactory ? t("Loading...") : t("Save")}</button
        >
      </div>
    {/if}
  </DetailDrawer>

  {#if connectors.length === 0}
    <EmptyState
      title={t("No connectors available")}
      description={t(
        "Connectors are configured through SupaCloud. Check your project settings.",
      )}
      class="rounded-xl border border-surface-200 bg-surface-50 p-8"
    />
  {:else}
    <div class="mb-5">
      <FilterToolbar
        bind:query={connectorSearch}
        placeholder={t("connectors.searchPlaceholder")}
        clearLabel={t("audit.clearFilters")}
        advancedLabel={t("common.filters")}
        activeFilterCount={activeConnectorFilterCount}
      >
        {#snippet filters()}
          <select
            bind:value={connectorStatusFilter}
            aria-label={t("Last status")}
            class="h-9 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-800"
          >
            <option value="all">{t("connectors.filterAll")}</option>
            <option value="enabled">{t("Enabled")}</option>
            <option value="disabled">{t("Disabled")}</option>
          </select>
        {/snippet}
      </FilterToolbar>
    </div>
    {#if filteredConnectors.length === 0}
      <EmptyState
        title={t("connectors.noMatches")}
        class="rounded-xl border border-surface-200 bg-surface-50 p-8"
      >
        {#snippet extra()}
          <button
            type="button"
            onclick={() => {
              connectorSearch = "";
              connectorStatusFilter = "all";
            }}
            class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50"
          >
            {t("audit.clearFilters")}
          </button>
        {/snippet}
      </EmptyState>
    {:else}
    <!-- International -->
    <h3 class="text-lg font-semibold text-surface-800 mb-3">
      {t("Social Connectors")}
    </h3>
    <div class="grid grid-cols-1 gap-3 mb-8 sm:grid-cols-2 lg:grid-cols-4">
      {#each filteredConnectors.filter((c) => !chinaConnectors.includes(c.id)) as connector (connector.id)}
        <div
          class="bg-white rounded-lg border {connector.enabled
            ? 'border-green-300 bg-green-50'
            : 'border-surface-200'} p-4"
        >
          <div class="flex items-center justify-between gap-2 mb-2">
            <span class="font-medium text-surface-900 capitalize"
              >{connectorDisplayName(connector.id)}</span
            >
            <StatusPill
              label={connector.enabled ? t("Enabled") : t("Disabled")}
              tone={connector.enabled ? "success" : "neutral"}
            />
          </div>
          <div class="flex gap-2">
            <button
              onclick={() => handleToggle(connector)}
              disabled={!mutationStorageReady || connectorTogglePending(connector.id) || connectorToggleLocked(connector.id)}
              class="text-xs text-brand-600 hover:text-brand-800 disabled:text-surface-400"
            >
              {connector.enabled
                ? t("Disable")
                : connectorConfigurationRequired(connector)
                  ? t("connector.factory.configure")
                  : t("Enable")}
            </button>
            {#if connector.enabled}
              <button
                onclick={() => handleTest(connector.id)}
                class="text-xs text-surface-600 hover:text-surface-800"
                disabled={testing === connector.id}
              >
                {testing === connector.id
                  ? t("Checking runtime...")
                  : t("Check runtime configuration")}
              </button>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    <!-- China -->
    <h3 class="text-lg font-semibold text-surface-800 mb-3">
      {t("China Connectors")}
    </h3>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {#each filteredConnectors.filter( (c) => chinaConnectors.includes(c.id), ) as connector (connector.id)}
        <div
          class="bg-white rounded-lg border {connector.enabled
            ? 'border-green-300 bg-green-50'
            : 'border-surface-200'} p-4"
        >
          <div class="mb-2 flex items-center justify-between gap-2">
            <span class="min-w-0 truncate font-medium text-surface-900" title={connectorDisplayName(connector.id)}>{connectorDisplayName(connector.id)}</span>
            <StatusPill
              label={connector.enabled ? t("Enabled") : t("Disabled")}
              tone={connector.enabled ? "success" : "neutral"}
            />
          </div>
          <div class="flex gap-2">
            <button
              onclick={() => handleToggle(connector)}
              disabled={!mutationStorageReady || connectorTogglePending(connector.id) || connectorToggleLocked(connector.id)}
              class="text-xs text-brand-600 hover:text-brand-800 disabled:text-surface-400"
            >
              {connector.enabled
                ? t("Disable")
                : connectorConfigurationRequired(connector)
                  ? t("connector.factory.configure")
                  : t("Enable")}
            </button>
            {#if connector.enabled}
              <button
                onclick={() => handleTest(connector.id)}
                class="text-xs text-surface-600 hover:text-surface-800"
                disabled={testing === connector.id}
              >
                {testing === connector.id
                  ? t("Checking runtime...")
                  : t("Check runtime configuration")}
              </button>
            {/if}
          </div>
        </div>
      {/each}
    </div>
    {/if}
  {/if}
{/if}
