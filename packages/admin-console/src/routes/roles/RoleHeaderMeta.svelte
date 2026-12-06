<script lang="ts">
  import type { RoleView } from "#lib/management-view-types.js";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { t } from "#lib/i18n.js";

  let {
    role,
    risk,
  }: {
    role: RoleView;
    risk: { label: string; tone: string };
  } = $props();
</script>

<div class="flex flex-wrap items-center gap-3">
  <a
    href={resolve(`/roles/${encodeURIComponent(role.id)}/general`)}
    class="text-2xl font-bold text-surface-950 hover:text-brand-700"
    >{role.name}</a
  >
  <span class="rounded-full border px-2.5 py-1 text-xs font-semibold {risk.tone}"
    >{risk.label}</span
  >
</div>
<p class="mt-2 text-sm text-surface-500">
  {role.description || t("roles.noDescription")}
</p>
