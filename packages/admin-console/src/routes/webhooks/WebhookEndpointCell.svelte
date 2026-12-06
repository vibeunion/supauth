<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { t } from "#lib/i18n.js";
  import type { WebhookView } from "#lib/management-view-types.js";

  let { webhook }: { webhook: WebhookView } = $props();
</script>

<td class="max-w-[26rem] px-4 py-3.5 align-top">
  <div class="flex items-start gap-2">
    <a
      href={resolve(`/webhooks/${encodeURIComponent(webhook.id)}/settings`)}
      class="font-mono text-sm font-medium text-surface-900 break-all hover:text-brand-700"
      >{webhook.url}</a
    >
    <CopyButton value={webhook.url} description={t("URL")} />
  </div>
  <div class="mt-2 flex flex-wrap items-center gap-1.5">
    {#each webhook.events || [] as evt (evt)}
      <span
        class="rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700"
        >{evt}</span
      >
    {/each}
  </div>
  <div class="mt-2 flex items-center gap-3 text-xs text-surface-500">
    <span class="font-mono">{webhook.id}</span>
    <a
      href={resolve(
        `/audit-logs?resource_type=webhook&resource_id=${encodeURIComponent(webhook.id)}`,
      )}
      class="font-medium text-brand-700 hover:underline"
    >
      {t("webhooks.auditLogs")}
    </a>
  </div>
</td>
