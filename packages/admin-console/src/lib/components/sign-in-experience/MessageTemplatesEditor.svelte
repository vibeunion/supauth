<script lang="ts">
  import { decodeSchema, JsonObjectSchema } from "@supauth/shared";
  import {
    getAuthConfig,
    listTenantConfigs,
    updateAuthConfig,
    upsertTenantConfig,
  } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { errorMessage } from "#lib/resource-page.js";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import { Button } from "@svadmin/ui/components/ui/button/index.js";
  import { Input } from "@svadmin/ui/components/ui/input/index.js";
  import { Textarea } from "@svadmin/ui/components/ui/textarea/index.js";
  import { notification } from "@svadmin/ui";
  import { onMount } from "svelte";

  const EMAIL_TEMPLATE_KEYS = [
    "confirmation",
    "recovery",
    "magic_link",
    "invite",
    "email_change",
  ] as const;
  type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];

  const TEMPLATE_VARIABLES = [
    "{{ .ConfirmationURL }}",
    "{{ .Token }}",
    "{{ .Email }}",
    "{{ .SiteURL }}",
  ] as const;

  let activeSection = $state<"email" | "sms" | "i18n" | "delivery">("email");
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);

  let selectedEmailKey = $state<EmailTemplateKey>("confirmation");
  let emailTemplates = $state<Record<EmailTemplateKey, { subject: string; content: string }>>({
    confirmation: { subject: "Confirm your signup", content: "<h2>Confirm your email</h2><p><a href=\"{{ .ConfirmationURL }}\">Verify</a></p>" },
    recovery: { subject: "Reset your password", content: "<h2>Reset password</h2><p><a href=\"{{ .ConfirmationURL }}\">Reset</a></p>" },
    magic_link: { subject: "Your sign-in link", content: "<p><a href=\"{{ .ConfirmationURL }}\">Sign in</a></p>" },
    invite: { subject: "You have been invited", content: "<p><a href=\"{{ .ConfirmationURL }}\">Accept invitation</a></p>" },
    email_change: { subject: "Confirm email change", content: "<p><a href=\"{{ .ConfirmationURL }}\">Confirm change</a></p>" },
  });

  let smsTemplate = $state("Your verification code is {{ .Code }}");

  let selectedLocale = $state<"en" | "zh-CN">("zh-CN");
  let i18nRows = $state<Array<{ key: string; value: string }>>([]);
  let newPhraseKey = $state("");
  let newPhraseValue = $state("");

  let deliveryDraft = $state({
    smtp_host: "",
    smtp_port: 587,
    smtp_admin_email: "",
    smtp_sender_name: "",
    sms_provider: "",
  });

  function decodeObject(raw: unknown): Record<string, unknown> {
    try {
      return decodeSchema(JsonObjectSchema, raw);
    } catch {
      return {};
    }
  }

  function renderPreview(raw: string): string {
    return raw
      .replaceAll("{{ .ConfirmationURL }}", "https://auth.example.com/verify?token=demo")
      .replaceAll("{{ .Token }}", "482910")
      .replaceAll("{{ .Code }}", "482910")
      .replaceAll("{{ .Email }}", "alex@example.com")
      .replaceAll("{{ .SiteURL }}", "https://app.example.com");
  }

  function insertEmailVariable(variableToken: string) {
    const current = emailTemplates[selectedEmailKey];
    emailTemplates = {
      ...emailTemplates,
      [selectedEmailKey]: {
        ...current,
        content: `${current.content}${current.content ? " " : ""}${variableToken}`,
      },
    };
  }

  async function loadAll() {
    loading = true;
    error = null;
    try {
      const [emailConfigs, smsConfigs, i18nConfigs, authConfig] = await Promise.all([
        listTenantConfigs("email_template").catch(() => ({ items: [] })),
        listTenantConfigs("sms_template").catch(() => ({ items: [] })),
        listTenantConfigs("i18n").catch(() => ({ items: [] })),
        getAuthConfig().catch(() => null),
      ]);

      const nextEmails = { ...emailTemplates };
      for (const item of emailConfigs.items || []) {
        const key = EMAIL_TEMPLATE_KEYS.find((k) => k === item.key);
        if (!key) continue;
        const obj = decodeObject(item.value);
        nextEmails[key] = {
          subject: typeof obj["subject"] === "string" ? obj["subject"] : nextEmails[key].subject,
          content: typeof obj["content"] === "string" ? obj["content"] : nextEmails[key].content,
        };
      }
      emailTemplates = nextEmails;

      const defaultSms = (smsConfigs.items || []).find((item) => item.key === "default");
      if (defaultSms) {
        const obj = decodeObject(defaultSms.value);
        if (typeof obj["content"] === "string") smsTemplate = obj["content"];
      }

      const localeEntry = (i18nConfigs.items || []).find((item) => item.key === selectedLocale);
      const localeObj = localeEntry ? decodeObject(localeEntry.value) : {};
      i18nRows = Object.entries(localeObj)
        .filter(([, value]) => typeof value === "string")
        .map(([key, value]) => ({ key, value: String(value) }));

      if (authConfig) {
        deliveryDraft = {
          smtp_host: authConfig.smtp_host || "",
          smtp_port: Number(authConfig.smtp_port || 587),
          smtp_admin_email: authConfig.smtp_admin_email || "",
          smtp_sender_name: authConfig.smtp_sender_name || "",
          sms_provider: authConfig.sms_provider || "",
        };
      }
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      loading = false;
    }
  }

  async function loadLocalePhrases(nextLocale: "en" | "zh-CN") {
    selectedLocale = nextLocale;
    try {
      const i18nConfigs = await listTenantConfigs("i18n");
      const entry = (i18nConfigs.items || []).find((item) => item.key === nextLocale);
      const obj = entry ? decodeObject(entry.value) : {};
      i18nRows = Object.entries(obj)
        .filter(([, value]) => typeof value === "string")
        .map(([key, value]) => ({ key, value: String(value) }));
    } catch (requestError) {
      error = errorMessage(requestError);
    }
  }

  async function saveEmailTemplate() {
    saving = true;
    error = null;
    try {
      const current = emailTemplates[selectedEmailKey];
      await upsertTenantConfig("email_template", selectedEmailKey, {
        enabled: true,
        value: {
          subject: current.subject,
          content: current.content,
        },
      });
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      saving = false;
    }
  }

  async function saveSmsTemplate() {
    saving = true;
    error = null;
    try {
      await upsertTenantConfig("sms_template", "default", {
        enabled: true,
        value: { content: smsTemplate },
      });
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      saving = false;
    }
  }

  function addPhraseRow() {
    const key = newPhraseKey.trim();
    const val = newPhraseValue.trim();
    if (!key || !val) return;
    const filtered = i18nRows.filter((row) => row.key !== key);
    i18nRows = [...filtered, { key, value: val }];
    newPhraseKey = "";
    newPhraseValue = "";
  }

  function removePhraseRow(key: string) {
    i18nRows = i18nRows.filter((row) => row.key !== key);
  }

  async function saveI18nPhrases() {
    saving = true;
    error = null;
    try {
      const payload: Record<string, string> = {};
      for (const row of i18nRows) {
        if (row.key.trim()) payload[row.key.trim()] = row.value;
      }
      await upsertTenantConfig("i18n", selectedLocale, {
        enabled: true,
        value: payload,
      });
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      saving = false;
    }
  }

  async function saveDeliverySettings() {
    saving = true;
    error = null;
    try {
      await updateAuthConfig({
        ...(deliveryDraft.smtp_host.trim() ? { smtp_host: deliveryDraft.smtp_host.trim() } : {}),
        smtp_port: Number(deliveryDraft.smtp_port) || 587,
        ...(deliveryDraft.smtp_admin_email.trim() ? { smtp_admin_email: deliveryDraft.smtp_admin_email.trim() } : {}),
        ...(deliveryDraft.smtp_sender_name.trim() ? { smtp_sender_name: deliveryDraft.smtp_sender_name.trim() } : {}),
        ...(deliveryDraft.sms_provider.trim() ? { sms_provider: deliveryDraft.sms_provider.trim() } : {}),
      });
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      saving = false;
    }
  }

  onMount(loadAll);
</script>

<section class="console-card mt-8 space-y-5 p-6">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h2 class="text-lg font-semibold text-surface-900">
        {t("templates.title")}
      </h2>
      <p class="mt-1 text-sm text-surface-500">
        {t("templates.description")}
      </p>
    </div>
    <div role="tablist" class="flex flex-wrap gap-1.5">
      {#each ([
        { id: "email", labelKey: "templates.tabEmail" },
        { id: "sms", labelKey: "templates.tabSms" },
        { id: "i18n", labelKey: "templates.tabI18n" },
        { id: "delivery", labelKey: "templates.tabDelivery" },
      ] as const) as tab (tab.id)}
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === tab.id}
          onclick={() => (activeSection = tab.id)}
          class={activeSection === tab.id
            ? "rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
            : "rounded-lg bg-surface-100 px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-200"}
        >
          {t(tab.labelKey)}
        </button>
      {/each}
    </div>
  </div>

  {#if error}
    <FeedbackNotice message={error} tone="danger" priority="blocking" />
  {/if}

  {#if loading}
    <div class="h-40 animate-pulse rounded-lg bg-surface-100" aria-busy="true"></div>
  {:else if activeSection === "email"}
    <div class="space-y-4">
      <div class="flex flex-wrap gap-2">
        {#each EMAIL_TEMPLATE_KEYS as templateKey (templateKey)}
          <button
            type="button"
            onclick={() => (selectedEmailKey = templateKey)}
            class={selectedEmailKey === templateKey
              ? "rounded-lg border border-brand-600 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800"
              : "rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs text-surface-700 hover:bg-surface-50"}
          >
            {templateKey}
          </button>
        {/each}
      </div>

      <div class="grid gap-4 lg:grid-cols-2">
        <div class="space-y-3">
          <div>
            <label for="email-tpl-subject" class="mb-1 block text-xs font-medium text-surface-700">{t("templates.subject")}</label>
            <Input
              id="email-tpl-subject"
              bind:value={emailTemplates[selectedEmailKey].subject}
              class="w-full"
            />
          </div>
          <div>
            <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label for="email-tpl-body" class="text-xs font-medium text-surface-700">{t("templates.body")}</label>
              <div class="flex flex-wrap gap-1">
                {#each TEMPLATE_VARIABLES as variableToken (variableToken)}
                  <button
                    type="button"
                    onclick={() => insertEmailVariable(variableToken)}
                    class="rounded border border-surface-200 bg-surface-50 px-1.5 py-0.5 font-mono text-[11px] text-surface-700 hover:bg-surface-100"
                  >
                    + {variableToken}
                  </button>
                {/each}
              </div>
            </div>
            <Textarea
              id="email-tpl-body"
              bind:value={emailTemplates[selectedEmailKey].content}
              rows={8}
              class="w-full font-mono text-xs"
            />
          </div>
          <Button onclick={saveEmailTemplate} disabled={saving}>
            {saving ? t("Saving...") : t("Save")}
          </Button>
        </div>

        <div class="rounded-lg border border-surface-200 bg-surface-50 p-4">
          <p class="text-xs font-semibold uppercase tracking-wide text-surface-500">
            {t("templates.previewTitle")}
          </p>
          <p class="mt-2 text-sm font-semibold text-surface-900">
            {emailTemplates[selectedEmailKey].subject}
          </p>
          <pre class="mt-3 whitespace-pre-wrap rounded bg-white p-3 text-xs text-surface-700 ring-1 ring-surface-200">{renderPreview(emailTemplates[selectedEmailKey].content)}</pre>
        </div>
      </div>
    </div>
  {:else if activeSection === "sms"}
    <div class="grid gap-4 lg:grid-cols-2">
      <div class="space-y-3">
        <label for="sms-tpl-content" class="block text-xs font-medium text-surface-700">{t("templates.smsBody")}</label>
        <Textarea id="sms-tpl-content" bind:value={smsTemplate} rows={4} class="w-full font-mono text-xs" />
        <Button onclick={saveSmsTemplate} disabled={saving}>
          {saving ? t("Saving...") : t("Save")}
        </Button>
      </div>
      <div class="rounded-lg border border-surface-200 bg-surface-50 p-4">
        <p class="text-xs font-semibold uppercase tracking-wide text-surface-500">{t("templates.previewTitle")}</p>
        <p class="mt-3 rounded-lg bg-white p-3 text-sm text-surface-800 ring-1 ring-surface-200">
          {renderPreview(smsTemplate)}
        </p>
      </div>
    </div>
  {:else if activeSection === "i18n"}
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex gap-2">
          {#each (["zh-CN", "en"] as const) as loc (loc)}
            <button
              type="button"
              onclick={() => loadLocalePhrases(loc)}
              class={selectedLocale === loc
                ? "rounded-lg border border-brand-600 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800"
                : "rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs text-surface-700"}
            >
              {loc}
            </button>
          {/each}
        </div>
        <Button onclick={saveI18nPhrases} disabled={saving}>
          {saving ? t("Saving...") : t("Save")}
        </Button>
      </div>

      <div class="grid gap-2 md:grid-cols-[1fr_2fr_auto]">
        <Input bind:value={newPhraseKey} placeholder="signInTitle" />
        <Input bind:value={newPhraseValue} placeholder="Welcome back" />
        <Button type="button" variant="outline" onclick={addPhraseRow}>
          {t("templates.addPhrase")}
        </Button>
      </div>

      <div class="divide-y divide-surface-200 rounded-lg border border-surface-200">
        {#each i18nRows as row (row.key)}
          <div class="grid items-center gap-2 p-2.5 md:grid-cols-[1fr_2fr_auto]">
            <code class="truncate font-mono text-xs text-surface-800">{row.key}</code>
            <Input bind:value={row.value} class="text-xs" />
            <Button type="button" variant="destructive" size="sm" onclick={() => removePhraseRow(row.key)}>
              {t("Delete")}
            </Button>
          </div>
        {:else}
          <p class="p-4 text-center text-xs text-surface-500">{t("templates.noPhrases")}</p>
        {/each}
      </div>
    </div>
  {:else}
    <div class="space-y-4">
      <FeedbackNotice tone="info" message={t("templates.deliverySecretNotice")} />
      <div class="grid gap-4 md:grid-cols-2">
        <div>
          <label for="smtp-host" class="mb-1 block text-xs font-medium text-surface-700">SMTP Host</label>
          <Input id="smtp-host" bind:value={deliveryDraft.smtp_host} placeholder="smtp.example.com" />
        </div>
        <div>
          <label for="smtp-port" class="mb-1 block text-xs font-medium text-surface-700">SMTP Port</label>
          <Input id="smtp-port" type="number" bind:value={deliveryDraft.smtp_port} />
        </div>
        <div>
          <label for="smtp-admin-email" class="mb-1 block text-xs font-medium text-surface-700">{t("templates.senderEmail")}</label>
          <Input id="smtp-admin-email" bind:value={deliveryDraft.smtp_admin_email} placeholder="noreply@example.com" />
        </div>
        <div>
          <label for="smtp-sender-name" class="mb-1 block text-xs font-medium text-surface-700">{t("templates.senderName")}</label>
          <Input id="smtp-sender-name" bind:value={deliveryDraft.smtp_sender_name} placeholder="SupaOAuth" />
        </div>
        <div class="md:col-span-2">
          <label for="sms-provider" class="mb-1 block text-xs font-medium text-surface-700">{t("templates.smsProvider")}</label>
          <Input id="sms-provider" bind:value={deliveryDraft.sms_provider} placeholder="twilio / messagebird / vonage" />
        </div>
      </div>
      <Button onclick={saveDeliverySettings} disabled={saving}>
        {saving ? t("Saving...") : t("Save")}
      </Button>
    </div>
  {/if}
</section>
