<script lang="ts">
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import { notification } from "@svadmin/ui";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import MetricBlock from "@svadmin/ui/components/content/MetricBlock.svelte";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { onMount } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import RequestState from "#lib/components/RequestState.svelte";
  import {
    getAuthConfig,
    getCapabilities,
    getIdentityAnalytics,
    listUsers,
    updateAuthConfig,
  } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { collectionItems } from "#lib/resource-page.js";

  let users = $state<AdminEndpointResult<"listUsers">["items"]>([]);
  let identityAnalytics = $state<AdminEndpointResult<"getIdentityAnalytics"> | null>(null);
  let analyticsAvailable = $state(false);
  let maximumEnrolledFactors = $state(10);
  let savedMaximumEnrolledFactors = $state(10);
  let loading = $state(true);
  let saving = $state(false);
  let saved = $state(false);
  let error = $state<unknown>(null);
  let verifiedTotpFactors = $derived(
    users
      .flatMap((user) => user.factors || [])
      .filter(
        (factor) =>
          factor.factor_type === "totp" && factor.status === "verified",
      ).length,
  );
  let usersWithVerifiedTotp = $derived(
    users.filter((user) =>
      (user.factors || []).some(
        (factor) =>
          factor.factor_type === "totp" && factor.status === "verified",
      ),
    ).length,
  );

  function normalizeFactorLimit(rawLimit: unknown) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isFinite(parsedLimit)) return 1;
    return Math.min(20, Math.max(1, Math.trunc(parsedLimit)));
  }

  async function loadMfaStatus() {
    loading = true;
    error = null;
    saved = false;
    try {
      const [authConfig, userResponse, capResponse] = await Promise.all([
        getAuthConfig(),
        listUsers({ page: 1, limit: 100 }),
        getCapabilities().catch(() => null),
      ]);
      maximumEnrolledFactors = authConfig.mfa_max_enrolled_factors ?? 10;
      savedMaximumEnrolledFactors = maximumEnrolledFactors;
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
    saving = true;
    error = null;
    saved = false;
    try {
      maximumEnrolledFactors = normalizeFactorLimit(maximumEnrolledFactors);
      await updateAuthConfig({
        mfa_max_enrolled_factors: maximumEnrolledFactors,
      });
      await loadMfaStatus();
      savedMaximumEnrolledFactors = maximumEnrolledFactors;
      saved = true;
      notification.success(t("toast.saved"));
    } catch (requestError) {
      error = requestError;
    }
    saving = false;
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
      <MetricBlock label={t("mfa.method")} value="TOTP" />
      <MetricBlock label={t("mfa.loadedVerifiedFactors")} value={verifiedTotpFactors} />
      <MetricBlock
        label={t("mfa.loadedUsersWithVerifiedTotp")}
        value={usersWithVerifiedTotp}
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
        bind:value={maximumEnrolledFactors}
        class="w-full max-w-xs"
      />
      <p class="mt-2 text-sm text-surface-500">{t("mfa.factorLimitHint")}</p>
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
  dirty={!loading && Number(maximumEnrolledFactors) !== savedMaximumEnrolledFactors}
  {saving}
  onSave={saveFactorLimit}
  onDiscard={() => {
    maximumEnrolledFactors = savedMaximumEnrolledFactors;
    saved = false;
  }}
/>
