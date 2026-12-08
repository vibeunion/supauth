<script lang="ts">
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import DataTableShell from '@svadmin/ui/components/DataTableShell.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { notification } from '@svadmin/ui';
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { OrganizationView, OrganizationMemberView, OrganizationApplicationView, OrganizationJitView, ResourceLoadContext, Operation, DurableMutationLocks, CollectionPayload } from "#lib/management-view-types.js";
  import type { SdkEndpointResult } from "@supauth/shared";
  import type { DeepReadonly } from "#lib/authoritative-settings-readback.js";
  import type { WriteCommand } from "#lib/mutation-reconciliation.js";
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { resolve } from "#lib/sveltekit-paths.js";
  import DetailTabs from "#lib/components/DetailTabs.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import { t } from "#lib/i18n.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import {
    capabilityAvailable,
    collectionItems,
    completeCollectionItems,
    createOperationTracker,
    isLatestResourceLoad,
    mutationOutcomeUnknown,
    tabFromRoute,
  } from "#lib/resource-page.js";
  import {
    addOrganizationMember,
    createOrganizationInvitation,
    deleteOrganizationApplication,
    getCapabilities,
    getOrganization,
    getOrganizationBranding,
    getOrganizationJit,
    getOrganizationMfaPolicy,
    listOrganizationApplications,
    listOrganizationInvitations,
    listOrganizationMembers,
    removeOrganizationMember,
    updateOrganization,
    updateOrganizationBranding,
    updateOrganizationJit,
    updateOrganizationMfaPolicy,
    upsertOrganizationApplication,
  } from "#lib/api/client.js";
  import {
    canonicalTrimmedStringSet,
    organizationSettingsAuthority,
    settleAuthoritativeSettingsMutation,
  } from "#lib/authoritative-settings-readback.js";
  import {
    createDurableMutationLockStore,
  } from "#lib/mutation-reconciliation.js";

  const tabs = [
    { value: "settings", labelKey: "detail.settings" },
    { value: "members", labelKey: "detail.members" },
    { value: "m2m", labelKey: "detail.machineToMachine" },
    { value: "branding", labelKey: "detail.branding" },
  ];
  const tabValues = tabs.map((tab) => tab.value);

  type RemovalAction = "remove-member" | "unlink-application";
  type OrganizationLocks = DurableMutationLocks<RemovalAction>;
  let organization = $state<OrganizationView | null>(null);
  let members = $state<OrganizationMemberView[]>([]);
  let invitations = $state<SdkEndpointResult<"listOrganizationInvitations">["items"]>([]);
  let applications = $state<OrganizationApplicationView[]>([]);
  let jit = $state<OrganizationJitView>({ enabled: false, domains: [] });
  let jitDomains = $state("");
  let jitAvailable = $state(false);
  let orgMfaRequired = $state(false);
  let savingMfaPolicy = $state(false);
  let branding = $state<SdkEndpointResult<"getOrganizationBranding">>({ logo_url: "", dark_logo_url: "", primary_color: "" });
  let organizationForm = $state({ name: "", description: "" });
  let settingsBaseline = $state({
    name: "",
    description: "",
    jitEnabled: false,
    jitDomains: "",
  });
  let inviteEmail = $state("");
  let newMember = $state({ user_id: "", role: "member" });
  let newApplication = $state({ app_id: "" });
  let loading = $state(true);
  let saving = $state(false);
  let saved = $state(false);
  let reconciliationStatus = $state<string | null>(null);
  const mutationTracker = createOperationTracker((pending) => {
    saving = pending;
  });
  let error = $state<unknown>(null);
  let mutationLocks = $state<OrganizationLocks>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  const mutationLockStore = createDurableMutationLockStore({
    storageKey: "supaoauth.admin.organization-detail-mutation-locks.v1",
    allowedActions: ["remove-member", "unlink-application"],
    storageProvider: () => globalThis.localStorage,
  });
  let orgId = $derived(page.params.orgId || "");
  let activeTab = $derived(
    tabFromRoute(page.params.tab, tabValues, "settings"),
  );
  let loadGeneration = 0;
  let loadedOrganizationContext = $state<ResourceLoadContext | null>(null);

  function currentLoadContext() {
    return { generation: loadGeneration, resourceId: orgId, tab: activeTab };
  }

  function isCurrentLoad(loadContext: ResourceLoadContext) {
    return isLatestResourceLoad(loadContext, currentLoadContext());
  }

  function currentMutationContext() {
    return loadedOrganizationContext && isCurrentLoad(loadedOrganizationContext)
      ? loadedOrganizationContext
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
      resource: t("organizations.title"),
    });
  }

  function updateMutationLocks(lockCommand: () => OrganizationLocks) {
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

  function removalLock(action: RemovalAction, targetId: string, ownerId = orgId) {
    return { action, ownerId, targetId };
  }

  function removalUnknown(action: RemovalAction, targetId: string) {
    return Boolean(
      orgId &&
        targetId &&
        mutationLockStore.isLocked(
          mutationLocks,
          removalLock(action, targetId),
        ),
    );
  }

  function stageRemoval(action: RemovalAction, targetId: string, ownerId: string) {
    return updateMutationLocks(() =>
      mutationLockStore.stage(
        mutationLocks,
        removalLock(action, targetId, ownerId),
      ),
    );
  }

  function clearRemoval(action: RemovalAction, targetId: string, ownerId = orgId) {
    return updateMutationLocks(() =>
      mutationLockStore.clear(
        mutationLocks,
        removalLock(action, targetId, ownerId),
      ),
    );
  }

  async function acknowledgeRemoval(action: RemovalAction, targetId: string) {
    if (!(await confirm(t("I have reconciled the authoritative organization state.")))) {
      return;
    }
    if (!(await confirm(t("Allow this organization removal to run again?")))) return;
    clearRemoval(action, targetId);
  }

  function memberIdentity(member: OrganizationMemberView) {
    const identity = member?.user_id || member?.userId;
    return typeof identity === "string" ? identity : "";
  }

  function applicationIdentity(application: OrganizationApplicationView) {
    const identity = application?.application_id || application?.applicationId;
    return typeof identity === "string" ? identity : "";
  }

  function completeMemberList(response: CollectionPayload<OrganizationMemberView>) {
    const listedMembers = completeCollectionItems(response);
    if (listedMembers.every((member) => memberIdentity(member))) return listedMembers;
    throw new Error("Management API returned an organization member without an identity");
  }

  function completeApplicationList(response: CollectionPayload<OrganizationApplicationView>) {
    const listedApplications = completeCollectionItems(response);
    if (listedApplications.every((entry) => applicationIdentity(entry))) {
      return listedApplications;
    }
    throw new Error("Management API returned an organization application without an identity");
  }

  async function readOrganizationSettings(resourceId: string) {
    const [organizationResponse, capabilities, mfaPolicyResponse] = await Promise.all([
      getOrganization(resourceId),
      getCapabilities(),
      getOrganizationMfaPolicy(resourceId).catch(() => ({ organization_id: resourceId, require_mfa: false })),
    ]);
    const jitEnabled = capabilityAvailable(
      capabilities,
      "business_organization_jit_v1",
    );
    const jitResponse = jitEnabled
      ? await getOrganizationJit(resourceId)
      : { enabled: false, domains: [] };
    return {
      organizationResponse,
      mfaPolicyResponse,
      jitEnabled,
      jitResponse,
      jitDomainValues: organizationJitDomains(jitResponse),
    };
  }

  function organizationJitDomains(jitResponse: OrganizationJitView) {
    return (
      jitResponse?.domains ||
      jitResponse?.emailDomains ||
      jitResponse?.email_domains ||
      []
    );
  }

  function applyOrganizationSettings(settings: Awaited<ReturnType<typeof readOrganizationSettings>>) {
    applyOrganizationIdentity(settings.organizationResponse);
    orgMfaRequired = settings.mfaPolicyResponse?.require_mfa === true;
    jitAvailable = settings.jitEnabled;
    jit = settings.jitResponse;
    jitDomains = settings.jitDomainValues.join(", ");
    settingsBaseline = {
      name: settings.organizationResponse.name || "",
      description: settings.organizationResponse.description || "",
      jitEnabled: settings.jitResponse.enabled === true,
      jitDomains: settings.jitDomainValues.join(", "),
    };
  }

  let settingsDirty = $derived(
    activeTab === "settings" &&
      !loading &&
      Boolean(organization) &&
      (organizationForm.name !== settingsBaseline.name ||
        organizationForm.description !== settingsBaseline.description ||
        (jitAvailable &&
          (Boolean(jit.enabled) !== settingsBaseline.jitEnabled ||
            jitDomains !== settingsBaseline.jitDomains))),
  );

  function discardSettings() {
    organizationForm = {
      name: settingsBaseline.name,
      description: settingsBaseline.description,
    };
    if (jitAvailable) {
      jit = { ...jit, enabled: settingsBaseline.jitEnabled };
      jitDomains = settingsBaseline.jitDomains;
    }
    saved = false;
    reconciliationStatus = null;
  }

  function applyOrganizationIdentity(organizationResponse: OrganizationView) {
    organization = organizationResponse;
    organizationForm = {
      name: organizationResponse.name || "",
      description: organizationResponse.description || "",
    };
  }

  async function loadOrganization() {
    saved = false;
    reconciliationStatus = null;
    return loadOrganizationData();
  }

  async function loadOrganizationData() {
    const loadContext = {
      generation: loadGeneration + 1,
      resourceId: orgId,
      tab: activeTab,
    };
    loadGeneration = loadContext.generation;
    loadedOrganizationContext = null;
    loading = true;
    error = null;
    organization = null;
    members = [];
    invitations = [];
    applications = [];
    jitAvailable = false;
    try {
      if (loadContext.tab === "settings") {
        const settings = await readOrganizationSettings(loadContext.resourceId);
        if (!isCurrentLoad(loadContext)) return;
        applyOrganizationSettings(settings);
      } else if (loadContext.tab === "members") {
        const organizationResponse = await getOrganization(loadContext.resourceId);
        if (!isCurrentLoad(loadContext)) return;
        applyOrganizationIdentity(organizationResponse);
        const [memberResponse, invitationResponse] = await Promise.all([
          listOrganizationMembers(loadContext.resourceId),
          listOrganizationInvitations(loadContext.resourceId),
        ]);
        if (!isCurrentLoad(loadContext)) return;
        members = collectionItems<OrganizationMemberView>(memberResponse);
        invitations = collectionItems<SdkEndpointResult<"listOrganizationInvitations">["items"][number]>(invitationResponse);
      } else if (loadContext.tab === "m2m") {
        const organizationResponse = await getOrganization(loadContext.resourceId);
        if (!isCurrentLoad(loadContext)) return;
        applyOrganizationIdentity(organizationResponse);
        const applicationResponse = await listOrganizationApplications(
          loadContext.resourceId,
        );
        if (!isCurrentLoad(loadContext)) return;
        applications = collectionItems<OrganizationApplicationView>(applicationResponse);
      } else if (loadContext.tab === "branding") {
        const organizationResponse = await getOrganization(loadContext.resourceId);
        if (!isCurrentLoad(loadContext)) return;
        applyOrganizationIdentity(organizationResponse);
        const brandingResponse = await getOrganizationBranding(
          loadContext.resourceId,
        );
        if (!isCurrentLoad(loadContext)) return;
        branding = brandingResponse;
      }
      if (isCurrentLoad(loadContext)) loadedOrganizationContext = loadContext;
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
    saved = false;
    reconciliationStatus = null;
    error = null;
    try {
      await command(operation.ownerContext, operation);
      if (isCurrentMutation(operation)) await loadOrganizationData();
    } catch (requestError) {
      if (isCurrentMutation(operation)) error = requestError;
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function organizationSettingsMutationDraft(operation: Operation<ResourceLoadContext>) {
    const resourceId = operation.ownerContext.resourceId;
    const organizationResponse = {
      id: resourceId,
      name: organizationForm.name.trim(),
      description: organizationForm.description.trim(),
    };
    const jitEnabled = jitAvailable === true;
    const jitResponse = {
      enabled: jit.enabled === true,
      domains: canonicalTrimmedStringSet(
        jitDomains.split(","),
        "organization.jit.domains",
      ),
    };
    const command = {
      resourceId,
      organizationResponse,
      jitEnabled,
      jitResponse,
    };
    return { command, authority: organizationSettingsAuthority(command) };
  }

  function organizationSettingsWriteCommands(command: DeepReadonly<ReturnType<typeof organizationSettingsMutationDraft>["command"]>) {
    const writeCommands: WriteCommand[] = [
      () =>
        updateOrganization(command.resourceId, {
          name: command.organizationResponse.name,
          description: command.organizationResponse.description,
        }),
    ];
    if (command.jitEnabled) {
      writeCommands.push(() =>
        updateOrganizationJit(command.resourceId, {
          enabled: command.jitResponse.enabled,
          domains: [...command.jitResponse.domains],
        }),
      );
    }
    return writeCommands;
  }

  function applySettingsSaveStatus(reconciliation: { status: string }) {
    saved = reconciliation.status === "success";
    reconciliationStatus = saved ? null : reconciliation.status;
  }

  async function saveSettings() {
    const mutationContext = currentMutationContext();
    if (!mutationContext || saving) return;
    const operation = mutationTracker.begin(mutationContext);
    saved = false;
    reconciliationStatus = null;
    error = null;
    const mutationDraft = organizationSettingsMutationDraft(operation);
    try {
      const reconciliation = await settleAuthoritativeSettingsMutation({
        draft: mutationDraft,
        writeCommands: organizationSettingsWriteCommands,
        readSnapshot: () =>
          readOrganizationSettings(operation.ownerContext.resourceId),
        authorityFromSnapshot: organizationSettingsAuthority,
      });
      if (!isCurrentMutation(operation)) return;
      if (reconciliation.status === "success") {
        applyOrganizationSettings(reconciliation.readBackValue);
        notification.success(t("toast.saved"));
      }
      applySettingsSaveStatus(reconciliation);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  async function saveOrgMfaPolicy() {
    if (!orgId || savingMfaPolicy) return;
    savingMfaPolicy = true;
    error = null;
    try {
      const updated = await updateOrganizationMfaPolicy(orgId, { require_mfa: orgMfaRequired });
      orgMfaRequired = updated.require_mfa === true;
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = requestError;
    } finally {
      savingMfaPolicy = false;
    }
  }

  function inviteMember() {
    return runMutation(async (mutationContext, operation) => {
      await createOrganizationInvitation(mutationContext.resourceId, {
        email: inviteEmail.trim(),
      });
      if (isCurrentMutation(operation)) inviteEmail = "";
    });
  }

  function addMember() {
    return runMutation(async (mutationContext, operation) => {
      await addOrganizationMember(mutationContext.resourceId, newMember);
      if (isCurrentMutation(operation)) {
        newMember = { user_id: "", role: "member" };
      }
    });
  }

  function grantApplication() {
    return runMutation(async (mutationContext, operation) => {
      await upsertOrganizationApplication(
        mutationContext.resourceId,
        newApplication.app_id,
      );
      if (isCurrentMutation(operation)) newApplication = { app_id: "" };
    });
  }

  async function removeMember(userId: string) {
    if (saving || !mutationStorageReady || !userId) return;
    if (removalUnknown("remove-member", userId)) return;
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    if (!(await confirm(t("Remove this member from the organization?")))) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    let removalMayHaveCommitted = false;
    try {
      if (!stageRemoval(
        "remove-member",
        userId,
        operation.ownerContext.resourceId,
      )) return;
      try {
        await removeOrganizationMember(operation.ownerContext.resourceId, userId);
        removalMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        removalMayHaveCommitted = true;
      }
      const response = await listOrganizationMembers(
        operation.ownerContext.resourceId,
      );
      const listedMembers = completeMemberList(response);
      if (listedMembers.some((member) => memberIdentity(member) === userId)) {
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Organization member removal could not be verified. Reconcile members before removing again.",
            ),
          );
        }
        return;
      }
      if (!clearRemoval(
        "remove-member",
        userId,
        operation.ownerContext.resourceId,
      )) return;
      if (isCurrentMutation(operation)) members = listedMembers;
    } catch (requestError) {
      if (isCurrentMutation(operation)) {
        error = removalMayHaveCommitted
          ? new Error(
              t(
                "Organization member read-back failed. Reconcile members before removing again.",
              ),
            )
          : requestError;
      }
      if (!removalMayHaveCommitted) {
        clearRemoval(
          "remove-member",
          userId,
          operation.ownerContext.resourceId,
        );
      }
    } finally {
      mutationTracker.finish(operation);
    }
  }

  async function unlinkApplication(appId: string) {
    if (saving || !mutationStorageReady || !appId) return;
    if (removalUnknown("unlink-application", appId)) return;
    const mutationContext = currentMutationContext();
    if (!mutationContext) return;
    if (!(await confirm(t("Remove this application's organization access?")))) return;
    const operation = mutationTracker.begin(mutationContext);
    error = null;
    let removalMayHaveCommitted = false;
    try {
      if (!stageRemoval(
        "unlink-application",
        appId,
        operation.ownerContext.resourceId,
      )) return;
      try {
        await deleteOrganizationApplication(
          operation.ownerContext.resourceId,
          appId,
        );
        removalMayHaveCommitted = true;
      } catch (requestError) {
        if (!mutationOutcomeUnknown(requestError)) throw requestError;
        removalMayHaveCommitted = true;
      }
      const response = await listOrganizationApplications(
        operation.ownerContext.resourceId,
      );
      const listedApplications = completeApplicationList(response);
      if (listedApplications.some((entry) => applicationIdentity(entry) === appId)) {
        if (isCurrentMutation(operation)) {
          error = new Error(
            t(
              "Organization application unlink could not be verified. Reconcile access before removing again.",
            ),
          );
        }
        return;
      }
      if (!clearRemoval(
        "unlink-application",
        appId,
        operation.ownerContext.resourceId,
      )) return;
      if (isCurrentMutation(operation)) applications = listedApplications;
    } catch (requestError) {
      if (isCurrentMutation(operation)) {
        error = removalMayHaveCommitted
          ? new Error(
              t(
                "Organization application read-back failed. Reconcile access before removing again.",
              ),
            )
          : requestError;
      }
      if (!removalMayHaveCommitted) {
        clearRemoval(
          "unlink-application",
          appId,
          operation.ownerContext.resourceId,
        );
      }
    } finally {
      mutationTracker.finish(operation);
    }
  }

  let lastLoadKey = "";
  $effect(() => {
    const loadKey = `${orgId}:${activeTab}`;
    if (!orgId || loadKey === lastLoadKey) return;
    lastLoadKey = loadKey;
    void loadOrganization();
  });
  onMount(restoreMutationLocks);
</script>

<div class="mb-5">
  <a
    href={resolve("/organizations")}
    class="text-sm font-medium text-brand-700 hover:text-brand-900"
    >← {t("organizations.title")}</a
  >
  <div class="mt-4">
    <ContentPageHeader
      title={organization?.name || orgId}
      headingLevel="h2"
    />
    <div class="mt-2 flex items-center gap-2 font-mono text-xs text-surface-500">
      <span>{orgId}</span>
      <CopyButton value={orgId} description={t("organizations.title")} />
    </div>
  </div>
</div>

<DetailTabs
  {tabs}
  {activeTab}
  basePath={`/organizations/${encodeURIComponent(orgId)}`}
/>
{#if saved}
  <FeedbackNotice message={t("Saved")} tone="info" class="mb-4" />
{/if}
{#if reconciliationStatus}<div
    class="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900"
    role="alert"
  >
    <p class="font-semibold">
      {t(`save.${reconciliationStatus}.title`)}
    </p>
    <p class="mt-1 text-sm text-amber-800">
      {t(`save.${reconciliationStatus}.description`)}
    </p>
  </div>{/if}
{#if mutationStorageError}<FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />{/if}

<RequestState {loading} {error} onRetry={loadOrganization}>
  {#if activeTab === "settings"}
    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("detail.general")}
      </h3>
      <div class="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <label
            for="detail-org-name"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Name")}</label
          ><input
            id="detail-org-name"
            bind:value={organizationForm.name}
            class="w-full"
          />
        </div>
        <div>
          <label
            for="detail-org-description"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Description")}</label
          ><input
            id="detail-org-description"
            bind:value={organizationForm.description}
            class="w-full"
          />
        </div>
      </div>
      {#if jitAvailable}
        <div class="mt-5 rounded-lg border border-surface-200 p-4">
          <label class="flex items-center justify-between"
            ><span class="font-medium text-surface-900"
              >{t("organizations.jitProvisioning")}</span
            ><input type="checkbox" bind:checked={jit.enabled} /></label
          ><label for="jit-domains" class="mt-4 block text-sm text-surface-600"
            >{t("Domains")}</label
          ><input
            id="jit-domains"
            bind:value={jitDomains}
            placeholder="example.com"
            class="mt-1 w-full"
          />
        </div>
      {:else}
        <div class="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p class="font-medium text-amber-900">{t("state.unsupported")}</p>
          <p class="mt-1 text-sm text-amber-800">
            {t("state.unsupportedDescription")}
          </p>
        </div>
      {/if}
      <button
        disabled={saving || !organizationForm.name.trim()}
        onclick={saveSettings}
        class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
        >{saving ? t("Saving...") : t("Save")}</button
      >
    </section>

    <section class="console-card mt-5 p-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 class="text-base font-semibold text-surface-900">
            {t("organizations.mfaPolicyTitle")}
          </h3>
          <p class="mt-1 text-sm text-surface-500">
            {t("organizations.mfaPolicyDescription")}
          </p>
        </div>
        <label class="flex items-center gap-2 text-sm font-medium text-surface-800">
          <input type="checkbox" bind:checked={orgMfaRequired} />
          <span>{t("organizations.requireMfa")}</span>
        </label>
      </div>
      <button
        type="button"
        disabled={savingMfaPolicy}
        onclick={saveOrgMfaPolicy}
        class="mt-4 rounded-lg border border-surface-300 bg-white px-4 py-2 text-sm font-medium text-surface-800 hover:bg-surface-50 disabled:opacity-50"
      >
        {savingMfaPolicy ? t("Saving...") : t("organizations.saveMfaPolicy")}
      </button>
    </section>
  {:else if activeTab === "members"}
    <div class="space-y-5">
      <section class="console-card p-5">
        <h3 class="font-semibold text-surface-900">{t("detail.members")}</h3>
        <div class="mt-4 grid gap-3 md:grid-cols-[1fr_10rem_auto]">
          <input
            bind:value={newMember.user_id}
            aria-label={t("organizations.placeholder.userId")}
            placeholder={t("organizations.placeholder.userId")}
          /><input
            bind:value={newMember.role}
            aria-label={t("organizations.placeholder.role")}
            placeholder={t("organizations.placeholder.role")}
          /><button
            disabled={saving || !newMember.user_id.trim()}
            onclick={addMember}
            class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >{t("Add")}</button
          >
        </div>
      </section>
      <RequestState empty={members.length === 0} emptyTitle="No members"
        ><DataTableShell caption={t("detail.members")} count={members.length}>
          <table class="w-full text-sm">
            <thead class="border-b border-surface-200 bg-surface-50"
              ><tr><th class="px-4 py-3 text-left font-medium text-surface-600">{t("Users")}</th><th class="px-4 py-3 text-left font-medium text-surface-600">{t("Roles")}</th><th class="px-4 py-3 text-right font-medium text-surface-600"></th></tr
              ></thead
            ><tbody
              >{#each members as member (member.id)}{@const memberUserId =
                  member.user_id}<tr class="border-b border-surface-100"
                  ><td class="px-4 py-3 font-medium text-surface-900">{member.email || memberUserId}</td><td class="px-4 py-3"
                    ><StatusPill tone="neutral" label={member.role || member.role_name || "-"} /></td
                  ><td class="px-4 py-3 text-right"
                    ><button
                      disabled={saving ||
                        !mutationStorageReady ||
                        !memberUserId ||
                        removalUnknown("remove-member", memberUserId)}
                      onclick={() => removeMember(memberUserId)}
                      class="text-sm text-red-600 disabled:opacity-50"
                      >{t("Delete")}</button
                    >{#if removalUnknown("remove-member", memberUserId)}<button
                        onclick={() => acknowledgeRemoval("remove-member", memberUserId)}
                        class="ml-2 text-xs font-semibold text-amber-900 underline"
                        >{t("Reconciled; unlock")}</button
                      >{/if}</td
                  ></tr
                >{/each}</tbody
            >
          </table>
        </DataTableShell></RequestState
      >
      <section class="console-card p-5">
        <h3 class="font-semibold text-surface-900">
          {t("organizations.invitations")}
        </h3>
        <div class="mt-4 flex gap-3">
          <input
            type="email"
            bind:value={inviteEmail}
            aria-label={t("Email")}
            placeholder="user@example.com"
            class="min-w-0 flex-1"
          /><button
            disabled={saving || !inviteEmail.trim()}
            onclick={inviteMember}
            class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >{t("organizations.invite")}</button
          >
        </div>
        <div class="mt-4 space-y-2">
          {#each invitations as invitation (invitation.id)}
            {@const inviteLink = invitation.token
              ? `${typeof window !== "undefined" ? window.location.origin : ""}/invite?org_id=${encodeURIComponent(orgId)}&invitation_id=${encodeURIComponent(invitation.id)}&token=${encodeURIComponent(invitation.token)}&org_name=${encodeURIComponent(organization?.name || "")}`
              : ""}
            <div
              class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-50 px-3 py-2 text-sm text-surface-600"
            >
              <span>{invitation.email}</span>
              <div class="flex items-center gap-2">
                {#if inviteLink}
                  <CopyButton
                    value={inviteLink}
                    description={t("organizations.copyInviteLink")}
                    label={t("organizations.copyInviteLink")}
                  />
                {/if}
                <StatusPill
                  tone={invitation.status === "accepted" ? "success" : "info"}
                  label={invitation.status}
                />
              </div>
            </div>
          {/each}
        </div>
      </section>
    </div>
  {:else if activeTab === "m2m"}
    <div class="space-y-5">
      <section class="console-card p-5">
        <h3 class="font-semibold text-surface-900">
          {t("organizations.applicationAccess")}
        </h3>
        <div class="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <input
            bind:value={newApplication.app_id}
            aria-label={t("organizations.applicationAccess")}
            placeholder="client_id"
          /><button
            disabled={saving || !newApplication.app_id.trim()}
            onclick={grantApplication}
            class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >{t("organizations.grant")}</button
          >
        </div>
      </section>
      <RequestState
        empty={applications.length === 0}
        emptyTitle="No applications yet"
        ><div class="space-y-3">
          {#each applications as application (application.application_id || application.applicationId)}{@const appId =
              applicationIdentity(application)}
            <div
              class="console-card flex items-center justify-between gap-4 p-4"
            >
              <span class="font-mono text-sm text-surface-800">{appId}</span
              ><button
                disabled={saving ||
                  !mutationStorageReady ||
                  removalUnknown("unlink-application", appId)}
                onclick={() => unlinkApplication(appId)}
                class="text-sm text-red-600 disabled:opacity-50"
                >{t("Delete")}</button
              >
            </div>
            {#if removalUnknown("unlink-application", appId)}
              <button
                onclick={() => acknowledgeRemoval("unlink-application", appId)}
                class="text-xs font-semibold text-amber-900 underline"
                >{t("I verified access; allow unlink again")}</button
              >
            {/if}
          {/each}
        </div></RequestState
      >
    </div>
  {:else if activeTab === "branding"}
    <section class="console-card p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="text-lg font-semibold text-surface-900">
          {t("detail.branding")}
        </h3>
        <a
          href={`/login?organization_id=${encodeURIComponent(orgId)}`}
          target="_blank"
          rel="noreferrer"
          class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50"
        >
          {t("organizations.previewOrgLogin")} ↗
        </a>
      </div>
      <div class="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <label
            for="org-logo"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Logo URL")}</label
          ><input id="org-logo" bind:value={branding.logo_url} class="w-full" />
        </div>
        <div>
          <label
            for="org-dark-logo"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("organizations.darkLogoUrl")}</label
          ><input id="org-dark-logo" bind:value={branding.dark_logo_url} class="w-full" placeholder="https://..." />
        </div>
        <div>
          <label
            for="org-color"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Primary Color")}</label
          ><input
            id="org-color"
            bind:value={branding.primary_color}
            class="w-full"
          />
        </div>
      </div>
      <button
        disabled={saving}
        onclick={() =>
          runMutation((mutationContext) =>
            updateOrganizationBranding(mutationContext.resourceId, branding),
          )}
        class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >{saving ? t("Saving...") : t("Save")}</button
      >
    </section>
  {/if}
</RequestState>

{#if activeTab === "settings"}
  <UnsavedChangesBar
    dirty={settingsDirty}
    {saving}
    disabled={!organizationForm.name.trim()}
    onSave={saveSettings}
    onDiscard={discardSettings}
  />
{/if}
