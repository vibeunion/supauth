<script lang="ts">
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { MutationReconciliation } from "#lib/mutation-reconciliation.js";
  import { errorMessage } from "#lib/resource-page.js";
  import { onMount } from "svelte";
  import {
    getAuthConfig,
    getSignInExperience,
    updateAuthConfig,
    updateSignInExperience,
  } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { Button } from '@svadmin/ui/components/ui/button/index.js';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { Switch } from '@svadmin/ui/components/ui/switch/index.js';
  import { notification } from '@svadmin/ui';
  import SignInExperiencePreview from './SignInExperiencePreview.svelte';
  import UnsavedChangesBar from '#lib/components/UnsavedChangesBar.svelte';
  import { resolveAuthoritativeSignupEnabled } from "./signup-authority.js";
  import DefaultLoginEmailDomainEditor from "./DefaultLoginEmailDomainEditor.svelte";
  import {
    canonicalStringSet,
    signInMethodsSettingsAuthority,
    settleAuthoritativeSettingsMutation,
  } from "#lib/authoritative-settings-readback.js";

  const signInMethods = [
    { value: "password", labelKey: "Password" },
    { value: "magic_link", labelKey: "Magic Link" },
    { value: "phone_otp", labelKey: "Phone OTP" },
  ];

  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let saved = $state(false);
  let reconciliationStatus = $state<MutationReconciliation<unknown>["status"] | null>(null);
  let signUpEnabled = $state(true);
  let enabledMethods = $state(["password"]);
  let savedSnapshot = $state<string | null>(null);
  let savedMethodsCopy = $state<{ signUpEnabled: boolean; enabledMethods: string[] } | null>(null);
  let methodsDirty = $derived(
    !loading &&
      savedSnapshot !== null &&
      JSON.stringify({ signUpEnabled, enabledMethods }) !== savedSnapshot,
  );

  function discardMethodsChanges() {
    if (!savedMethodsCopy) return;
    signUpEnabled = savedMethodsCopy.signUpEnabled;
    enabledMethods = [...savedMethodsCopy.enabledMethods];
    saved = false;
    error = null;
  }

  function setMethodEnabled(methodName: string, enabled: boolean) {
    if (enabled && !enabledMethods.includes(methodName))
      enabledMethods = [...enabledMethods, methodName];
    if (!enabled)
      enabledMethods = enabledMethods.filter(
        (configuredMethod) => configuredMethod !== methodName,
      );
  }

  async function readMethodsSnapshot() {
    const [signInExperience, authConfig] = await Promise.all([
      getSignInExperience(),
      getAuthConfig(),
    ]);
    return { signInExperience, authConfig };
  }

  function applyMethodsSnapshot(snapshot: Awaited<ReturnType<typeof readMethodsSnapshot>>) {
    const { signInExperience, authConfig } = snapshot;
    signUpEnabled = resolveAuthoritativeSignupEnabled(authConfig);
    enabledMethods = (
      signInExperience?.sign_in_methods || ["password"]
    ).filter((methodName) =>
      signInMethods.some((method) => method.value === methodName),
    );
    savedMethodsCopy = {
      signUpEnabled,
      enabledMethods: [...enabledMethods],
    };
    savedSnapshot = JSON.stringify(savedMethodsCopy);
  }

  async function readMethods() {
    applyMethodsSnapshot(await readMethodsSnapshot());
  }

  async function loadMethods() {
    loading = true;
    saved = false;
    reconciliationStatus = null;
    error = null;
    try {
      await readMethods();
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      loading = false;
    }
  }

  function methodMutationDraft() {
    const methodsDraft = canonicalStringSet(
      [...enabledMethods],
      "sign_in_experience.sign_in_methods",
    );
    const signUpDraft = signUpEnabled;
    const command = {
      signInExperience: {
        sign_in_methods: methodsDraft,
        sign_up_enabled: signUpDraft,
      },
      authConfig: {
        enable_signup: signUpDraft,
        disable_signup: !signUpDraft,
      },
    };
    return { command, authority: signInMethodsSettingsAuthority(command) };
  }

  async function saveMethods() {
    saving = true;
    saved = false;
    reconciliationStatus = null;
    error = null;
    const mutationDraft = methodMutationDraft();
    try {
      const reconciliation = await settleAuthoritativeSettingsMutation({
        draft: mutationDraft,
        writeCommands: (command) => [
          () => updateSignInExperience({
            ...command.signInExperience,
            sign_in_methods: [...command.signInExperience.sign_in_methods],
          }),
          () => updateAuthConfig(command.authConfig),
        ],
        readSnapshot: readMethodsSnapshot,
        authorityFromSnapshot: signInMethodsSettingsAuthority,
      });
      if (reconciliation.status === "success") {
        applyMethodsSnapshot(reconciliation.readBackValue);
        saved = true;
        notification.success(t("toast.saved"));
      }
      else reconciliationStatus = reconciliation.status;
    } finally {
      saving = false;
    }
  }

  onMount(loadMethods);
</script>

<div class="mb-6 flex items-start justify-between gap-4">
  <div>
    <ContentPageHeader title={t("signIn.methodsTitle")} headingLevel="h2" />
    <p class="mt-1 text-sm text-surface-500">
      {t("signIn.methodsDescription")}
    </p>
  </div>
  <Button
    onclick={saveMethods}
    disabled={loading || saving || enabledMethods.length === 0}
  >
    {saving ? t("Saving...") : t("Save")}
  </Button>
</div>

{#if error}<FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />{/if}
{#if saved}<FeedbackNotice message={t("Saved")} tone="info" class="mb-4" />{/if}
{#if reconciliationStatus}<div
    class="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900"
    role="alert"
  >
    <p class="font-semibold">
      {t(`save.${reconciliationStatus}.title`)}
    </p>
    <p class="mt-1 text-sm text-amber-800">
      {t(`save.${reconciliationStatus}.description`)}
    </p>
  </div>{/if}

{#if loading}
  <div class="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]" aria-busy="true">
    <div class="h-56 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
    <div class="h-56 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
  </div>
{:else}
  <div class="grid gap-6 xl:grid-cols-[1.15fr_0.85fr] xl:items-start">
    <div class="space-y-6">
      <section class="console-card p-6">
        <div class="mb-4 flex items-center justify-between gap-2">
          <h3 class="text-lg font-semibold text-surface-900">
            {t("Sign-in Methods")}
          </h3>
          <StatusPill tone="info" label={String(enabledMethods.length)} />
        </div>
        <div class="grid gap-3 lg:grid-cols-2">
          {#each signInMethods as signInMethod (signInMethod.value)}
            <label
              class="flex items-center justify-between rounded-lg border border-surface-200 px-4 py-3"
            >
              <span class="text-sm font-medium text-surface-800"
                >{t(signInMethod.labelKey)}</span
              >
              <Switch
                checked={enabledMethods.includes(signInMethod.value)}
                aria-label={t(signInMethod.labelKey)}
                onCheckedChange={(checked) => setMethodEnabled(signInMethod.value, checked)}
              />
            </label>
          {/each}
        </div>
        {#if enabledMethods.length === 0}<p class="mt-3 text-sm text-red-600">
            {t("signIn.oneMethodRequired")}
          </p>{/if}
      </section>

      <section class="console-card p-6">
        <label class="flex items-center justify-between gap-4">
          <span>
            <span class="flex items-center gap-2 font-semibold text-surface-900">
              <span>{t("Sign-up Enabled")}</span>
              <StatusPill
                tone={signUpEnabled ? "success" : "neutral"}
                label={signUpEnabled ? t("Enabled") : t("Disabled")}
              />
            </span>
            <span class="mt-1 block text-sm text-surface-500"
              >{t("signIn.signUpRuntimeHint")}</span
            >
          </span>
          <Switch bind:checked={signUpEnabled} aria-label={t("Sign-up Enabled")} />
        </label>
      </section>

      <DefaultLoginEmailDomainEditor />

      <FeedbackNotice tone="info" message={t("signIn.supabaseMethodBoundary")} />
    </div>

    <SignInExperiencePreview
      {signUpEnabled}
      {enabledMethods}
    />
  </div>
  <UnsavedChangesBar
    dirty={methodsDirty}
    {saving}
    disabled={enabledMethods.length === 0}
    onSave={saveMethods}
    onDiscard={discardMethodsChanges}
  />
{/if}
