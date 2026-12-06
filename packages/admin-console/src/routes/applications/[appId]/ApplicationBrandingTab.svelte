<script lang="ts">
  import { t } from "#lib/i18n.js";
  import type { ApplicationAction, BrandingForm } from "./app-detail-helpers.js";

  interface Props {
    appId: string;
    branding: BrandingForm;
    saving: boolean;
    mutationStorageReady: boolean;
    clearSignInOutcomeUnknown: boolean;
    onSaveBranding: () => void | Promise<void>;
    onClearSignInOverride: () => void | Promise<void>;
    onAcknowledgeMutation: (action: ApplicationAction, resourceId: string) => void | Promise<void>;
  }

  let {
    appId,
    branding = $bindable(),
    saving,
    mutationStorageReady,
    clearSignInOutcomeUnknown,
    onSaveBranding,
    onClearSignInOverride,
    onAcknowledgeMutation,
  }: Props = $props();
</script>

<section class="console-card p-6">
  <div class="flex items-center justify-between">
    <h3 class="text-lg font-semibold text-surface-900">
      {t("Application Login Experience")}
    </h3>
    <input type="checkbox" bind:checked={branding.enabled} />
  </div>
  <div class="mt-4 grid gap-4 md:grid-cols-2">
    <div>
      <label
        for="branding-title"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Page Title")}</label
      ><input
        id="branding-title"
        bind:value={branding.page_title}
        class="w-full"
      />
    </div>
    <div>
      <label
        for="branding-color"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Primary Color")}</label
      ><input
        id="branding-color"
        bind:value={branding.primary_color}
        class="w-full"
      />
    </div>
    <div>
      <label
        for="branding-logo"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Logo URL")}</label
      ><input
        id="branding-logo"
        bind:value={branding.logo_url}
        class="w-full"
      />
    </div>
    <div>
      <label
        for="branding-background"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Background URL")}</label
      ><input
        id="branding-background"
        bind:value={branding.background_url}
        class="w-full"
      />
    </div>
  </div>
  <button
    disabled={saving}
    onclick={() => void onSaveBranding()}
    class="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
    >{saving ? t("Saving...") : t("Save")}</button
  ><button
    disabled={saving ||
      !mutationStorageReady ||
      clearSignInOutcomeUnknown}
    onclick={() => void onClearSignInOverride()}
    class="ml-3 text-sm font-medium text-surface-600 disabled:opacity-50"
    >{t("Clear Override")}</button
  >
  {#if clearSignInOutcomeUnknown}
    <div
      class="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
      role="alert"
    >
      <p>
        {t(
          "Sign-in override clearing has an unknown outcome. Reconcile the authoritative state before clearing again.",
        )}
      </p>
      <button
        onclick={() => void onAcknowledgeMutation("clear-sign-in", appId)}
        class="mt-3 font-semibold text-amber-950 underline"
        >{t("I verified the override; allow clearing again")}</button
      >
    </div>
  {/if}
</section>
