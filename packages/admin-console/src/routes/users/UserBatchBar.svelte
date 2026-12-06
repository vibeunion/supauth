<script lang="ts">
  import BatchActionBar from "@svadmin/ui/components/BatchActionBar.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import type { RoleView } from "#lib/management-view-types.js";
  import { t } from "#lib/i18n.js";

  interface Props {
    selectedCount: number;
    totalCount: number;
    batchPending: boolean;
    selectedActiveCount: number;
    selectedSuspendedCount: number;
    mutationStorageReady: boolean;
    availableRoles: RoleView[];
    batchRoleId: string;
    batchNotice: { tone: "info" | "warning" | "danger"; message: string } | null;
    onClear: () => void;
    onBatchSuspend: (shouldSuspend: boolean) => void;
    onBatchAssignRole: () => void;
  }

  let {
    selectedCount,
    totalCount,
    batchPending,
    selectedActiveCount,
    selectedSuspendedCount,
    mutationStorageReady,
    availableRoles,
    batchRoleId = $bindable(),
    batchNotice,
    onClear,
    onBatchSuspend,
    onBatchAssignRole,
  }: Props = $props();
</script>

{#if batchNotice}
  <FeedbackNotice tone={batchNotice.tone} message={batchNotice.message} class="mb-4" />
{/if}
{#if selectedCount > 0}
  <div data-users-batch-bar class="mb-4">
    <BatchActionBar
      {selectedCount}
      {totalCount}
      selectedLabel={t("users.batch.selected", { count: selectedCount })}
      clearLabel={t("users.batch.clear")}
      pending={batchPending}
      onclear={onClear}
    >
      {#snippet actions()}
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={batchPending || selectedActiveCount === 0 || !mutationStorageReady}
            onclick={() => onBatchSuspend(true)}
            class="rounded-lg border border-surface-300 bg-white px-2.5 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("users.batch.suspend")}
          </button>
          <button
            type="button"
            disabled={batchPending || selectedSuspendedCount === 0 || !mutationStorageReady}
            onclick={() => onBatchSuspend(false)}
            class="rounded-lg border border-surface-300 bg-white px-2.5 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("users.batch.restore")}
          </button>
          {#if availableRoles.length > 0}
            <div class="flex items-center gap-1.5">
              <select
                aria-label={t("users.batch.selectRole")}
                bind:value={batchRoleId}
                disabled={batchPending}
                class="h-8 rounded-lg border border-surface-300 bg-white px-2 text-xs text-surface-700"
              >
                <option value="">{t("users.batch.selectRole")}</option>
                {#each availableRoles as roleOption (roleOption.id)}
                  <option value={roleOption.id}>{roleOption.name}</option>
                {/each}
              </select>
              <button
                type="button"
                disabled={batchPending || !batchRoleId}
                onclick={onBatchAssignRole}
                class="rounded-lg bg-brand-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("users.batch.assignRole")}
              </button>
            </div>
          {/if}
        </div>
      {/snippet}
    </BatchActionBar>
  </div>
{/if}
