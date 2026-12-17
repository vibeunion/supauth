<script lang="ts">
  import { CopyButton } from "@svadmin/ui";
  import { t } from "#lib/i18n.js";

  let { secret }: { secret: string } = $props();
</script>

<div class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
  <p class="text-xs font-semibold text-amber-800">
    {t("application.secret.shownOnce")}
  </p>
  <div class="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
    <code class="min-w-0 flex-1 break-all text-sm text-amber-950">
      {secret}
    </code>
    <CopyButton
      value={secret}
      description={t("application.secret.shownOnce")}
      label={t("application.secret.copy")}
      copiedLabel={t("application.secret.copied")}
      errorLabel={t("application.secret.copyFailed")}
      class="shrink-0 border-amber-300 text-amber-950 hover:bg-amber-100"
    />
  </div>
</div>
