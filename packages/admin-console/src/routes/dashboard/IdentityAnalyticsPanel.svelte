<script lang="ts">
  import DataPanel from "@svadmin/ui/components/content/DataPanel.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import MetricBlock from "@svadmin/ui/components/content/MetricBlock.svelte";
  import StatusPill from "@svadmin/ui/components/content/StatusPill.svelte";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { getIdentityAnalytics } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { errorMessage } from "#lib/resource-page.js";

  interface Props {
    capabilities: AdminEndpointResult<"getCapabilities">["capabilities"];
  }

  let { capabilities }: Props = $props();

  let selectedDays = $state(30);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let analytics = $state<AdminEndpointResult<"getIdentityAnalytics"> | null>(null);

  let analyticsCapability = $derived(
    capabilities["supacloud_identity_analytics_v1"] ?? null,
  );
  let available = $derived(analyticsCapability?.available === true);

  let maxSeriesActivity = $derived.by(() => {
    const points = analytics?.series || [];
    let peak = 1;
    for (const point of points) {
      peak = Math.max(peak, point.sign_ins, point.active_users);
    }
    return peak;
  });

  async function loadAnalytics(days: number) {
    if (!available) return;
    loading = true;
    error = null;
    try {
      analytics = await getIdentityAnalytics({ days });
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const days = selectedDays;
    if (available) {
      void loadAnalytics(days);
    } else {
      analytics = null;
    }
  });
</script>

<DataPanel
  title={t("dashboard.analytics.title")}
  description={t("dashboard.analytics.description")}
  headingLevel="h3"
>
  {#snippet actions()}
    {#if available}
      <div class="flex items-center gap-1">
        {#each [7, 14, 30] as daysOption (daysOption)}
          <button
            type="button"
            onclick={() => (selectedDays = daysOption)}
            class={selectedDays === daysOption
              ? "rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white"
              : "rounded-lg bg-surface-100 px-2.5 py-1 text-xs font-medium text-surface-700 hover:bg-surface-200"}
          >
            {t("dashboard.analytics.daysOption", { days: String(daysOption) })}
          </button>
        {/each}
      </div>
    {:else}
      <StatusPill tone="warning" label={t("dashboard.analytics.capabilityWaiting")} />
    {/if}
  {/snippet}

  {#if !available}
    <FeedbackNotice
      tone="info"
      message={t("dashboard.analytics.unavailableNotice", {
        reason: analyticsCapability?.reason_code || "not_advertised_by_upstream",
      })}
    />
  {:else if error}
    <FeedbackNotice message={error} tone="danger" priority="blocking">
      {#snippet action()}
        <button
          type="button"
          onclick={() => loadAnalytics(selectedDays)}
          class="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
        >
          {t("Refresh")}
        </button>
      {/snippet}
    </FeedbackNotice>
  {:else if loading && !analytics}
    <div class="grid gap-3 md:grid-cols-4" aria-busy="true">
      {#each [1, 2, 3, 4] as skeleton (skeleton)}
        <div class="h-20 animate-pulse rounded-lg bg-surface-100"></div>
      {/each}
    </div>
  {:else if analytics}
    <div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricBlock label="DAU" value={analytics.dau} />
        <MetricBlock label="WAU" value={analytics.wau} />
        <MetricBlock label="MAU" value={analytics.mau} />
        <MetricBlock
          label={t("dashboard.analytics.mfaAdoption")}
          value={`${Math.round(analytics.mfa_adoption_rate * 100)}%`}
          detail={`${analytics.mfa_enrolled_users} / ${analytics.total_users}`}
        />
      </div>

      {#if analytics.series.length > 0}
        <div class="rounded-lg border border-surface-200 bg-surface-50 p-4">
          <p class="mb-3 text-xs font-semibold uppercase tracking-wide text-surface-500">
            {t("dashboard.analytics.seriesTitle", { days: String(analytics.window_days) })}
          </p>
          <div class="flex h-28 items-end gap-1.5 overflow-x-auto">
            {#each analytics.series as point (point.date)}
              {@const barHeight = Math.max(8, Math.round((point.sign_ins / maxSeriesActivity) * 100))}
              <div class="group flex min-w-[14px] flex-1 flex-col items-center justify-end gap-1" title={`${point.date}: ${point.sign_ins} sign-ins / ${point.sign_ups} sign-ups`}>
                <div
                  class="w-full rounded-t bg-brand-600/85 transition-all group-hover:bg-brand-700"
                  style={`height: ${barHeight}%`}
                ></div>
                <span class="hidden text-[10px] text-surface-500 sm:inline">
                  {point.date.slice(5)}
                </span>
              </div>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/if}
</DataPanel>
