<script lang="ts">
  import { t } from "#lib/i18n.js";
  import type { WebhookView } from "#lib/management-view-types.js";
  import {
    type DiagnosticState,
    deliveryStatus,
    formatTime,
    getField,
    logSignatureState,
    signingState,
  } from "./webhook-view.js";

  let {
    webhook,
    diagnostic,
  }: {
    webhook: WebhookView;
    diagnostic: DiagnosticState;
  } = $props();
</script>

<td class="px-4 py-3.5 align-top text-xs text-surface-600">
  <div class="space-y-1">
    <p>
      <span class="font-medium text-surface-700">{t("Last status")}:</span>
      {diagnostic.loaded ? deliveryStatus(diagnostic.last) : t("Not reported")}
    </p>
    <p>
      <span class="font-medium text-surface-700">{t("Last delivery")}:</span>
      {diagnostic.loaded
        ? formatTime(
            getField(
              diagnostic.last,
              "created_at",
              "createdAt",
              "delivered_at",
              "deliveredAt",
            ),
          )
        : t("Not reported")}
    </p>
    <p>
      <span class="font-medium text-surface-700">{t("Recent failures")}:</span>
      {diagnostic.loading
        ? t("Loading...")
        : diagnostic.loaded
          ? diagnostic.failures
          : t("Not reported")}
    </p>
    {#if diagnostic.metrics}
      <p>
        <span class="font-medium text-surface-700">{t("webhooks.metrics24h")}:</span>
        {Math.round(diagnostic.metrics.success_rate * 100)}% ({diagnostic.metrics.delivered_count}/{diagnostic.metrics.total_deliveries}), p95 {diagnostic.metrics.p95_latency_ms}ms
      </p>
    {/if}
    <p>
      <span class="font-medium text-surface-700">{t("Signing")}:</span>
      {signingState(webhook)}
      {#if webhook.signing_key_id || webhook.signingKeyId}
        <code class="ml-1 rounded bg-surface-100 px-1 py-0.5 text-[11px] text-surface-500">
          {webhook.signing_key_id || webhook.signingKeyId}
        </code>
      {/if}
    </p>
    <p class="text-surface-500">
      {t("Signature check:")}
      {diagnostic.loaded ? logSignatureState(diagnostic.last) : t("Not reported")}
    </p>
  </div>
</td>
