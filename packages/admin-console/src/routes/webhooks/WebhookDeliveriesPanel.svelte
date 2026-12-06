<script lang="ts">
  import type { WebhookAction } from "#lib/management-view-types.js";
  import { t } from "#lib/i18n.js";
  import {
    type DiagnosticState,
    deliverySucceeded,
    formatTime,
  } from "./webhook-view.js";

  interface UnknownWebhookLock {
    action: WebhookAction;
    resourceId: string;
  }

  interface Props {
    webhookId: string;
    unknownLocks: UnknownWebhookLock[];
    diagnostic: DiagnosticState | undefined;
    onAcknowledgeMutation: (action: WebhookAction, resourceId: string) => void | Promise<void>;
  }

  let {
    webhookId,
    unknownLocks,
    diagnostic,
    onAcknowledgeMutation,
  }: Props = $props();
</script>

{#if unknownLocks.length > 0 || diagnostic}
  <tr class="border-b border-surface-100 bg-surface-50/70">
    <td colspan="3" class="px-4 py-3">
      {#each unknownLocks as unknownLock (`${unknownLock.action}:${unknownLock.resourceId}`)}
        <div
          class="mb-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
          role="alert"
        >
          <p>
            {t(
              "A webhook action has an unknown outcome. Reconcile the authoritative webhook or delivery state before allowing it again.",
            )}
            <code class="ml-1">{unknownLock.action}</code>
          </p>
          <button
            onclick={() =>
              void onAcknowledgeMutation(
                unknownLock.action,
                unknownLock.resourceId,
              )}
            class="mt-2 font-semibold underline"
            >{t("I reconciled the state; allow this action again")}</button
          >
        </div>
      {/each}
      {#if diagnostic}
        <div class="rounded-lg border border-surface-200 bg-white p-3">
          <p class="text-xs font-medium text-surface-700">
            {t("Diagnostic:")}
            {diagnostic.status}
          </p>
          {#each diagnostic.logs as log, index (log.id || `${webhookId}-${index}`)}
            <p class="mt-1 text-xs text-surface-500">
              {log.eventType ||
                log.event_type ||
                log.event ||
                t("unknown event")} · {formatTime(
                log.createdAt || log.created_at,
              )} · {deliverySucceeded(log) ? t("delivered") : t("failed")}
            </p>
          {/each}
        </div>
      {/if}
    </td>
  </tr>
{/if}
