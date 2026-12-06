<script lang="ts">
  import { DetailDrawer } from "@svadmin/ui";
  import { t } from "#lib/i18n.js";

  interface WebhookEventChoice {
    type: string;
    guarantee?: unknown;
  }

  interface NewWebhookDraft {
    url: string;
    events: string[];
    enabled: boolean;
  }

  interface Props {
    open: boolean;
    creating: boolean;
    mutationStorageReady: boolean;
    creationLocked: boolean;
    selectableEvents: WebhookEventChoice[];
    newWebhook: NewWebhookDraft;
    onClose: () => void;
    onCreate: () => void | Promise<void>;
  }

  let {
    open,
    creating,
    mutationStorageReady,
    creationLocked,
    selectableEvents,
    newWebhook = $bindable(),
    onClose,
    onCreate,
  }: Props = $props();
</script>

<DetailDrawer
  {open}
  title={t("New Webhook")}
  width="max-w-xl w-full"
  {onClose}
>
  <fieldset class="space-y-4" disabled={creating}>
    <div>
      <label
        for="new-webhook-url"
        class="block text-sm font-medium text-surface-700 mb-1"
        >{t("URL")}</label
      >
      <input
        id="new-webhook-url"
        bind:value={newWebhook.url}
        class="w-full px-3 py-2 border border-surface-300 rounded-lg text-sm"
        placeholder="https://example.com/webhook"
      />
    </div>
    <div>
      <p class="block text-sm font-medium text-surface-700 mb-2">
        {t("webhooks.events")}
      </p>
      <div class="grid gap-2 md:grid-cols-2">
        {#each selectableEvents as event (event.type)}
          <label
            class="flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 {newWebhook.events.includes(event.type)
              ? 'border-brand-300 bg-brand-50'
              : 'border-surface-200 bg-white'}"
          >
            <input
              type="checkbox"
              value={event.type}
              bind:group={newWebhook.events}
              class="mt-0.5"
            />
            <span class="min-w-0">
              <code class="text-xs font-semibold text-surface-800">{event.type}</code>
              <span class="mt-0.5 block text-xs text-surface-500">
                {t(`webhooks.event.${event.type}`)}
              </span>
            </span>
          </label>
        {/each}
      </div>
    </div>
    <aside class="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
      <p class="font-semibold">{t("webhooks.signingTitle")}</p>
      <p class="mt-1 leading-6">{t("webhooks.signingDescription")}</p>
      <p class="mt-2 font-mono text-xs">webhook-id · webhook-timestamp · webhook-signature</p>
    </aside>
    <div class="flex items-center justify-end gap-3 border-t border-surface-200 pt-4">
      <button
        type="button"
        onclick={onClose}
        class="rounded-lg border border-surface-300 px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
      >{t("Cancel")}</button>
      <button
        disabled={creating ||
          !mutationStorageReady ||
          creationLocked ||
          !newWebhook.url.trim() ||
          newWebhook.events.length === 0}
        onclick={() => void onCreate()}
        class="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >{creating ? t("Loading...") : t("Create")}</button
      >
    </div>
  </fieldset>
</DetailDrawer>
