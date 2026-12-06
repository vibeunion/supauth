<script lang="ts">
  import CopyButton from '@svadmin/ui/components/CopyButton.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { notification } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import { decodeSchema, JsonObjectSchema, type AdminEndpointResult } from '@supauth/shared';
  import { errorMessage } from '#lib/resource-page.js';
  type TenantConfig = AdminEndpointResult<'listTenantConfigs'>['items'][number];
  import { onMount } from 'svelte';
  import { confirm } from '#lib/confirm-dialog.svelte.js';
  import { t } from '#lib/i18n.js';
  import { parseTenantConfigValue } from '#lib/tenant-settings.js';
  import { listTenantConfigs, upsertTenantConfig, deleteTenantConfig, checkTenantDomain } from '#lib/api/client.js';

  const configTypes = ['captcha', 'email_template', 'sms_template', 'domain', 'phrase', 'profile_field', 'branding_asset', 'account_center', 'account_claim'];

  let configs = $state<TenantConfig[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let form = $state({ type: 'captcha', key: 'default', value: '{\n  "provider": "none"\n}', enabled: true });
  let domainCheck = $state<AdminEndpointResult<'checkTenantDomain'> | {domain: string; status: 'error'; error: string} | null>(null);
  let formValue = $derived(parseTenantConfigValue(form.value));

  function tenantConfigType(config: TenantConfig) {
    return "configType" in config ? config.configType : config.config_type;
  }

  async function load() {
    loading = true;
    try {
      const res = await listTenantConfigs();
      configs = res.items || [];
    } catch (e) {
      error = errorMessage(e);
    }
    loading = false;
  }

  async function handleSave() {
    if (!formValue.valid) {
      error = t('tenant.advanced.invalidJson');
      return;
    }
    error = null;
    try {
      await upsertTenantConfig(form.type, form.key, {
        value: decodeSchema(JsonObjectSchema, formValue.config),
        enabled: form.enabled,
      });
      await load();
      notification.success(t('toast.saved'));
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function handleDelete(config: TenantConfig) {
    if (!(await confirm(t('Delete this tenant configuration?')))) return;
    try {
      const configType = tenantConfigType(config);
      if (!configType) throw new Error(t('tenant.advanced.invalidJson'));
      await deleteTenantConfig(configType, config.key);
      await load();
      notification.success(t('toast.deleted'));
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function handleDomainCheck(config: TenantConfig) {
    try {
      domainCheck = await checkTenantDomain(config.key);
    } catch (e) {
      domainCheck = { domain: config.key, status: 'error', error: errorMessage(e) };
    }
  }

  onMount(load);
</script>

<div class="flex items-center justify-between mb-6">
  <div>
    <ContentPageHeader title={t('Tenant Config')} headingLevel="h2" />
    <p class="text-sm text-surface-500 mt-1">{t('Captcha, templates, domains, phrases, branding, and custom profile fields.')}</p>
  </div>
</div>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}

<div class="bg-white rounded-xl border border-surface-200 p-6 mb-6">
  <h3 class="text-lg font-semibold text-surface-800 mb-4">{t('Create / Update')}</h3>
  <div class="grid grid-cols-1 lg:grid-cols-4 gap-3 mb-3">
    <select bind:value={form.type} aria-label={t('tenant.advanced.type')} class="px-3 py-2 border border-surface-300 rounded-lg text-sm">
      {#each configTypes as type (type)}
        <option value={type}>{t(`tenant.configType.${type}`)}</option>
      {/each}
    </select>
    <input bind:value={form.key} aria-label={t('tenant.advanced.key')} class="px-3 py-2 border border-surface-300 rounded-lg text-sm lg:col-span-2" placeholder={t('tenant.advanced.key')}>
    <label class="flex items-center gap-2 text-sm text-surface-700">
      <input type="checkbox" bind:checked={form.enabled}>
      {t('Enabled')}
    </label>
  </div>
  <textarea bind:value={form.value} class="w-full h-40 px-3 py-2 border border-surface-300 rounded-lg text-sm font-mono" aria-label={t('JSON value')}></textarea>
  {#if !formValue.valid}
    <p class="mt-2 text-sm text-red-700" role="alert">{t('tenant.advanced.invalidJson')}</p>
  {/if}
  <button disabled={!formValue.valid} onclick={handleSave} class="mt-3 px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">{t('Save')}</button>
</div>

{#if loading}
  <div class="space-y-3" aria-busy="true">
    <div class="h-24 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
    <div class="h-24 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
  </div>
{:else}
  <div class="space-y-3">
    {#each configs as config (config.id)}
      <div class="bg-white rounded-xl border border-surface-200 p-5">
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <p class="font-semibold text-surface-900">{t(`tenant.configType.${tenantConfigType(config)}`)} / {config.key}</p>
              <CopyButton value={config.key} description={t('tenant.advanced.key')} />
            </div>
            <details class="mt-2">
              <summary class="cursor-pointer text-xs font-medium text-brand-700 hover:underline">
                {t('JSON value')}
              </summary>
              <pre class="mt-2 max-w-full overflow-auto rounded-lg bg-surface-50 p-3 text-xs">{JSON.stringify(config.value, null, 2)}</pre>
            </details>
          </div>
          <div class="flex items-center gap-3">
            <StatusPill
              tone={config.enabled ? 'success' : 'neutral'}
              label={config.enabled ? t('Enabled') : t('Disabled')}
            />
            {#if tenantConfigType(config) === 'domain'}
              <button onclick={() => handleDomainCheck(config)} class="text-xs text-brand-600 hover:text-brand-800">{t('Check')}</button>
            {/if}
            <button onclick={() => handleDelete(config)} class="text-xs text-red-600 hover:text-red-800">{t('Delete')}</button>
          </div>
        </div>
      </div>
    {/each}
    {#if configs.length === 0}
      <div class="bg-surface-50 rounded-xl border border-surface-200 p-8 text-center text-surface-500">{t('No tenant config records.')}</div>
    {/if}
  </div>
{/if}

{#if domainCheck}
  <div class="bg-surface-900 text-white rounded-xl p-4 mt-6">
    <p class="text-sm font-semibold">{t('Domain Check')}</p>
    <pre class="text-xs mt-2 overflow-auto">{JSON.stringify(domainCheck, null, 2)}</pre>
  </div>
{/if}
