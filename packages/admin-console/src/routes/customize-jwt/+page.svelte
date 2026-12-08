<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import StatusPill from "@svadmin/ui/components/content/StatusPill.svelte";
  import { notification } from "@svadmin/ui";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import { decodeSchema, JsonObjectSchema, JsonValueSchema, type AdminEndpointResult, type JsonValue } from "@supauth/shared";
  import { errorMessage } from "#lib/resource-page.js";
  import { onMount } from "svelte";
  import {
    DEFAULT_JWT_CLAIMS_POLICY,
    SUPABASE_REQUIRED_CLAIMS,
    SUPABASE_RUNTIME_ROLES,
    SUPAOAUTH_CLAIM_KEYS,
    SUPAOAUTH_PERMISSION_PROJECTION_LIMIT,
    SUPAOAUTH_ROLE_PROJECTION_LIMIT,
    validateJwtClaimsPolicy,
    type JwtClaimsPolicy,
    type JwtClaimsPolicyRevision,
    type JwtClaimsPolicyRule,
  } from "@supauth/shared";
  import {
    getCompatibilityReport,
    getCustomAccessTokenHookConfig,
    getCustomAccessTokenHookStatus,
    getCustomAccessTokenPolicy,
    getProject,
    updateCustomAccessTokenHookConfig,
    updateCustomAccessTokenPolicy,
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
  let policyState = $state<JwtClaimsPolicy>({ ...DEFAULT_JWT_CLAIMS_POLICY });
  let policyDraft = $state<{
    enabled: boolean;
    max_bytes: number;
    include_organizations: boolean;
    include_roles: boolean;
    include_permissions: boolean;
    rules: Array<{
      claim_key: string;
      source: JwtClaimsPolicyRule["source"];
      source_path: string;
      static_json: string;
      application_ids: string;
    }>;
  }>({
    enabled: false,
    max_bytes: DEFAULT_JWT_CLAIMS_POLICY.max_bytes,
    include_organizations: true,
    include_roles: true,
    include_permissions: true,
    rules: [],
  });
  let policyLoading = $state(true);
  let policySaving = $state(false);
  let policyError = $state("");
  let comparedRevision = $state<JwtClaimsPolicyRevision | null>(null);

  function serializeRulesForDraft(rules: readonly JwtClaimsPolicyRule[]) {
    return rules.map((rule) => ({
      claim_key: rule.claim_key,
      source: rule.source,
      source_path: rule.source_path || "",
      static_json: rule.static_value === undefined ? "" : JSON.stringify(rule.static_value),
      application_ids: (rule.application_ids || []).join(", "),
    }));
  }

  function applyPolicyResponse(policy: JwtClaimsPolicy) {
    policyState = policy;
    policyDraft = {
      enabled: policy.enabled,
      max_bytes: policy.max_bytes,
      include_organizations: policy.include_organizations,
      include_roles: policy.include_roles,
      include_permissions: policy.include_permissions,
      rules: serializeRulesForDraft(policy.rules),
    };
    comparedRevision = policy.history[0] ?? null;
  }

  function buildPolicyInputRules(): { rules: JwtClaimsPolicyRule[]; parseError: string | null } {
    const out: JwtClaimsPolicyRule[] = [];
    for (const row of policyDraft.rules) {
      const claimKey = row.claim_key.trim();
      if (!claimKey) continue;
      let staticValue: JsonValue | undefined;
      if (row.source === "static") {
        const raw = row.static_json.trim();
        if (raw) {
          try {
            staticValue = decodeSchema(JsonValueSchema, JSON.parse(raw));
          } catch {
            staticValue = raw;
          }
        } else {
          staticValue = "";
        }
      }
      const appIds = row.application_ids
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      out.push({
        claim_key: claimKey,
        source: row.source,
        ...(row.source === "user_metadata" || row.source === "app_metadata"
          ? { source_path: row.source_path.trim() }
          : {}),
        ...(row.source === "static" && staticValue !== undefined ? { static_value: staticValue } : {}),
        ...(appIds.length > 0 ? { application_ids: appIds } : {}),
      });
    }
    return { rules: out, parseError: null };
  }

  let policyValidation = $derived.by(() => {
    const built = buildPolicyInputRules();
    return validateJwtClaimsPolicy({
      max_bytes: Number(policyDraft.max_bytes) || DEFAULT_JWT_CLAIMS_POLICY.max_bytes,
      rules: built.rules,
    });
  });

  async function loadClaimsPolicy() {
    policyLoading = true;
    policyError = "";
    try {
      applyPolicyResponse(await getCustomAccessTokenPolicy());
    } catch {
      policyError = t("jwt.policy.loadFailed");
    } finally {
      policyLoading = false;
    }
  }

  async function saveClaimsPolicy(rollbackToVersion?: number) {
    policySaving = true;
    policyError = "";
    try {
      const built = buildPolicyInputRules();
      const updated = await updateCustomAccessTokenPolicy({
        enabled: policyDraft.enabled,
        max_bytes: Number(policyDraft.max_bytes) || DEFAULT_JWT_CLAIMS_POLICY.max_bytes,
        include_organizations: policyDraft.include_organizations,
        include_roles: policyDraft.include_roles,
        include_permissions: policyDraft.include_permissions,
        rules: built.rules,
        ...(rollbackToVersion !== undefined ? { rollback_to_version: rollbackToVersion } : {}),
      });
      applyPolicyResponse(updated);
      notification.success(t("jwt.policy.saved"));
    } catch (requestError) {
      policyError = errorMessage(requestError);
    } finally {
      policySaving = false;
    }
  }

  function addPolicyRule() {
    policyDraft = {
      ...policyDraft,
      rules: [
        ...policyDraft.rules,
        { claim_key: "", source: "user_metadata", source_path: "", static_json: "", application_ids: "" },
      ],
    };
  }

  function removePolicyRule(index: number) {
    policyDraft = {
      ...policyDraft,
      rules: policyDraft.rules.filter((_, idx) => idx !== index),
    };
  }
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
    void loadClaimsPolicy();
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

  <section class="console-card space-y-5 p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <h3 class="text-lg font-semibold text-surface-900">
            {t("jwt.policy.title")}
          </h3>
          <StatusPill tone={policyState.enabled ? "success" : "neutral"} label={t("jwt.policy.versionBadge", { version: String(policyState.version) })} />
        </div>
        <p class="mt-1 text-sm text-surface-500">
          {t("jwt.policy.description")}
        </p>
      </div>
      <button
        type="button"
        disabled={policyLoading || policySaving || !policyValidation.valid}
        onclick={() => saveClaimsPolicy()}
        class="rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {policySaving ? t("Saving...") : t("jwt.policy.save")}
      </button>
    </div>

    {#if policyError}
      <FeedbackNotice message={policyError} tone="danger" priority="blocking" />
    {/if}

    {#if policyLoading}
      <div class="h-24 animate-pulse rounded-lg bg-surface-100" aria-busy="true"></div>
    {:else}
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2 text-xs font-medium">
          <span>{t("jwt.policy.enabled")}</span>
          <input type="checkbox" bind:checked={policyDraft.enabled} />
        </label>
        <label class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2 text-xs font-medium">
          <span>{t("jwt.policy.includeOrgs")}</span>
          <input type="checkbox" bind:checked={policyDraft.include_organizations} />
        </label>
        <label class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2 text-xs font-medium">
          <span>{t("jwt.policy.includeRoles")}</span>
          <input type="checkbox" bind:checked={policyDraft.include_roles} />
        </label>
        <label class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2 text-xs font-medium">
          <span>{t("jwt.policy.includePermissions")}</span>
          <input type="checkbox" bind:checked={policyDraft.include_permissions} />
        </label>
      </div>

      <div class="grid gap-4 md:grid-cols-[12rem_1fr] md:items-center">
        <div>
          <label for="jwt-policy-max-bytes" class="mb-1 block text-xs font-medium text-surface-700">{t("jwt.policy.maxBytes")}</label>
          <input id="jwt-policy-max-bytes" type="number" min="256" max="16384" bind:value={policyDraft.max_bytes} class="w-full text-xs" />
        </div>
        <div>
          <div class="mb-1 flex items-center justify-between text-xs text-surface-600">
            <span>{t("jwt.policy.budgetLabel")}</span>
            <span class="font-mono">{policyValidation.estimated_bytes} / {policyDraft.max_bytes} B</span>
          </div>
          <div class="h-2.5 w-full overflow-hidden rounded-full bg-surface-200">
            <div
              class={policyValidation.estimated_bytes > policyDraft.max_bytes ? "h-full bg-red-600" : "h-full bg-brand-600"}
              style={`width: ${Math.min(100, Math.round((policyValidation.estimated_bytes / Math.max(256, policyDraft.max_bytes)) * 100))}%`}
            ></div>
          </div>
        </div>
      </div>

      {#if !policyValidation.valid}
        <FeedbackNotice tone="danger" message={policyValidation.errors.join(" ")} />
      {/if}

      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-semibold uppercase tracking-wide text-surface-500">{t("jwt.policy.rulesTitle")}</h4>
          <button
            type="button"
            onclick={addPolicyRule}
            class="rounded-lg border border-surface-300 bg-white px-2.5 py-1 text-xs font-medium text-surface-700 hover:bg-surface-50"
          >
            + {t("jwt.policy.addRule")}
          </button>
        </div>

        {#each policyDraft.rules as rule, index (`rule-${index}`)}
          <div class="grid gap-2 rounded-lg border border-surface-200 bg-surface-50 p-3 md:grid-cols-[1fr_10rem_1.2fr_1fr_auto]">
            <input
              bind:value={rule.claim_key}
              aria-label={t("jwt.policy.claimKey")}
              placeholder={t("jwt.policy.claimKey")}
              class="text-xs font-mono"
            />
            <select bind:value={rule.source} aria-label={t("jwt.policy.source")} class="text-xs">
              <option value="user_metadata">user_metadata</option>
              <option value="app_metadata">app_metadata</option>
              <option value="static">static</option>
              <option value="org_role">org_role</option>
            </select>
            {#if rule.source === "static"}
              <input
                bind:value={rule.static_json}
                aria-label={t("jwt.policy.sourcePathOrStatic")}
                placeholder={t("jwt.policy.sourcePathOrStatic")}
                class="text-xs font-mono"
              />
            {:else if rule.source === "org_role"}
              <input
                value="primaryOrgRole"
                aria-label={t("jwt.policy.sourcePathOrStatic")}
                disabled
                class="bg-surface-100 text-xs font-mono text-surface-500"
              />
            {:else}
              <input
                bind:value={rule.source_path}
                aria-label={t("jwt.policy.sourcePathOrStatic")}
                placeholder="org.department"
                class="text-xs font-mono"
              />
            {/if}
            <input
              bind:value={rule.application_ids}
              aria-label={t("jwt.policy.appIds")}
              placeholder={t("jwt.policy.appIds")}
              class="text-xs font-mono"
            />
            <button
              type="button"
              onclick={() => removePolicyRule(index)}
              class="rounded border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
            >
              {t("Delete")}
            </button>
          </div>
        {/each}
      </div>

      <div class="border-t border-surface-200 pt-4 space-y-3">
        <h4 class="text-xs font-semibold uppercase tracking-wide text-surface-500">{t("jwt.policy.historyTitle")}</h4>
        {#if policyState.history.length === 0}
          <p class="text-xs text-surface-500">{t("jwt.policy.noHistory")}</p>
        {:else}
          <div class="flex flex-wrap gap-2">
            {#each policyState.history as revision (revision.version)}
              <div class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs">
                <button
                  type="button"
                  onclick={() => (comparedRevision = revision)}
                  class="font-medium text-surface-800 hover:underline"
                >
                  {t("jwt.policy.compareVersion", { version: String(revision.version) })}
                </button>
                <button
                  type="button"
                  disabled={policySaving}
                  onclick={() => saveClaimsPolicy(revision.version)}
                  class="rounded bg-brand-50 px-1.5 py-0.5 font-semibold text-brand-700 hover:bg-brand-100"
                >
                  {t("jwt.policy.rollback")}
                </button>
              </div>
            {/each}
          </div>
          {#if comparedRevision}
            <div class="grid gap-3 md:grid-cols-2">
              <pre class="overflow-auto rounded-lg bg-surface-950 p-3 font-mono text-[11px] text-surface-100">{JSON.stringify({ version: comparedRevision.version, enabled: comparedRevision.enabled, rules: comparedRevision.rules }, null, 2)}</pre>
              <pre class="overflow-auto rounded-lg bg-surface-950 p-3 font-mono text-[11px] text-emerald-200">{JSON.stringify({ version: policyState.version, enabled: policyDraft.enabled, rules: buildPolicyInputRules().rules }, null, 2)}</pre>
            </div>
          {/if}
        {/if}
      </div>
    {/if}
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
