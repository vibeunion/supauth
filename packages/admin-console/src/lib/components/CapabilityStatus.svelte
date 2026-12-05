<script lang="ts">
  import type { CapabilityStatus } from "@supauth/shared";
  import DataPanel from "@svadmin/ui/components/content/DataPanel.svelte";
  import DescriptionList from "@svadmin/ui/components/content/DescriptionList.svelte";
  import StatusBadge from "@svadmin/ui/components/content/StatusBadge.svelte";
  import { capabilityDisplayName } from "#lib/capability-view.js";
  import { t } from "#lib/i18n.js";

  let {
    name,
    capability = null,
    variant = "card",
    onInspect,
  }: {
    name: string;
    capability?: CapabilityStatus | null | undefined;
    variant?: "card" | "compact" | "detail";
    onInspect?: () => void;
  } = $props();

  let available = $derived(capability?.available === true);
  let source = $derived(capability?.source || "unknown");
  let reasonCode = $derived(capability?.reason_code || null);

  const reasonKeys: Record<string, string> = {
    not_advertised_by_upstream: "capability.reason.notAdvertised",
    capability_negotiation_unavailable: "capability.reason.negotiationUnavailable",
    not_supported_by_runtime: "capability.reason.notSupported",
    runtime_verification_failed: "capability.reason.verificationFailed",
    configuration_required: "capability.reason.configurationRequired",
  };
  const sourceKeys: Record<string, string> = {
    gotrue: "capability.source.gotrue",
    supacloud: "capability.source.supacloud",
    supaoauth: "capability.source.supaoauth",
  };

  function capabilityLabel(capabilityName: string) {
    return capabilityDisplayName(capabilityName, t);
  }

  function reasonLabel(code: string | null) {
    if (!code) return t("capability.ready");
    return t(reasonKeys[code] || "capability.reason.unavailable");
  }

  function sourceLabel(authority: string) {
    return t(sourceKeys[authority] || "capability.source.unknown");
  }

  function timestamp(isoTimestamp: string | undefined) {
    return isoTimestamp
      ? new Date(isoTimestamp).toLocaleString()
      : t("common.notAvailable");
  }
</script>

{#snippet statusBadge()}
  <StatusBadge
    status={available ? "success" : "warning"}
    label={available ? t("capability.available") : t("capability.unavailable")}
  />
{/snippet}

{#snippet detailList()}
  <DescriptionList
    columns={2}
    items={[
      { label: t("capability.source"), value: sourceLabel(source) },
      { label: t("capability.version"), value: capability?.version || t("common.notAvailable") },
      { label: t("capability.reason"), value: reasonLabel(reasonCode), span: 2 },
      { label: t("capability.lastVerified"), value: timestamp(capability?.last_verified_at), span: 2 },
    ]}
  />
{/snippet}

{#if variant === "compact"}
  <div
    data-capability-row={name}
    class="flex flex-col justify-between gap-2 rounded-lg border border-surface-200 bg-surface-50/50 px-3.5 py-3 transition-colors hover:border-surface-300"
  >
    <div class="flex items-start justify-between gap-2">
      <span class="min-w-0 text-sm font-medium leading-5 text-surface-900">
        {capabilityLabel(name)}
      </span>
      <span class="shrink-0">{@render statusBadge()}</span>
    </div>
    <div class="flex items-center justify-between gap-2 text-xs text-surface-500">
      <span class="truncate">
        {available ? sourceLabel(source) : reasonLabel(reasonCode)}
      </span>
      {#if onInspect}
        <button
          type="button"
          data-capability-inspect={name}
          onclick={onInspect}
          class="shrink-0 font-medium text-brand-700 hover:text-brand-900 focus:outline-none focus-visible:underline"
        >
          {t("dashboard.inspectCapability")}
        </button>
      {/if}
    </div>
  </div>
{:else if variant === "detail"}
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <span class="text-sm font-medium text-surface-700">{t("dashboard.capabilityStatusLabel")}</span>
      {@render statusBadge()}
    </div>
    {@render detailList()}
  </div>
{:else}
  <DataPanel title={capabilityLabel(name)} headingLevel="h3">
    {#snippet actions()}
      {@render statusBadge()}
    {/snippet}
    {@render detailList()}
  </DataPanel>
{/if}
