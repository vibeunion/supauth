<script lang="ts">
  import { t } from "#lib/i18n.js";
  import { createApplicationBinding } from "#lib/api/client.js";
  import type { ApplicationBindingView, ResourceView } from "#lib/management-view-types.js";
  import type {
    ApplicationAction,
    ConsentForm,
    NewBindingDraft,
  } from "./app-detail-helpers.js";

  interface Props {
    consent: ConsentForm;
    newBinding: NewBindingDraft;
    resources: ResourceView[];
    bindings: ApplicationBindingView[];
    saving: boolean;
    mutationStorageReady: boolean;
    isMutationLocked: (action: ApplicationAction, targetId: string) => boolean;
    bindingMutationResourceId: (bindingId: string) => string;
    onSaveConsent: () => void | Promise<void>;
    onRunMutation: (command: (ownerId: string) => Promise<unknown>) => void | Promise<void>;
    onUnbindApplication: (bindingId: string) => void | Promise<void>;
    onAcknowledgeMutation: (action: ApplicationAction, resourceId: string) => void | Promise<void>;
  }

  let {
    consent = $bindable(),
    newBinding = $bindable(),
    resources,
    bindings,
    saving,
    mutationStorageReady,
    isMutationLocked,
    bindingMutationResourceId,
    onSaveConsent,
    onRunMutation,
    onUnbindApplication,
    onAcknowledgeMutation,
  }: Props = $props();
</script>

<div class="space-y-5">
  <section class="console-card p-6">
    <h3 class="font-semibold text-surface-900">{t("Consent Policy")}</h3>
    <div class="mt-4 grid gap-3">
      <input
        bind:value={consent.user_scopes}
        aria-label={t("User scopes, comma-separated")}
        placeholder={t("User scopes, comma-separated")}
      /><input
        bind:value={consent.organization_scopes}
        aria-label={t("Organization scopes, comma-separated")}
        placeholder={t("Organization scopes, comma-separated")}
      /><input
        bind:value={consent.allowed_organization_ids}
        aria-label={t("Allowed organization IDs, comma-separated")}
        placeholder={t("Allowed organization IDs, comma-separated")}
      /><label class="flex items-center gap-2 text-sm text-surface-700"
        ><input
          type="checkbox"
          bind:checked={consent.require_explicit_consent}
        />{t("Require explicit consent")}</label
      >
    </div>
    <button
      disabled={saving}
      onclick={() => void onSaveConsent()}
      class="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >{t("Save")}</button
    >
  </section>
  <section class="console-card p-6">
    <h3 class="font-semibold text-surface-900">{t("Resource Bindings")}</h3>
    <div class="mt-4 flex gap-3">
      <select
        bind:value={newBinding.resource_id}
        aria-label={t("Select resource...")}
        class="min-w-0 flex-1"
        ><option value="">{t("Select resource...")}</option
        >{#each resources as resource (resource.id)}<option
            value={resource.id}>{resource.name}</option
          >{/each}</select
      ><button
        disabled={saving || !newBinding.resource_id}
        onclick={() =>
          void onRunMutation((ownerId) => createApplicationBinding(ownerId, newBinding))}
        class="rounded-lg border border-brand-300 px-3 py-2 text-sm text-brand-700 disabled:opacity-50"
        >{t("Bind")}</button
      >
    </div>
    <div class="mt-4 space-y-2">
      {#each bindings as binding (binding.id)}<div
          class="flex items-center justify-between rounded-lg bg-surface-50 px-3 py-2"
        >
          <span class="text-sm text-surface-700"
            >{binding.resourceId || binding.resource_id}
            {binding.scopeId || binding.scope_id || ""}</span
          ><button
            disabled={saving ||
              !mutationStorageReady ||
              isMutationLocked(
                "unbind",
                bindingMutationResourceId(binding.id),
              )}
            onclick={() => void onUnbindApplication(binding.id)}
            class="text-xs text-red-600 disabled:opacity-50"
            >{t("Unbind")}</button
          >
        </div>
        {#if isMutationLocked(
          "unbind",
          bindingMutationResourceId(binding.id),
        )}
          <div
            class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
            role="alert"
          >
            <p>
              {t(
                "Application unbind outcome is unknown. Reconcile the binding list before unbinding again.",
              )}
            </p>
            <button
              onclick={() =>
                void onAcknowledgeMutation(
                  "unbind",
                  bindingMutationResourceId(binding.id),
                )}
              class="mt-2 font-semibold underline"
              >{t("I verified the binding; allow unbind again")}</button
            >
          </div>
        {/if}
      {/each}
    </div>
  </section>
</div>
