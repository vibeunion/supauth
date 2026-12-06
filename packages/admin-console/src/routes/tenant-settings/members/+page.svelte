<script lang="ts">
  import DataTableShell from "@svadmin/ui/components/DataTableShell.svelte";
  import DataPanel from "@svadmin/ui/components/content/DataPanel.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import { adminEndpoints, decodeSchema, type AdminEndpointResult } from "@supauth/shared";
  import { onMount } from "svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import { AdminApiError } from "#lib/admin-api.js";
  import {
    createTenantInvitation,
    getCapabilities,
    listTenantInvitations,
    listTenantMembers,
    removeTenantMember,
    updateTenantMember,
  } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { capabilityAvailable, collectionItems } from "#lib/resource-page.js";
  import {
    invitationStatusLabelKey,
    tenantRoleLabelKey,
  } from "#lib/tenant-settings.js";

  let members = $state<AdminEndpointResult<"listTenantMembers">["items"]>([]);
  let invitations = $state<AdminEndpointResult<"listTenantInvitations">["items"]>([]);
  let invite = $state({ email: "", role: "viewer" });
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<unknown>(null);

  async function loadMembers() {
    loading = true;
    error = null;
    try {
      const capabilities = await getCapabilities();
      if (!capabilityAvailable(capabilities, "tenant_collaborators_v1")) {
        throw new AdminApiError(
          t("state.unsupportedDescription"),
          501,
          "capability_unavailable",
        );
      }
      const [memberResponse, invitationResponse] = await Promise.all([
        listTenantMembers(),
        listTenantInvitations(),
      ]);
      members = collectionItems<AdminEndpointResult<"listTenantMembers">["items"][number]>(memberResponse);
      invitations = collectionItems<AdminEndpointResult<"listTenantInvitations">["items"][number]>(invitationResponse);
    } catch (requestError) {
      error = requestError;
    }
    loading = false;
  }

  async function runMutation(command: () => Promise<unknown>) {
    saving = true;
    error = null;
    try {
      await command();
      await loadMembers();
    } catch (requestError) {
      error = requestError;
    }
    saving = false;
  }

  function sendInvitation() {
    return runMutation(async () => {
      await createTenantInvitation(decodeSchema(adminEndpoints.createTenantInvitation.input.properties.body, invite));
      invite = { email: "", role: "viewer" };
    });
  }

  function changeMemberRole(memberId: string, event: Event & {currentTarget: HTMLSelectElement}) {
    const role = event.currentTarget.value;
    return runMutation(() => updateTenantMember(memberId,
      decodeSchema(adminEndpoints.updateTenantMember.input.properties.body, { role }),
    ));
  }

  onMount(loadMembers);
</script>

<div class="mb-6">
  <ContentPageHeader title={t("tenant.members.title")} headingLevel="h2" />
  <p class="mt-2 text-sm text-surface-500">
    {t("tenant.members.description")}
  </p>
</div>

<RequestState {loading} {error} onRetry={loadMembers}>
  <div class="space-y-5">
    <DataPanel title={t("tenant.members.invite")} headingLevel="h3">
      <div class="mt-4 grid gap-3 md:grid-cols-[1fr_10rem_auto]">
        <input
          type="email"
          bind:value={invite.email}
          aria-label={t("Email")}
          placeholder="admin@example.com"
        /><select bind:value={invite.role} aria-label={t("tenant.members.role")}
          ><option value="viewer">{t("tenant.role.viewer")}</option><option value="member"
            >{t("tenant.role.member")}</option
          ><option value="admin">{t("tenant.role.admin")}</option><option value="owner"
            >{t("tenant.role.owner")}</option
          ></select
        ><button
          disabled={saving || !invite.email.trim()}
          onclick={sendInvitation}
          class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >{t("organizations.invite")}</button
        >
      </div>
    </DataPanel>
    <RequestState empty={members.length === 0} emptyTitle={t("tenant.members.empty")}>
      <DataTableShell caption={t("tenant.members.title")} count={members.length} stickyActions>
        <table class="w-full text-sm">
          <thead class="border-b border-surface-200 bg-surface-50">
            <tr>
              <th class="px-4 py-3 text-left font-medium text-surface-600">{t("Email")}</th>
              <th class="px-4 py-3 text-left font-medium text-surface-600">{t("tenant.members.role")}</th>
              <th class="px-4 py-3 text-right font-medium text-surface-600"></th>
            </tr>
          </thead>
          <tbody>
            {#each members as member (member.id)}
              <tr class="border-b border-surface-100">
                <td class="px-4 py-3 text-surface-900">
                  {member.email || ("user_id" in member && typeof member.user_id === "string" ? member.user_id : "")}
                </td>
                <td class="px-4 py-3">
                  <select
                    value={member.role}
                    aria-label={t("tenant.members.role")}
                    onchange={(event) => changeMemberRole(member.id, event)}
                    class="rounded-lg border border-surface-300 bg-white px-2.5 py-1 text-sm"
                  >
                    <option value="viewer">{t("tenant.role.viewer")}</option>
                    <option value="member">{t("tenant.role.member")}</option>
                    <option value="admin">{t("tenant.role.admin")}</option>
                    <option value="owner">{t("tenant.role.owner")}</option>
                  </select>
                </td>
                <td class="px-4 py-3 text-right">
                  <button
                    disabled={saving}
                    onclick={() =>
                      runMutation(() => removeTenantMember(member.id))}
                    class="text-sm text-red-600 hover:text-red-800 disabled:opacity-50"
                  >{t("Delete")}</button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </DataTableShell>
    </RequestState>
    <DataPanel title={t("organizations.invitations")} headingLevel="h3">
      <div class="mt-4 space-y-2">
        {#each invitations as invitation (invitation.id)}<p
            class="rounded-lg bg-surface-50 px-3 py-2 text-sm text-surface-600"
          >
            {invitation.email} · {t(tenantRoleLabelKey(invitation.role))} ·
            {t(invitationStatusLabelKey(invitation.status))}
          </p>{/each}
      </div>
    </DataPanel>
  </div>
</RequestState>
