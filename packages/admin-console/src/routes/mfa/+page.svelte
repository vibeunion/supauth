<script lang="ts">
  import {
    ContentPageHeader,
    FeedbackNotice,
    MetricBlock,
    StatusPill,
    notification,
  } from "@svadmin/ui";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { onMount } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import RequestState from "#lib/components/RequestState.svelte";
  import {
    getCapabilities,
    getIdentityAnalytics,
    getMfaConfig,
    listUsers,
    updateMfaConfig,
  } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { collectionItems } from "#lib/resource-page.js";
  import {
    DEFAULT_MFA_FORM,
    buildMfaConfigUpdateBody,
    mfaFormFromConfig,
    normalizeMfaFactorLimit,
    normalizeMfaPromptCooldownDays,
    withPhoneEnroll,
    withPhoneVerify,
    withTotpEnroll,
    withTotpVerify,
    type MfaFormState,
    type MfaPolicyMode,
  } from "#lib/mfa-config-form.js";

  type MfaConfig = AdminEndpointResult<"getMfaConfig">;

  const POLICY_MODES: readonly {
    value: MfaPolicyMode;
    labelKey: string;
    descriptionKey: string;
  }[] = [
    {
      value: "off",
      labelKey: "mfa.policy.off",
      descriptionKey: "mfa.policy.off.description",
    },
    {
      value: "user_controlled",
      labelKey: "mfa.policy.user_controlled",
      descriptionKey: "mfa.policy.user_controlled.description",
    },
    {
      value: "prompt_only",
      labelKey: "mfa.policy.prompt_only",
      descriptionKey: "mfa.policy.prompt_only.description",
    },
    {
      value: "organization_required",
      labelKey: "mfa.policy.organization_required",
      descriptionKey: "mfa.policy.organization_required.description",
    },
  ];

  let users = $state<AdminEndpointResult<"listUsers">["items"]>([]);
  let identityAnalytics = $state<AdminEndpointResult<"getIdentityAnalytics"> | null>(null);
  let analyticsAvailable = $state(false);
  let config = $state<MfaConfig | null>(null);
  // Every switch starts disabled and the policy starts at off.
  let form = $state<MfaFormState>({ ...DEFAULT_MFA_FORM });
  let savedFormJson = $state("");
  let loading = $state(true);
  let saving = $state(false);
  let saved = $state(false);
  let error = $state<unknown>(null);
  let dirty = $derived(!loading && JSON.stringify(form) !== savedFormJson);
  let loadedVerifiedFactors = $derived(
    users
      .flatMap((user) => user.factors || [])
      .filter(
        (factor) =>
          (factor.factor_type === "totp" || factor.factor_type === "phone") &&
          factor.status === "verified",
      ).length,
  );
  let loadedUsersWithVerifiedMfa = $derived(
    users.filter((user) =>
      (user.factors || []).some(
        (factor) =>
          (factor.factor_type === "totp" || factor.factor_type === "phone") &&
          factor.status === "verified",
      ),
    ).length,
  );

  function applyConfigResponse(response: MfaConfig) {
    config = response;
    const next = mfaFormFromConfig(response);
    form = next;
    savedFormJson = JSON.stringify(next);
  }

  function setTotpEnroll(enabled: boolean) {
    form = withTotpEnroll(form, enabled);
  }

  function setTotpVerify(enabled: boolean) {
    form = withTotpVerify(form, enabled);
  }

  function setPhoneEnroll(enabled: boolean) {
    form = withPhoneEnroll(form, enabled);
  }

  function setPhoneVerify(enabled: boolean) {
    form = withPhoneVerify(form, enabled);
  }

  async function loadMfaStatus() {
    loading = true;
    error = null;
    saved = false;
    try {
      const [mfaConfig, userResponse, capResponse] = await Promise.all([
        getMfaConfig(),
        listUsers({ page: 1, limit: 100 }),
        getCapabilities().catch(() => null),
      ]);
      applyConfigResponse(mfaConfig);
      users = collectionItems<AdminEndpointResult<"listUsers">["items"][number]>(userResponse);
      const analyticsCap = capResponse?.capabilities?.["supacloud_identity_analytics_v1"];
      analyticsAvailable = analyticsCap?.available === true;
      identityAnalytics = analyticsAvailable
        ? await getIdentityAnalytics({ days: 30 }).catch(() => null)
        : null;
    } catch (requestError) {
      error = requestError;
    }
    loading = false;
  }

  async function saveFactorLimit() {
    if (saving) return;
    saving = true;
    error = null;
    saved = false;
    try {
      form.max_factors = normalizeMfaFactorLimit(form.max_factors);
      form.prompt_cooldown_days = normalizeMfaPromptCooldownDays(form.prompt_cooldown_days);
      const updated = await updateMfaConfig(buildMfaConfigUpdateBody(form));
      // The response is already read back from the BFF authority.
      applyConfigResponse(updated);
      saved = true;
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = requestError;
    }
    saving = false;
  }

  function discardChanges() {
    if (!savedFormJson) return;
    form = JSON.parse(savedFormJson) as MfaFormState;
    saved = false;
    error = null;
  }

  onMount(loadMfaStatus);
</script>

<div class="mb-6">
  <ContentPageHeader
    eyebrow={t("mfa.eyebrow")}
    title={t("mfa.title")}
    description={t("mfa.description")}
    headingLevel="h2"
  />
</div>
{#if saved}
  <FeedbackNotice message={t("Saved")} tone="info" class="mb-4" />
{/if}

<RequestState {loading} {error} onRetry={loadMfaStatus}>
  <div class="space-y-6">
    <div class="grid gap-4 md:grid-cols-3">
      <MetricBlock label={t("mfa.method")} value="TOTP / Phone" />
      <MetricBlock label={t("mfa.loadedVerifiedFactors")} value={loadedVerifiedFactors} />
      <MetricBlock
        label={t("mfa.loadedUsersWithVerifiedMfa")}
        value={loadedUsersWithVerifiedMfa}
        detail={t("mfa.aalCapabilityHint")}
      />
    </div>
    <p class="text-xs text-surface-500">{t("mfa.loadedUserLimitHint")}</p>
    <FeedbackNotice
      tone="info"
      message={analyticsAvailable && identityAnalytics
        ? t("mfa.globalCoverageSummary", {
            enrolled: String(identityAnalytics.mfa_enrolled_users),
            total: String(identityAnalytics.total_users),
            rate: String(Math.round(identityAnalytics.mfa_adoption_rate * 100)),
            sampleCount: String(users.length),
          })
        : t("mfa.sampleOnlyNotice", { sampleCount: String(users.length) })}
    />

    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("mfa.factors.title")}
      </h3>
      <p class="mt-1 text-sm text-surface-500">
        {t("mfa.factors.description")}
      </p>
      <div class="mt-4 grid gap-4 md:grid-cols-2">
        <div class="rounded-lg border border-surface-200 p-4">
          <h4 class="font-medium text-surface-900">
            {t("mfa.factors.totp.title")}
          </h4>
          <p class="mt-1 text-sm text-surface-500">
            {t("mfa.factors.totp.description")}
          </p>
          <label class="mt-3 flex items-center gap-2 text-sm text-surface-800">
            <input
              id="mfa-totp-enroll"
              type="checkbox"
              checked={form.totp_enroll}
              onchange={(event) => setTotpEnroll((event.currentTarget as HTMLInputElement).checked)}
            />
            <span>{t("mfa.factors.enroll")}</span>
          </label>
          <label class="mt-2 flex items-center gap-2 text-sm text-surface-800">
            <input
              id="mfa-totp-verify"
              type="checkbox"
              checked={form.totp_verify}
              onchange={(event) => setTotpVerify((event.currentTarget as HTMLInputElement).checked)}
            />
            <span>{t("mfa.factors.verify")}</span>
          </label>
          <p class="mt-2 text-xs text-surface-500">
            {t("mfa.factors.verifyRequiresEnroll")}
          </p>
        </div>
        <div class="rounded-lg border border-surface-200 p-4">
          <h4 class="font-medium text-surface-900">
            {t("mfa.factors.phone.title")}
          </h4>
          <p class="mt-1 text-sm text-surface-500">
            {t("mfa.factors.phone.description")}
          </p>
          <label class="mt-3 flex items-center gap-2 text-sm text-surface-800">
            <input
              id="mfa-phone-enroll"
              type="checkbox"
              checked={form.phone_enroll}
              onchange={(event) => setPhoneEnroll((event.currentTarget as HTMLInputElement).checked)}
            />
            <span>{t("mfa.factors.enroll")}</span>
          </label>
          <label class="mt-2 flex items-center gap-2 text-sm text-surface-800">
            <input
              id="mfa-phone-verify"
              type="checkbox"
              checked={form.phone_verify}
              onchange={(event) => setPhoneVerify((event.currentTarget as HTMLInputElement).checked)}
            />
            <span>{t("mfa.factors.verify")}</span>
          </label>
          <p class="mt-2 text-xs text-surface-500">
            {t("mfa.factors.phone.requiresSms")}
          </p>
        </div>
      </div>

      <div class="mt-4 grid gap-4 md:grid-cols-2">
        <div class="rounded-lg border border-dashed border-surface-300 p-4">
          <div class="flex items-start justify-between gap-3">
            <h4 class="font-medium text-surface-900">
              {t("mfa.capability.deviceAuthenticator.title")}
            </h4>
            <StatusPill
              tone="warning"
              label={t("mfa.capability.unavailable")}
            />
          </div>
          <p class="mt-1 text-sm text-surface-500">
            {t("mfa.capability.deviceAuthenticator.description")}
          </p>
          {#if config}
            <p class="mt-2 text-xs text-amber-700">
              {t("mfa.capability.reasonCode", {
                code: config.factors.device_authenticator.reason_code,
              })}
            </p>
          {/if}
        </div>
        <div class="rounded-lg border border-dashed border-surface-300 p-4">
          <div class="flex items-start justify-between gap-3">
            <h4 class="font-medium text-surface-900">
              {t("mfa.capability.offlineCodes.title")}
            </h4>
            <StatusPill
              tone="warning"
              label={t("mfa.capability.unavailable")}
            />
          </div>
          <p class="mt-1 text-sm text-surface-500">
            {t("mfa.capability.offlineCodes.description")}
          </p>
          {#if config}
            <p class="mt-2 text-xs text-amber-700">
              {t("mfa.capability.reasonCode", {
                code: config.factors.offline_codes.reason_code,
              })}
            </p>
          {/if}
        </div>
      </div>
    </section>

    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("mfa.policy.title")}
      </h3>
      <p class="mt-1 text-sm text-surface-500">
        {t("mfa.policy.description")}
      </p>
      <fieldset class="mt-4 space-y-2">
        <legend class="sr-only">{t("mfa.policy.mode")}</legend>
        {#each POLICY_MODES as mode (mode.value)}
          <label
            class="flex cursor-pointer items-start gap-3 rounded-lg border border-surface-200 p-3 hover:border-brand-300"
          >
            <input
              type="radio"
              name="mfa-policy-mode"
              value={mode.value}
              bind:group={form.policy_mode}
              class="mt-1"
            />
            <span>
              <span class="block text-sm font-medium text-surface-900">
                {t(mode.labelKey)}
              </span>
              <span class="block text-sm text-surface-500">
                {t(mode.descriptionKey)}
              </span>
            </span>
          </label>
        {/each}
      </fieldset>
      {#if form.policy_mode === "prompt_only"}
        <div class="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <label
              for="mfa-prompt-trigger"
              class="mb-1 block text-sm font-medium text-surface-700"
              >{t("mfa.policy.promptTrigger")}</label
            >
            <select
              id="mfa-prompt-trigger"
              bind:value={form.prompt_trigger}
              class="w-full max-w-xs"
            >
              <option value="sign_in_only">
                {t("mfa.policy.promptTrigger.sign_in_only")}
              </option>
              <option value="sign_in_and_sign_up">
                {t("mfa.policy.promptTrigger.sign_in_and_sign_up")}
              </option>
            </select>
            <p class="mt-2 text-sm text-surface-500">
              {t("mfa.policy.promptTriggerHint")}
            </p>
          </div>
          <div>
            <label
              for="mfa-prompt-cooldown-days"
              class="mb-1 block text-sm font-medium text-surface-700"
              >{t("mfa.policy.promptCooldownDays")}</label
            >
            <input
              id="mfa-prompt-cooldown-days"
              type="number"
              min="0"
              max="365"
              step="1"
              bind:value={form.prompt_cooldown_days}
              class="w-full max-w-xs"
            />
            <p class="mt-2 text-sm text-surface-500">
              {t("mfa.policy.promptCooldownDaysHint")}
            </p>
          </div>
        </div>
      {/if}
      <FeedbackNotice
        tone="info"
        class="mt-4"
        message={`${t("mfa.policy.boundaryTitle")} — ${t("mfa.policy.boundary")}`}
      />
      <a
        href={resolve("/organizations")}
        class="mt-4 inline-flex items-center text-sm font-semibold text-brand-700 hover:text-brand-900"
        >{t("mfa.policy.manageOrganizations")} →</a
      >
    </section>

    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("mfa.runtime.title")}
      </h3>
      <p class="mt-1 text-sm text-surface-500">
        {t("mfa.runtime.description")}
      </p>
      {#if config}
        <dl class="mt-4 grid gap-4 md:grid-cols-2">
          <div class="rounded-lg border border-surface-200 p-4">
            <dt class="text-sm font-medium text-surface-700">
              {t("mfa.runtime.orgsRequiringMfa")}
            </dt>
            <dd class="mt-2 flex items-center justify-between gap-3">
              <span class="text-2xl font-semibold text-surface-900">
                {config.runtime_status.organizations_requiring_mfa_count}
              </span>
              <a
                href={resolve("/organizations")}
                class="text-sm font-semibold text-brand-700 hover:text-brand-900"
                >{t("mfa.policy.manageOrganizations")} →</a
              >
            </dd>
          </div>
          <div class="rounded-lg border border-surface-200 p-4">
            <dt class="text-sm font-medium text-surface-700">
              {t("mfa.runtime.adminSsoRequireAal2")}
            </dt>
            <dd class="mt-2">
              <StatusPill
                tone={config.runtime_status.admin_sso_require_aal2 ? "success" : "neutral"}
                label={config.runtime_status.admin_sso_require_aal2
                  ? t("mfa.runtime.enabled")
                  : t("mfa.runtime.disabled")}
              />
            </dd>
            <p class="mt-2 text-xs text-surface-500">
              {t("mfa.runtime.adminSsoRequireAal2Hint")}
            </p>
          </div>
        </dl>
      {/if}
    </section>

    <section class="console-card p-6">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("mfa.accountCenter.title")}
      </h3>
      <p class="mt-1 text-sm text-surface-500">
        {t("mfa.accountCenter.description")}
      </p>
      <label
        class="mt-4 flex items-center justify-between rounded-lg border border-surface-200 p-4"
        ><span>
          <span class="block font-medium text-surface-900"
            >{t("mfa.accountCenter.mfaModule")}</span
          >
          <span class="block text-sm text-surface-500"
            >{t("mfa.accountCenter.mfaModuleHint")}</span
          >
        </span><input
          id="mfa-account-center-module"
          type="checkbox"
          bind:checked={form.account_center_mfa}
        /></label
      >
      <div class="mt-4">
        <label
          for="mfa-factor-limit"
          class="mb-1 block text-sm font-medium text-surface-700"
          >{t("MFA Max Factors")}</label
        ><input
          id="mfa-factor-limit"
          type="number"
          min="1"
          max="20"
          step="1"
          bind:value={form.max_factors}
          class="w-full max-w-xs"
        />
        <p class="mt-2 text-sm text-surface-500">
          {t("mfa.factorLimitHint")}
        </p>
      </div>
      <button
        onclick={saveFactorLimit}
        disabled={loading || saving}
        class="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
        >{saving ? t("Saving...") : t("Save")}</button
      >
    </section>

    <FeedbackNotice
      tone="info"
      message={`${t("mfa.supabaseBoundaryTitle")} — ${t("mfa.supabaseBoundary")}`}
    />
    <a
      href={`${resolve("/users")}?from=mfa`}
      class="inline-flex items-center text-sm font-semibold text-brand-700 hover:text-brand-900"
      >{t("mfa.manageUserFactors")} →</a
    >
  </div>
</RequestState>

<UnsavedChangesBar
  {dirty}
  {saving}
  onSave={saveFactorLimit}
  onDiscard={discardChanges}
/>
