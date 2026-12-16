<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '#lib/sveltekit-paths.js';
  import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
  import {
    setActiveRouterProvider,
    setAuthProvider,
    setRouterProvider,
    setResources,
    type AuthProvider,
    type CheckResult,
  } from '@svadmin/core';
  import { provideAccess } from '@svadmin/core/access';
  import PageSkeleton from '@svadmin/ui/components/PageSkeleton.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import { Button } from '@svadmin/ui/components/ui/button/index.js';
  import { Input } from '@svadmin/ui/components/ui/input/index.js';
  import { Select } from '@svadmin/ui/components/ui/select/index.js';
  import '@svadmin/ui/app.css';
  import type { AdminMfaFactor, AdminTotpEnrollment } from '#lib/admin-mfa-step-up';
  import {
    adminSsoEnabled,
    enrollAdminTotp,
    getAdminMfaStepUpState,
    initializeAdminAuthProvider,
    prepareAdminAuthCallbackRetry,
    verifyAdminMfaStepUp,
  } from '#lib/providers/auth.js';
  import { supaoauthResources } from '#lib/providers/resources.js';
  import { t } from '#lib/i18n.js';
  import { retireLegacyCustomUiServiceWorkers } from '#lib/legacy-custom-ui-service-workers.js';
  import { createAdminAuthInitializationController, type AdminAuthInitializationState } from './admin-auth-initialization.js';
  import {
    createAdminRouterProvider,
    registerAdminAccessControl,
    resetAdminAccessControl,
    type AdminAccessMap,
  } from '#lib/providers/svadmin.js';
  import AdminLayout from '../layouts/AdminLayout.svelte';
  import '../app.css';

  const adminQueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
      },
    },
  });

  let { children }: { children: Snippet } = $props();
  let initialized = $state(false);
  let checkingAuth = $state(true);
  let authError = $state<string | null>(null);
  let adminAccessMap = $state<AdminAccessMap | null>(null);
  let mfaFactors = $state<AdminMfaFactor[]>([]);
  let mfaFactorId = $state('');
  let mfaCode = $state('');
  let mfaSubmitting = $state(false);
  let mfaError = $state('');
  let mfaEnrollment = $state<AdminTotpEnrollment | null>(null);
  let mfaEnrollmentRoute = $state(false);
  let activeAuthProvider: AuthProvider | null = null;
  let adminConsoleMounted = false;

  provideAccess(() => adminAccessMap ?? {});

  function isMfaRequired(authCheck: CheckResult) {
    return authCheck?.error?.name === 'admin_mfa_required';
  }

  function resetInitializationState() {
    initialized = false;
    authError = null;
    adminAccessMap = null;
    activeAuthProvider = null;
    mfaFactors = [];
    mfaFactorId = '';
    mfaCode = '';
    mfaError = '';
    mfaEnrollment = null;
  }

  function initializationErrorMessage(code: string) {
    const messages: Record<string, string> = {
      authentication_required: t('auth.error.authenticationRequired'),
      forbidden: t('auth.error.forbidden'),
      service_unavailable: t('auth.error.serviceUnavailable'),
      request_timeout: t('auth.error.requestTimeout'),
      request_aborted: t('auth.error.requestAborted'),
      auth_check_failed: t('auth.error.authCheckFailed'),
      login_failed: t('auth.error.loginFailed'),
      initialization_failed: t('auth.error.initializationFailed'),
      legacy_custom_ui_worker_cleanup_failed: t('auth.error.legacyWorkerCleanupFailed'),
    };
    return code === 'sso_not_configured'
      ? t('auth.ssoNotConfigured')
      : messages[code] || t('auth.unauthorized');
  }

  function activateProvider(provider: AuthProvider) {
    activeAuthProvider = provider;
    setAuthProvider(provider);
  }

  function applyMfaInitialization(state: AdminAuthInitializationState) {
    mfaFactors = state.kind === 'mfa_required' ? state.factors : [];
    mfaFactorId = mfaFactors[0]?.id || '';
    checkingAuth = false;
  }

  function applyInitializationState(state: AdminAuthInitializationState) {
    if (state.kind === 'checking') {
      resetInitializationState();
      checkingAuth = true;
      return;
    }
    if (state.kind === 'error') {
      authError = initializationErrorMessage(state.code);
      checkingAuth = false;
      return;
    }

    activateProvider(state.provider);
    if (state.kind === 'authenticated') {
      void finishAuthenticated();
      return;
    }
    if (state.kind === 'login_started') {
      authError = null;
      checkingAuth = true;
      return;
    }
    if (state.kind === 'redirect') {
      try {
        const target = new URL(state.redirectTo, window.location.href);
        window.location.assign(target.href);
      } catch {
        authError = initializationErrorMessage('login_failed');
        checkingAuth = false;
      }
      return;
    }
    applyMfaInitialization(state);
  }

  const authInitialization = createAdminAuthInitializationController({
    initializeProvider: (signal) => initializeAdminAuthProvider({ signal }),
    prepareRetry: (signal) => prepareAdminAuthCallbackRetry({ signal }),
    getMfaStepUpState: (signal) => getAdminMfaStepUpState({ signal }),
    isSsoEnabled: () => adminSsoEnabled,
    isEnrollmentRoute: () => mfaEnrollmentRoute,
    onStateChange: applyInitializationState,
  });

  async function legacyWorkerCleanup() {
    try {
      return await retireLegacyCustomUiServiceWorkers(
        navigator.serviceWorker,
        window.location.origin,
      );
    } catch {
      return { status: 'failed', code: 'unexpected_cleanup_failure', scopes: [] };
    }
  }

  async function startAuthenticationAfterWorkerCleanup(startAuthentication: () => Promise<void>) {
    checkingAuth = true;
    authError = null;
    const workerCleanup = await legacyWorkerCleanup();
    if (!adminConsoleMounted) return;
    if (workerCleanup.status === 'failed') {
      console.error('Admin authentication blocked by legacy Custom UI worker cleanup failure', workerCleanup);
      authError = initializationErrorMessage('legacy_custom_ui_worker_cleanup_failed');
      checkingAuth = false;
      return;
    }
    await startAuthentication();
  }

  function beginAuthentication() {
    return startAuthenticationAfterWorkerCleanup(() => authInitialization.run());
  }

  function retryAuthentication() {
    return startAuthenticationAfterWorkerCleanup(() => authInitialization.retry());
  }

  async function finishAuthenticated(): Promise<boolean> {
    if (!activeAuthProvider) return false;
    try {
      adminAccessMap = await registerAdminAccessControl(activeAuthProvider);
    } catch (error) {
      console.error('Admin access-control projection failed', error);
      adminAccessMap = null;
      initialized = false;
      checkingAuth = false;
      authError = t('auth.accessControlFailed');
      return false;
    }
    initialized = true;
    checkingAuth = false;
    if (window.location.pathname === resolve('/login')) {
      await goto(resolve('/get-started'), { replaceState: true });
      return true;
    }
    if (window.location.pathname === resolve('/mfa-enroll')) {
      await goto(resolve('/dashboard'), { replaceState: true });
      return true;
    }
    return true;
  }

  async function continueAfterMfaVerification() {
    if (!activeAuthProvider) return false;
    const authCheck = await activeAuthProvider.check();
    if (authCheck.authenticated) {
      return finishAuthenticated();
    }
    if (isMfaRequired(authCheck)) {
      mfaError = t('auth.mfaSessionNotElevated');
      return false;
    }
    mfaError = authCheck.error?.message || t('auth.verifyPermissionsFailed');
    return false;
  }

  async function verifyMfa(event: SubmitEvent) {
    event.preventDefault();
    if (!activeAuthProvider || !mfaFactorId) return;
    mfaError = '';
    mfaSubmitting = true;
    try {
      await verifyAdminMfaStepUp({ factorId: mfaFactorId, code: mfaCode.replace(/\s+/g, '') });
      await continueAfterMfaVerification();
    } catch (error) {
      mfaError = error instanceof Error ? error.message : t('auth.mfaVerifyFailed');
    } finally {
      mfaSubmitting = false;
    }
  }

  async function startMfaEnrollment() {
    if (!activeAuthProvider) return;
    mfaError = '';
    mfaSubmitting = true;
    try {
      mfaEnrollment = await enrollAdminTotp({
        friendlyName: 'Admin Console',
        issuer: 'SupaAuth Admin',
      });
    } catch (error) {
      mfaError = error instanceof Error ? error.message : t('auth.mfaEnrollFailed');
    } finally {
      mfaSubmitting = false;
    }
  }

  async function verifyMfaEnrollment(event: SubmitEvent) {
    event.preventDefault();
    if (!activeAuthProvider || !mfaEnrollment) return;
    mfaError = '';
    mfaSubmitting = true;
    try {
      await verifyAdminMfaStepUp({
        factorId: mfaEnrollment.factorId,
        code: mfaCode.replace(/\s+/g, ''),
      });
      await continueAfterMfaVerification();
    } catch (error) {
      mfaError = error instanceof Error ? error.message : t('auth.mfaVerifyFailed');
    } finally {
      mfaSubmitting = false;
    }
  }

  onMount(() => {
    adminConsoleMounted = true;
    const routerProvider = createAdminRouterProvider();
    setRouterProvider(routerProvider);
    setActiveRouterProvider(routerProvider);
    setResources(supaoauthResources);
    mfaEnrollmentRoute = window.location.pathname === resolve('/mfa-enroll');
    void beginAuthentication();
    return () => {
      adminConsoleMounted = false;
      authInitialization.cancel();
      setRouterProvider(undefined);
      setActiveRouterProvider(undefined);
      adminAccessMap = null;
      adminQueryClient.clear();
      resetAdminAccessControl();
    };
  });
</script>

{#if checkingAuth}
  <div class="min-h-screen bg-surface-50 px-6 py-12">
    <div class="mx-auto max-w-xl" aria-label={t('auth.checking')}>
      <PageSkeleton type="form" rows={3} />
    </div>
  </div>
{:else if authError}
  <div class="min-h-screen grid place-items-center bg-surface-50 px-6">
    <div class="w-full max-w-sm rounded-lg border border-surface-200 bg-white p-6 text-center shadow-sm">
      <h1 class="text-lg font-semibold text-surface-900">{t('auth.requiredTitle')}</h1>
      <FeedbackNotice class="mt-4 text-left" message={authError} tone="danger" priority="blocking" />
      <Button class="mt-5 w-full" type="button" onclick={retryAuthentication} disabled={checkingAuth} aria-busy={checkingAuth}>
        {checkingAuth ? t('auth.retrying') : t('auth.retryButton')}
      </Button>
    </div>
  </div>
{:else if !initialized && mfaFactors.length === 0 && !mfaEnrollmentRoute}
  <div class="min-h-screen grid place-items-center bg-surface-50 px-6">
    <div class="w-full max-w-sm rounded-lg border border-surface-200 bg-white p-6 text-center shadow-sm">
      <div role="status" aria-live="polite">
        <h1 class="text-lg font-semibold text-surface-900">{t('auth.mfaRequiredTitle')}</h1>
        <p class="mt-2 text-sm text-surface-500">{t('auth.mfaRequiredDescription')}</p>
      </div>
      <a class="mt-4 inline-flex rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white" href={resolve('/mfa-enroll')} data-sveltekit-reload>{t('auth.mfaBindAction')}</a>
    </div>
  </div>
{:else if !initialized && mfaFactors.length === 0 && mfaEnrollmentRoute}
  <div class="min-h-screen grid place-items-center bg-surface-50 px-6">
    <div class="w-full max-w-sm rounded-lg border border-surface-200 bg-white p-6 text-center shadow-sm">
      <div role="status" aria-live="polite">
        <h1 class="text-lg font-semibold text-surface-900">{t('auth.mfaEnrollTitle')}</h1>
        <p class="mt-2 text-sm text-surface-500">{t('auth.mfaEnrollDescription')}</p>
      </div>
      {#if mfaEnrollment}
        <img class="mx-auto mt-5 h-48 w-48 rounded-md border border-surface-200 bg-white p-2" src={mfaEnrollment.qrCode} alt={t('auth.mfaQrAlt')} />
        <form class="mt-5" onsubmit={verifyMfaEnrollment}>
          <label class="block text-left text-sm font-medium text-surface-700" for="admin-mfa-enrollment-code">{t('auth.mfaCodeLabel')}</label>
          <Input id="admin-mfa-enrollment-code" class="mt-1 w-full" bind:value={mfaCode} inputmode="numeric" autocomplete="one-time-code" pattern={'[0-9]{6,8}'} required disabled={mfaSubmitting} />
          {#if mfaError}<FeedbackNotice class="mt-3 text-left" message={mfaError} tone="danger" />{/if}
          <Button class="mt-5 w-full" type="submit" disabled={mfaSubmitting}>{mfaSubmitting ? t('auth.mfaVerifying') : t('auth.mfaVerifyAndEnter')}</Button>
        </form>
      {:else}
        {#if mfaError}<FeedbackNotice class="mt-3 text-left" message={mfaError} tone="danger" />{/if}
        <Button class="mt-5 w-full" type="button" onclick={startMfaEnrollment} disabled={mfaSubmitting}>{mfaSubmitting ? t('auth.mfaCreating') : t('auth.mfaShowQr')}</Button>
      {/if}
    </div>
  </div>
{:else if !initialized}
  <div class="min-h-screen grid place-items-center bg-surface-50 px-6">
    <form class="w-full max-w-sm rounded-lg border border-surface-200 bg-white p-6 shadow-sm" onsubmit={verifyMfa}>
      <div role="status" aria-live="polite">
        <h1 class="text-lg font-semibold text-surface-900">{t('auth.mfaChallengeTitle')}</h1>
        <p class="mt-2 text-sm text-surface-500">{t('auth.mfaChallengeDescription')}</p>
      </div>
      <label class="mt-5 block text-sm font-medium text-surface-700" for="admin-mfa-factor">{t('auth.mfaFactorLabel')}</label>
      <Select id="admin-mfa-factor" class="mt-1 w-full" bind:value={mfaFactorId} disabled={mfaSubmitting}>
        {#each mfaFactors as factor (factor.id)}
          <option value={factor.id}>{factor.label}</option>
        {/each}
      </Select>
      <label class="mt-4 block text-sm font-medium text-surface-700" for="admin-mfa-code">{t('auth.mfaCodeLabel')}</label>
      <Input id="admin-mfa-code" class="mt-1 w-full" bind:value={mfaCode} inputmode="numeric" autocomplete="one-time-code" pattern={'[0-9]{6,8}'} required disabled={mfaSubmitting} />
      {#if mfaError}<FeedbackNotice class="mt-3 text-left" message={mfaError} tone="danger" />{/if}
      <Button class="mt-5 w-full" type="submit" disabled={mfaSubmitting}>{mfaSubmitting ? t('auth.mfaVerifying') : t('auth.mfaVerifyAndContinue')}</Button>
    </form>
  </div>
{:else if initialized}
  <QueryClientProvider client={adminQueryClient}>
    <AdminLayout accessMap={adminAccessMap}>
      {@render children()}
    </AdminLayout>
  </QueryClientProvider>
{/if}
