<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import FeedbackNotice from "@svadmin/ui/components/content/FeedbackNotice.svelte";
  import StatusPill from "@svadmin/ui/components/content/StatusPill.svelte";
  import DescriptionList from "@svadmin/ui/components/content/DescriptionList.svelte";
  import type { ApplicationView } from "#lib/management-view-types.js";
  import { t } from "#lib/i18n.js";
  import ApplicationDiagnosticsPanel from "./ApplicationDiagnosticsPanel.svelte";

  interface Props {
    appId: string;
    application: ApplicationView | null;
    issuer?: string;
    authorizationEndpoint?: string;
    tokenEndpoint?: string;
  }

  let {
    appId,
    application,
    issuer = "",
    authorizationEndpoint = "",
    tokenEndpoint = "",
  }: Props = $props();

  let selectedTab = $state<"supabase" | "oidc" | "curl" | "mcp">("supabase");

  let grants = $derived(application?.grant_types || []);
  let isMachineToMachine = $derived(
    application?.type === "m2m" ||
      (grants.includes("client_credentials") && !grants.includes("authorization_code")),
  );
  let primaryRedirectUri = $derived(
    application?.redirect_uris?.[0] || "https://your-app.example.com/auth/callback",
  );
  let missingRedirectUri = $derived(
    !isMachineToMachine &&
      (!application?.redirect_uris || application.redirect_uris.length === 0),
  );
  let resolvedIssuer = $derived(issuer || "https://<project-ref>.supabase.co/auth/v1");
  let resolvedAuthEndpoint = $derived(
    authorizationEndpoint || `${resolvedIssuer.replace(/\/$/, "")}/oauth/authorize`,
  );
  let resolvedTokenEndpoint = $derived(
    tokenEndpoint || `${resolvedIssuer.replace(/\/$/, "")}/oauth/token`,
  );
  let clientTypeLabel = $derived(
    application?.client_type === "public"
      ? t("applications.filterTypePublic")
      : t("applications.filterTypeConfidential"),
  );

  let snippetCode = $derived.by(() => {
    if (selectedTab === "mcp") {
      const origin = resolvedIssuer.replace(/\/+$/, "");
      return [
        "import { createMcpAuthVerifier } from '@supauth/sdk';",
        "",
        "// Configure your MCP server HTTP transport with SupaOAuth JWT verification",
        "const verifyMcpRequest = createMcpAuthVerifier({",
        `  issuer: '${origin}',`,
        `  audience: '${appId}',`,
        `  resourceUrl: 'https://mcp.example.com/sse',`,
        "});",
        "",
        "// Expose OAuth Protected Resource Metadata (RFC 9728):",
        "// GET /.well-known/oauth-protected-resource -> verifyMcpRequest.protectedResourceMetadata()",
        "// On authenticated MCP requests:",
        "// const auth = await verifyMcpRequest.verifyAuthorizationHeader(req.headers.get('authorization'));",
      ].join("\n");
    }

    if (selectedTab === "supabase") {
      return [
        "import { createClient } from '@supabase/supabase-js';",
        "",
        "const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);",
        "const { error } = await supabase.auth.signInWithOAuth({",
        "  provider: 'custom',",
        "  options: {",
        `    redirectTo: '${primaryRedirectUri}',`,
        "  },",
        "});",
      ].join("\n");
    }

    if (selectedTab === "oidc") {
      if (isMachineToMachine) {
        return [
          `const response = await fetch('${resolvedTokenEndpoint}', {`,
          "  method: 'POST',",
          "  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },",
          "  body: new URLSearchParams({",
          "    grant_type: 'client_credentials',",
          `    client_id: '${appId}',`,
          "    client_secret: process.env.OAUTH_CLIENT_SECRET!,",
          "  }),",
          "});",
          "const tokenSet = await response.json();",
        ].join("\n");
      }

      return [
        `const authorizeUrl = new URL('${resolvedAuthEndpoint}');`,
        `authorizeUrl.searchParams.set('client_id', '${appId}');`,
        `authorizeUrl.searchParams.set('redirect_uri', '${primaryRedirectUri}');`,
        "authorizeUrl.searchParams.set('response_type', 'code');",
        "authorizeUrl.searchParams.set('scope', 'openid profile email');",
        "authorizeUrl.searchParams.set('code_challenge', codeChallenge);",
        "authorizeUrl.searchParams.set('code_challenge_method', 'S256');",
        "window.location.assign(authorizeUrl.toString());",
      ].join("\n");
    }

    if (isMachineToMachine) {
      return [
        `curl -X POST '${resolvedTokenEndpoint}' \\`,
        "  -H 'Content-Type: application/x-www-form-urlencoded' \\",
        "  -d 'grant_type=client_credentials' \\",
        `  -d 'client_id=${appId}' \\`,
        "  -d 'client_secret=<YOUR_CLIENT_SECRET>'",
      ].join("\n");
    }

    return [
      `curl -X POST '${resolvedTokenEndpoint}' \\`,
      "  -H 'Content-Type: application/x-www-form-urlencoded' \\",
      "  -d 'grant_type=authorization_code' \\",
      `  -d 'client_id=${appId}' \\`,
      `  -d 'redirect_uri=${primaryRedirectUri}' \\`,
      "  -d 'code=<AUTHORIZATION_CODE>' \\",
      "  -d 'code_verifier=<PKCE_VERIFIER>'",
    ].join("\n");
  });

  let summaryItems = $derived([
    {
      label: t("Client ID"),
      value: appId,
      copyable: true,
    },
    {
      label: t("applications.columnType"),
      value: clientTypeLabel,
      copyable: false,
    },
    {
      label: t("OIDC Issuer"),
      value: resolvedIssuer,
      copyable: true,
    },
    {
      label: t("applications.guide.primaryRedirect"),
      value: isMachineToMachine ? t("common.notAvailable") : primaryRedirectUri,
      copyable: !isMachineToMachine,
    },
  ]);
</script>

<div class="space-y-5" data-application-guide>
  <section class="console-card p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 class="text-lg font-semibold text-surface-900">
          {t("applications.guide.title")}
        </h3>
        <p class="mt-1 text-sm text-surface-500">
          {t("applications.guide.subtitle")}
        </p>
      </div>
      <StatusPill
        tone={application?.client_type === "public" ? "info" : "neutral"}
        label={clientTypeLabel}
      />
    </div>

    {#if isMachineToMachine}
      <FeedbackNotice
        tone="info"
        message={t("applications.guide.m2mFailClosedNotice")}
        class="mt-4"
      />
    {/if}

    {#if missingRedirectUri}
      <FeedbackNotice
        tone="warning"
        message={t("applications.guide.missingRedirectWarning")}
        class="mt-4"
      />
    {/if}

    <div class="mt-5">
      <h4 class="mb-3 text-xs font-semibold uppercase tracking-wide text-surface-500">
        {t("applications.guide.connectionSummary")}
      </h4>
      <DescriptionList
        columns={2}
        items={summaryItems.map((item) => ({
          label: item.label,
          value: item.value,
        }))}
      />
      <div class="mt-3 flex flex-wrap gap-2">
        <span class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs text-surface-600">
          <span class="font-medium">{t("Client ID")}:</span>
          <code class="font-mono text-surface-900">{appId}</code>
          <CopyButton value={appId} description={t("Client ID")} />
        </span>
        <span class="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs text-surface-600">
          <span class="shrink-0 font-medium">{t("OIDC Issuer")}:</span>
          <code class="max-w-[18rem] truncate font-mono text-surface-900" title={resolvedIssuer}>{resolvedIssuer}</code>
          <CopyButton value={resolvedIssuer} description={t("OIDC Issuer")} />
        </span>
        {#if !isMachineToMachine}
          <span class="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-1 text-xs text-surface-600">
            <span class="shrink-0 font-medium">{t("applications.guide.primaryRedirect")}:</span>
            <code class="max-w-[18rem] truncate font-mono text-surface-900" title={primaryRedirectUri}>{primaryRedirectUri}</code>
            <CopyButton value={primaryRedirectUri} description={t("applications.guide.primaryRedirect")} />
          </span>
        {/if}
      </div>
    </div>
  </section>

  <section class="console-card p-6">
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-surface-200 pb-3">
      <div role="tablist" aria-label={t("applications.guide.title")} class="flex flex-wrap gap-1">
        <button
          type="button"
          role="tab"
          data-guide-tab="supabase"
          aria-selected={selectedTab === "supabase"}
          onclick={() => (selectedTab = "supabase")}
          class={selectedTab === "supabase"
            ? "rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
            : "rounded-lg bg-surface-100 px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-200"}
        >
          {t("applications.guide.tabSupabase")}
        </button>
        <button
          type="button"
          role="tab"
          data-guide-tab="oidc"
          aria-selected={selectedTab === "oidc"}
          onclick={() => (selectedTab = "oidc")}
          class={selectedTab === "oidc"
            ? "rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
            : "rounded-lg bg-surface-100 px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-200"}
        >
          {isMachineToMachine ? t("applications.guide.tabM2m") : t("applications.guide.tabOidc")}
        </button>
        <button
          type="button"
          role="tab"
          data-guide-tab="curl"
          aria-selected={selectedTab === "curl"}
          onclick={() => (selectedTab = "curl")}
          class={selectedTab === "curl"
            ? "rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
            : "rounded-lg bg-surface-100 px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-200"}
        >
          {t("applications.guide.tabCurl")}
        </button>
        <button
          type="button"
          role="tab"
          data-guide-tab="mcp"
          aria-selected={selectedTab === "mcp"}
          onclick={() => (selectedTab = "mcp")}
          class={selectedTab === "mcp"
            ? "rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
            : "rounded-lg bg-surface-100 px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-200"}
        >
          {t("applications.guide.tabMcp")}
        </button>
      </div>
      <CopyButton
        value={snippetCode}
        description={t("applications.guide.copySnippet")}
        label={t("applications.guide.copySnippet")}
      />
    </div>

    <pre
      data-guide-snippet
      class="mt-4 max-h-96 overflow-x-auto rounded-lg bg-surface-950 p-4 font-mono text-xs leading-6 text-surface-100"
    ><code>{snippetCode}</code></pre>
    <p class="mt-3 text-xs text-surface-500">
      {t("applications.guide.endpointsNote", {
        auth: resolvedAuthEndpoint,
        token: resolvedTokenEndpoint,
      })}
    </p>
  </section>

  <ApplicationDiagnosticsPanel
    {appId}
    {application}
    authorizationEndpoint={resolvedAuthEndpoint}
  />
</div>
