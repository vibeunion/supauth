<script lang="ts">
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { t } from '#lib/i18n.js';

  let {
    pageTitle = 'SupaOAuth',
    primaryColor = '#2563eb',
    description = '',
    buttonLabel = '',
    signUpEnabled = true,
    enabledMethods = ['password'],
    profileFields = [],
  }: {
    pageTitle?: string;
    primaryColor?: string;
    description?: string;
    buttonLabel?: string;
    signUpEnabled?: boolean;
    enabledMethods?: string[];
    profileFields?: string[];
  } = $props();

  let viewport = $state<'desktop' | 'mobile'>('desktop');
  let theme = $state<'light' | 'dark'>('light');

  const safeAccentColor = $derived(
    /^#[0-9a-fA-F]{3,8}$/.test(primaryColor.trim()) ? primaryColor.trim() : '#2563eb',
  );
  const methodLabelMap: Record<string, string> = {
    password: 'Password',
    magic_link: 'Magic Link',
    phone_otp: 'Phone OTP',
  };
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
    <div class="mx-auto overflow-hidden rounded-xl border border-surface-200 shadow-sm transition-[max-width] {viewport === 'mobile' ? 'max-w-[340px]' : 'max-w-full'}">
      <div class="grid min-h-[24rem] place-items-center p-5 {theme === 'dark' ? 'bg-surface-950' : 'bg-white'}">
        <div class="w-full max-w-sm rounded-xl border p-5 {theme === 'dark' ? 'border-surface-700 bg-surface-900 text-white' : 'border-surface-200 bg-white text-surface-900'}">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-lg font-semibold">{pageTitle || 'SupaOAuth'}</h4>
            <StatusPill
              tone={signUpEnabled ? 'success' : 'neutral'}
              label={signUpEnabled ? t('signIn.previewSignUpOn') : t('signIn.previewSignUpOff')}
            />
          </div>
          <p class="mt-1.5 text-xs leading-5 {theme === 'dark' ? 'text-surface-300' : 'text-surface-500'}">
            {description.trim() || t('signIn.previewSignInHint')}
          </p>

          {#if enabledMethods.length > 0}
            <div class="mt-4 flex flex-wrap gap-1.5">
              {#each enabledMethods as method (method)}
                <span class="rounded-md border px-2 py-0.5 text-[11px] font-medium {theme === 'dark' ? 'border-surface-700 bg-surface-800 text-surface-200' : 'border-surface-200 bg-surface-50 text-surface-700'}">
                  {t(methodLabelMap[method] || method)}
                </span>
              {/each}
            </div>
          {/if}

          <div class="mt-4 space-y-2.5">
            <div class="rounded-lg border px-3 py-2 text-xs {theme === 'dark' ? 'border-surface-700 text-surface-400' : 'border-surface-300 text-surface-400'}">
              user@example.com
            </div>
            {#each profileFields.slice(0, 3) as field (field)}
              <div class="rounded-lg border px-3 py-1.5 text-xs {theme === 'dark' ? 'border-surface-700 text-surface-400' : 'border-surface-200 bg-surface-50 text-surface-500'}">
                {field}
              </div>
            {/each}
          </div>

          <div
            class="mt-4 rounded-lg px-3 py-2 text-center text-xs font-semibold text-white"
            style:background-color={safeAccentColor}
          >
            {buttonLabel.trim() || t('signIn.previewContinue')}
          </div>

          {#if signUpEnabled}
            <p class="mt-3 text-center text-[11px] {theme === 'dark' ? 'text-surface-400' : 'text-surface-500'}">
              {t('signIn.previewSignUpPrompt')}
            </p>
          {/if}
        </div>
      </div>
    </div>
  </div>
</aside>
