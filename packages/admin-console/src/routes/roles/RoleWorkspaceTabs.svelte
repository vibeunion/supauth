<script lang="ts">
  import { t } from "#lib/i18n.js";

  type RoleTab = "permissions" | "assignments" | "advanced";

  interface Props {
    roleName: string;
    activeTab: RoleTab;
    permissionsCount: number;
    assignmentsCount: number;
    customPermissionsCount: number;
    onSelectTab: (tab: RoleTab) => void;
  }

  let {
    roleName,
    activeTab,
    permissionsCount,
    assignmentsCount,
    customPermissionsCount,
    onSelectTab,
  }: Props = $props();
</script>

<div
  role="tablist"
  aria-label={roleName}
  class="inline-flex flex-wrap gap-1 rounded-xl border border-surface-200 bg-surface-50 p-1"
>
  <button
    type="button"
    role="tab"
    aria-selected={activeTab === "permissions"}
    onclick={() => onSelectTab("permissions")}
    class="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors {activeTab === 'permissions'
      ? 'bg-white text-brand-700 shadow-sm'
      : 'text-surface-600 hover:text-surface-900'}"
  >
    {t("roles.tabPermissions")}
    <span class="ml-1.5 rounded-full bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600">
      {permissionsCount}
    </span>
  </button>
  <button
    type="button"
    role="tab"
    aria-selected={activeTab === "assignments"}
    onclick={() => onSelectTab("assignments")}
    class="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors {activeTab === 'assignments'
      ? 'bg-white text-brand-700 shadow-sm'
      : 'text-surface-600 hover:text-surface-900'}"
  >
    {t("roles.tabAssignments")}
    <span class="ml-1.5 rounded-full bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600">
      {assignmentsCount}
    </span>
  </button>
  <button
    type="button"
    role="tab"
    aria-selected={activeTab === "advanced"}
    onclick={() => onSelectTab("advanced")}
    class="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors {activeTab === 'advanced'
      ? 'bg-white text-brand-700 shadow-sm'
      : 'text-surface-600 hover:text-surface-900'}"
  >
    {t("roles.tabAdvanced")}
    <span class="ml-1.5 rounded-full bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600">
      {customPermissionsCount}
    </span>
  </button>
</div>
