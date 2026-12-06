<script lang="ts">
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import RequestState from "#lib/components/RequestState.svelte";
  import type { AdminEndpointResult } from '@supauth/shared';
  import { errorMessage } from '#lib/resource-page.js';
  import { onMount } from 'svelte';
  import { getDiscovery, getJWKS, getOAuthServerStatus } from '#lib/api/client.js';
  import { t } from '#lib/i18n.js';

  let loading = $state(true);
  let error = $state<unknown>(null);
  let oauthStatus = $state<AdminEndpointResult<'getOAuthServerStatus'> | null>(null);
  let discovery = $state<AdminEndpointResult<'getDiscovery'> | null>(null);
  let jwks = $state<AdminEndpointResult<'getJWKS'> | null>(null);

  async function loadOidc() {
    loading = true;
    error = null;
    try {
      [oauthStatus, discovery, jwks] = await Promise.all([getOAuthServerStatus(), getDiscovery(), getJWKS()]);
    } catch (requestError) {
      error = errorMessage(requestError);
    }
    loading = false;
  }

  onMount(loadOidc);
</script>

<div class="mb-6">
  <ContentPageHeader title={t('tenant.oidcTitle')} headingLevel="h2" />
  <p class="mt-1 text-sm text-surface-500">{t('tenant.oidcDescription')}</p>
</div>

<RequestState {loading} {error} onRetry={loadOidc}>
  <div class="space-y-6">
    <section class="grid gap-4 lg:grid-cols-3">
      <div class="console-card p-5">
        <p class="text-sm text-surface-500">{t('Status')}</p>
        <div class="mt-2">
          <StatusPill
            tone={oauthStatus?.enabled ? 'success' : 'neutral'}
            label={oauthStatus?.enabled ? t('Enabled') : t('Disabled')}
          />
        </div>
      </div>
      <div class="console-card p-5"><p class="text-sm text-surface-500">{t('Signing Algorithm')}</p><p class="mt-2 text-lg font-semibold text-surface-900">{oauthStatus?.signing_alg || t('common.notAvailable')}</p></div>
      <div class="console-card p-5"><p class="text-sm text-surface-500">{t('tenant.signingKeys')}</p><p class="mt-2 text-lg font-semibold text-surface-900">{t('tenant.signingKeyCount', { count: jwks?.keys?.length ?? 0 })}</p></div>
    </section>

    <section class="console-card p-6">
      <h3 class="mb-4 text-lg font-semibold text-surface-900">{t('dashboard.oidcEndpoints')}</h3>
      <div class="space-y-3">
        {#each [
          [t('dashboard.issuer'), discovery?.issuer],
          [t('dashboard.authorization'), discovery?.authorization_endpoint],
          [t('dashboard.token'), discovery?.token_endpoint],
          [t('dashboard.userInfo'), discovery?.userinfo_endpoint],
          ['JWKS', discovery?.jwks_uri],
        ] as [endpointLabel, endpointUrl] (endpointLabel)}
          <div class="grid items-center gap-2 border-b border-surface-100 py-2 last:border-0 lg:grid-cols-[9rem_1fr_auto]">
            <span class="text-sm font-medium text-surface-600">{endpointLabel}</span>
            <code class="break-all text-sm text-brand-700">{endpointUrl || t('common.notAvailable')}</code>
            {#if endpointUrl}
              <CopyButton value={endpointUrl} description={endpointLabel} />
            {/if}
          </div>
        {/each}
      </div>
    </section>

    <FeedbackNotice tone="info" message={t('tenant.oidcSupabaseBoundary')} />
  </div>
</RequestState>
