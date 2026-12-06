<script lang="ts">
  import { t } from "#lib/i18n.js";

  let {
    rolesCount,
    uniquePermissionsCount,
    highRiskRolesCount,
    customPermissionsCount,
  }: {
    rolesCount: number;
    uniquePermissionsCount: number;
    highRiskRolesCount: number;
    customPermissionsCount: number;
  } = $props();
</script>

<div class="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
  <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
    <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
      {t("roles.totalRoles")}
    </p>
    <p class="mt-1 text-2xl font-bold text-surface-950">{rolesCount}</p>
  </div>
  <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
    <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
      {t("roles.uniquePermissions")}
    </p>
    <p class="mt-1 text-2xl font-bold text-surface-950">
      {uniquePermissionsCount}
    </p>
  </div>
  <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
    <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
      {t("roles.highRiskRoles")}
    </p>
    <p
      class="mt-1 text-2xl font-bold {highRiskRolesCount > 0
        ? 'text-red-600'
        : 'text-surface-950'}"
    >
      {highRiskRolesCount}
    </p>
  </div>
  <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
    <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
      {t("roles.customPermissions")}
    </p>
    <p class="mt-1 text-2xl font-bold text-surface-950">
      {customPermissionsCount}
    </p>
  </div>
</div>
