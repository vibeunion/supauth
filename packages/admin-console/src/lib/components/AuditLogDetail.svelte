<script lang="ts">
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { base } from "#lib/sveltekit-paths.js";
  import { resolveConsolePath } from "#lib/navigation.js";
  import { auditText, auditDetails, type AuditEntry } from "./audit-view.js";
  import { auditResourcePath } from "#lib/audit-resource.js";
  import { t } from "#lib/i18n.js";

  let { entry }: { entry: AuditEntry | null } = $props();
  let resourcePath = $derived(auditResourcePath(entry));

  function entryTime(auditEntry: AuditEntry | null) {
    const timestamp =
      auditText(auditEntry, "created_at", "createdAt", "timestamp");
    return timestamp ? new Date(timestamp).toLocaleString() : "-";
  }

  function prettyJson(details: unknown) {
    if (details === undefined || details === null || details === "")
      return "{}";
    if (typeof details !== "string") return JSON.stringify(details, null, 2);
    try {
      return JSON.stringify(JSON.parse(details), null, 2);
    } catch {
      return details;
    }
  }
</script>

<div class="space-y-4">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="text-xs text-surface-500">{entryTime(entry)}</p>
    <StatusPill
      tone="info"
      label={auditText(entry, "event_type", "eventType") || "-"}
    />
  </div>
  <div class="grid gap-3 sm:grid-cols-2">
    <div class="rounded-xl bg-surface-50 p-3">
      <p class="text-xs font-medium text-surface-400">{t("Event")}</p>
      <p class="mt-1 text-sm font-semibold text-surface-900">
        {auditText(entry, "event_type", "eventType") || "-"}
      </p>
    </div>
    <div class="rounded-xl bg-surface-50 p-3">
      <p class="text-xs font-medium text-surface-400">{t("Actor")}</p>
      <div class="mt-1 flex items-center gap-1.5">
        <p class="break-all text-sm font-semibold text-surface-900">
          {auditText(entry, "actor_id", "actorId", "actor_type", "actorType") || "-"}
        </p>
        {#if auditText(entry, "actor_id", "actorId")}
          <CopyButton
            value={auditText(entry, "actor_id", "actorId")}
            description={t("Actor")}
          />
        {/if}
      </div>
    </div>
    <div class="rounded-xl bg-surface-50 p-3">
      <p class="text-xs font-medium text-surface-400">{t("Resource")}</p>
      <p class="mt-1 text-sm font-semibold text-surface-900">
        {auditText(entry, "resource_type", "resourceType") || "-"}
      </p>
    </div>
    <div class="rounded-xl bg-surface-50 p-3">
      <p class="text-xs font-medium text-surface-400">{t("ID")}</p>
      <div class="mt-1 flex items-center gap-1.5">
        {#if resourcePath}
          <a
            href={resolveConsolePath(resourcePath, base)}
            class="block break-all font-mono text-xs font-semibold text-brand-700 hover:text-brand-900"
          >
            {auditText(entry, "resource_id", "resourceId")}
          </a>
        {:else}
          <p class="break-all font-mono text-xs text-surface-700">
            {auditText(entry, "resource_id", "resourceId") || "-"}
          </p>
        {/if}
        {#if auditText(entry, "resource_id", "resourceId")}
          <CopyButton
            value={auditText(entry, "resource_id", "resourceId")}
            description={t("ID")}
          />
        {/if}
      </div>
    </div>
  </div>
  <div>
    <div class="flex items-center justify-between gap-2">
      <h4 class="text-sm font-semibold text-surface-900">
        {t("audit.details")}
      </h4>
      <CopyButton
        value={prettyJson(auditDetails(entry))}
        description={t("audit.details")}
      />
    </div>
    <pre
      class="mt-2 max-h-[32rem] overflow-auto rounded-xl bg-surface-950 p-4 text-xs leading-5 text-surface-50">{prettyJson(
        auditDetails(entry),
      )}</pre>
  </div>
</div>
