<script lang="ts">
  import { t } from "#lib/i18n.js";

  let { loading }: { loading: boolean } = $props();
</script>

{#if loading}
  <div class="grid gap-4 lg:grid-cols-[20rem_1fr]" aria-busy="true">
    <div class="h-64 animate-pulse rounded-2xl border border-surface-200 bg-white"></div>
    <div class="h-64 animate-pulse rounded-2xl border border-surface-200 bg-white"></div>
  </div>
{:else}
  <div
    class="rounded-2xl border border-dashed border-surface-300 bg-surface-50 p-10 text-center"
  >
    <p class="text-lg font-semibold text-surface-700">
      {t("No roles defined")}
    </p>
    <p class="mt-2 text-sm text-surface-500">
      {t("Create roles to control access with fine-grained permissions")}
    </p>
  </div>
{/if}
