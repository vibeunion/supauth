<script lang="ts">
  import { page } from "$app/state";
  import SystemErrorState from "@svadmin/ui/components/content/SystemErrorState.svelte";
  import { t } from "#lib/i18n.js";
  import { resolve } from "#lib/sveltekit-paths.js";

  const status = $derived(page.status === 404 ? "404" : "500");
  const title = $derived(
    page.status === 404 ? t("error.notFoundTitle") : t("error.serverTitle"),
  );
  const description = $derived(
    page.status === 404
      ? t("error.notFoundDescription")
      : t("error.serverDescription"),
  );
</script>

<SystemErrorState {status} {title} {description}>
  {#snippet action()}
    <a
      href={resolve("/dashboard")}
      class="inline-flex rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
    >{t("error.returnToDashboard")}</a>
  {/snippet}
</SystemErrorState>
