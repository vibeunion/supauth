<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import type { AssignmentView } from "#lib/management-view-types.js";
  import { t } from "#lib/i18n.js";
  import {
    assignmentApplication,
    assignmentCreatedAt,
    assignmentOrganization,
  } from "#lib/roles-view-helpers.js";

  let {
    assignment,
    target,
  }: {
    assignment: AssignmentView;
    target: { type: string; id: string };
  } = $props();
</script>

<td class="px-3 py-2 text-surface-700">{target.type}</td>
<td class="px-3 py-2">
  <div class="flex items-center gap-1.5">
    <code class="rounded bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600"
      >{target.id}</code
    >
    {#if target.id && target.id !== "-"}
      <CopyButton value={target.id} description={t("roles.targetId")} />
    {/if}
  </div>
</td>
<td class="px-3 py-2 text-surface-500">{assignmentApplication(assignment)}</td>
<td class="px-3 py-2 text-surface-500">{assignmentOrganization(assignment)}</td>
<td class="px-3 py-2 text-xs text-surface-500">{assignmentCreatedAt(assignment)}</td>
