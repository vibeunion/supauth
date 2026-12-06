<script lang="ts">
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import StatusBadge from '@svadmin/ui/components/content/StatusBadge.svelte';
  import ContentPageHeader from '@svadmin/ui/components/content/ContentPageHeader.svelte';
  import DataPanel from '@svadmin/ui/components/content/DataPanel.svelte';
  import type { AdminEndpointResult } from '@supauth/shared';
  import { onMount } from 'svelte';
  import { base } from '#lib/sveltekit-paths.js';
  import { resolveConsolePath } from '#lib/navigation.js';
  import { collectionItems, errorMessage } from '#lib/resource-page.js';
  import {
    listApplications,
    listConnectors,
    listOrganizations,
    listResources,
    resolvePublicSignInExperience,
  } from '#lib/api/client.js';
  import { t } from '#lib/i18n.js';

  const quickstarts = [
    {
      id: 'supabase-js',
      titleKey: 'getStarted.quickstart.supabaseJs',
      code: [
        "import { createClient } from '@supabase/supabase-js';",
        '',
        'const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);',
        "await supabase.auth.signInWithOAuth({ provider: 'github' });",
      ].join('\n'),
    },
    {
      id: 'sveltekit',
      titleKey: 'getStarted.quickstart.svelteKit',
      code: [
        '<script>',
        "  import { onMount } from 'svelte';",
        "  import { createClient } from '@supabase/supabase-js';",
        "  import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY } from '$env/static/public';",
        '',
        '  let session = null;',
        '  onMount(async () => {',
        '    const supabase = createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY);',
        '    const { data } = await supabase.auth.getSession();',
        '    session = data.session;',
        '  });',
        '<\/script>',
        '',
        '<p>{session ? "Signed in" : "Signed out"}</p>',
      ].join('\n'),
    },
    {
      id: 'react',
      titleKey: 'getStarted.quickstart.react',
      code: [
        "import { useEffect, useState } from 'react';",
        "import { createClient } from '@supabase/supabase-js';",
        '',
        'const supabase = createClient(',
        '  import.meta.env.VITE_SUPABASE_URL,',
        '  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,',
        ');',
        '',
        'export function AuthState() {',
        '  const [session, setSession] = useState(null);',
        '  useEffect(() => {',
        '    const { data: { subscription } } = supabase.auth.onAuthStateChange(',
        '      (_event, nextSession) => setSession(nextSession),',
        '    );',
        '    return () => subscription.unsubscribe();',
        '  }, []);',
        '  return <p>{session ? "Signed in" : "Signed out"}</p>;',
        '}',
      ].join('\n'),
    },
    {
      id: 'nextjs',
      titleKey: 'getStarted.quickstart.nextJs',
      code: [
        "'use client';",
        "import { createClient } from '@supabase/supabase-js';",
        '',
        'const supabase = createClient(',
        '  process.env.NEXT_PUBLIC_SUPABASE_URL!,',
        '  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,',
        ');',
      ].join('\n'),
    },
    {
      id: 'server-api',
      titleKey: 'getStarted.quickstart.serverApi',
      code: [
        "import { createClient } from '@supabase/supabase-js';",
        '',
        'const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });',
        'const { data, error } = await supabase.auth.getUser(accessToken);',
        'if (error) throw error;',
        'const authenticatedUser = data.user;',
      ].join('\n'),
    },
  ];

  let loading = $state(true);
  let error = $state<string | null>(null);
  let partialWarning = $state<string | null>(null);
  let onboardingSteps = $state<{labelKey: string; complete: boolean; path: string}[]>([]);
  let activeQuickstartId = $state(quickstarts[0]?.id ?? 'supabase-js');

  let completedSteps = $derived(onboardingSteps.filter((step) => step.complete).length);
  let activeQuickstart = $derived(
    quickstarts.find((entry) => entry.id === activeQuickstartId) ?? quickstarts[0],
  );

  onMount(async () => {
    const results = await Promise.allSettled([
      listApplications(),
      listResources(),
      listOrganizations(),
      listConnectors(),
      resolvePublicSignInExperience(),
    ]);
    const [appsResult, resourcesResult, orgsResult, connectorsResult, sieResult] = results;
    const failedCount = results.filter((entry) => entry.status === 'rejected').length;

    const applications = appsResult.status === 'fulfilled' ? collectionItems(appsResult.value) : [];
    const resources = resourcesResult.status === 'fulfilled' ? collectionItems(resourcesResult.value) : [];
    const organizations = orgsResult.status === 'fulfilled' ? collectionItems(orgsResult.value) : [];
    const connectors = connectorsResult.status === 'fulfilled'
      ? collectionItems<AdminEndpointResult<'listConnectors'>['items'][number]>(connectorsResult.value)
      : [];
    const signInExperience = sieResult.status === 'fulfilled' ? sieResult.value : null;

    onboardingSteps = [
      { labelKey: 'dashboard.createApplication', complete: applications.length > 0, path: '/applications' },
      { labelKey: 'dashboard.defineResources', complete: resources.length > 0, path: '/api-resources' },
      { labelKey: 'dashboard.createOrganization', complete: organizations.length > 0, path: '/organizations' },
      { labelKey: 'dashboard.configureConnector', complete: connectors.some((connector) => connector.enabled), path: '/connectors' },
      { labelKey: 'dashboard.setSecurityPolicy', complete: Boolean(signInExperience?.password_policy), path: '/security' },
    ];

    if (failedCount === results.length) {
      const firstRejected = results.find((entry): entry is PromiseRejectedResult => entry.status === 'rejected');
      error = errorMessage(firstRejected?.reason);
    } else if (failedCount > 0) {
      partialWarning = t('getStarted.partialWarning', { count: failedCount });
    }
    loading = false;
  });
</script>

<div class="mb-6">
  <ContentPageHeader
    eyebrow={t('getStarted.eyebrow')}
    title={t('getStarted.title')}
    description={t('getStarted.description')}
    headingLevel="h2"
  >
    {#snippet actions()}
      {#if !loading && !error && onboardingSteps.length > 0}
        <StatusBadge
          status={completedSteps === onboardingSteps.length ? 'success' : 'info'}
          label={t('getStarted.progress', {
            completed: completedSteps,
            total: onboardingSteps.length,
          })}
        />
      {/if}
    {/snippet}
  </ContentPageHeader>
</div>

{#if loading}
  <p class="text-surface-400">{t('common.loading')}</p>
{:else if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" />
{:else}
  {#if partialWarning}
    <FeedbackNotice message={partialWarning} tone="warning" class="mb-4" />
  {/if}
  <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
    {#each onboardingSteps as onboardingStep, stepIndex (onboardingStep.path)}
      <a href={resolveConsolePath(onboardingStep.path, base)} class="console-card console-card-hover flex items-start gap-3.5 p-4">
        <span class="relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold {onboardingStep.complete ? 'bg-emerald-100 text-emerald-700' : 'bg-surface-100 text-surface-500'}">
          {stepIndex + 1}
          {#if onboardingStep.complete}
            <span class="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-emerald-600 text-[10px] font-bold text-white" aria-label={t('getStarted.complete')}>✓</span>
          {/if}
        </span>
        <span class="min-w-0">
          <span class="block text-sm font-semibold text-surface-900">{t(onboardingStep.labelKey)}</span>
          <span class="mt-0.5 block text-xs text-surface-500">{onboardingStep.complete ? t('getStarted.complete') : t('getStarted.open')}</span>
        </span>
      </a>
    {/each}
  </div>
{/if}

<div class="mt-6 rounded-xl border border-brand-200 bg-brand-50/60 p-4">
  <h3 class="text-sm font-semibold text-brand-900">{t('getStarted.supabaseTitle')}</h3>
  <p class="mt-1.5 text-xs leading-5 text-brand-800">{t('getStarted.supabaseDescription')}</p>
</div>

<section class="mt-8">
  <DataPanel
    title={t('getStarted.quickstartTitle')}
    description={t('getStarted.quickstartDescription')}
    headingLevel="h3"
  >
    {#snippet actions()}
      <a href="/api/swagger" target="_blank" rel="noreferrer" class="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 hover:text-brand-900">
        {t('getStarted.openApi')}
        <span aria-hidden="true">↗</span>
      </a>
    {/snippet}

    <div class="space-y-4">
      <div role="tablist" aria-label={t('getStarted.quickstartTitle')} class="flex flex-wrap gap-1.5 border-b border-surface-200 pb-3">
        {#each quickstarts as quickstart (quickstart.id)}
          <button
            type="button"
            role="tab"
            aria-selected={activeQuickstartId === quickstart.id}
            onclick={() => (activeQuickstartId = quickstart.id)}
            class={[
              'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
              activeQuickstartId === quickstart.id
                ? 'bg-brand-600 text-white'
                : 'bg-surface-100 text-surface-600 hover:bg-surface-200 hover:text-surface-900',
            ].join(' ')}
          >
            {t(quickstart.titleKey)}
          </button>
        {/each}
      </div>

      {#if activeQuickstart}
        <article class="overflow-hidden rounded-lg border border-surface-200">
          <div class="flex items-center justify-between gap-2 border-b border-surface-200 bg-surface-50 px-4 py-2.5">
            <h4 class="text-sm font-semibold text-surface-900">{t(activeQuickstart.titleKey)}</h4>
            <CopyButton
              value={activeQuickstart.code}
              description={t(activeQuickstart.titleKey)}
              label={t('getStarted.copySnippet')}
            />
          </div>
          <pre class="overflow-x-auto bg-surface-950 p-5 text-xs leading-6 text-surface-100"><code>{activeQuickstart.code}</code></pre>
        </article>
      {/if}

      <p class="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs leading-5 text-amber-900">
        {t('getStarted.quickstartBoundary')}
      </p>
    </div>
  </DataPanel>
</section>
