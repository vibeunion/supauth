<script lang="ts">
  import DataPanel from "@svadmin/ui/components/content/DataPanel.svelte";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { AdminEndpointResult } from '@supauth/shared';
  import { errorMessage } from '#lib/resource-page.js';
  import { onMount } from 'svelte';
  import { t } from '#lib/i18n.js';
  import { adminAuthModeLabelKey, securityWarningLabelKey } from '#lib/tenant-settings.js';
  import { getProject, getSecurityStatus, reconcileProject } from '#lib/api/client.js';
  import { Button } from '@svadmin/ui/components/ui/button/index.js';
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';

  let project = $state<AdminEndpointResult<'getProject'> | null>(null);
  let security = $state<AdminEndpointResult<'getSecurityStatus'> | null>(null);
  let reconcile = $state<AdminEndpointResult<'reconcileProject'> | null>(null);
  let loading = $state(true);
  let running = $state(false);
  let error = $state<string | null>(null);

  async function load() {
    loading = true;
    error = null;
    try {
      const [projectRes, securityRes] = await Promise.all([
        getProject(),
        getSecurityStatus(),
      ]);
      project = projectRes;
      security = securityRes;
    } catch (e) {
      error = errorMessage(e);
    }
    loading = false;
  }

  async function runReconcile() {
    const projectRef = project?.ref || project?.id || project?.project_ref;
    if (!projectRef) {
      error = t('Project ref is unavailable');
      return;
    }
    running = true;
    error = null;
    try {
      reconcile = await reconcileProject(projectRef);
    } catch (e) {
      error = errorMessage(e);
    }
    running = false;
  }

  // Format raw database/SQL errors into user-friendly localized messages.
  function formatDiagnosticsError(rawMessage: unknown) {
    if (!rawMessage) return t('diagnostics.migrationError');
    const msg = String(rawMessage);
    if (msg.includes('Failed query:') || msg.includes('insert into') || msg.includes('supaoauth')) {
      return t('diagnostics.migrationError');
    }
    if (msg.includes('unsupported_migration_sql') || msg.includes('opaque procedural SQL')) {
      return t('diagnostics.migrationSqlBlocked');
    }
    return msg;
  }

  function provisioningFailureLabel(result: AdminEndpointResult<'reconcileProject'>['results'][number]) {
    if (result?.status !== 'failed') return null;
    const errorCode = result?.details?.error_code || 'provisioning_step_failed';
    const migration = result?.step === 'db_migration' ? result?.details?.migration : null;
    return migration
      ? t('diagnostics.stepFailureWithMigration', { errorCode, migration })
      : t('diagnostics.stepFailure', { errorCode });
  }

  onMount(load);
</script>

<div class="flex items-center justify-between mb-6">
  <ContentPageHeader title={t('Operations')} headingLevel="h2" />
  <Button onclick={load} variant="secondary" size="sm">{t('Refresh')}</Button>
</div>

{#if error}
  <FeedbackNotice message={formatDiagnosticsError(error)} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if loading}
  <div class="space-y-4" aria-busy="true">
    <div class="h-28 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
    <div class="h-28 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
  </div>
{:else}
  <div class="space-y-6">
    <DataPanel title={t('Project Reconcile')} headingLevel="h3">
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <p class="font-mono text-sm text-surface-600">{project?.ref || project?.id || project?.project_ref || t('unknown project')}</p>
        {#if project?.ref || project?.id || project?.project_ref}
          <CopyButton
            value={String(project?.ref || project?.id || project?.project_ref)}
            description="Project ref"
          />
        {/if}
      </div>
      <Button onclick={runReconcile} disabled={running}>
        {running ? t('Reconciling...') : t('Run Reconcile')}
      </Button>
      {#if reconcile}
        <details open class="mt-4 rounded-lg border border-surface-200 bg-surface-50 p-4">
          <summary class="flex cursor-pointer items-center justify-between gap-2 text-sm font-medium text-surface-800">
            <span>{t('Fully provisioned:')} {reconcile.fully_provisioned ? t('yes') : t('no')}</span>
            <StatusPill
              tone={reconcile.fully_provisioned ? 'success' : 'warning'}
              label={reconcile.fully_provisioned ? t('yes') : t('no')}
            />
          </summary>
          <div class="mt-3 space-y-2">
            {#each reconcile.results || [] as result (`${result.step}-${result.status}`)}
              <div class="text-xs text-surface-600">
                <p><span class="font-mono">{result.step}</span>: {result.status}</p>
                {#if provisioningFailureLabel(result)}
                  <p class="mt-0.5 text-red-700">{provisioningFailureLabel(result)}</p>
                {/if}
                {#if result?.details?.state_persistence === 'unavailable'}
                  <p class="mt-0.5 text-amber-700">{t('diagnostics.statePersistenceUnavailable')}</p>
                {/if}
              </div>
            {/each}
          </div>
        </details>
      {/if}
    </DataPanel>

    <DataPanel title={t('Security Gate')} headingLevel="h3">
      {#if security}
        <div class="grid gap-3 text-sm sm:grid-cols-2">
          <div class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2">
            <span class="text-surface-600">{t('Admin auth:')}</span>
            <StatusPill tone="info" label={t(adminAuthModeLabelKey(security.admin_auth_mode))} />
          </div>
          <div class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2">
            <span class="text-surface-600">{t('Token auth:')}</span>
            <StatusPill
              tone={security.token_auth_allowed ? 'success' : 'neutral'}
              label={security.token_auth_allowed ? t('allowed') : t('disabled')}
            />
          </div>
          <div class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2">
            <span class="text-surface-600">{t('Rate limit:')}</span>
            <span class="font-mono font-medium text-surface-900">{security.rate_limit_rpm}/min</span>
          </div>
          <div class="flex items-center justify-between rounded-lg border border-surface-200 px-3 py-2">
            <span class="text-surface-600">{t('Brute force protection:')}</span>
            <StatusPill
              tone={security.brute_force_protection ? 'success' : 'warning'}
              label={security.brute_force_protection ? t('on') : t('off')}
            />
          </div>
        </div>
        {#if security.warning_codes?.length}
          <div class="mt-4 space-y-1 bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm text-yellow-800">
            {#each security.warning_codes as warningCode (warningCode)}
              <p>{t(securityWarningLabelKey(warningCode))}</p>
            {/each}
          </div>
        {/if}
      {:else}
        <p class="text-surface-500">{t('Security status unavailable')}</p>
      {/if}
    </DataPanel>
  </div>
{/if}
