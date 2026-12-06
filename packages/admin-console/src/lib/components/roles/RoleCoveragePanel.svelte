<script lang="ts">
  import { t } from "#lib/i18n.js";

  export type RoleGroupCoverage = {
    group: string;
    ownedCount: number;
    total: number;
  };

  export type CatalogGroupSummary = {
    group: string;
    label: string;
  };

  let {
    selectedGroup,
    permissionQuery,
    catalogGroups,
    coverageEntries,
    onSelectGroup,
    onQueryChange,
  }: {
    selectedGroup: string;
    permissionQuery: string;
    catalogGroups: CatalogGroupSummary[];
    coverageEntries: RoleGroupCoverage[];
    onSelectGroup: (group: string) => void;
    onQueryChange: (query: string) => void;
  } = $props();
</script>

<div class="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm">
  <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
    <div>
      <h4 class="text-lg font-semibold text-surface-950">
        {t("roles.coverageMap")}
      </h4>
      <p class="text-sm text-surface-500">
        {t("roles.coverageHint")}
      </p>
    </div>
    <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
      <select
        value={selectedGroup}
        aria-label={t("roles.allGroups")}
        onchange={(event) => onSelectGroup(event.currentTarget.value)}
        class="rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
      >
        <option value="all">{t("roles.allGroups")}</option>
        {#each catalogGroups as entry (entry.group)}
          <option value={entry.group}>{entry.label}</option>
        {/each}
      </select>
      <input
        value={permissionQuery}
        aria-label={t("roles.searchPermissions")}
        oninput={(event) => onQueryChange(event.currentTarget.value)}
        class="rounded-xl border border-surface-300 px-3 py-2 text-sm"
        placeholder={t("roles.searchPermissions")}
      />
    </div>
  </div>

  <div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
    {#each coverageEntries as coverage (coverage.group)}
      <div class="min-w-[180px] rounded-xl border border-surface-200 p-3">
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm font-semibold text-surface-800">
            {t(`perm.group.${coverage.group}`)}
          </span>
          <span class="text-xs text-surface-500">
            {coverage.ownedCount}/{coverage.total}
          </span>
        </div>
        <div class="mt-2 h-2 overflow-hidden rounded-full bg-surface-100">
          <div
            class="h-full rounded-full bg-brand-500"
            style:width={`${coverage.total ? Math.round((coverage.ownedCount / coverage.total) * 100) : 0}%`}
          ></div>
        </div>
      </div>
    {/each}
  </div>
</div>
