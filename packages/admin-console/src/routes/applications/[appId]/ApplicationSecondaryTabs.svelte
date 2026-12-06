<script lang="ts">
  import DataTableShell from "@svadmin/ui/components/DataTableShell.svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import RequestState from "#lib/components/RequestState.svelte";
  import { t } from "#lib/i18n.js";
  import { updateApplicationAccessControl } from "#lib/api/client.js";
  import type {
    AssignmentView,
    AuditEntryView,
    OrganizationView,
  } from "#lib/management-view-types.js";
  import { type AccessControlForm, timestamp } from "./app-detail-helpers.js";

  interface Props {
    activeTab: string;
    roles: AssignmentView[];
    logs: AuditEntryView[];
    organizations: OrganizationView[];
    accessControl: AccessControlForm;
    saving: boolean;
    onRunMutation: (command: (ownerId: string) => Promise<unknown>) => void | Promise<void>;
  }

  let {
    activeTab,
    roles,
    logs,
    organizations,
    accessControl = $bindable(),
    saving,
    onRunMutation,
  }: Props = $props();
</script>

{#if activeTab === "roles"}
  <RequestState empty={roles.length === 0} emptyTitle="users.noRoles"
    ><div class="space-y-3">
      {#each roles as role (role.id || role.role_id)}<a
          href={resolve(
            `/roles/${encodeURIComponent(role.id || role.role_id)}/general`,
          )}
          class="console-card console-card-hover block p-4"
          ><p class="font-semibold text-surface-900">
            {role.name || role.role_name || role.role_id}
          </p>
          <p class="mt-1 text-sm text-surface-500">
            {role.description || ""}
          </p></a
        >{/each}
    </div></RequestState
  >
{:else if activeTab === "logs"}
  <RequestState empty={logs.length === 0} emptyTitle="No audit log entries"
    ><DataTableShell caption={t("applications.auditLogs")} count={logs.length}>
      <table class="w-full text-sm">
        <thead class="border-b border-surface-200 bg-surface-50"
          ><tr
            ><th class="px-4 py-3 text-left font-medium text-surface-600">{t("Time")}</th><th class="px-4 py-3 text-left font-medium text-surface-600">{t("Event")}</th><th class="px-4 py-3 text-left font-medium text-surface-600">{t("Actor")}</th
            ></tr
          ></thead
        ><tbody
          >{#each logs as log (log.id)}<tr class="border-b border-surface-100"
              ><td class="px-4 py-3 text-surface-600">{timestamp(log.created_at || log.createdAt)}</td><td class="px-4 py-3 font-medium text-surface-900"
                >{log.event_type || log.eventType}</td
              ><td class="px-4 py-3 font-mono text-xs text-surface-500">{log.actor_id || log.actorId || "-"}</td></tr
            >{/each}</tbody
        >
      </table>
    </DataTableShell></RequestState
  >
{:else if activeTab === "rules"}
  <section class="console-card p-6">
    <h3 class="text-lg font-semibold text-surface-900">
      {t("detail.rules")}
    </h3>
    <p class="mt-1 text-sm text-surface-500">
      {t(
        "Restrict this application to approved business organizations without changing GoTrue token ownership.",
      )}
    </p>
    <label
      class="mt-4 flex items-center justify-between rounded-lg border border-surface-200 p-4"
      ><span class="font-medium text-surface-900"
        >{t("Organization required")}</span
      ><input
        type="checkbox"
        bind:checked={accessControl.organization_required}
      /></label
    ><button
      disabled={saving}
      onclick={() =>
        void onRunMutation((ownerId) =>
          updateApplicationAccessControl(ownerId, accessControl),
        )}
      class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >{saving ? t("Saving...") : t("Save")}</button
    >
  </section>
{:else}
  <RequestState
    empty={organizations.length === 0}
    emptyTitle="organizations.noData"
    ><div class="space-y-3">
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
            {organization.role || ""}
          </p></a
        >{/each}
    </div></RequestState
  >
{/if}
