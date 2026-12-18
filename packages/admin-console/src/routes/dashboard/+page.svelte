<script lang="ts">
  import type { AdminEndpointResult, CapabilityStatus as CapabilityStatusModel } from "@supauth/shared";
  import { getAuthProvider } from "@svadmin/core";
  import {
    ContentPageHeader,
    CopyButton,
    DataPanel,
    DataState,
    DetailDrawer,
    MetricBlock,
    StatusBadge,
  } from "@svadmin/ui";
  import { onMount } from "svelte";
  import {
    getCapabilities,
    getCompatibilityReport,
    getDiscovery,
    getOAuthServerStatus,
    getProject,
    listApplications,
    listConnectors,
    listOrganizations,
    listUsers,
  } from "#lib/api/client.js";
  import { capabilityDisplayName, groupCapabilityEntries } from "#lib/capability-view.js";
  import CapabilityStatus from "#lib/components/CapabilityStatus.svelte";
  import IdentityAnalyticsPanel from "./IdentityAnalyticsPanel.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import {
    CONSOLE_PERSPECTIVES,
    perspectiveSectionDefaults,
    type ConsolePerspective,
  } from "#lib/console-perspective.js";
  import {
    initConsolePerspective,
    perspectiveState,
    setConsolePerspective,
  } from "#lib/perspective.svelte.js";
  import { t } from "#lib/i18n.js";
  import { collectionItems, errorMessage } from "#lib/resource-page.js";
  import { resolve } from "#lib/sveltekit-paths.js";

  interface SummaryCounts {
    applications: number | null;
    users: number | null;
    organizations: number | null;
    connectorsEnabled: number | null;
    connectorsTotal: number | null;
  }

  let status = $state<AdminEndpointResult<"getOAuthServerStatus"> | null>(null);
  let discovery = $state<AdminEndpointResult<"getDiscovery"> | null>(null);
  let project = $state<AdminEndpointResult<"getProject"> | null>(null);
  let compatReport = $state<AdminEndpointResult<"getCompatibilityReport"> | null>(null);
  let capabilities = $state<AdminEndpointResult<"getCapabilities">["capabilities"]>({});
  let summaryCounts = $state<SummaryCounts>({
    applications: null,
    users: null,
    organizations: null,
    connectorsEnabled: null,
    connectorsTotal: null,
  });

  let loading = $state(true);
  let countsLoading = $state(true);
  let error = $state<string | null>(null);
  let capabilitiesLoading = $state(true);
  let capabilitiesError = $state<unknown>(null);

  let perspective = $derived(perspectiveState.current);
  let oidcEndpointsOpen = $state(false);
  let protocolParamsOpen = $state(false);
  let waitingCapabilitiesOpen = $state(false);
  let inspectedCapabilityName = $state<string | null>(null);
  let inspectedCapability = $state<CapabilityStatusModel | null>(null);

  const MIGRATION_STATUS_KEYS: Record<string, string> = {
    oidc_es256_migrated: "dashboard.migrationStatus.oidcEs256Migrated",
    pending: "dashboard.migrationStatus.pending",
  };

  function migrationStatusLabel(value: string | null | undefined) {
    if (!value) return t("common.notAvailable");
    const key = MIGRATION_STATUS_KEYS[value];
    return key ? t(key) : value;
  }

  function formatProjectRef(ref: string | undefined) {
    if (!ref) return t("common.notAvailable");
    return ref.length > 24 ? `${ref.slice(0, 10)}…${ref.slice(-8)}` : ref;
  }

  let issuerUrl = $derived(
    (status && "issuer" in status && typeof status.issuer === "string" && status.issuer) ||
      discovery?.issuer ||
      "",
  );

  let perspectiveDefaults = $derived(perspectiveSectionDefaults(perspective));
  let groupedCapabilities = $derived(groupCapabilityEntries(capabilities));
  let currentCapabilityEntries = $derived(groupedCapabilities.current);
  let waitingCapabilityEntries = $derived(groupedCapabilities.waiting);
  let availableCount = $derived(
    currentCapabilityEntries.filter(([, entry]) => entry?.available === true).length,
  );
  let oidcEndpoints = $derived(
    discovery
      ? [
          { label: t("dashboard.authorization"), url: discovery.authorization_endpoint },
          { label: t("dashboard.token"), url: discovery.token_endpoint },
          { label: t("dashboard.userInfo"), url: discovery.userinfo_endpoint },
          { label: "JWKS", url: discovery.jwks_uri },
          { label: t("dashboard.discovery"), url: `${discovery.issuer}/.well-known/openid-configuration` },
        ]
      : [],
  );

  let drawerOpen = $derived(inspectedCapabilityName !== null);
  let allTechnicalExpanded = $derived(oidcEndpointsOpen && protocolParamsOpen);
  let compatPassed = $derived(compatReport?.passed ?? 0);
  let compatTotal = $derived(compatReport?.total ?? 0);
  let compatAllPassed = $derived(compatTotal > 0 && compatPassed === compatTotal);

  const SUMMARY_RING_RADIUS = 34;
  const SUMMARY_RING_CIRCUMFERENCE = 2 * Math.PI * SUMMARY_RING_RADIUS;

  function clampRatio(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
  }

  let compatPassRate = $derived(compatTotal > 0 ? clampRatio(compatPassed / compatTotal) : 0);
  let compatPassPercent = $derived(Math.round(compatPassRate * 100));
  let compatRingOffset = $derived(SUMMARY_RING_CIRCUMFERENCE * (1 - compatPassRate));
  let compatRingColor = $derived(
    compatTotal === 0
      ? "var(--muted)"
      : compatAllPassed
        ? "var(--success)"
        : "var(--warning)",
  );

  let resourceReadinessRows = $derived.by(() => {
    const applications = summaryCounts.applications;
    const organizations = summaryCounts.organizations;
    const users = summaryCounts.users;
    const connectorsEnabled = summaryCounts.connectorsEnabled;
    const connectorsTotal = summaryCounts.connectorsTotal;
    const maxCount = Math.max(applications ?? 0, organizations ?? 0, users ?? 0, 1);
    const connectorRatio = connectorsEnabled !== null && connectorsTotal !== null && connectorsTotal > 0
      ? clampRatio(connectorsEnabled / connectorsTotal)
      : 0;
    const rowPercent = (value: number | null) =>
      value === null ? 0 : Math.round(clampRatio(value / maxCount) * 100);
    return [
      {
        id: "connectors",
        labelKey: "dashboard.visual.connectorsEnabled",
        loading: countsLoading,
        value: connectorsEnabled === null ? null : `${connectorsEnabled}/${connectorsTotal ?? 0}`,
        percent: Math.round(connectorRatio * 100),
        color: "var(--success)",
      },
      {
        id: "applications",
        labelKey: "dashboard.visual.applications",
        loading: countsLoading,
        value: applications === null ? null : String(applications),
        percent: rowPercent(applications),
        color: "var(--primary)",
      },
      {
        id: "organizations",
        labelKey: "dashboard.visual.organizations",
        loading: countsLoading,
        value: organizations === null ? null : String(organizations),
        percent: rowPercent(organizations),
        color: "var(--warning)",
      },
      {
        id: "users",
        labelKey: "dashboard.visual.users",
        loading: countsLoading,
        value: users === null ? null : String(users),
        percent: rowPercent(users),
        color: "var(--destructive)",
      },
    ];
  });

  function applyPerspective(next: ConsolePerspective, persist = true) {
    setConsolePerspective(next, persist);
    const defaults = perspectiveSectionDefaults(next);
    oidcEndpointsOpen = defaults.showOidcEndpoints;
    protocolParamsOpen = defaults.showProtocolCapabilities;
  }

  function toggleAllTechnicalDetails() {
    const nextOpen = !allTechnicalExpanded;
    oidcEndpointsOpen = nextOpen;
    protocolParamsOpen = nextOpen;
    if (nextOpen && waitingCapabilityEntries.length > 0) {
      waitingCapabilitiesOpen = true;
    }
  }

  function openCapabilityDrawer(name: string, capability: CapabilityStatusModel) {
    inspectedCapabilityName = name;
    inspectedCapability = capability;
  }

  function closeCapabilityDrawer() {
    inspectedCapabilityName = null;
    inspectedCapability = null;
  }

  async function resolveInitialPerspective() {
    let roles: string[] = [];
    let permissions: string[] = [];
    try {
      const authProvider = getAuthProvider({ optional: true });
      const snapshot = await authProvider?.getPermissions?.();
      if (snapshot && typeof snapshot === "object") {
        const record = snapshot as { roles?: unknown; permissions?: unknown };
        roles = Array.isArray(record.roles)
          ? record.roles.filter((entry): entry is string => typeof entry === "string")
          : [];
        permissions = Array.isArray(record.permissions)
          ? record.permissions.filter((entry): entry is string => typeof entry === "string")
          : [];
      }
    } catch {
      // Keep default overview perspective if permission hint fails.
    }
    const resolved = initConsolePerspective(roles, permissions);
    applyPerspective(resolved, false);
  }

  async function loadDashboard() {
    loading = true;
    error = null;
    try {
      const [statusRes, discoveryRes, projectRes, compatRes] = await Promise.all([
        getOAuthServerStatus(),
        getDiscovery(),
        getProject(),
        getCompatibilityReport(),
      ]);
      status = statusRes;
      discovery = discoveryRes;
      project = projectRes;
      compatReport = compatRes;
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      loading = false;
    }
  }

  async function loadSummaryCounts() {
    countsLoading = true;
    const [appsResult, usersResult, orgsResult, connectorsResult] = await Promise.allSettled([
      listApplications(),
      listUsers({ page: 1, limit: 1 }),
      listOrganizations({ page: 1, limit: 1 }),
      listConnectors(),
    ]);

    const applications =
      appsResult.status === "fulfilled"
        ? Number(appsResult.value.total ?? collectionItems(appsResult.value).length)
        : null;
    const users =
      usersResult.status === "fulfilled"
        ? Number(usersResult.value.total ?? collectionItems(usersResult.value).length)
        : null;
    const organizations =
      orgsResult.status === "fulfilled"
        ? Number(orgsResult.value.total ?? collectionItems(orgsResult.value).length)
        : null;
    const connectorItems =
      connectorsResult.status === "fulfilled"
        ? collectionItems<AdminEndpointResult<"listConnectors">["items"][number]>(connectorsResult.value)
        : null;
    const connectorsTotal = connectorItems ? connectorItems.length : null;
    const connectorsEnabled = connectorItems
      ? connectorItems.filter((item) => item?.enabled === true).length
      : null;

    summaryCounts = {
      applications,
      users,
      organizations,
      connectorsEnabled,
      connectorsTotal,
    };
    countsLoading = false;
  }

  async function loadCapabilities() {
    capabilitiesLoading = true;
    capabilitiesError = null;
    try {
      const capabilityResponse = await getCapabilities();
      capabilities = capabilityResponse?.capabilities || {};
    } catch (requestError) {
      capabilitiesError = requestError;
    } finally {
      capabilitiesLoading = false;
    }
  }

  function refreshAll() {
    void loadDashboard();
    void loadSummaryCounts();
    void loadCapabilities();
  }

  onMount(() => {
    void resolveInitialPerspective();
    refreshAll();
  });
</script>

<div class="space-y-6">
  <ContentPageHeader title={t("dashboard.title")} headingLevel="h2">
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={t("dashboard.perspective.label")}
          class="inline-flex sm:hidden rounded-lg border border-surface-200 bg-white p-0.5 shadow-2xs"
        >
          {#each CONSOLE_PERSPECTIVES as item (item.id)}
            <button
              type="button"
              data-perspective-option={item.id}
              aria-pressed={perspective === item.id}
              onclick={() => applyPerspective(item.id)}
              class={[
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600",
                perspective === item.id
                  ? "bg-brand-600 text-white"
                  : "text-surface-600 hover:bg-surface-50 hover:text-surface-900",
              ].join(" ")}
            >
              {t(item.labelKey)}
            </button>
          {/each}
        </div>
        <button
          type="button"
          onclick={toggleAllTechnicalDetails}
          class="rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 transition-colors hover:bg-surface-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          {allTechnicalExpanded ? t("dashboard.collapseAllTech") : t("dashboard.expandAllTech")}
        </button>
        <button
          type="button"
          onclick={refreshAll}
          class="rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 transition-colors hover:bg-surface-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          {t("dashboard.refresh")}
        </button>
      </div>
    {/snippet}
  </ContentPageHeader>

  {#if loading}
    <DataState state="loading" title={t("common.loading")} />
  {:else if error}
    <DataState
      state="error"
      title={t("state.requestFailed")}
      description={error}
      retry={refreshAll}
      retryLabel={t("Refresh")}
    />
  {:else}
    <!-- Compact Environment & Issuer Context Strip -->
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-200 bg-white px-4 py-2.5 text-xs text-surface-600">
      <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <span class="font-semibold text-surface-900">{project?.name || t("common.notAvailable")}</span>
        <span class="hidden text-surface-300 sm:inline" aria-hidden="true">|</span>
        <span title={project?.ref || project?.project_ref || ""}>
          {t("dashboard.ref")}: <code class="font-mono text-surface-800">{formatProjectRef(project?.ref || project?.project_ref)}</code>
        </span>
        <span class="hidden text-surface-300 sm:inline" aria-hidden="true">|</span>
        <span>
          {t("dashboard.signing")}: <strong class="font-medium text-surface-800">{status?.signing_alg || t("common.notAvailable")}</strong>
        </span>
        {#if status?.migration_status}
          <span class="hidden text-surface-300 sm:inline" aria-hidden="true">|</span>
          <span class="hidden sm:inline">{migrationStatusLabel(status.migration_status)}</span>
        {/if}
      </div>
      {#if issuerUrl}
        <div class="flex min-w-0 max-w-full items-center gap-2">
          <span class="shrink-0 text-surface-400">{t("dashboard.issuer")}:</span>
          <code
            title={issuerUrl}
            class="min-w-0 max-w-[18rem] truncate rounded bg-surface-50 px-2 py-0.5 font-mono text-xs text-brand-700 sm:max-w-[24rem]"
          >
            {issuerUrl}
          </code>
          <CopyButton
            value={issuerUrl}
            description={t("dashboard.issuer")}
            label={t("dashboard.copyIssuer")}
            class="shrink-0"
          />
        </div>
      {/if}
    </div>

    <!-- L1: Top 4 Actionable Business & Health KPIs -->
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <a
        href={resolve("/customize-jwt")}
        class="block rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 [&_[data-svadmin-metric-card]]:h-full [&_[data-svadmin-metric-card]]:transition-colors hover:[&_[data-svadmin-metric-card]]:border-brand-300"
      >
        <MetricBlock
          label={t("dashboard.oauthServer")}
          value={status?.enabled ? t("dashboard.enabled") : t("dashboard.disabled")}
          detail={compatReport
            ? t("dashboard.checksPassed", { passed: compatReport.passed, total: compatReport.total })
            : `${t("dashboard.signing")}: ${status?.signing_alg || t("common.notAvailable")}`}
          trendTone={status?.enabled ? "positive" : "neutral"}
        />
      </a>

      <a
        href={resolve("/applications")}
        class="block rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 [&_[data-svadmin-metric-card]]:h-full [&_[data-svadmin-metric-card]]:transition-colors hover:[&_[data-svadmin-metric-card]]:border-brand-300"
      >
        <MetricBlock
          label={t("dashboard.kpi.applications")}
          loading={countsLoading}
          value={summaryCounts.applications === null ? t("dashboard.kpi.unavailable") : summaryCounts.applications}
          detail={summaryCounts.applications === null
            ? t("dashboard.kpi.restrictedHint")
            : t("dashboard.kpi.applicationsDetail")}
          trendTone="neutral"
        />
      </a>

      <a
        href={resolve("/users")}
        class="block rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 [&_[data-svadmin-metric-card]]:h-full [&_[data-svadmin-metric-card]]:transition-colors hover:[&_[data-svadmin-metric-card]]:border-brand-300"
      >
        <MetricBlock
          label={t("dashboard.kpi.users")}
          loading={countsLoading}
          value={summaryCounts.users === null ? t("dashboard.kpi.unavailable") : summaryCounts.users}
          detail={summaryCounts.users === null
            ? t("dashboard.kpi.restrictedHint")
            : t("dashboard.kpi.usersDetail")}
          trendTone="neutral"
        />
      </a>

      <a
        href={resolve("/connectors")}
        class="block rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 [&_[data-svadmin-metric-card]]:h-full [&_[data-svadmin-metric-card]]:transition-colors hover:[&_[data-svadmin-metric-card]]:border-brand-300"
      >
        <MetricBlock
          label={t("dashboard.kpi.connectorsOrgs")}
          loading={countsLoading}
          value={summaryCounts.connectorsEnabled === null
            ? t("dashboard.kpi.unavailable")
            : `${summaryCounts.connectorsEnabled}/${summaryCounts.connectorsTotal ?? 0}`}
          detail={summaryCounts.connectorsEnabled === null
            ? t("dashboard.kpi.restrictedHint")
            : t("dashboard.kpi.connectorsOrgsDetail", {
                enabled: summaryCounts.connectorsEnabled,
                total: summaryCounts.connectorsTotal ?? 0,
                connectorUnit:
                  (summaryCounts.connectorsTotal ?? 0) === 1
                    ? t("dashboard.connectorUnitSingular")
                    : t("dashboard.connectorUnitPlural"),
                orgs: summaryCounts.organizations ?? 0,
                orgUnit:
                  (summaryCounts.organizations ?? 0) === 1
                    ? t("dashboard.orgUnitSingular")
                    : t("dashboard.orgUnitPlural"),
              })}
          trendTone={summaryCounts.connectorsEnabled && summaryCounts.connectorsEnabled > 0 ? "positive" : "neutral"}
        />
      </a>
    </div>

    <!-- Bento visual summary: OIDC compatibility pass-rate ring and resource readiness bars -->
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
      <section class="flex items-center gap-4 rounded-lg border border-surface-200 bg-white p-4">
        <svg
          viewBox="0 0 88 88"
          class="h-20 w-20 shrink-0"
          role="img"
          aria-label={t("dashboard.visual.compatibilityPassRate")}
        >
          <circle
            cx="44"
            cy="44"
            r={SUMMARY_RING_RADIUS}
            fill="var(--card)"
            stroke="var(--muted)"
            stroke-width="8"
          />
          {#if compatTotal > 0}
            <circle
              cx="44"
              cy="44"
              r={SUMMARY_RING_RADIUS}
              fill="none"
              stroke={compatRingColor}
              stroke-width="8"
              stroke-linecap="round"
              stroke-dasharray={SUMMARY_RING_CIRCUMFERENCE}
              stroke-dashoffset={compatRingOffset}
              transform="rotate(-90 44 44)"
              class="transition-[stroke-dashoffset] duration-500"
            />
          {/if}
          <text
            x="44"
            y="49"
            text-anchor="middle"
            class="text-[17px] font-semibold"
            style="fill: var(--foreground);"
          >
            {compatTotal > 0 ? `${compatPassPercent}%` : "—"}
          </text>
        </svg>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-surface-900">
            {t("dashboard.visual.compatibilityPassRate")}
          </p>
          <p class="mt-1 text-xs text-surface-500">
            {compatTotal > 0
              ? t("dashboard.visual.compatibilityChecks", { passed: compatPassed, total: compatTotal })
              : t("dashboard.visual.compatibilityNoData")}
          </p>
        </div>
      </section>

      <section class="rounded-lg border border-surface-200 bg-white p-4">
        <p class="text-sm font-semibold text-surface-900">
          {t("dashboard.visual.resourceReadiness")}
        </p>
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          {#each resourceReadinessRows as row (row.id)}
            <div>
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-medium text-surface-600">{t(row.labelKey)}</span>
                <span class="font-semibold text-surface-900">
                  {row.value !== null
                    ? row.value
                    : row.loading
                      ? t("dashboard.visual.loading")
                      : t("dashboard.visual.unavailable")}
                </span>
              </div>
              <div
                class="mt-1.5 h-2 w-full overflow-hidden rounded-full"
                style="background: var(--muted);"
                role="progressbar"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={row.value !== null ? row.percent : 0}
                aria-label={t(row.labelKey)}
              >
                <div
                  class="h-full rounded-full transition-[width] duration-500"
                  style={`width: ${row.value !== null ? row.percent : 0}%; background: ${row.color};`}
                ></div>
              </div>
            </div>
          {/each}
        </div>
      </section>
    </div>

    <!-- L2 + L3: Primary Workspace & Quick Action Aside -->
    <div class="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
      <div class="min-w-0 space-y-6">
        <IdentityAnalyticsPanel {capabilities} />

        <!-- Compatibility Summary -->
        {#if compatReport?.checks?.length}
          <DataPanel title={t("dashboard.supabaseCompatibility")} headingLevel="h3" padding="compact">
            {#snippet actions()}
              <a
                href={resolve("/customize-jwt")}
                class="inline-flex text-sm font-semibold text-brand-700 hover:text-brand-900"
              >
                {t("dashboard.viewCompatibilityDetails")}
              </a>
            {/snippet}
            <div class="flex flex-wrap items-center gap-2.5">
              <StatusBadge
                status={compatAllPassed ? "success" : "warning"}
                label={t("dashboard.checksPassed", {
                  passed: compatPassed,
                  total: compatTotal,
                })}
              />
              <span class="text-xs text-surface-500">
                {t("dashboard.signing")}: {status?.signing_alg || t("common.notAvailable")}
              </span>
            </div>
          </DataPanel>
        {/if}

        <!-- Identity Runtime Capabilities (Zero Cards-in-Cards) -->
        <DataPanel
          title={t("dashboard.identityCapabilities")}
          description={t("dashboard.identityCapabilitiesDescription")}
          headingLevel="h3"
        >
          {#snippet actions()}
            <StatusBadge
              status="info"
              label={`${availableCount}/${currentCapabilityEntries.length} ${t("capability.available")}`}
            />
          {/snippet}

          <RequestState
            loading={capabilitiesLoading}
            error={capabilitiesError}
            onRetry={loadCapabilities}
          >
            <div class="space-y-4">
              <div class="grid gap-3 md:grid-cols-2">
                {#each currentCapabilityEntries as [capabilityName, capability] (capabilityName)}
                  <CapabilityStatus
                    name={capabilityName}
                    {capability}
                    variant="compact"
                    onInspect={() => openCapabilityDrawer(capabilityName, capability)}
                  />
                {:else}
                  <p class="text-sm text-surface-500">
                    {t("dashboard.noCurrentCapabilities")}
                  </p>
                {/each}
              </div>

              {#if waitingCapabilityEntries.length}
                <details
                  bind:open={waitingCapabilitiesOpen}
                  class="rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3"
                >
                  <summary class="cursor-pointer select-none text-sm font-semibold text-amber-900">
                    {t("dashboard.waitingCapabilities", {
                      count: waitingCapabilityEntries.length,
                    })}
                  </summary>
                  <p class="mt-2 text-xs leading-5 text-amber-800">
                    {t("dashboard.waitingCapabilitiesDescription")}
                  </p>
                  <div class="mt-3 grid gap-3 md:grid-cols-2">
                    {#each waitingCapabilityEntries as [capabilityName, capability] (capabilityName)}
                      <CapabilityStatus
                        name={capabilityName}
                        {capability}
                        variant="compact"
                        onInspect={() => openCapabilityDrawer(capabilityName, capability)}
                      />
                    {/each}
                  </div>
                </details>
              {/if}
            </div>
          </RequestState>
        </DataPanel>

        <!-- L3: Collapsible Developer Integration & OIDC Technical Metadata -->
        {#if discovery}
          <DataPanel
            title={t("dashboard.developerIntegration")}
            description={t("dashboard.developerIntegrationDescription")}
            headingLevel="h3"
          >
            <div class="space-y-3">
              <details
                bind:open={oidcEndpointsOpen}
                class="rounded-lg border border-surface-200 bg-surface-50/40 px-4 py-3"
              >
                <summary class="flex cursor-pointer select-none items-center justify-between gap-2 text-sm font-semibold text-surface-800">
                  <span>{t("dashboard.oidcEndpoints")}</span>
                  <span class="text-xs font-normal text-surface-500">
                    {t("dashboard.endpointsCount", { count: oidcEndpoints.length })}
                  </span>
                </summary>
                <div class="mt-3 divide-y divide-surface-200/70">
                  {#each oidcEndpoints as endpoint (endpoint.label)}
                    <div class="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                      <span class="text-xs font-medium text-surface-600 sm:w-24 sm:shrink-0">
                        {endpoint.label}
                      </span>
                      <div class="flex min-w-0 flex-1 items-center gap-2">
                        <code class="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 font-mono text-xs text-brand-700 ring-1 ring-surface-200" title={endpoint.url}>
                          {endpoint.url}
                        </code>
                        <CopyButton
                          value={endpoint.url}
                          description={t("dashboard.copyEndpoint", { label: endpoint.label })}
                          class="shrink-0"
                        />
                      </div>
                    </div>
                  {/each}
                </div>
              </details>

              <details
                bind:open={protocolParamsOpen}
                class="rounded-lg border border-surface-200 bg-surface-50/40 px-4 py-3"
              >
                <summary class="flex cursor-pointer select-none flex-wrap items-center justify-between gap-2 text-sm font-semibold text-surface-800">
                  <span>{t("dashboard.protocolParameters")}</span>
                  <span class="text-xs font-normal text-surface-500">
                    {t("dashboard.protocolParametersSummary", {
                      scopes: (discovery.scopes_supported || []).length,
                      scopeUnit: (discovery.scopes_supported || []).length === 1 ? t("dashboard.scopeUnitSingular") : t("dashboard.scopeUnitPlural"),
                      pkce: (discovery.code_challenge_methods_supported || []).length,
                      algs: (discovery.id_token_signing_alg_values_supported || []).length,
                      algUnit: (discovery.id_token_signing_alg_values_supported || []).length === 1 ? t("dashboard.algUnitSingular") : t("dashboard.algUnitPlural"),
                    })}
                  </span>
                </summary>
                <div class="mt-3 flex flex-wrap gap-2">
                  {#each discovery.scopes_supported || [] as scope (scope)}
                    <span class="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">
                      {scope}
                    </span>
                  {/each}
                  {#each discovery.code_challenge_methods_supported || [] as method (method)}
                    <span class="rounded-full bg-surface-100 px-2.5 py-1 text-xs font-medium text-surface-700">
                      PKCE {method}
                    </span>
                  {/each}
                  {#each discovery.id_token_signing_alg_values_supported || [] as alg (alg)}
                    <span class="rounded-full bg-surface-100 px-2.5 py-1 text-xs font-medium text-surface-700">
                      {alg}
                    </span>
                  {/each}
                </div>
              </details>
            </div>
          </DataPanel>
        {/if}
      </div>

      <!-- Right Sidebar: Perspective-Prioritized Quick Actions -->
      <aside aria-label={t("dashboard.quickActions")}>
        <DataPanel
          title={t("dashboard.quickActions")}
          description={t("dashboard.quickActionsDescription")}
          headingLevel="h3"
          padding="compact"
        >
          <div class="divide-y divide-surface-100">
            {#each perspectiveDefaults.quickActions as action (action.id)}
              <a
                href={resolve(action.path)}
                class="group flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-surface-900 group-hover:text-brand-700">
                    {t(action.labelKey)}
                  </span>
                  <span class="mt-0.5 block text-xs leading-5 text-surface-500">
                    {t(action.descKey)}
                  </span>
                </span>
                <span aria-hidden="true" class="mt-0.5 shrink-0 text-sm text-surface-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600">
                  →
                </span>
              </a>
            {/each}
          </div>
        </DataPanel>
      </aside>
    </div>
  {/if}
</div>

<DetailDrawer
  open={drawerOpen}
  title={inspectedCapabilityName ? capabilityDisplayName(inspectedCapabilityName, t) : ""}
  description={t("dashboard.capabilityDrawerDesc")}
  onClose={closeCapabilityDrawer}
>
  {#if inspectedCapabilityName}
    <CapabilityStatus
      name={inspectedCapabilityName}
      capability={inspectedCapability}
      variant="detail"
    />
  {/if}
</DetailDrawer>
