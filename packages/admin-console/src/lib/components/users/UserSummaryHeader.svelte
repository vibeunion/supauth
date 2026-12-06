<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { t } from "#lib/i18n.js";

  let { userId }: { userId: string } = $props();
</script>

<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-surface-200 bg-surface-50 px-4 py-3">
  <div class="flex items-center gap-2 font-mono text-xs text-surface-600">
    <span class="truncate">{userId}</span>
    <CopyButton value={userId} description={t("users.userId")} />
  </div>
  <div class="flex flex-wrap items-center gap-2">
    <a
      href={resolve(`/users/${encodeURIComponent(userId)}/settings`)}
      class="rounded-lg border border-surface-300 bg-white px-2.5 py-1 text-xs font-semibold text-surface-700 hover:bg-surface-50"
    >
      {t("users.viewDetails")}
    </a>
    <a
      href={resolve(
        `/audit-logs?resource_type=user&resource_id=${encodeURIComponent(userId)}`,
      )}
      class="rounded-lg border border-surface-200 bg-white px-2.5 py-1 text-xs font-medium text-surface-600 hover:bg-surface-50"
    >
      {t("users.auditLogs")}
    </a>
  </div>
</div>
