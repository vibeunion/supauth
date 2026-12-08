<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import StatusPill from "@svadmin/ui/components/content/StatusPill.svelte";
  import type { ApplicationView } from "#lib/management-view-types.js";
  import { t } from "#lib/i18n.js";

  interface Props {
    appId: string;
    application: ApplicationView | null;
    authorizationEndpoint: string;
  }

  let { appId, application, authorizationEndpoint }: Props = $props();

  let scopeInput = $state("openid profile email");
  let stateInput = $state("");
  let selectedRedirect = $state("");
  let codeVerifier = $state("");
  let codeChallenge = $state("");
  let rawJwtInput = $state("");

  let redirectUris = $derived(application?.redirect_uris || []);
  let activeRedirect = $derived(selectedRedirect || redirectUris[0] || "");
  let isMachineToMachine = $derived(
    application?.type === "m2m" ||
      ((application?.grant_types || []).includes("client_credentials") &&
        !(application?.grant_types || []).includes("authorization_code")),
  );

  interface RedirectCheck {
    uri: string;
    tone: "ok" | "warning" | "danger";
    message: string;
  }

  const redirectChecks = $derived.by<RedirectCheck[]>(() => {
    if (isMachineToMachine) return [];
    if (redirectUris.length === 0) {
      return [
        {
          uri: "-",
          tone: "warning",
          message: t("applications.diagnostics.noRedirectUri"),
        },
      ];
    }
    return redirectUris.map((uri) => {
      if (uri.includes("*")) {
        return { uri, tone: "danger", message: t("applications.diagnostics.wildcardRisk") };
      }
      if (uri.includes("#")) {
        return { uri, tone: "danger", message: t("applications.diagnostics.fragmentRisk") };
      }
      try {
        const parsed = new URL(uri);
        const isLoopback =
          parsed.hostname === "localhost" ||
          parsed.hostname === "127.0.0.1" ||
          parsed.hostname === "[::1]";
        if (parsed.protocol !== "https:" && !isLoopback) {
          return { uri, tone: "warning", message: t("applications.diagnostics.insecureHttp") };
        }
        return { uri, tone: "ok", message: t("applications.diagnostics.redirectHealthy") };
      } catch {
        return { uri, tone: "danger", message: t("applications.diagnostics.invalidRedirect") };
      }
    });
  });

  function base64UrlEncode(bytes: Uint8Array): string {
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  async function generatePkcePair() {
    const verifierBytes = new Uint8Array(32);
    crypto.getRandomValues(verifierBytes);
    const verifier = base64UrlEncode(verifierBytes);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    codeVerifier = verifier;
    codeChallenge = base64UrlEncode(new Uint8Array(digest));
    if (!stateInput) {
      const stateBytes = new Uint8Array(12);
      crypto.getRandomValues(stateBytes);
      stateInput = base64UrlEncode(stateBytes);
    }
  }

  const trialAuthorizeUrl = $derived.by(() => {
    if (isMachineToMachine || !activeRedirect) return "";
    try {
      const url = new URL(authorizationEndpoint);
      url.searchParams.set("client_id", appId);
      url.searchParams.set("redirect_uri", activeRedirect);
      url.searchParams.set("response_type", "code");
      if (scopeInput.trim()) url.searchParams.set("scope", scopeInput.trim());
      if (stateInput.trim()) url.searchParams.set("state", stateInput.trim());
      if (codeChallenge) {
        url.searchParams.set("code_challenge", codeChallenge);
        url.searchParams.set("code_challenge_method", "S256");
      }
      return url.toString();
    } catch {
      return "";
    }
  });

  function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
    try {
      const padded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(parsed)) record[k] = v;
        return record;
      }
      return null;
    } catch {
      return null;
    }
  }

  const inspectedJwt = $derived.by(() => {
    const token = rawJwtInput.trim();
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1]) {
      return { valid: false as const, error: t("applications.diagnostics.jwtMalformed") };
    }
    const header = decodeBase64UrlJson(parts[0]);
    const payload = decodeBase64UrlJson(parts[1]);
    if (!header || !payload) {
      return { valid: false as const, error: t("applications.diagnostics.jwtMalformed") };
    }
    const exp = typeof payload["exp"] === "number" ? payload["exp"] : null;
    const isExpired = exp !== null ? exp * 1000 < Date.now() : false;
    const aud = payload["aud"];
    const clientMatch = payload["client_id"] === appId || aud === appId || (Array.isArray(aud) && aud.includes(appId));
    const byteLength = new TextEncoder().encode(JSON.stringify(payload)).length;
    return {
      valid: true as const,
      header,
      payload,
      expIso: exp !== null ? new Date(exp * 1000).toISOString() : null,
      isExpired,
      clientMatch,
      byteLength,
    };
  });
</script>

<section class="console-card space-y-6 p-6" data-application-diagnostics>
  <div>
    <h3 class="text-lg font-semibold text-surface-900">
      {t("applications.diagnostics.title")}
    </h3>
    <p class="mt-1 text-sm text-surface-500">
      {t("applications.diagnostics.subtitle")}
    </p>
  </div>

  {#if !isMachineToMachine}
    <div class="space-y-2">
      <h4 class="text-xs font-semibold uppercase tracking-wide text-surface-500">
        {t("applications.diagnostics.redirectChecks")}
      </h4>
      <div class="space-y-2">
        {#each redirectChecks as check, idx (`${check.uri}-${idx}`)}
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-200 bg-surface-50 px-3 py-2 text-xs">
            <code class="font-mono text-surface-900 break-all">{check.uri}</code>
            <div class="flex items-center gap-2">
              <span class="text-surface-600">{check.message}</span>
              <StatusPill
                tone={check.tone === "ok" ? "success" : check.tone === "warning" ? "warning" : "danger"}
                label={check.tone === "ok" ? t("applications.diagnostics.statusOk") : t("applications.diagnostics.statusRisk")}
              />
            </div>
          </div>
        {/each}
      </div>
    </div>

    <div class="space-y-3 border-t border-surface-200 pt-5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 class="text-xs font-semibold uppercase tracking-wide text-surface-500">
          {t("applications.diagnostics.pkceBuilderTitle")}
        </h4>
        <button
          type="button"
          onclick={generatePkcePair}
          class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-800 hover:bg-surface-50"
        >
          {t("applications.diagnostics.generatePkce")}
        </button>
      </div>
      <div class="grid gap-3 md:grid-cols-3">
        <div>
          <label for="diag-redirect" class="mb-1 block text-xs font-medium text-surface-600">{t("applications.guide.primaryRedirect")}</label>
          <select id="diag-redirect" bind:value={selectedRedirect} class="w-full text-xs">
            {#if redirectUris.length === 0}
              <option value="">{t("common.notAvailable")}</option>
            {:else}
              {#each redirectUris as uri (uri)}
                <option value={uri}>{uri}</option>
              {/each}
            {/if}
          </select>
        </div>
        <div>
          <label for="diag-scope" class="mb-1 block text-xs font-medium text-surface-600">{t("applications.diagnostics.scopeLabel")}</label>
          <input id="diag-scope" bind:value={scopeInput} class="w-full text-xs" />
        </div>
        <div>
          <label for="diag-state" class="mb-1 block text-xs font-medium text-surface-600">state</label>
          <input id="diag-state" bind:value={stateInput} placeholder="optional-state" class="w-full text-xs font-mono" />
        </div>
      </div>
      {#if codeVerifier}
        <div class="grid gap-2 rounded-lg bg-surface-50 p-3 text-xs font-mono">
          <div class="flex items-center justify-between gap-2">
            <span class="truncate">code_verifier: {codeVerifier}</span>
            <CopyButton value={codeVerifier} description="code_verifier" />
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="truncate">code_challenge (S256): {codeChallenge}</span>
            <CopyButton value={codeChallenge} description="code_challenge" />
          </div>
        </div>
      {/if}
      {#if trialAuthorizeUrl}
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-950 p-3 text-xs text-surface-100">
          <code class="font-mono break-all">{trialAuthorizeUrl}</code>
          <div class="flex shrink-0 items-center gap-2">
            <CopyButton value={trialAuthorizeUrl} description={t("applications.diagnostics.trialUrl")} />
            <a
              href={trialAuthorizeUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="rounded bg-brand-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-700"
            >
              {t("applications.diagnostics.openTrial")}
            </a>
          </div>
        </div>
      {/if}
    </div>
  {/if}

  <div class="space-y-3 border-t border-surface-200 pt-5">
    <div class="flex items-center justify-between gap-2">
      <h4 class="text-xs font-semibold uppercase tracking-wide text-surface-500">
        {t("applications.diagnostics.jwtInspectorTitle")}
      </h4>
      <span class="text-xs text-surface-500">{t("applications.diagnostics.localOnlyHint")}</span>
    </div>
    <textarea
      id="diag-jwt-input"
      aria-label={t("applications.diagnostics.jwtInspectorTitle")}
      bind:value={rawJwtInput}
      rows={3}
      placeholder="eyJhbGciOiJSUzI1NiIs..."
      class="w-full rounded-lg border border-surface-300 bg-white p-2.5 font-mono text-xs"
    ></textarea>
    {#if inspectedJwt}
      {#if !inspectedJwt.valid}
        <p class="text-xs text-red-600">{inspectedJwt.error}</p>
      {:else}
        <div class="space-y-2 rounded-lg border border-surface-200 bg-surface-50 p-3 text-xs">
          <div class="flex flex-wrap items-center gap-2">
            <StatusPill
              tone={inspectedJwt.isExpired ? "danger" : "success"}
              label={inspectedJwt.isExpired ? t("applications.diagnostics.tokenExpired") : t("applications.diagnostics.tokenActive")}
            />
            <StatusPill
              tone={inspectedJwt.clientMatch ? "info" : "neutral"}
              label={inspectedJwt.clientMatch ? t("applications.diagnostics.clientMatched") : t("applications.diagnostics.clientMismatch")}
            />
            <span class="text-surface-600">
              {t("applications.diagnostics.payloadBytes", { bytes: String(inspectedJwt.byteLength) })}
            </span>
            {#if inspectedJwt.expIso}
              <span class="text-surface-600">exp: {inspectedJwt.expIso}</span>
            {/if}
          </div>
          <pre class="overflow-x-auto rounded bg-surface-950 p-3 font-mono text-xs text-surface-100">{JSON.stringify({ header: inspectedJwt.header, payload: inspectedJwt.payload }, null, 2)}</pre>
        </div>
      {/if}
    {/if}
  </div>
</section>
