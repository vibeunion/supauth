<script lang="ts">
  import SectionHeader from "@svadmin/ui/components/content/SectionHeader.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import DataTableShell from '@svadmin/ui/components/DataTableShell.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { notification } from '@svadmin/ui';
  import DataPanel from "@svadmin/ui/components/content/DataPanel.svelte";
  import DescriptionList from "@svadmin/ui/components/content/DescriptionList.svelte";
  import type { UserView, UserRoleView, UserPermissionView, ApplicationView, OrganizationView, AuditEntryView, UserGrantView, CapabilitiesView, RoleView } from "#lib/management-view-types.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { base, resolve } from "#lib/sveltekit-paths.js";
  import { resolveConsolePath } from "#lib/navigation.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import DetailTabs from "#lib/components/DetailTabs.svelte";
  import CapabilityStatus from "#lib/components/CapabilityStatus.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import { t } from "#lib/i18n.js";
  import { collectionItems, tabFromRoute } from "#lib/resource-page.js";
  import {
    assignRole,
    deleteUser,
    generateUserActionLink,
    getUser,
    getUserPermissions,
    getUserRoles,
    getCapabilities,
    listApplications,
    listRoles,
    listUserGrants,
    listUserLogs,
    listUserOrganizations,
    resetUserMfa,
    revokeRole,
    suspendUser,
    unsuspendUser,
  } from "#lib/api/client.js";
  import {
    permissionDescription,
    permissionLabel,
  } from "#lib/permission-catalog.js";

  const tabs = [
    { value: "settings", labelKey: "detail.settings" },
    { value: "roles", labelKey: "detail.roles" },
    { value: "logs", labelKey: "detail.logs" },
    { value: "organizations", labelKey: "detail.organizations" },
    { value: "grants", labelKey: "detail.grants" },
  ];
  const tabValues = tabs.map((tab) => tab.value);
  const userCapabilityNames = [
    "gotrue_admin_user_sessions",
    "gotrue_admin_identity_unlink",
    "gotrue_admin_oauth_grants",
    "gotrue_admin_generate_link",
  ];

  let user = $state<UserView | null>(null);
  let roles = $state<UserRoleView[]>([]);
  let availableRoles = $state<RoleView[]>([]);
  let assignRoleId = $state("");
  let permissions = $state<UserPermissionView[]>([]);
  let applications = $state<ApplicationView[]>([]);
  let selectedApplicationId = $state("");
  let logs = $state<AuditEntryView[]>([]);
  let organizations = $state<OrganizationView[]>([]);
  let grants = $state<UserGrantView[]>([]);
  let capabilities = $state<CapabilitiesView["capabilities"]>({});
  let capabilitiesLoading = $state(false);
  let capabilitiesError = $state<unknown>(null);
  let loading = $state(true);
  let error = $state<unknown>(null);
  let saving = $state(false);
  let actionLinkType = $state<"recovery" | "magiclink">("recovery");
  let actionLinkRedirectTo = $state("");
  let generatedActionLink = $state<string | null>(null);
  let generatingLink = $state(false);
  let activeTab = $derived(
    tabFromRoute(page.params.tab, tabValues, "settings"),
  );
  let userId = $derived(page.params.userId || "");
  let applicationContextUserId = "";
  let loadGeneration = 0;

  function timestamp(value: string | null | undefined) {
    return value ? new Date(value).toLocaleString() : t("common.notAvailable");
  }

  function userName() {
    return (
      user?.user_metadata?.["full_name"] ||
      user?.user_metadata?.["name"] ||
      user?.email ||
      userId
    );
  }

  function isSuspended() {
    return Boolean(
      user?.banned_until && new Date(user.banned_until) > new Date(),
    );
  }

  function applicationId(application: ApplicationView) {
    return (
      application?.client_id ||
      application?.clientId ||
      application?.application_id ||
      application?.id ||
      ""
    );
  }

  function applicationLabel(application: ApplicationView) {
    const id = applicationId(application);
    return [application?.name || application?.client_name || application?.clientName, id]
      .filter(Boolean)
      .join(" · ");
  }

  function roleFromAssignment(assignment: UserRoleView) {
    return assignment?.role || assignment;
  }

  function roleKey(assignment: UserRoleView) {
    const role = roleFromAssignment(assignment);
    return assignment?.id || assignment?.assignment_id || role?.id || role?.role_id;
  }

  function normalizedPermission(permission: UserPermissionView) {
    if (typeof permission === "string") return { name: permission };
    return {
      ...permission,
      name: permission?.name || permission?.permission || permission?.id || "-",
    };
  }

  function permissionKey(permission: UserPermissionView) {
    const normalized = normalizedPermission(permission);
    return normalized.id || normalized.name;
  }

  type UserLoadContext = { generation: number; userId: string; tab: string; applicationId: string };

  function isCurrentLoad(loadContext: UserLoadContext) {
    const applicationContext =
      activeTab === "roles" ? selectedApplicationId : "";
    return (
      loadContext.generation === loadGeneration &&
      loadContext.userId === userId &&
      loadContext.tab === activeTab &&
      loadContext.applicationId === applicationContext
    );
  }

  async function loadUserCapabilities(loadContext: UserLoadContext) {
    capabilitiesLoading = true;
    capabilitiesError = null;
    capabilities = {};
    try {
      const capabilityResponse = await getCapabilities();
      if (isCurrentLoad(loadContext)) {
        capabilities = capabilityResponse?.capabilities || {};
      }
    } catch (requestError) {
      if (isCurrentLoad(loadContext)) capabilitiesError = requestError;
    } finally {
      if (isCurrentLoad(loadContext)) capabilitiesLoading = false;
    }
  }

  function retryUserCapabilities() {
    return loadUserCapabilities({
      generation: loadGeneration,
      userId,
      tab: activeTab,
      applicationId: "",
    });
  }

  async function loadUser() {
    const loadContext = {
      generation: loadGeneration + 1,
      userId,
      tab: activeTab,
      applicationId: activeTab === "roles" ? selectedApplicationId : "",
    };
    loadGeneration = loadContext.generation;
    loading = true;
    error = null;
    if (loadContext.tab === "roles") {
      roles = [];
      permissions = [];
    }
    try {
      const userResponse = await getUser(loadContext.userId);
      if (!isCurrentLoad(loadContext)) return;
      user = userResponse;
      if (loadContext.tab === "settings") {
        void loadUserCapabilities(loadContext);
      } else if (loadContext.tab === "roles") {
        const [applicationResponse, roleResponse, permissionResponse, catalogRoleResponse] =
          await Promise.all([
            listApplications(),
            getUserRoles(
              loadContext.userId,
              loadContext.applicationId || undefined,
            ),
            getUserPermissions(
              loadContext.userId,
              undefined,
              loadContext.applicationId || undefined,
            ),
            listRoles().catch(() => null),
          ]);
        if (!isCurrentLoad(loadContext)) return;
        applications = collectionItems<ApplicationView>(applicationResponse);
        roles = collectionItems<UserRoleView>(roleResponse);
        permissions =
          permissionResponse?.permissions || collectionItems(permissionResponse);
        availableRoles = catalogRoleResponse
          ? collectionItems<RoleView>(catalogRoleResponse)
          : [];
      } else if (loadContext.tab === "logs") {
        const logResponse = await listUserLogs(loadContext.userId, { limit: 50 });
        if (isCurrentLoad(loadContext)) logs = collectionItems<AuditEntryView>(logResponse);
      } else if (loadContext.tab === "organizations") {
        const organizationResponse = await listUserOrganizations(loadContext.userId);
        if (isCurrentLoad(loadContext)) organizations = collectionItems<OrganizationView>(organizationResponse);
      } else if (loadContext.tab === "grants") {
        const grantResponse = await listUserGrants(loadContext.userId);
        if (isCurrentLoad(loadContext)) grants = collectionItems<UserGrantView>(grantResponse);
      }
    } catch (requestError) {
      if (isCurrentLoad(loadContext)) error = requestError;
    } finally {
      if (isCurrentLoad(loadContext)) loading = false;
    }
  }

  async function toggleSuspension() {
    saving = true;
    error = null;
    try {
      if (isSuspended()) await unsuspendUser(userId);
      else await suspendUser(userId, {});
      await loadUser();
      notification.success(t("toast.updated"));
    } catch (requestError) {
      error = requestError;
    }
    saving = false;
  }

  async function handleDeleteUser() {
    if (saving) return;
    if (!(await confirm(t("users.deleteConfirm")))) return;
    saving = true;
    error = null;
    try {
      await deleteUser(userId);
      notification.success(t("toast.deleted"));
      await goto(resolve("/users"));
    } catch (requestError) {
      error = requestError;
    } finally {
      saving = false;
    }
  }

  async function handleResetMfaFactor(factorId: string) {
    if (saving || !factorId) return;
    if (!(await confirm(t("users.detail.resetMfaConfirm")))) return;
    saving = true;
    error = null;
    try {
      await resetUserMfa(userId, factorId);
      await loadUser();
      notification.success(t("toast.deleted"));
    } catch (requestError) {
      error = requestError;
    } finally {
      saving = false;
    }
  }

  async function handleGenerateActionLink() {
    if (!userId || generatingLink) return;
    generatingLink = true;
    generatedActionLink = null;
    error = null;
    try {
      const trimmedRedirect = actionLinkRedirectTo.trim();
      const result = await generateUserActionLink(userId, {
        type: actionLinkType,
        ...(trimmedRedirect ? { redirect_to: trimmedRedirect } : {}),
      });
      generatedActionLink = result.action_link;
      notification.success(t("users.detail.actionLinkGenerated"));
    } catch (requestError) {
      error = requestError;
    } finally {
      generatingLink = false;
    }
  }

  async function handleAssignUserRole() {
    if (saving || !assignRoleId) return;
    saving = true;
    error = null;
    try {
      await assignRole(assignRoleId, {
        user_id: userId,
        ...(selectedApplicationId ? { application_id: selectedApplicationId } : {}),
      });
      assignRoleId = "";
      await loadUser();
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = requestError;
    } finally {
      saving = false;
    }
  }

  async function handleRevokeUserRole(assignment: UserRoleView) {
    const role = roleFromAssignment(assignment);
    const targetRoleId = role?.id || role?.role_id || "";
    const targetAssignmentId = assignment?.id || assignment?.assignment_id || "";
    if (saving || !targetRoleId || !targetAssignmentId) return;
    if (!(await confirm(t("users.detail.revokeRoleConfirm")))) return;
    saving = true;
    error = null;
    try {
      await revokeRole(targetRoleId, targetAssignmentId);
      await loadUser();
      notification.success(t("toast.deleted"));
    } catch (requestError) {
      error = requestError;
    } finally {
      saving = false;
    }
  }

  let lastLoadKey = "";
  $effect(() => {
    if (userId !== applicationContextUserId) {
      selectedApplicationId = "";
      applicationContextUserId = userId;
    }
    const applicationContext = activeTab === "roles" ? selectedApplicationId : "";
    const loadKey = `${userId}:${activeTab}:${applicationContext}`;
    if (!userId || loadKey === lastLoadKey) return;
    lastLoadKey = loadKey;
    void loadUser();
  });
</script>

<div class="mb-5">
  <a
    href={resolve("/users")}
    class="text-sm font-medium text-brand-700 hover:text-brand-900"
    >← {t("Users")}</a
  >
  <ContentPageHeader
    title={String(userName())}
    description={userId}
    headingLevel="h2"
    class="mt-3"
  >
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-2">
        <CopyButton value={userId} description={t("ID")} />
        <a
          href={resolveConsolePath(
            `/audit-logs?resource_type=user&resource_id=${encodeURIComponent(userId)}`,
            base,
          )}
          class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-50"
        >
          {t("Audit Logs")}
        </a>
        {#if user}
          <button
            type="button"
            disabled={saving}
            onclick={async () => {
              if (!isSuspended() && !(await confirm(t("users.suspendConfirm")))) return;
              void toggleSuspension();
            }}
            class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-50 disabled:opacity-50"
          >
            {isSuspended() ? t("users.restore") : t("Suspend")}
          </button>
          <button
            type="button"
            disabled={saving}
            onclick={() => void handleDeleteUser()}
            class="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            {t("users.delete")}
          </button>
        {/if}
      </div>
    {/snippet}
  </ContentPageHeader>
</div>

<DetailTabs
  {tabs}
  {activeTab}
  basePath={`/users/${encodeURIComponent(userId)}`}
/>

<RequestState {loading} {error} onRetry={loadUser}>
  {#if activeTab === "settings"}
    <div class="grid gap-5 lg:grid-cols-2">
      <DataPanel title={t("Details")} headingLevel="h3">
        <DescriptionList
          items={[
            { label: t("Email"), value: user?.email || "-" },
            { label: t("Phone"), value: user?.phone || "-" },
            { label: t("users.createdAt"), value: timestamp(user?.created_at) },
            { label: t("users.lastSignIn"), value: timestamp(user?.last_sign_in_at) },
          ]}
        />
      </DataPanel>
      <DataPanel title={t("users.mfaFactors")} description={t("mfa.supabaseBoundary")} headingLevel="h3">
        <div class="mt-4 space-y-2">
          {#each (user?.factors || []).filter((factor) => factor.factor_type === "totp") as factor (factor.id)}
            <div class="flex items-center justify-between gap-3 rounded-lg border border-surface-200 px-3 py-2">
              <div class="min-w-0">
                <p class="text-sm font-medium text-surface-900">
                  TOTP · {factor.friendly_name || factor.id}
                </p>
                <p class="mt-1 text-xs text-surface-500">
                  {factor.status || "-"}
                </p>
              </div>
              {#if factor.id}
                <button
                  type="button"
                  disabled={saving}
                  onclick={() => void handleResetMfaFactor(factor.id || "")}
                  class="shrink-0 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {t("users.detail.resetMfa")}
                </button>
              {/if}
            </div>
          {:else}
            <p class="rounded-lg bg-surface-50 p-4 text-sm text-surface-500">
              {t("users.noMfaFactors")}
            </p>
          {/each}
        </div>
        <p class="mt-3 text-xs text-surface-500">
          {t("mfa.aalCapabilityHint")}
        </p>
      </DataPanel>
      <DataPanel
        title={t("users.linkedIdentities")}
        description={t("users.linkedIdentitiesDescription")}
        headingLevel="h3"
      >
        <div class="mt-4 space-y-2">
          {#each user?.identities || [] as identity (identity.id || identity.identity_id || identity.provider)}
            <div class="rounded-lg border border-surface-200 px-3 py-2">
              <p class="text-sm font-medium text-surface-900">
                {identity.provider || t("common.notAvailable")}
              </p>
              <p class="mt-1 break-all font-mono text-xs text-surface-500">
                {identity.identity_id || identity.id || t("common.notAvailable")}
              </p>
            </div>
          {:else}
            <p class="rounded-lg bg-surface-50 p-4 text-sm text-surface-500">
              {t("users.noLinkedIdentities")}
            </p>
          {/each}
        </div>
      </DataPanel>
      <DataPanel
        title={t("users.detail.actionLinkTitle")}
        description={t("users.detail.actionLinkDescription")}
        headingLevel="h3"
      >
        {#if capabilities["gotrue_admin_generate_link"]?.available}
          <div class="mt-3 space-y-3">
            <div>
              <label for="action-link-type" class="mb-1 block text-xs font-medium text-surface-600">
                {t("users.detail.actionLinkType")}
              </label>
              <select id="action-link-type" bind:value={actionLinkType} class="w-full text-sm">
                <option value="recovery">recovery</option>
                <option value="magiclink">magiclink</option>
              </select>
            </div>
            <div>
              <label for="action-link-redirect" class="mb-1 block text-xs font-medium text-surface-600">
                {t("Redirect URI")}
              </label>
              <input id="action-link-redirect" bind:value={actionLinkRedirectTo} placeholder="https://app.example.com/auth/callback" class="w-full text-sm font-mono" />
            </div>
            <button
              type="button"
              disabled={generatingLink}
              onclick={handleGenerateActionLink}
              class="rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {generatingLink ? t("Loading...") : t("users.detail.generateActionLink")}
            </button>
            {#if generatedActionLink}
              <div class="flex items-center justify-between gap-2 rounded-lg border border-surface-200 bg-surface-50 p-2.5">
                <code class="truncate text-xs text-surface-800">{generatedActionLink}</code>
                <CopyButton value={generatedActionLink} description={t("users.detail.actionLinkTitle")} />
              </div>
            {/if}
          </div>
        {:else}
          <p class="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {t("users.detail.actionLinkUnavailable")}
          </p>
        {/if}
      </DataPanel>
      <section class="lg:col-span-2">
        <SectionHeader
          title={t("users.adminSecurityCapabilities")}
          description={t("users.adminSecurityCapabilitiesDescription")}
        />
        <div class="mt-4">
          <RequestState
            loading={capabilitiesLoading}
            error={capabilitiesError}
            onRetry={retryUserCapabilities}
          >
            <div class="grid gap-4 lg:grid-cols-2">
              {#each userCapabilityNames as capabilityName (capabilityName)}
                <CapabilityStatus
                  name={capabilityName}
                  capability={capabilities[capabilityName]}
                />
              {/each}
            </div>
          </RequestState>
        </div>
      </section>
    </div>
  {:else if activeTab === "roles"}
    <RequestState>
      <section class="console-card grid gap-4 p-4 md:grid-cols-2">
        <div>
          <label
            for="user-application-context"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("users.applicationContext")}</label
          >
          <select
            id="user-application-context"
            bind:value={selectedApplicationId}
            class="w-full rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">{t("users.projectWide")}</option>
            {#each applications as application (applicationId(application))}
              <option value={applicationId(application)}>
                {applicationLabel(application)}
              </option>
            {/each}
          </select>
        </div>
        {#if availableRoles.length > 0}
          <div data-user-detail-assign-role>
            <label
              for="user-assign-role"
              class="mb-1 block text-sm font-medium text-surface-700"
              >{t("users.detail.assignRole")}</label
            >
            <div class="flex gap-2">
              <select
                id="user-assign-role"
                bind:value={assignRoleId}
                disabled={saving}
                class="min-w-0 flex-1 rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">{t("users.detail.selectRole")}</option>
                {#each availableRoles as roleOption (roleOption.id)}
                  <option value={roleOption.id}>{roleOption.name}</option>
                {/each}
              </select>
              <button
                type="button"
                disabled={saving || !assignRoleId}
                onclick={() => void handleAssignUserRole()}
                class="shrink-0 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {t("users.detail.assignRole")}
              </button>
            </div>
          </div>
        {/if}
      </section>
      {#if roles.length}
        <div class="space-y-3">
          {#each roles as assignment (roleKey(assignment))}
            {@const role = roleFromAssignment(assignment)}
            {@const targetRoleId = role?.id || role?.role_id || ""}
            {@const targetAssignmentId = assignment?.id || assignment?.assignment_id || ""}
            <div class="console-card flex items-start justify-between gap-4 p-4">
              <div class="min-w-0">
                {#if targetRoleId}
                  <a
                    href={resolve(`/roles/${encodeURIComponent(targetRoleId)}/general`)}
                    class="font-semibold text-brand-700 hover:underline"
                  >
                    {role.name || role.role_name || role.role_id}
                  </a>
                {:else}
                  <p class="font-semibold text-surface-900">
                    {role.name || role.role_name || role.role_id}
                  </p>
                {/if}
                {#if role.description}
                  <p class="mt-1 text-sm text-surface-500">
                    {role.description}
                  </p>
                {/if}
              </div>
              {#if targetRoleId && targetAssignmentId}
                <button
                  type="button"
                  disabled={saving}
                  onclick={() => void handleRevokeUserRole(assignment)}
                  class="shrink-0 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {t("Revoke")}
                </button>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <p class="console-card p-4 text-sm text-surface-500">{t("users.noRoles")}</p>
      {/if}
      <section class="console-card p-4">
        <h3 class="font-semibold text-surface-900">{t("users.permissions")}</h3>
        <div class="mt-3 space-y-2">
          {#each permissions as permission (permissionKey(permission))}
            {@const item = normalizedPermission(permission)}
            <div class="rounded-lg border border-surface-200 px-3 py-2">
              <p class="text-sm font-medium text-surface-900">{permissionLabel(item, t)}</p>
              <code class="text-xs text-surface-400">{item.name}</code>
              {#if permissionDescription(item, t)}
                <p class="mt-1 text-xs text-surface-500">{permissionDescription(item, t)}</p>
              {/if}
            </div>
          {:else}
            <p class="text-sm text-surface-500">{t("users.noPermissions")}</p>
          {/each}
        </div>
      </section>
    </RequestState>
  {:else if activeTab === "logs"}
    <RequestState empty={logs.length === 0} emptyTitle="No audit log entries">
      <DataTableShell caption={t("Audit Logs")} count={logs.length}>
        <table class="min-w-[40rem] w-full text-sm">
          <thead
            ><tr
              ><th>{t("Time")}</th><th>{t("Event")}</th><th>{t("Resource")}</th
              ></tr
            ></thead
          ><tbody
            >{#each logs as log (log.id)}<tr
                ><td>{timestamp(log.created_at || log.createdAt)}</td><td
                  >{log.event_type || log.eventType}</td
                ><td>{log.resource_type || log.resourceType || "-"}</td></tr
              >{/each}</tbody
          >
        </table>
      </DataTableShell>
    </RequestState>
  {:else if activeTab === "organizations"}
    <RequestState
      empty={organizations.length === 0}
      emptyTitle="organizations.noData"
    >
      <div class="space-y-3">
        {#each organizations as organization (organization.id || organization.organization_id)}<a
            href={resolve(
              `/organizations/${encodeURIComponent(organization.id || organization.organization_id || "")}/settings`,
            )}
            class="console-card console-card-hover block p-4"
            ><p class="font-semibold text-surface-900">
              {organization.name ||
                organization.organization_name ||
                organization.organization_id}
            </p>
            <p class="mt-1 text-sm text-surface-500">
              {organization.role || organization.role_name || ""}
            </p></a
          >{/each}
      </div>
    </RequestState>
  {:else if activeTab === "grants"}
    <RequestState empty={grants.length === 0} emptyTitle="users.noGrants">
      <div class="space-y-3">
        {#each grants as grant (grant.id || grant.client_id)}
          <section class="console-card p-4">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p class="font-semibold text-surface-900">
                  {grant.client_name || grant.client_id}
                </p>
                <p class="mt-1 font-mono text-xs text-surface-500">
                  {grant.client_id}
                </p>
              </div>
              <div class="text-right text-xs text-surface-500">
                <p title={t("users.grantReadonlyHint")}>{t("users.grantSource")}</p>
                <p class="mt-1 font-medium text-surface-700">
                  {grant.source === "gotrue" ? "GoTrue" : grant.source}
                </p>
                <button
                  type="button"
                  disabled
                  title={t("users.revokeUnavailable")}
                  class="mt-2 rounded-lg border border-surface-300 px-2.5 py-1 text-xs font-medium text-surface-400 disabled:cursor-not-allowed"
                >
                  {t("users.revokeGrant")}
                </button>
              </div>
            </div>
            <div class="mt-4">
              <p class="text-xs text-surface-500">{t("users.grantScopes")}</p>
              <div class="mt-2 flex flex-wrap gap-2">
                {#each grant.scopes || [] as scope (scope)}
                  <span
                    class="rounded-full bg-surface-100 px-2.5 py-1 font-mono text-xs text-surface-700"
                    >{scope}</span
                  >
                {:else}
                  <span class="text-sm text-surface-500">
                    {t("common.notAvailable")}
                  </span>
                {/each}
              </div>
            </div>
            <p class="mt-4 text-xs text-surface-500">
              {t("users.grantedAt")}: {timestamp(grant.granted_at)}
            </p>
          </section>
        {/each}
      </div>
    </RequestState>
  {/if}
</RequestState>
