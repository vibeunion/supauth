<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import StatusPill from "@svadmin/ui/components/content/StatusPill.svelte";
  import { notification } from "@svadmin/ui";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import { decodeSchema, JsonObjectSchema, type AdminEndpointResult, type JsonValue } from "@supauth/shared";
  import { errorMessage } from "#lib/resource-page.js";
  import { onMount } from "svelte";
  import {
    SUPABASE_REQUIRED_CLAIMS,
    SUPABASE_RUNTIME_ROLES,
    SUPAOAUTH_CLAIM_KEYS,
    SUPAOAUTH_PERMISSION_PROJECTION_LIMIT,
    SUPAOAUTH_ROLE_PROJECTION_LIMIT,
  } from "@supauth/shared";
  import {
    getCompatibilityReport,
    getCustomAccessTokenHookConfig,
    getCustomAccessTokenHookStatus,
    getProject,
    updateCustomAccessTokenHookConfig,
    verifyCustomAccessTokenHook,
  } from "#lib/api/client.js";
  import {
    authHookStatusIsActive,
    parseAuthHookStatus,
  } from "#lib/auth-hook-status.js";
  import { t } from "#lib/i18n.js";
  import { compatibilityCheckLabel } from "#lib/compatibility-check-label.js";
  import { normalizeAuthHookSecret } from "#lib/auth-hook-secret.js";
  import {
    SUPAOAUTH_FIELD_TYPES,
    buildJwtExtensionExample,
    validateExtensionDraft,
  } from "#lib/jwt-preview.js";

  const hookPath = "/api/v1/auth-hooks/custom-access-token";
  const hookStateClasses = {
    active: "rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700",
    inactive: "rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700",
    loading: "rounded-full bg-surface-100 px-3 py-1 text-xs font-semibold text-surface-600",
    unavailable: "rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700",
  };
  const hookStateLabelKeys = {
    active: "jwt.hookState.active",
    inactive: "jwt.hookState.inactive",
    loading: "jwt.hookState.loading",
    unavailable: "state.unavailable",
  };
  const previewClaimValues: Record<string, JsonValue> = {
    iss: "https://project.supabase.co/auth/v1",
    aud: "authenticated",
    exp: 1900003600,
    iat: 1900000000,
    sub: "00000000-0000-4000-8000-000000000000",
    role: SUPABASE_RUNTIME_ROLES[1] ?? "authenticated",
    aal: "aal1",
    session_id: "00000000-0000-4000-8000-000000000001",
    email: "user@example.com",
    phone: "",
    is_anonymous: false,
  };
  const previewBaseClaims = Object.fromEntries(
    SUPABASE_REQUIRED_CLAIMS.map((claimName) => [
      claimName,
      previewClaimValues[claimName] ?? `<${claimName}>`,
    ]),
  );
  let extensionDraft = $state(buildJwtExtensionExample());
  let compatibilityReport = $state<AdminEndpointResult<"getCompatibilityReport"> | null>(null);
  let compatibilityLoading = $state(true);
  let compatibilityError = $state<string | null>(null);
  let projectLoading = $state(true);
  let projectError = $state<string | null>(null);
  let hookStatus = $state<Pick<AdminEndpointResult<"getCustomAccessTokenHookStatus">, "registered" | "verified" | "reason_code"> | null>(null);
  let hookLoading = $state(true);
  let hookError = $state<string | null>(null);
  let hookConfig = $state({
    enabled: false,
    uri: "",
    secret: "",
    secret_configured: false,
  });
  let savedHookConfig = $state({
    enabled: false,
    uri: "",
  });
  let hookConfigLoading = $state(true);
  let hookConfigSaving = $state(false);
  let hookConfigError = $state("");
  let hookConfigMessage = $state("");
  let verifying = $state(false);
  let verificationMessage = $state("");
  let verificationError = $state("");
  let validation = $derived.by(() => validateExtensionDraft(extensionDraft));
  let validationMessages = $derived.by(() =>
    validation.errors.map(validationMessage),
  );
  let claimPreview = $derived.by(() => buildClaimPreview(validation.value));
  let hookState = $derived.by<keyof typeof hookStateClasses>(() => {
    if (hookLoading) return "loading";
    if (hookError) return "unavailable";
    return hookStatus?.registered && hookStatus?.verified
      ? "active"
      : "inactive";
  });

  function validationMessage(validationError: {code: string; params: Record<string, string | number>}) {
    const params = { ...validationError.params };
    if (params["expectedType"])
      params["expectedType"] = t(`jwt.schemaType.${params["expectedType"]}`);
    return t(`jwt.error.${validationError.code}`, params);
  }

  function buildClaimPreview(validExtension: unknown) {
    const extension = validExtension ? decodeSchema(JsonObjectSchema, validExtension) : null;
    return {
      ...previewBaseClaims,
      app_metadata: extension?.["app_metadata"] || {},
    };
  }

  async function loadCompatibility() {
    compatibilityLoading = true;
    compatibilityError = null;
    try {
      compatibilityReport = await getCompatibilityReport();
    } catch {
      compatibilityError = t("jwt.compatibilityLoadFailed");
    } finally {
      compatibilityLoading = false;
    }
  }

  async function loadProjectContext() {
    projectLoading = true;
    projectError = null;
    try {
      const project = await getProject();
      const projectRef = project?.ref || project?.project_ref || project?.id;
      if (!projectRef) throw new Error(t("common.notAvailable"));
      extensionDraft = buildJwtExtensionExample(projectRef, {
        roles: ["tenant_admin"],
        permissions: ["users.read"],
        current_org_id: "org_demo",
        current_org_role: "member",
      });
    } catch (requestError) {
      projectError = errorMessage(requestError);
    } finally {
      projectLoading = false;
    }
  }

  async function loadHookStatus() {
    hookLoading = true;
    hookError = null;
    hookStatus = null;
    try {
      const authoritativeStatus = parseAuthHookStatus(
        await getCustomAccessTokenHookStatus(),
      );
      if (!authoritativeStatus) throw new Error(t("jwt.hookStatusInvalid"));
      hookStatus = authoritativeStatus;
    } catch {
      hookError = t("jwt.hookStatusLoadFailed");
    } finally {
      hookLoading = false;
    }
  }

  async function loadHookConfig() {
    hookConfigLoading = true;
    hookConfigError = "";
    try {
      const authoritativeConfig = await getCustomAccessTokenHookConfig();
      hookConfig = { ...authoritativeConfig, secret: "" };
      savedHookConfig = {
        enabled: Boolean(authoritativeConfig.enabled),
        uri: (authoritativeConfig.uri || "").trim(),
      };
    } catch {
      hookConfigError = t("jwt.hookConfigLoadFailed");
    } finally {
      hookConfigLoading = false;
    }
  }

  function validateHookConfig() {
    const errors = [];
    const trimmedUri = hookConfig.uri.trim();
    if (hookConfig.enabled && !trimmedUri) {
      errors.push(t("authHook.error.httpsRequired"));
    } else if (trimmedUri && !trimmedUri.startsWith("https://")) {
      errors.push(t("authHook.error.httpsRequired"));
    }
    // Only validate secret format when the user has entered a value;
    // the field is optional — an empty secret means "keep existing".
    if (normalizeAuthHookSecret(hookConfig.secret) === null) {
      errors.push(t("authHook.error.secretFormat"));
    }
    return errors;
  }

  async function saveHookConfig() {
    hookConfigSaving = true;
    hookConfigError = "";
    hookConfigMessage = "";
    const validationErrors = validateHookConfig();
    if (validationErrors.length > 0) {
      hookConfigError = validationErrors.join(" ");
      hookConfigSaving = false;
      return;
    }
    try {
      const normalizedSecret = normalizeAuthHookSecret(hookConfig.secret);
      const savedConfig = await updateCustomAccessTokenHookConfig({
        enabled: hookConfig.enabled,
        uri: hookConfig.uri.trim(),
        ...(normalizedSecret ? { secret: normalizedSecret } : {}),
      });
      hookConfig = { ...savedConfig, secret: "" };
      savedHookConfig = {
        enabled: Boolean(savedConfig.enabled),
        uri: (savedConfig.uri || "").trim(),
      };
      hookConfigMessage = t("jwt.hookConfigSaved");
      notification.success(t("toast.saved"));
      await loadHookStatus();
    } catch (requestError) {
      // Show the API error message if available, otherwise a generic message
      hookConfigError = requestError instanceof Error && requestError.message
        ? requestError.message
        : t("authHook.error.saveFailed");
      hookConfig = { ...hookConfig, secret: "" };
    } finally {
      hookConfigSaving = false;
    }
  }

  let hookConfigDirty = $derived(
    !hookConfigLoading &&
      (hookConfig.enabled !== savedHookConfig.enabled ||
        hookConfig.uri.trim() !== savedHookConfig.uri ||
        hookConfig.secret.trim() !== ""),
  );

  function discardHookConfig() {
    hookConfig = {
      ...hookConfig,
      enabled: savedHookConfig.enabled,
      uri: savedHookConfig.uri,
      secret: "",
    };
    hookConfigError = "";
    hookConfigMessage = "";
  }

  onMount(() => {
    void loadCompatibility();
    void loadProjectContext();
    void loadHookStatus();
    void loadHookConfig();
  });

  async function verifyHook() {
    verifying = true;
    hookError = null;
    verificationMessage = "";
    verificationError = "";
    try {
      await verifyCustomAccessTokenHook();
      const authoritativeStatus = parseAuthHookStatus(
        await getCustomAccessTokenHookStatus(),
      );
      if (!authoritativeStatus) throw new Error(t("jwt.hookStatusInvalid"));
      hookStatus = authoritativeStatus;
      if (!authHookStatusIsActive(authoritativeStatus)) {
        verificationError = t("jwt.hookVerificationNotConfirmed");
        return;
      }
      verificationMessage = t("jwt.hookVerificationPassed");
    } catch {
      hookStatus = null;
      hookError = t("jwt.hookVerificationFailed");
    } finally {
      verifying = false;
    }
  }
</script>

<div class="mb-5">
  <ContentPageHeader
    eyebrow={t("jwt.eyebrow")}
    title={t("jwt.title")}
    description={t("jwt.description")}
    headingLevel="h2"
  >
    {#snippet actions()}
      <StatusPill
        tone={hookState === "active" ? "success" : hookState === "inactive" || hookState === "unavailable" ? "warning" : "neutral"}
        label={t(hookStateLabelKeys[hookState])}
      />
    {/snippet}
  </ContentPageHeader>
</div>

<div class="space-y-5">
  <details class="group rounded-xl border border-blue-200 bg-blue-50/70 p-4" role="note">
    <summary class="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-blue-950">
      <span>{t("jwt.supabaseContractTitle")} · {t("jwt.readOnlyTitle")}</span>
      <span class="text-xs font-medium text-blue-700 transition-transform group-open:rotate-180">▾</span>
    </summary>
    <p class="mt-2 text-sm leading-6 text-amber-900">
      {t("jwt.readOnlyDescription")}
    </p>
    <p class="mt-2 text-sm leading-6 text-blue-800">
      {t("jwt.supabaseContract")}
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      {#each SUPABASE_REQUIRED_CLAIMS as requiredClaim (requiredClaim)}
        <code
          class="rounded-full border border-blue-200 bg-white/70 px-2.5 py-1 text-xs text-blue-800"
          >{requiredClaim}</code
        >
      {/each}
    </div>
    <p class="mt-3 text-xs leading-5 text-blue-800">
      {t("jwt.runtimeRoles")}
      {#each SUPABASE_RUNTIME_ROLES as runtimeRole, roleIndex (runtimeRole)}
        <code class="rounded bg-white/70 px-1.5 py-0.5">{runtimeRole}</code
        >{roleIndex < SUPABASE_RUNTIME_ROLES.length - 1 ? "、" : ""}
      {/each}
    </p>
    <p class="mt-2 text-xs leading-5 text-blue-800">
      {t("jwt.projectionLimits", {
        roleLimit: SUPAOAUTH_ROLE_PROJECTION_LIMIT,
        permissionLimit: SUPAOAUTH_PERMISSION_PROJECTION_LIMIT,
      })}
    </p>
  </details>

  <section class="console-card p-6">
    <div class="mb-4">
      <h3 class="text-lg font-semibold text-surface-900">
        {t("jwt.editorTitle")}
      </h3>
      <p class="mt-1 text-sm leading-6 text-surface-500">
        {t("jwt.editorDescription")}
      </p>
    </div>
    {#if projectLoading}
      <p class="mb-4 text-sm text-surface-400">{t("common.loading")}</p>
    {:else if projectError}
      <FeedbackNotice message={projectError} tone="danger" priority="blocking" class="mb-4">
        {#snippet action()}
          <button
            type="button"
            onclick={loadProjectContext}
            class="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
          >{t("Refresh")}</button>
        {/snippet}
      </FeedbackNotice>
    {/if}
    <textarea
      bind:value={extensionDraft}
      aria-label={t("jwt.editorAria")}
      rows="16"
      spellcheck="false"
      class="w-full rounded-lg border border-surface-300 bg-surface-950 px-4 py-3 font-mono text-sm leading-6 text-surface-100 focus:border-brand-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
    ></textarea>
    <div
      class="mt-4 rounded-lg border {validationMessages.length
        ? 'border-red-200 bg-red-50'
        : 'border-emerald-200 bg-emerald-50'} p-4"
    >
      {#if validationMessages.length}
        <p class="font-semibold text-red-800">{t("jwt.validationFailed")}</p>
        <ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-red-700">
          {#each validationMessages as validationErrorMessage (validationErrorMessage)}
            <li>{validationErrorMessage}</li>
          {/each}
        </ul>
      {:else}
        <p class="font-semibold text-emerald-800">{t("jwt.validationValid")}</p>
        <p class="mt-1 text-sm text-emerald-700">
          {t("jwt.validationValidHint")}
        </p>
      {/if}
    </div>
    <div class="mt-4">
      <p
        class="text-xs font-semibold uppercase tracking-[0.14em] text-surface-500"
      >
        {t("jwt.schemaTitle")}
      </p>
      <div class="mt-2 flex flex-wrap gap-2">
        {#each Object.entries(SUPAOAUTH_FIELD_TYPES) as [fieldName, expectedType] (fieldName)}
          <code
            class="rounded-full border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs text-surface-700"
          >
            {fieldName}: {t(`jwt.schemaType.${expectedType}`)}
          </code>
        {/each}
      </div>
    </div>
    <div class="mt-4">
      <p
        class="text-xs font-semibold uppercase tracking-[0.14em] text-surface-500"
      >
        {t("jwt.blockedTopLevelKeys")}
      </p>
      <div class="mt-2 flex flex-wrap gap-2">
        {#each SUPAOAUTH_CLAIM_KEYS as blockedClaim (blockedClaim)}
          <code
            class="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs text-red-700"
            >{blockedClaim}</code
          >
        {/each}
      </div>
    </div>
  </section>

  <section class="console-card p-6">
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 class="text-lg font-semibold text-surface-900">
          {t("jwt.previewTitle")}
        </h3>
        <p class="mt-1 text-sm leading-6 text-surface-500">
          {t("jwt.previewDescription")}
        </p>
      </div>
      <CopyButton value={JSON.stringify(claimPreview, null, 2)} description={t("jwt.previewTitle")} />
    </div>
    <pre
      class="max-h-[28rem] overflow-auto rounded-lg bg-surface-950 p-4 text-xs leading-6 text-surface-100">{JSON.stringify(
        claimPreview,
        null,
        2,
      )}</pre>
  </section>

  <section class="console-card p-6">
    <div class="flex items-start justify-between gap-4">
      <div>
        <h3 class="text-lg font-semibold text-surface-900">
          {t("jwt.hookTitle")}
        </h3>
        <p class="mt-2 text-sm leading-6 text-surface-500">
          {t("jwt.hookDescription")}
        </p>
      </div>
      <span class={hookStateClasses[hookState]}
        >{t(hookStateLabelKeys[hookState])}</span
      >
    </div>
    {#if hookError}
      <FeedbackNotice message={hookError} tone="danger" priority="blocking" class="mt-4">
        {#snippet action()}
          <button
            type="button"
            onclick={loadHookStatus}
            class="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
          >{t("Refresh")}</button>
        {/snippet}
      </FeedbackNotice>
    {/if}
    <div class="mt-4 rounded-lg bg-surface-950 p-4 text-sm text-white">
      <p class="flex flex-wrap items-center gap-2"><span class="text-surface-400">POST</span> <code>{hookConfig.uri || hookPath}</code> <CopyButton value={hookConfig.uri || hookPath} description={t("jwt.hookUri")} /></p>
      <p class="mt-2">
        <span class="text-surface-400">Protocol</span>
        <code>Standard Webhooks v1</code>
      </p>
      <p class="mt-2">
        <span class="text-surface-400">Signed headers</span>
        <code>webhook-id</code>, <code>webhook-timestamp</code>,
        <code>webhook-signature</code>
      </p>
    </div>
    <p class="mt-3 text-xs leading-5 text-surface-500">{t("jwt.secretHint")}</p>
    <div class="mt-4 rounded-xl border border-surface-200 bg-surface-50 p-4">
      <h4 class="font-semibold text-surface-900">{t("jwt.hookConfigTitle")}</h4>
      <p class="mt-1 text-xs leading-5 text-surface-500">
        {t("jwt.hookConfigDescription")}
      </p>
      {#if hookConfigLoading}
        <p class="mt-3 text-sm text-surface-500">{t("common.loading")}</p>
      {:else}
        <fieldset class="mt-4 space-y-4" disabled={hookConfigSaving}>
          <label class="flex items-center gap-2 text-sm font-medium text-surface-700">
            <input type="checkbox" bind:checked={hookConfig.enabled} />
            {t("jwt.hookEnabled")}
          </label>
          <label class="block text-sm font-medium text-surface-700">
            {t("jwt.hookUri")}
            <input
              type="url"
              bind:value={hookConfig.uri}
              class="mt-1 w-full"
              placeholder="https://auth.example.com/api/v1/auth-hooks/custom-access-token"
            />
          </label>
          <label class="block text-sm font-medium text-surface-700">
            {t("jwt.hookSecretReplacement")}
            <input
              type="password"
              bind:value={hookConfig.secret}
              autocomplete="new-password"
              class="mt-1 w-full font-mono"
              placeholder={t("authHook.secretPlaceholder")}
            />
          </label>
          <p class="text-xs text-surface-500">
            {hookConfig.secret.trim()
              ? t("jwt.hookSecretPending")
              : hookConfig.secret_configured
              ? t("jwt.hookSecretConfigured")
              : t("jwt.hookSecretMissing")}
          </p>
          <button
            type="button"
            onclick={saveHookConfig}
            disabled={(hookConfig.enabled && !hookConfig.uri.trim()) ||
              (hookConfig.enabled &&
                !hookConfig.secret_configured &&
                !hookConfig.secret.trim())}
            class="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >{hookConfigSaving ? t("common.loading") : t("jwt.hookConfigSave")}</button>
        </fieldset>
      {/if}
      {#if hookConfigError}
        <p class="mt-3 text-sm text-red-700" role="alert">{hookConfigError}</p>
      {/if}
      {#if hookConfigMessage}
        <p class="mt-3 text-sm text-emerald-700">{hookConfigMessage}</p>
      {/if}
    </div>
    <button
      disabled={hookLoading || verifying}
      onclick={verifyHook}
      class="mt-4 rounded-lg border border-brand-300 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
      >{verifying ? t("common.loading") : t("jwt.verifyRuntimeHook")}</button
    >
    {#if verificationMessage}<p class="mt-3 text-sm text-emerald-700">
        {verificationMessage}
      </p>{/if}
    {#if verificationError}<p class="mt-3 text-sm text-red-700" role="alert">
        {verificationError}
      </p>{/if}
  </section>

  <section class="console-card p-6">
    <h3 class="text-lg font-semibold text-surface-900">
      {t("jwt.compatibilityTitle")}
    </h3>
    {#if compatibilityLoading}
      <p class="mt-3 text-surface-400">{t("common.loading")}</p>
    {:else if compatibilityError}
      <FeedbackNotice message={compatibilityError} tone="danger" priority="blocking" class="mt-3">
        {#snippet action()}
          <button
            type="button"
            onclick={loadCompatibility}
            class="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
          >{t("Refresh")}</button>
        {/snippet}
      </FeedbackNotice>
    {:else}
      <div class="mt-4 space-y-2">
        {#each compatibilityReport?.checks || [] as compatibilityCheck (compatibilityCheck.check_id)}
          {#if compatibilityCheck.check_id.startsWith("rb-") || compatibilityCheck.check_id.startsWith("sc-")}
            <div class="flex items-start gap-3 py-1">
              <span
                class="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full {compatibilityCheck.status ===
                'pass'
                  ? 'bg-emerald-500'
                  : compatibilityCheck.status === 'fail'
                    ? 'bg-red-500'
                    : 'bg-amber-500'}"
              ></span>
              <span class="text-sm text-surface-700"
                >{compatibilityCheckLabel(compatibilityCheck, t)}</span
              >
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  </section>
</div>

<UnsavedChangesBar
  dirty={hookConfigDirty}
  saving={hookConfigSaving}
  onSave={saveHookConfig}
  onDiscard={discardHookConfig}
/>
