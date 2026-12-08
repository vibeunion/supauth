<script lang="ts">
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import { decodeSchema, JsonValueSchema, type AdminEndpointResult, type JsonValue } from '@supauth/shared';
  import { errorMessage } from '#lib/resource-page.js';
  import { onMount } from 'svelte';
  import { getSignInExperience, updateSignInExperience } from '#lib/api/client.js';
  import { getSignInExperienceLegal, updateSignInExperienceLegal } from '#lib/api/platform.js';
  import { t } from '#lib/i18n.js';
  import { Button } from '@svadmin/ui/components/ui/button/index.js';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import { Input } from '@svadmin/ui/components/ui/input/index.js';
  import { Select } from '@svadmin/ui/components/ui/select/index.js';
  import { Textarea } from '@svadmin/ui/components/ui/textarea/index.js';
  import { notification } from '@svadmin/ui';
  import SignInExperiencePreview from './SignInExperiencePreview.svelte';
  import UnsavedChangesBar from '#lib/components/UnsavedChangesBar.svelte';

  const illustrationOptions = [
    { value: '', labelKey: 'No Illustration' },
    { value: 'security', labelKey: 'Security Illustration' },
    { value: 'identity', labelKey: 'Identity Illustration' },
    { value: 'cloud', labelKey: 'Cloud Illustration' },
  ];

  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let saved = $state(false);
  let contentDraft = $state({ description: '', button_label: '', custom_css: '', illustration: '', content: '' });
  let legalDraft = $state({ terms_of_use_url: '', privacy_policy_url: '', require_agreement: false });
  let savedContentCopy = $state<{ content: typeof contentDraft; legal: typeof legalDraft } | null>(null);
  let savedContentSnapshot = $state<string | null>(null);
  let contentDirty = $derived(
    !loading &&
      savedContentSnapshot !== null &&
      JSON.stringify({ content: contentDraft, legal: legalDraft }) !== savedContentSnapshot,
  );

  function discardContentChanges() {
    if (!savedContentCopy) return;
    contentDraft = { ...savedContentCopy.content };
    legalDraft = { ...savedContentCopy.legal };
    saved = false;
    error = null;
  }

  function structuredContent(signInExperience: AdminEndpointResult<'getSignInExperience'>) {
    const currentContent = signInExperience?.branding?.content;
    if (!currentContent) return '';
    return typeof currentContent === 'string' ? currentContent : JSON.stringify(currentContent, null, 2);
  }

  function syncContent(
    signInExperience: AdminEndpointResult<'getSignInExperience'>,
    legalConfig?: AdminEndpointResult<'getSignInExperienceLegal'>,
  ) {
    const currentBranding = signInExperience?.branding || {};
    const currentContent = currentBranding.content;
    contentDraft = {
      description: currentBranding.description || '',
      button_label: currentBranding.button_label || '',
      custom_css: currentBranding.custom_css || '',
      illustration: currentContent && typeof currentContent === 'object' && !Array.isArray(currentContent) && typeof currentContent["illustration"] === 'string' ? currentContent["illustration"] : '',
      content: structuredContent(signInExperience),
    };
    legalDraft = {
      terms_of_use_url: legalConfig?.terms_of_use_url || '',
      privacy_policy_url: legalConfig?.privacy_policy_url || '',
      require_agreement: legalConfig?.require_agreement === true,
    };
    savedContentCopy = { content: { ...contentDraft }, legal: { ...legalDraft } };
    savedContentSnapshot = JSON.stringify(savedContentCopy);
  }

  function parseContent(): JsonValue {
    const rawContent = contentDraft.content.trim();
    if (!rawContent) return contentDraft.illustration ? { illustration: contentDraft.illustration } : null;
    const parsedContent = decodeSchema(JsonValueSchema, JSON.parse(rawContent));
    if (Array.isArray(parsedContent)) {
      return contentDraft.illustration ? { illustration: contentDraft.illustration, items: parsedContent } : parsedContent;
    }
    if (!parsedContent || typeof parsedContent !== 'object') {
      return contentDraft.illustration ? { illustration: contentDraft.illustration } : parsedContent;
    }
    const normalizedContent = { ...parsedContent };
    if (contentDraft.illustration) normalizedContent["illustration"] = contentDraft.illustration;
    else delete normalizedContent["illustration"];
    return normalizedContent;
  }

  async function loadContent() {
    loading = true;
    error = null;
    try {
      const [signInExperience, legalConfig] = await Promise.all([
        getSignInExperience(),
        getSignInExperienceLegal().catch(() => ({
          terms_of_use_url: null,
          privacy_policy_url: null,
          require_agreement: false,
        })),
      ]);
      syncContent(signInExperience, legalConfig);
    } catch (requestError) {
      error = errorMessage(requestError);
    }
    loading = false;
  }

  async function saveContent() {
    saving = true;
    saved = false;
    error = null;
    try {
      await Promise.all([
        updateSignInExperience({ branding: {
          description: contentDraft.description.trim() || null,
          button_label: contentDraft.button_label.trim() || null,
          custom_css: contentDraft.custom_css.trim() || null,
          content: parseContent(),
        } }),
        updateSignInExperienceLegal({
          terms_of_use_url: legalDraft.terms_of_use_url.trim() || null,
          privacy_policy_url: legalDraft.privacy_policy_url.trim() || null,
          require_agreement: legalDraft.require_agreement,
        }),
      ]);
      await loadContent();
      saved = true;
      notification.success(t('toast.saved'));
    } catch (requestError) {
      error = requestError instanceof SyntaxError
        ? t('Structured login content must be valid JSON.')
        : errorMessage(requestError);
    }
    saving = false;
  }

  onMount(loadContent);
</script>

<div class="mb-6 flex items-start justify-between gap-4">
  <div>
    <ContentPageHeader title={t('signIn.contentTitle')} headingLevel="h2" />
    <p class="mt-1 text-sm text-surface-500">{t('signIn.contentDescription')}</p>
  </div>
  <Button onclick={saveContent} disabled={loading || saving}>
    {saving ? t('Saving...') : t('Save')}
  </Button>
</div>

{#if error}<FeedbackNotice message={error} tone="danger" priority="blocking" class="mb-4" />{/if}
{#if saved}<FeedbackNotice message={t('Saved')} tone="info" class="mb-4" />{/if}

{#if loading}
  <div class="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]" aria-busy="true">
    <div class="h-64 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
    <div class="h-64 animate-pulse rounded-xl border border-surface-200 bg-white"></div>
  </div>
{:else}
  <div class="grid gap-6 xl:grid-cols-[1.15fr_0.85fr] xl:items-start">
    <section class="console-card space-y-5 p-6">
      <div>
        <label for="login-description" class="mb-1 block text-sm font-medium text-surface-700">{t('Login Page Intro')}</label>
        <Textarea id="login-description" bind:value={contentDraft.description} rows={3} class="w-full" />
      </div>
      <div>
        <label for="login-button-label" class="mb-1 block text-sm font-medium text-surface-700">{t('Button Label')}</label>
        <Input id="login-button-label" bind:value={contentDraft.button_label} class="w-full" placeholder={t('Sign In')} />
      </div>
      <div>
        <label for="login-illustration" class="mb-1 block text-sm font-medium text-surface-700">{t('Illustration Theme')}</label>
        <Select id="login-illustration" bind:value={contentDraft.illustration} class="w-full">
          {#each illustrationOptions as illustrationOption (illustrationOption.value)}
            <option value={illustrationOption.value}>{t(illustrationOption.labelKey)}</option>
          {/each}
        </Select>
      </div>
      <div>
        <label for="structured-content" class="mb-1 block text-sm font-medium text-surface-700">{t('Structured Login Content')}</label>
        <Textarea id="structured-content" bind:value={contentDraft.content} rows={10} class="w-full font-mono" />
      </div>
      <div>
        <label for="custom-css" class="mb-1 block text-sm font-medium text-surface-700">{t('Custom CSS')}</label>
        <Textarea id="custom-css" bind:value={contentDraft.custom_css} rows={7} class="w-full font-mono" />
      </div>
      <div class="border-t border-surface-200 pt-5 space-y-4">
        <div>
          <h3 class="text-sm font-semibold text-surface-900">{t('signIn.legalTitle')}</h3>
          <p class="mt-0.5 text-xs text-surface-500">{t('signIn.legalDescription')}</p>
        </div>
        <div class="grid gap-4 md:grid-cols-2">
          <div>
            <label for="legal-terms-url" class="mb-1 block text-sm font-medium text-surface-700">{t('signIn.termsOfUseUrl')}</label>
            <Input id="legal-terms-url" bind:value={legalDraft.terms_of_use_url} class="w-full" placeholder="https://example.com/terms" />
          </div>
          <div>
            <label for="legal-privacy-url" class="mb-1 block text-sm font-medium text-surface-700">{t('signIn.privacyPolicyUrl')}</label>
            <Input id="legal-privacy-url" bind:value={legalDraft.privacy_policy_url} class="w-full" placeholder="https://example.com/privacy" />
          </div>
        </div>
        <label class="flex items-center justify-between rounded-lg border border-surface-200 p-3 text-sm">
          <span class="font-medium text-surface-800">{t('signIn.requireAgreement')}</span>
          <input type="checkbox" bind:checked={legalDraft.require_agreement} />
        </label>
      </div>
    </section>

    <SignInExperiencePreview
      description={contentDraft.description}
      buttonLabel={contentDraft.button_label}
      customCss={contentDraft.custom_css}
      legal={{
        termsOfUseUrl: legalDraft.terms_of_use_url,
        privacyPolicyUrl: legalDraft.privacy_policy_url,
        requireAgreement: legalDraft.require_agreement,
      }}
    />
  </div>
  <UnsavedChangesBar
    dirty={contentDirty}
    {saving}
    onSave={saveContent}
    onDiscard={discardContentChanges}
  />
{/if}
