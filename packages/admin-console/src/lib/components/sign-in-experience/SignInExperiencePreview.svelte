<script lang="ts">
  import { t } from '#lib/i18n.js';
  import { buildSignInPreviewHtml } from './sign-in-preview-html.js';

  let {
    pageTitle = 'SupaOAuth',
    primaryColor = '#2563eb',
    darkPrimaryColor = '',
    logoUrl = '',
    darkLogoUrl = '',
    backgroundUrl = '',
    customCss = '',
    description = '',
    buttonLabel = '',
    signUpEnabled = true,
    enabledMethods = ['password'],
    profileFields = [],
    legal,
  }: {
    pageTitle?: string;
    primaryColor?: string;
    darkPrimaryColor?: string;
    logoUrl?: string;
    darkLogoUrl?: string;
    backgroundUrl?: string;
    customCss?: string;
    description?: string;
    buttonLabel?: string;
    signUpEnabled?: boolean;
    enabledMethods?: string[];
    profileFields?: string[];
    legal?: {
      termsOfUseUrl?: string;
      privacyPolicyUrl?: string;
      requireAgreement?: boolean;
    };
  } = $props();

  let viewport = $state<'desktop' | 'mobile'>('desktop');
  let theme = $state<'light' | 'dark'>('light');

  const previewHtml = $derived(buildSignInPreviewHtml({
    theme,
    pageTitle,
    description,
    buttonLabel,
    primaryColor: theme === 'dark' && darkPrimaryColor.trim() ? darkPrimaryColor : primaryColor,
    logoUrl: theme === 'dark' && darkLogoUrl.trim() ? darkLogoUrl : logoUrl,
    backgroundUrl,
    customCss,
    signUpEnabled,
    enabledMethods,
    profileFields,
    ...(legal ? { legal } : {}),
  }));
</script>

<aside class="console-card p-5 xl:sticky xl:top-6">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h3 class="text-base font-semibold text-surface-900">{t('signIn.previewTitle')}</h3>
      <p class="mt-0.5 text-xs text-surface-500">{t('signIn.previewDescription')}</p>
    </div>
    <div class="flex flex-wrap gap-1.5">
      <div class="inline-flex rounded-lg border border-surface-200 p-0.5" aria-label={t('signIn.previewViewport')}>
        <button
          type="button"
          aria-pressed={viewport === 'desktop'}
          onclick={() => (viewport = 'desktop')}
          class="rounded-md px-2.5 py-1 text-xs font-medium {viewport === 'desktop' ? 'bg-surface-900 text-white' : 'text-surface-600'}"
        >
          {t('signIn.previewDesktop')}
        </button>
        <button
          type="button"
          aria-pressed={viewport === 'mobile'}
          onclick={() => (viewport = 'mobile')}
          class="rounded-md px-2.5 py-1 text-xs font-medium {viewport === 'mobile' ? 'bg-surface-900 text-white' : 'text-surface-600'}"
        >
          {t('signIn.previewMobile')}
        </button>
      </div>
      <div class="inline-flex rounded-lg border border-surface-200 p-0.5" aria-label={t('signIn.previewTheme')}>
        <button
          type="button"
          aria-pressed={theme === 'light'}
          onclick={() => (theme = 'light')}
          class="rounded-md px-2.5 py-1 text-xs font-medium {theme === 'light' ? 'bg-surface-900 text-white' : 'text-surface-600'}"
        >
          {t('signIn.previewLight')}
        </button>
        <button
          type="button"
          aria-pressed={theme === 'dark'}
          onclick={() => (theme = 'dark')}
          class="rounded-md px-2.5 py-1 text-xs font-medium {theme === 'dark' ? 'bg-surface-900 text-white' : 'text-surface-600'}"
        >
          {t('signIn.previewDark')}
        </button>
      </div>
    </div>
  </div>

  <div class="mt-4 overflow-auto rounded-xl bg-surface-100 p-4">
    <div class="mx-auto overflow-hidden rounded-xl border border-surface-200 bg-white shadow-sm transition-[max-width] {viewport === 'mobile' ? 'max-w-[360px]' : 'max-w-full'}">
      <iframe
        title={t('signIn.previewTitle')}
        sandbox=""
        srcdoc={previewHtml}
        class="block h-[27rem] w-full border-0"
      ></iframe>
    </div>
  </div>
</aside>
