<script lang="ts">
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import { notification } from "@svadmin/ui";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import { adminEndpoints, decodeSchema } from "@supauth/shared";
  import type { EnterpriseSsoView, CapabilitiesView, ResourceLoadContext, Operation } from "#lib/management-view-types.js";
  import { page } from "$app/state";
  import { base, resolve } from "#lib/sveltekit-paths.js";
  import { resolveConsolePath } from "#lib/navigation.js";
  import DetailTabs from "#lib/components/DetailTabs.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import { AdminApiError } from "#lib/admin-api.js";
  import { t } from "#lib/i18n.js";
  import {
    capabilityAvailable,
    createOperationTracker,
    isLatestResourceLoad,
    tabFromRoute,
  } from "#lib/resource-page.js";
  import {
    getCapabilities,
    getEnterpriseSSOConfig,
    updateEnterpriseSSOConfig,
  } from "#lib/api/client.js";

  const baseTabs = [
    { value: "connection", labelKey: "detail.connection" },
    { value: "experience", labelKey: "detail.experience" },
  ];

  let configuration = $state<EnterpriseSsoView | null>(null);
  let capabilities = $state<CapabilitiesView | null>(null);
  let form = $state({
    domains: "",
    sso_protocol: "oidc",
    jit_provisioning: true,
    org_membership_mapping: "{}",
    role_mapping: "{}",
  });
  let formBaseline = $state({
    domains: "",
    sso_protocol: "oidc",
    jit_provisioning: true,
    org_membership_mapping: "{}",
    role_mapping: "{}",
  });
  let loading = $state(true);
  let saving = $state(false);
  const mutationTracker = createOperationTracker((pending) => {
    saving = pending;
  });
  let error = $state<unknown>(null);
  let configId = $derived(page.params.configId || "");
  let idpInitiatedAvailable = $derived(
    capabilityAvailable(capabilities, "enterprise_sso_idp_initiated_v1"),
  );
  let tabs = $derived(
    idpInitiatedAvailable
      ? [...baseTabs, { value: "idp", labelKey: "detail.idpInitiated" }]
      : baseTabs,
  );
  let requestedTab = $derived(page.params.tab || "connection");
  let loadGeneration = 0;
  let loadedConfigurationContext = $state<ResourceLoadContext | null>(null);
  let activeTab = $derived(
    tabFromRoute(
      requestedTab,
      tabs.map((tab) => tab.value),
      "connection",
    ),
  );
  let tabError = $derived(
    capabilities && requestedTab !== activeTab
      ? new AdminApiError(
          t("state.unsupportedDescription"),
          501,
          "capability_unavailable",
        )
      : null,
  );

  function currentLoadContext() {
    return {
      generation: loadGeneration,
      resourceId: configId,
      tab: requestedTab,
    };
  }

  function isCurrentLoad(loadContext: ResourceLoadContext) {
    return isLatestResourceLoad(loadContext, currentLoadContext());
  }

  function currentMutationContext() {
    return loadedConfigurationContext && isCurrentLoad(loadedConfigurationContext)
      ? loadedConfigurationContext
      : null;
  }

  function isCurrentMutation(operation: Operation<ResourceLoadContext>) {
    return (
      mutationTracker.isCurrent(operation) &&
      isCurrentLoad(operation.ownerContext)
    );
  }

  async function loadConfiguration() {
    mutationTracker.invalidate();
    return loadConfigurationData();
  }

  async function loadConfigurationData() {
    const loadContext = {
      generation: loadGeneration + 1,
      resourceId: configId,
      tab: requestedTab,
    };
    loadGeneration = loadContext.generation;
    loadedConfigurationContext = null;
    loading = true;
    error = null;
    configuration = null;
    capabilities = null;
    try {
      const [configurationResponse, capabilityResponse] = await Promise.all([
        getEnterpriseSSOConfig(loadContext.resourceId),
        getCapabilities(),
      ]);
      if (!isCurrentLoad(loadContext)) return;
      configuration = configurationResponse;
      capabilities = capabilityResponse;
      const nextForm = {
        domains: (configurationResponse.domains || []).join(", "),
        sso_protocol:
          configurationResponse.ssoProtocol ||
          configurationResponse.sso_protocol ||
          "oidc",
        jit_provisioning:
          configurationResponse.jitProvisioning ??
          configurationResponse.jit_provisioning ??
          true,
        org_membership_mapping: JSON.stringify(
          configurationResponse.orgMembershipMapping ||
            configurationResponse.org_membership_mapping ||
            {},
          null,
          2,
        ),
        role_mapping: JSON.stringify(
          configurationResponse.roleMapping ||
            configurationResponse.role_mapping ||
            {},
          null,
          2,
        ),
      };
      form = nextForm;
      formBaseline = { ...nextForm };
      loadedConfigurationContext = loadContext;
    } catch (requestError) {
      if (isCurrentLoad(loadContext)) error = requestError;
    } finally {
      if (isCurrentLoad(loadContext)) loading = false;
    }
  }

  async function saveConfiguration() {
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    try {
      const membershipMapping: unknown = JSON.parse(form.org_membership_mapping || "{}");
      const roleMapping: unknown = JSON.parse(form.role_mapping || "{}");
      const command = decodeSchema(adminEndpoints.updateEnterpriseSSOConfig.input, {
        params: { configId: operation.ownerContext.resourceId },
        body: {
        domains: form.domains
          .split(",")
          .map((domain) => domain.trim())
          .filter(Boolean),
        sso_protocol: form.sso_protocol,
        jit_provisioning: form.jit_provisioning,
          org_membership_mapping: membershipMapping,
          role_mapping: roleMapping,
        },
      });
      await updateEnterpriseSSOConfig(command.params.configId, command.body);
      if (isCurrentMutation(operation)) {
        await loadConfigurationData();
        notification.success(t("toast.saved"));
      }
    } catch (requestError) {
      if (isCurrentMutation(operation)) error = requestError;
    } finally {
      mutationTracker.finish(operation);
    }
  }

  let formDirty = $derived(
    (activeTab === "connection" || activeTab === "experience") &&
      !loading &&
      Boolean(configuration) &&
      (form.domains !== formBaseline.domains ||
        form.sso_protocol !== formBaseline.sso_protocol ||
        form.jit_provisioning !== formBaseline.jit_provisioning ||
        form.org_membership_mapping !== formBaseline.org_membership_mapping ||
        form.role_mapping !== formBaseline.role_mapping),
  );

  function discardConfigurationChanges() {
    form = { ...formBaseline };
    error = null;
  }

  let lastLoadKey = "";
  $effect(() => {
    const loadKey = `${configId}:${requestedTab}`;
    if (!configId || loadKey === lastLoadKey) return;
    lastLoadKey = loadKey;
    void loadConfiguration();
  });
</script>

<div class="mb-5">
  <a
    href={resolve("/enterprise-sso")}
    class="text-sm font-medium text-brand-700 hover:text-brand-900"
    >← {t("Enterprise SSO")}</a
  >
  <ContentPageHeader
    title={configuration?.connectorId || configuration?.connector_id || configId}
    description={configId}
    headingLevel="h2"
    class="mt-3"
  >
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-2">
        <CopyButton value={configId} description={t("ID")} />
        <a
          href={resolveConsolePath(
            `/audit-logs?resource_type=enterprise_sso&resource_id=${encodeURIComponent(configId)}`,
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
<DetailTabs
  {tabs}
  {activeTab}
  basePath={`/enterprise-sso/${encodeURIComponent(configId)}`}
/>

<RequestState {loading} error={error || tabError} onRetry={loadConfiguration}>
  {#if activeTab === "connection"}
    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("detail.connection")}
      </h3>
      <div class="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <label
            for="sso-protocol"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Protocol")}</label
          ><select
            id="sso-protocol"
            bind:value={form.sso_protocol}
            class="w-full"
            ><option value="oidc">OIDC</option><option value="saml">SAML</option
            ></select
          >
        </div>
        <div>
          <label
            for="sso-domains"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Domains")}</label
          ><input id="sso-domains" bind:value={form.domains} class="w-full" />
        </div>
      </div>
      <button
        disabled={saving}
        onclick={saveConfiguration}
        class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >{saving ? t("Saving...") : t("Save")}</button
      >
    </section>
  {:else if activeTab === "experience"}
    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("detail.experience")}
      </h3>
      <label
        class="mt-4 flex items-center justify-between rounded-lg border border-surface-200 p-4"
        ><span
          ><span class="block font-medium text-surface-900"
            >{t("JIT provisioning")}</span
          ><span class="mt-1 block text-sm text-surface-500"
            >{t(
              "Provision users through the inbound GoTrue connector after successful identity verification.",
            )}</span
          ></span
        ><input type="checkbox" bind:checked={form.jit_provisioning} /></label
      >
      <div class="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <label
            for="sso-org-map"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Org Mapping JSON")}</label
          ><textarea
            id="sso-org-map"
            rows="8"
            bind:value={form.org_membership_mapping}
            class="w-full font-mono"
          ></textarea>
        </div>
        <div>
          <label
            for="sso-role-map"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Role Mapping JSON")}</label
          ><textarea
            id="sso-role-map"
            rows="8"
            bind:value={form.role_mapping}
            class="w-full font-mono"
          ></textarea>
        </div>
      </div>
      <button
        disabled={saving}
        onclick={saveConfiguration}
        class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >{saving ? t("Saving...") : t("Save")}</button
      >
    </section>
  {:else}
    <FeedbackNotice
      tone="info"
      message={`${t("detail.idpInitiated")} — ${t(
        "This project reports verified IdP-initiated inbound SSO support. SupaOAuth remains a service provider and never acts as a SAML identity provider.",
      )}`}
    />
  {/if}
</RequestState>

{#if activeTab === "connection" || activeTab === "experience"}
  <UnsavedChangesBar
    dirty={formDirty}
    {saving}
    onSave={saveConfiguration}
    onDiscard={discardConfigurationChanges}
  />
{/if}
