<script lang="ts">
  import { t } from "#lib/i18n.js";

  interface Props {
    grantedCount: number;
    catalogCoveredCount: number;
    catalogTotalCount: number;
    customCount: number;
  }

  let {
    grantedCount,
    catalogCoveredCount,
    catalogTotalCount,
    customCount,
  }: Props = $props();
</script>

<div class="mt-5 grid gap-3 md:grid-cols-3">
  <div class="rounded-xl bg-surface-50 p-3">
    <p class="text-xs font-medium text-surface-400">
      {t("roles.grantedPermissions")}
    </p>
    <p class="mt-1 text-xl font-bold text-surface-950">
      {grantedCount}
    </p>
  </div>
  <div class="rounded-xl bg-surface-50 p-3">
    <p class="text-xs font-medium text-surface-400">
      {t("roles.catalogCoverage")}
    </p>
    <p class="mt-1 text-xl font-bold text-surface-950">
      {catalogCoveredCount} / {catalogTotalCount}
    </p>
  </div>
  <div class="rounded-xl bg-surface-50 p-3">
    <p class="text-xs font-medium text-surface-400">
      {t("roles.customPermissions")}
    </p>
    <p class="mt-1 text-xl font-bold text-surface-950">
      {customCount}
    </p>
  </div>
</div>
