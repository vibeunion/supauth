<script lang="ts">
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import { notification } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import UnsavedChangesBar from "#lib/components/UnsavedChangesBar.svelte";
  import { adminEndpoints, decodeSchema, type AdminEndpointResult } from '@supauth/shared';
  import { errorMessage } from '#lib/resource-page.js';
  import type { MutationReconciliation } from '#lib/mutation-reconciliation.js';
  type AssetType = 'logo' | 'favicon';
  import { onDestroy, onMount } from 'svelte';
  import {
    getBrandingAsset,
    getSignInExperience,
    getSignInExperienceTheme,
    updateSignInExperience,
    updateSignInExperienceTheme,
    uploadBranding,
  } from '#lib/api/client.js';
  import SignInExperiencePreview from './SignInExperiencePreview.svelte';
  import {
    brandingSettingsAuthority,
    settleAuthoritativeSettingsMutation,
  } from '#lib/authoritative-settings-readback.js';
  import { t } from '#lib/i18n.js';
  import { Button } from '@svadmin/ui/components/ui/button/index.js';
  import { Input } from '@svadmin/ui/components/ui/input/index.js';

  const MAX_BRANDING_FILE_SIZE = 5 * 1024 * 1024;
  const BRANDING_FILE_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/svg+xml',
    'image/x-icon',
    'image/vnd.microsoft.icon',
  ]);
  const BRANDING_FILE_ACCEPT = [...BRANDING_FILE_TYPES].join(',');
  const BRANDING_ASSET_TYPES: AssetType[] = ['logo', 'favicon'];

  let loading = $state(true);
  let saving = $state(false);
  let uploading = $state<AssetType | null>(null);
  let error = $state<string | null>(null);
  let saved = $state(false);
  let reconciliationStatus = $state<MutationReconciliation<unknown>['status'] | null>(null);
  let storageUnavailable = $state(false);
  let branding = $state({
    page_title: '',
    logo_url: '',
    favicon_url: '',
    primary_color: '',
    background_url: '',
  });
  let themeConfig = $state<{
    mode: 'light' | 'dark' | 'system';
    dark_logo_url: string;
    dark_primary_color: string;
  }>({
    mode: 'light',
    dark_logo_url: '',
    dark_primary_color: '',
  });
  let savedThemeCopy = $state<typeof themeConfig | null>(null);
  let savedThemeSnapshot = $state<string | null>(null);
  let savedBrandingCopy = $state<typeof branding | null>(null);
  let savedBrandingSnapshot = $state<string | null>(null);
  let localPreviewUrls = $state<Record<AssetType, string>>({ logo: '', favicon: '' });
  let previewFailures = $state<Record<AssetType, boolean>>({ logo: false, favicon: false });
  let previewsDisposed = false;
  let logoPreviewUrl = $derived(localPreviewUrls.logo);
  let faviconPreviewUrl = $derived(localPreviewUrls.favicon);
  let brandingDirty = $derived(
    !loading &&
      ((savedBrandingSnapshot !== null && JSON.stringify(branding) !== savedBrandingSnapshot) ||
        (savedThemeSnapshot !== null && JSON.stringify(themeConfig) !== savedThemeSnapshot)),
  );

  function syncBranding(signInExperience: AdminEndpointResult<'getSignInExperience'>) {
    const currentBranding = signInExperience?.branding || {};
    const managedBranding = brandingSettingsAuthority(signInExperience).branding;
    branding = {
      page_title: managedBranding.page_title || '',
      logo_url: currentBranding.logo_url || '',
      favicon_url: currentBranding.favicon_url || '',
      primary_color: managedBranding.primary_color || '',
      background_url: managedBranding.background_url || '',
    };
    savedBrandingCopy = { ...branding };
    savedBrandingSnapshot = JSON.stringify(branding);
    previewFailures = { logo: false, favicon: false };
  }

  function syncThemeConfig(theme: AdminEndpointResult<'getSignInExperienceTheme'> | null) {
    themeConfig = {
      mode: theme?.mode === 'dark' || theme?.mode === 'system' ? theme.mode : 'light',
      dark_logo_url: theme?.dark_logo_url || '',
      dark_primary_color: theme?.dark_primary_color || '',
    };
    savedThemeCopy = { ...themeConfig };
    savedThemeSnapshot = JSON.stringify(themeConfig);
  }

  function discardBrandingChanges() {
    if (savedBrandingCopy) branding = { ...savedBrandingCopy };
    if (savedThemeCopy) themeConfig = { ...savedThemeCopy };
    saved = false;
    error = null;
  }

  function setLocalPreview(assetType: AssetType, previewBlob: Blob) {
    if (previewsDisposed) return;
    const previousPreviewUrl = localPreviewUrls[assetType];
    if (previousPreviewUrl) URL.revokeObjectURL(previousPreviewUrl);
    localPreviewUrls[assetType] = URL.createObjectURL(previewBlob);
    previewFailures[assetType] = false;
  }

  function markPreviewUnavailable(assetType: AssetType) {
    const failedPreviewUrl = localPreviewUrls[assetType];
    if (failedPreviewUrl) URL.revokeObjectURL(failedPreviewUrl);
    localPreviewUrls[assetType] = '';
    previewFailures[assetType] = true;
  }

  function disposeLocalPreviews() {
    previewsDisposed = true;
    for (const previewUrl of Object.values(localPreviewUrls)) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    }
  }

  async function loadStoredPreview(assetType: AssetType) {
    if (!branding[`${assetType}_url`]) return;
    try {
      setLocalPreview(assetType, await getBrandingAsset(assetType));
    } catch (requestError) {
      markPreviewUnavailable(assetType);
      console.error(`[branding] ${assetType} preview request failed:`, requestError);
    }
  }

  async function loadBranding() {
    loading = true;
    error = null;
    saved = false;
    reconciliationStatus = null;
    try {
      const [sieRes, themeRes] = await Promise.all([
        getSignInExperience(),
        getSignInExperienceTheme().catch(() => null),
      ]);
      syncBranding(sieRes);
      syncThemeConfig(themeRes);
      await Promise.all(BRANDING_ASSET_TYPES.map(loadStoredPreview));
    } catch (requestError) {
      error = displayError(requestError);
    }
    loading = false;
  }

  // Storage failures (e.g. "Storage create bucket: 404") are infrastructure
  // issues; show a localized friendly message and keep details in the console.
  function displayError(requestError: unknown) {
    const message = errorMessage(requestError);
    if ((requestError && typeof requestError === 'object' && 'code' in requestError && requestError?.code === 'branding_storage_unavailable') || message.startsWith('Storage ')) {
      storageUnavailable = true;
      console.error('[branding] storage request failed:', message);
      return t('signIn.brandingStorageUnavailable');
    }
    return message;
  }

  function brandingMutationDraft() {
    const command = {
      branding: {
        page_title: branding.page_title.trim() || null,
        primary_color: branding.primary_color.trim() || null,
        background_url: branding.background_url.trim() || null,
      },
    };
    return { command, authority: brandingSettingsAuthority(command) };
  }

  function brandingFileError(selectedFile: File) {
    if (!BRANDING_FILE_TYPES.has(selectedFile.type)) {
      return t('signIn.brandingUnsupportedFile');
    }
    if (selectedFile.size === 0) return t('signIn.brandingEmptyFile');
    if (selectedFile.size > MAX_BRANDING_FILE_SIZE) {
      return t('signIn.brandingFileTooLarge');
    }
    return null;
  }

  async function saveBranding() {
    saving = true;
    saved = false;
    error = null;
    reconciliationStatus = null;
    try {
      const mutationDraft = brandingMutationDraft();
      const reconciliation = await settleAuthoritativeSettingsMutation({
        draft: mutationDraft,
        writeCommands: (command) => [() => updateSignInExperience(command)],
        readSnapshot: getSignInExperience,
        authorityFromSnapshot: brandingSettingsAuthority,
      });
      if (reconciliation.status === 'success') {
        const themeSaved = await updateSignInExperienceTheme({
          mode: themeConfig.mode,
          dark_logo_url: themeConfig.dark_logo_url.trim() || null,
          dark_primary_color: themeConfig.dark_primary_color.trim() || null,
        });
        syncBranding(reconciliation.readBackValue);
        syncThemeConfig(themeSaved);
        saved = true;
        notification.success(t('toast.saved'));
      } else reconciliationStatus = reconciliation.status;
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      saving = false;
    }
  }

  async function uploadBrandingFile(assetType: AssetType, uploadEvent: Event & {currentTarget: HTMLInputElement}) {
    // Capture the input element before the first await: currentTarget is
    // cleared after event dispatch, and late access throws
    // "Cannot set properties of null (setting 'value')".
    const input = uploadEvent.currentTarget;
    const selectedFile = input?.files?.[0];
    if (!selectedFile) return;
    const validationError = brandingFileError(selectedFile);
    if (validationError) {
      error = validationError;
      input.value = '';
      return;
    }
    uploading = assetType;
    error = null;
    try {
      const metadata = decodeSchema(adminEndpoints.uploadBranding.input.properties.upload, {
        size: selectedFile.size, type: selectedFile.type,
      });
      await uploadBranding(assetType, selectedFile, metadata.type);
      setLocalPreview(assetType, selectedFile);
      syncBranding(await getSignInExperience());
    } catch (requestError) {
      error = displayError(requestError);
    } finally {
      uploading = null;
      input.value = '';
    }
  }

  onMount(loadBranding);
  onDestroy(disposeLocalPreviews);
</script>

<div class="mb-6 flex items-start justify-between gap-4">
  <div>
    <ContentPageHeader title={t('signIn.brandingTitle')} headingLevel="h2" />
    <p class="mt-1 text-sm text-surface-500">{t('signIn.brandingDescription')}</p>
  </div>
  <Button onclick={saveBranding} disabled={loading || saving}>
    {saving ? t('Saving...') : t('Save')}
  </Button>
</div>

{#if error}
  <FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />
{/if}
{#if reconciliationStatus}
  <div class="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900" role="alert">
    <p class="font-semibold">{t(`save.${reconciliationStatus}.title`)}</p>
    <p class="mt-1 text-sm">{t(`save.${reconciliationStatus}.description`)}</p>
  </div>
{/if}
{#if saved}
  <FeedbackNotice message={t('Saved')} tone="info" class="mb-4" />
{/if}

{#if loading}
  <div class="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]" aria-busy="true">
    <div class="h-64 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
    <div class="h-64 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
  </div>
{:else}
  <div class="grid gap-6 xl:grid-cols-[1.15fr_0.85fr] xl:items-start">
    <div class="space-y-6">
    <section class="console-card p-6">
      <div class="grid gap-5 lg:grid-cols-2">
        <div>
          <label for="page-title" class="mb-1 block text-sm font-medium text-surface-700">{t('signIn.systemName')}</label>
          <Input id="page-title" bind:value={branding.page_title} class="w-full" placeholder="SupaOAuth" />
        </div>
        <div>
          <label for="primary-color" class="mb-1 block text-sm font-medium text-surface-700">{t('Primary Color')}</label>
          <div class="flex gap-2">
            <Input id="primary-color" bind:value={branding.primary_color} class="flex-1" placeholder="#635bff" />
            <span class="h-10 w-10 rounded-lg border border-surface-200" style:background-color={branding.primary_color || '#ffffff'}></span>
          </div>
        </div>
        <div class="lg:col-span-2">
          <label for="background-url" class="mb-1 block text-sm font-medium text-surface-700">{t('Background URL')}</label>
          <Input id="background-url" bind:value={branding.background_url} class="w-full" placeholder="https://..." />
        </div>
      </div>
    </section>

    <section class="console-card p-6">
      <h3 class="mb-4 text-lg font-semibold text-surface-900">{t('Branding Assets')}</h3>
      {#if storageUnavailable}
        <div class="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          <p class="font-semibold">{t('signIn.brandingStorageDegradedTitle')}</p>
          <p class="mt-1">{t('signIn.brandingStorageUnavailable')}</p>
        </div>
      {/if}
      <div class="grid gap-6 lg:grid-cols-2">
        <div class="min-w-0">
          <p class="mb-2 text-sm font-medium text-surface-700">{t('Logo')}</p>
          {#if logoPreviewUrl && !previewFailures.logo}
            <div class="mb-3 flex h-16 w-full max-w-xs items-center overflow-hidden rounded border border-surface-200 bg-white">
              <img src={logoPreviewUrl} alt={t('Logo')} class="max-h-full max-w-full object-contain" onerror={() => markPreviewUnavailable('logo')}>
            </div>
          {:else if branding.logo_url && previewFailures.logo}
            <p class="mb-3 text-sm text-surface-500" role="status">{t('signIn.brandingPreviewUnavailable')}</p>
          {/if}
          <label for="branding-logo-upload" class="inline-flex rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700" class:cursor-pointer={!storageUnavailable} class:cursor-not-allowed={storageUnavailable} class:opacity-50={storageUnavailable}>
            {uploading === 'logo' ? t('Uploading...') : t('Upload Logo')}
            <input id="branding-logo-upload" type="file" accept={BRANDING_FILE_ACCEPT} class="sr-only" disabled={uploading !== null || storageUnavailable} onchange={(uploadEvent) => uploadBrandingFile('logo', uploadEvent)}>
          </label>
          <p class="mt-2 text-xs leading-5 text-surface-500">{t('signIn.logoUploadHint')}</p>
        </div>
        <div class="min-w-0">
          <p class="mb-2 text-sm font-medium text-surface-700">{t('Favicon')}</p>
          {#if faviconPreviewUrl && !previewFailures.favicon}
            <div class="mb-3 flex h-10 w-10 items-center justify-center overflow-hidden rounded border border-surface-200 bg-white">
              <img src={faviconPreviewUrl} alt={t('Favicon')} class="max-h-full max-w-full object-contain" onerror={() => markPreviewUnavailable('favicon')}>
            </div>
          {:else if branding.favicon_url && previewFailures.favicon}
            <p class="mb-3 text-sm text-surface-500" role="status">{t('signIn.brandingPreviewUnavailable')}</p>
          {/if}
          <label for="branding-favicon-upload" class="inline-flex rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700" class:cursor-pointer={!storageUnavailable} class:cursor-not-allowed={storageUnavailable} class:opacity-50={storageUnavailable}>
            {uploading === 'favicon' ? t('Uploading...') : t('Upload Favicon')}
            <input id="branding-favicon-upload" type="file" accept={BRANDING_FILE_ACCEPT} class="sr-only" disabled={uploading !== null || storageUnavailable} onchange={(uploadEvent) => uploadBrandingFile('favicon', uploadEvent)}>
          </label>
          <p class="mt-2 text-xs leading-5 text-surface-500">{t('signIn.faviconUploadHint')}</p>
        </div>
      </div>
    </section>

    <section class="console-card p-6">
      <h3 class="mb-4 text-lg font-semibold text-surface-900">{t('signIn.themeTitle')}</h3>
      <div class="grid gap-5 lg:grid-cols-2">
        <div>
          <label for="theme-mode" class="mb-1 block text-sm font-medium text-surface-700">{t('signIn.themeMode')}</label>
          <select id="theme-mode" bind:value={themeConfig.mode} class="w-full rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm">
            <option value="light">{t('signIn.themeModeLight')}</option>
            <option value="dark">{t('signIn.themeModeDark')}</option>
            <option value="system">{t('signIn.themeModeSystem')}</option>
          </select>
        </div>
        <div>
          <label for="dark-primary-color" class="mb-1 block text-sm font-medium text-surface-700">{t('signIn.darkPrimaryColor')}</label>
          <div class="flex gap-2">
            <Input id="dark-primary-color" bind:value={themeConfig.dark_primary_color} class="flex-1" placeholder="#38bdf8" />
            <span class="h-10 w-10 rounded-lg border border-surface-200" style:background-color={themeConfig.dark_primary_color || branding.primary_color || '#2563eb'}></span>
          </div>
        </div>
        <div class="lg:col-span-2">
          <label for="dark-logo-url" class="mb-1 block text-sm font-medium text-surface-700">{t('signIn.darkLogoUrl')}</label>
          <Input id="dark-logo-url" bind:value={themeConfig.dark_logo_url} class="w-full" placeholder="https://..." />
        </div>
      </div>
    </section>
    </div>

    <SignInExperiencePreview
      pageTitle={branding.page_title}
      primaryColor={branding.primary_color}
      darkPrimaryColor={themeConfig.dark_primary_color}
      logoUrl={logoPreviewUrl || branding.logo_url}
      darkLogoUrl={themeConfig.dark_logo_url}
      backgroundUrl={branding.background_url}
    />
  </div>
  <UnsavedChangesBar
    dirty={brandingDirty}
    {saving}
    onSave={saveBranding}
    onDiscard={discardBrandingChanges}
  />
{/if}
