<script lang="ts">
  import { t } from "#lib/i18n.js";
  import type { UserMutationLock } from "./user-mutation-helpers.js";

  let {
    locks,
    mutationStorageReady,
    isOwnerPending,
    onAcknowledge,
  }: {
    locks: Array<[string, UserMutationLock]>;
    mutationStorageReady: boolean;
    isOwnerPending: (ownerId: string) => boolean;
    onAcknowledge: (lock: UserMutationLock) => void;
  } = $props();
</script>

<section class="console-card mb-4 border-amber-200 bg-amber-50 p-4">
  <h3 class="font-semibold text-amber-900">{t("mutation.reconcile")}</h3>
  <p class="mt-1 text-sm text-amber-800">{t("mutation.outcomeUnknown")}</p>
  <div class="mt-3 grid gap-2">
    {#each locks as [mutationKey, lock] (mutationKey)}
      <div
        class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white px-3 py-2"
      >
        <code class="break-all text-xs text-surface-700">
          {t("mutation.pending", {
            action: lock.action,
            resourceId: lock.resourceId,
          })}
        </code>
        <button
          type="button"
          disabled={!mutationStorageReady || isOwnerPending(lock.ownerId)}
          onclick={() => onAcknowledge(lock)}
          class="shrink-0 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
          >{t("mutation.allowRetry")}</button
        >
      </div>
    {/each}
  </div>
</section>
