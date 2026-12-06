<script lang="ts">
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import type { AdminEndpointResult } from "@supauth/shared";
  import type { ResourceLoadContext } from "#lib/resource-page.js";
  import { page } from "$app/state";
  import { resolve } from "#lib/sveltekit-paths.js";
  import AuditLogDetail from "#lib/components/AuditLogDetail.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import { getAuditLog } from "#lib/api/client.js";
  import { isLatestResourceLoad } from "#lib/resource-page.js";
  import { t } from "#lib/i18n.js";

  let entry = $state<AdminEndpointResult<"getAuditLog"> | null>(null);
  let loading = $state(true);
  let error = $state<unknown>(null);
  let logId = $derived(page.params.logId ?? "");
  let loadGeneration = 0;

  function isCurrentLoad(loadContext: ResourceLoadContext) {
    return isLatestResourceLoad(loadContext, {
      generation: loadGeneration,
      resourceId: logId,
      tab: "detail",
    });
  }

  async function loadEntry() {
    if (!logId) return;
    const loadContext = {
      generation: loadGeneration + 1,
      resourceId: logId,
      tab: "detail",
    };
    loadGeneration = loadContext.generation;
    loading = true;
    error = null;
    entry = null;
    try {
      const entryResponse = await getAuditLog(loadContext.resourceId);
      if (isCurrentLoad(loadContext)) entry = entryResponse;
    } catch (requestError) {
      if (isCurrentLoad(loadContext)) error = requestError;
    } finally {
      if (isCurrentLoad(loadContext)) loading = false;
    }
  }

  let lastLoadId = "";
  $effect(() => {
    if (!logId || logId === lastLoadId) return;
    lastLoadId = logId;
    void loadEntry();
  });
</script>

<div class="mb-5">
  <a
    href={resolve("/audit-logs")}
    class="text-sm font-medium text-brand-700 hover:text-brand-900"
    >← {t("Audit Logs")}</a
  >
  <ContentPageHeader
    title={t("audit.detailTitle")}
    description={logId}
    headingLevel="h2"
    class="mt-3"
  >
    {#snippet actions()}
      <CopyButton value={logId} description={t("ID")} />
    {/snippet}
  </ContentPageHeader>
</div>

<RequestState {loading} {error} onRetry={loadEntry}>
  <section class="console-card p-6">
    <AuditLogDetail {entry} />
  </section>
</RequestState>
