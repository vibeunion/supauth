import { requiredElement, htmlElements } from "./dom.js";
import {
  parsePasswordPolicy, type PasswordPolicy, sdkEndpoints, readContract, decodeSchema, phraseStrings,
  AuthorizationSchema, type Authorization, type AuthorizationDetails, ConsentInputSchema,
  SignupInputSchema, SignupResultSchema, RecoverInputSchema, RecoverResultSchema,
} from './contracts.js';
import type {
  PublicCaptchaConfig,
  PublicEffectiveSignInExperience,
  PublicEnterpriseSsoDomain,
  PublicProfileField,
  PublicSignInConnector,
} from '@supauth/shared';
import {
  apiErrorCode,
  createApiError,
  defaultMessages,
  isInvalidCredentials,
  isServiceFailure,
  isValidEmail,
  normalizeEmailInput,
  normalizeLocale,
  publicApiBase,
  responseMessage,
  safeRedirectUrl,
} from './authorize-helpers.js';
import {
  collectCustomProfileFieldsDom,
  passwordPolicyRequirementsList,
  passwordPolicyValidationError,
  renderBrandIllustrationDom,
  renderCustomProfileFieldsDom,
  renderFeatureCards,
  renderLegalLinksDom,
  renderSocialButtonsDom,
  scopeDisplayLabel,
} from './authorize-render.js';
import { normalizeContentItems } from './authorize-helpers.js';
import { applyResolvedVisualTheme, renderPasswordStrengthDom } from './theme-and-strength.js';

interface CaptchaWidgetApi {
  render(
    container: HTMLElement | string,
    options: {
      sitekey: string;
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ): string | number;
  reset(widgetId?: string | number): void;
}

declare global {
  interface Window {
    turnstile?: CaptchaWidgetApi;
    hcaptcha?: CaptchaWidgetApi;
  }
}

  const hostedAuth = window.SupaOAuthHostedAuth;
  const params = new URLSearchParams(window.location.search);
  const authorizationId = params.get('authorization_id') || '';
  const requestedOrganizationId = (params.get('organization_id') || '').trim();
  const requestedAcrValues = (params.get('acr_values') || '').split(/\s+/).filter(Boolean);
  const forceLogin = (params.get('prompt') || '').split(/\s+/).includes('login');
  let organizationMfaRequired = false;
  let authorizationAccessToken = '';
  let authorizationUnavailable = false;
  let serviceFailureActive = false;
  let hasCustomPageTitle = false;
  let hasCustomButtonLabel = false;
  let signUpEnabled = false;
  let passwordPolicy: PasswordPolicy | null = null;
  let defaultEmailDomain: string | undefined;
  let systemName = 'SupaOAuth';
  let activeSignInMethod: 'password' | 'magic_link' | 'phone_otp' = 'password';
  let enterpriseSsoDomains: PublicEnterpriseSsoDomain[] = [];
  let matchedEnterpriseSso: PublicEnterpriseSsoDomain | null = null;
  let configuredProfileFields: PublicProfileField[] = [];
  let configuredLegal: PublicEffectiveSignInExperience['legal'] = undefined;
  let configuredCaptcha: PublicCaptchaConfig | undefined = undefined;
  let captchaToken = '';
  let captchaWidgetId: string | number | undefined = undefined;
  let pendingMfaFactorId = '';
  let pendingMfaChallengeId = '';
  // ─── i18n defaults with phrase override support ─────────────────
  const LOCALE_STORAGE_KEY = 'supaoauth.locale';

  // Phrase overrides from API
  const phraseOverrides: Record<string, Record<string, string>> = {};

  function localeCandidates() {
    const uiLocales = (params.get('ui_locales') || '').split(/\s+/).filter(Boolean);
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    const browserLocales = navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language];
    return [...uiLocales, stored, ...browserLocales, 'en'];
  }

  function detectLocale(): 'en' | 'zh-CN' {
    for (const candidate of localeCandidates()) {
      const locale = normalizeLocale(candidate);
      if (locale && defaultMessages[locale]) return locale;
    }
    return 'en';
  }

  let currentLocale = detectLocale();

  function t(key: string): string {
    // Phrase overrides take priority, then defaults
    return phraseOverrides[currentLocale]?.[key] || defaultMessages[currentLocale][key] || defaultMessages.en[key] || key;
  }

  function renderFooter() {
    // 系统名由 sign-in-experience.page_title 驱动；默认仍为 SupaOAuth。
    if (systemName === 'SupaOAuth') return t('footer');
    return currentLocale === 'zh-CN' ? systemName + ' 用户中心' : systemName + ' User Center';
  }

  function applyLocale(locale: string, persist = false) {
    currentLocale = normalizeLocale(locale) ?? 'en';
    document.documentElement.lang = currentLocale;
    requiredElement("#language", "select").value = currentLocale;
    requiredElement("#subtitle", "p").textContent = t('subtitle');
    requiredElement("#email-label", "label").textContent = t('email');
    requiredElement("#password-label", "label").textContent = t('password');
    requiredElement("#signup-email-label", "label").textContent = t('email');
    requiredElement("#signup-password-label", "label").textContent = t('password');
    requiredElement("#signup-submit", "button").textContent = t('signUpSubmit');
    requiredElement("#forgot-email-label", "label").textContent = t('forgotEmailLabel');
    requiredElement("#forgot-submit", "button").textContent = t('forgotSubmit');
    requiredElement("#forgot-password-link", "a").textContent = t('forgotLink');
    requiredElement("#tab-signin", "button").textContent = t('signIn');
    requiredElement("#tab-signup", "button").textContent = t('signUp');
    requiredElement("#tab-forgot", "button").textContent = t('forgotPassword');
    requiredElement("#method-tab-password", "button").textContent = t('methodPassword');
    requiredElement("#method-tab-magic-link", "button").textContent = t('methodMagicLink');
    requiredElement("#method-tab-phone-otp", "button").textContent = t('methodPhoneOtp');
    requiredElement("#magic-email-label", "label").textContent = t('email');
    requiredElement("#magic-send-btn", "button").textContent = t('sendMagicLink');
    requiredElement("#magic-otp-label", "label").textContent = t('otpCodeLabel');
    requiredElement("#magic-otp-code", "input").placeholder = t('otpCodePlaceholder');
    requiredElement("#magic-verify-btn", "button").textContent = t('verifyOtpSubmit');
    requiredElement("#phone-label", "label").textContent = t('phoneLabel');
    requiredElement("#phone-input", "input").placeholder = t('phonePlaceholder');
    requiredElement("#phone-send-btn", "button").textContent = t('sendSmsOtp');
    requiredElement("#phone-otp-label", "label").textContent = t('otpCodeLabel');
    requiredElement("#phone-otp-code", "input").placeholder = t('otpCodePlaceholder');
    requiredElement("#phone-verify-btn", "button").textContent = t('verifyOtpSubmit');
    requiredElement("#mfa-title", "h2").textContent = t('mfaTitle');
    requiredElement("#mfa-description", "p").textContent = t('mfaDescription');
    requiredElement("#mfa-code-label", "label").textContent = t('mfaCodeLabel');
    requiredElement("#mfa-code", "input").placeholder = t('otpCodePlaceholder');
    requiredElement("#mfa-submit", "button").textContent = t('mfaSubmit');
    requiredElement("#mfa-cancel", "button").textContent = t('mfaCancel');
    requiredElement("#or-text", "span").textContent = t('or');
    requiredElement("#consent-title", "h2").textContent = t('consentTitle');
    requiredElement("#consent-description", "p").textContent = t('consentDescription');
    requiredElement("#consent-resource-label", "span").textContent = t('consentResourceLabel');
    requiredElement("#consent-scopes-label", "p").textContent = t('consentScopes');
    requiredElement("#consent-approve", "button").textContent = t('approve');
    requiredElement("#consent-deny", "button").textContent = t('deny');
    requiredElement("#footer", "div").textContent = renderFooter();
    if (matchedEnterpriseSso) updateSsoDomainBanner(matchedEnterpriseSso);
    renderLegalLinksDom(
      requiredElement("#legal-links", "div"),
      requiredElement("#signup-legal-agree-row", "label"),
      requiredElement("#signup-legal-agree-text", "span"),
      configuredLegal,
      t,
    );
    if (!hasCustomPageTitle) {
      document.title = t('documentTitle');
      requiredElement("#title", "h1").textContent = t('title');
    }
    if (!hasCustomButtonLabel) {
      requiredElement("#submit", "button").textContent = t('submit');
    }
    renderPasswordPolicyHint();
    if (persist) localStorage.setItem(LOCALE_STORAGE_KEY, currentLocale);
  }

  // ─── API helpers ─────────────────────────────────────────────────
  function setMessage(type: string, text: string) {
    const el = requiredElement("#message", "div");
    el.className = `message ${type}`;
    el.textContent = text;
  }

  function clearMessage() {
    serviceFailureActive = false;
    document.getElementById('authorization-retry')?.remove();
    document.getElementById('authorization-support')?.remove();
    const el = requiredElement("#message", "div");
    el.className = 'message';
    el.textContent = '';
    updateAuthorizationControls();
  }

  function updateAuthorizationControls() {
    const blocked = authorizationUnavailable || serviceFailureActive;
    const submit = requiredElement('#submit', 'button');
    const approve = requiredElement('#consent-approve', 'button');
    const deny = requiredElement('#consent-deny', 'button');
    submit.disabled = blocked;
    approve.disabled = blocked;
    deny.disabled = blocked;
    if (serviceFailureActive) {
      approve.title = t('authorizationServiceUnavailable');
      deny.title = t('authorizationServiceUnavailable');
    } else {
      approve.removeAttribute('title');
      deny.removeAttribute('title');
    }
  }

  function showServiceFailure(retry: () => Promise<void>) {
    serviceFailureActive = true;
    setMessage('error', t('authorizationServiceUnavailable'));
    const message = requiredElement('#message', 'div');
    let retryButton = document.getElementById('authorization-retry') as HTMLButtonElement | null;
    if (!retryButton) {
      retryButton = document.createElement('button');
      retryButton.id = 'authorization-retry';
      retryButton.type = 'button';
      retryButton.className = 'authorization-retry';
      retryButton.textContent = t('authorizationRetry');
      message.after(retryButton);
    }
    retryButton.onclick = () => {
      if (retryButton.disabled) return;
      retryButton.disabled = true;
      retryButton.textContent = t('authorizationRetrying');
      clearMessage();
      void retry().catch((error: unknown) => {
        if (isServiceFailure(error)) {
          showServiceFailure(retry);
          return;
        }
        setMessage('error', responseMessage(error, t('authorizationFailed')));
      }).finally(() => {
        if (retryButton?.isConnected) {
          retryButton.disabled = false;
          retryButton.textContent = t('authorizationRetry');
        }
      });
    };
    if (!document.getElementById('authorization-support')) {
      const support = document.createElement('p');
      support.id = 'authorization-support';
      support.className = 'authorization-support';
      support.textContent = t('authorizationContactAdmin');
      retryButton.after(support);
    }
    updateAuthorizationControls();
  }

  function renderPasswordPolicyHint() {
    const hint = requiredElement("#signup-password-hint", "p");
    hint.textContent = passwordPolicy ? passwordPolicyRequirementsList(passwordPolicy, t).join(' · ') : '';
  }

  function applyPasswordPolicy(candidate: unknown) {
    const parsed = parsePasswordPolicy(candidate);
    if (!parsed) return false;
    passwordPolicy = parsed;
    const input = requiredElement("#signup-password", "input");
    input.minLength = parsed.min_length;
    input.setAttribute('minlength', String(parsed.min_length));
    renderPasswordPolicyHint();
    return true;
  }

  function passwordPolicyError(password: string) {
    return passwordPolicyValidationError(password, passwordPolicy, t);
  }

  function completeStandaloneLogin() {
    setMessage('ok', t('redirecting'));
    window.location.href = '/account';
  }

  function startConnectorAuthorization(connectorId: string) {
    const url = new URL(`${publicApiBase()}/connectors/${encodeURIComponent(connectorId)}/authorize`, window.location.origin);
    const forward = ['client_id', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'nonce', 'resource'];
    for (const parameterName of forward) {
      const val = params.get(parameterName);
      if (val) url.searchParams.set(parameterName, val);
    }
    if (authorizationId) url.searchParams.set('authorization_id', authorizationId);
    window.location.href = url.toString();
  }

  function updateSsoDomainBanner(match: PublicEnterpriseSsoDomain | null) {
    matchedEnterpriseSso = match;
    const banner = requiredElement("#sso-domain-banner", "div");
    if (!match) {
      banner.hidden = true;
      return;
    }
    requiredElement("#sso-domain-text", "p").textContent = t('ssoDomainDetected').replace('{domain}', match.domain);
    requiredElement("#sso-domain-btn", "button").textContent = t('ssoDomainContinue').replace('{name}', match.name);
    banner.hidden = false;
  }

  function syncEmailDomainHint() {
    const input = requiredElement('#email', 'input');
    const hint = requiredElement('#login-email-domain', 'span');
    const normalized = normalizeEmailInput(input.value);
    const explicitEmail = normalized.includes('@');
    hint.hidden = !defaultEmailDomain;
    hint.style.visibility = explicitEmail ? 'hidden' : '';
    hint.textContent = defaultEmailDomain ? `@${defaultEmailDomain}` : '';
    if (defaultEmailDomain && !explicitEmail) input.setAttribute('aria-describedby', hint.id);
    else input.removeAttribute('aria-describedby');

    const effectiveEmail = defaultEmailDomain && !explicitEmail && normalized
      ? `${normalized}@${defaultEmailDomain}`
      : normalized;
    const domain = effectiveEmail.includes('@') ? (effectiveEmail.split('@').pop() || '').toLowerCase() : '';
    const match = domain
      ? enterpriseSsoDomains.find((item) => item.domain.toLowerCase() === domain) ?? null
      : null;
    updateSsoDomainBanner(match);
  }

  function requireCaptchaToken(): string | null {
    if (!configuredCaptcha?.enabled || !configuredCaptcha.site_key) return '';
    if (configuredCaptcha.provider !== 'turnstile' && configuredCaptcha.provider !== 'hcaptcha') return '';
    if (!captchaToken) {
      setMessage('error', t('captchaRequired'));
      return null;
    }
    return captchaToken;
  }

  function resetCaptchaWidget() {
    if (!configuredCaptcha?.enabled || captchaWidgetId === undefined) return;
    captchaToken = '';
    const api = configuredCaptcha.provider === 'turnstile'
      ? window.turnstile
      : configuredCaptcha.provider === 'hcaptcha'
        ? window.hcaptcha
        : undefined;
    try {
      api?.reset(captchaWidgetId);
    } catch {
      // Ignore widget reset errors.
    }
  }

  function loadAndRenderCaptcha(captcha: PublicCaptchaConfig | undefined) {
    configuredCaptcha = captcha;
    const wrapper = requiredElement("#captcha-wrapper", "div");
    const container = requiredElement("#captcha-container", "div");
    container.replaceChildren();
    captchaToken = '';
    captchaWidgetId = undefined;
    if (!captcha?.enabled || !captcha.site_key) {
      wrapper.hidden = true;
      return;
    }
    const provider = captcha.provider.toLowerCase();
    if (provider !== 'turnstile' && provider !== 'hcaptcha') {
      wrapper.hidden = true;
      return;
    }
    wrapper.hidden = false;
    const sitekey = captcha.site_key;
    const renderWidget = () => {
      const api = provider === 'turnstile' ? window.turnstile : window.hcaptcha;
      if (!api) return;
      captchaWidgetId = api.render(container, {
        sitekey,
        callback(token: string) {
          captchaToken = token;
        },
        'expired-callback'() {
          captchaToken = '';
        },
        'error-callback'() {
          captchaToken = '';
        },
      });
    };
    const existingApi = provider === 'turnstile' ? window.turnstile : window.hcaptcha;
    if (existingApi) {
      renderWidget();
      return;
    }
    const script = document.createElement('script');
    script.async = true;
    script.defer = true;
    script.src = provider === 'turnstile'
      ? 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      : 'https://js.hcaptcha.com/1/api.js?render=explicit';
    script.onload = renderWidget;
    script.onerror = () => setMessage('error', t('captchaLoadFailed'));
    document.head.appendChild(script);
  }

  function loginResponseMessage(data: unknown) {
    if (data && typeof data === 'object' && isInvalidCredentials(data)) {
      return t('invalidLoginCredentials');
    }
    return responseMessage(data, t('loginFailed'));
  }

  async function authorizationRequest(path: '' | '/consent', accessToken: string, options: RequestInit = {}): Promise<Authorization> {
    if (authorizationUnavailable) throw new Error(t('authorizationRestart'));
    const res = await fetch(
      `${publicApiBase()}/oauth/authorizations/${encodeURIComponent(authorizationId)}${path}`,
      {
        ...options,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(options.headers || {}),
        },
      },
    );
    if (!res.ok) {
      const data: unknown = await res.json().catch(() => null);
      if (res.status === 404 && apiErrorCode(data) === 'oauth_authorization_not_found') {
        authorizationUnavailable = true;
        authorizationAccessToken = '';
        const passwordInput = requiredElement('#password', 'input');
        passwordInput.value = '';
        updateAuthorizationControls();
        if (window.history.length > 1 && !document.getElementById('authorization-back')) {
          const back = document.createElement('button');
          back.id = 'authorization-back';
          back.type = 'button';
          back.textContent = t('authorizationBack');
          // 仅执行用户主动的历史返回，不信任查询参数中的外部回跳地址。
          back.addEventListener('click', () => window.history.back());
          requiredElement('#message', 'div').after(back);
        }
        throw new Error(t('authorizationRestart'));
      }
      throw createApiError(data, t('authorizationFailed'), res.status);
    }
    return readContract(res, AuthorizationSchema);
  }

  function redirectToAuthorizationResult(result: Authorization) {
    const redirectUrl = safeRedirectUrl('redirect_url' in result ? result.redirect_url : undefined, true);
    if (!redirectUrl) throw new Error(t('authorizationFailed'));
    setMessage('ok', t('redirecting'));
    window.location.href = redirectUrl;
  }

  function scopeNames(scope: string | undefined) {
    const names = String(scope || '').split(/\s+/).filter(Boolean);
    return names.length > 0 ? names : [t('consentNoScopes')];
  }

  function showConsent(authorization: AuthorizationDetails, accessToken: string) {
    authorizationAccessToken = accessToken;
    requiredElement("#tabs-nav", "div").hidden = true;
    document.querySelectorAll('.tab-panel').forEach(panel => panel.classList.remove('active'));
    requiredElement("#mfa-challenge-panel", "section").hidden = true;
    requiredElement("#captcha-wrapper", "div").hidden = true;
    requiredElement("#legal-links", "div").hidden = true;
    requiredElement("#social-divider", "div").style.display = 'none';
    requiredElement("#social-section", "div").style.display = 'none';

    const client = authorization.client;
    requiredElement("#consent-client-name", "strong").textContent = client.name || t('consentUnknownClient');
    const clientUri = requiredElement("#consent-client-uri", "a");
    const safeClientUri = safeRedirectUrl(client.uri, true);
    clientUri.hidden = !safeClientUri;
    if (safeClientUri) {
      clientUri.href = safeClientUri;
      clientUri.textContent = safeClientUri;
    }

    const resourceWrap = requiredElement("#consent-resource-wrap", "p");
    const resourceValue = authorization.resource || params.get('resource') || '';
    if (resourceValue) {
      requiredElement("#consent-resource", "code").textContent = resourceValue;
      resourceWrap.hidden = false;
    } else {
      resourceWrap.hidden = true;
    }

    const scopeList = requiredElement("#consent-scopes", "ul");
    scopeList.replaceChildren();
    for (const scope of scopeNames(authorization.scope)) {
      const scopeItem = document.createElement('li');
      scopeItem.textContent = scopeDisplayLabel(scope, t);
      scopeList.appendChild(scopeItem);
    }
    requiredElement("#consent-panel", "section").hidden = false;
    clearMessage();
  }

  async function finalizeAuthentication(accessToken: string) {
    if (!authorizationId) {
      completeStandaloneLogin();
      return;
    }
    authorizationAccessToken = accessToken;
    const authorization = await authorizationRequest('', accessToken);
    if ('redirect_url' in authorization) {
      redirectToAuthorizationResult(authorization);
      return;
    }
    showConsent(authorization, accessToken);
  }

  async function showMfaChallenge(): Promise<boolean> {
    if (!hostedAuth?.mfa) return false;
    const { data: factorsData, error: factorsError } = await hostedAuth.mfa.listFactors();
    if (factorsError) {
      setMessage('error', responseMessage(factorsError, t('mfaFailed')));
      return true;
    }
    const verifiedTotp = (factorsData?.totp || []).find((factor) => factor.status === 'verified');
    if (!verifiedTotp) {
      setMessage('error', t('mfaNoFactor'));
      return true;
    }
    const { data: challengeData, error: challengeError } = await hostedAuth.mfa.challenge({ factorId: verifiedTotp.id });
    if (challengeError || !challengeData?.id) {
      setMessage('error', responseMessage(challengeError, t('mfaFailed')));
      return true;
    }
    pendingMfaFactorId = verifiedTotp.id;
    pendingMfaChallengeId = challengeData.id;
    requiredElement("#tabs-nav", "div").hidden = true;
    document.querySelectorAll('.tab-panel').forEach(panel => panel.classList.remove('active'));
    requiredElement("#captcha-wrapper", "div").hidden = true;
    requiredElement("#legal-links", "div").hidden = true;
    requiredElement("#social-divider", "div").style.display = 'none';
    requiredElement("#social-section", "div").style.display = 'none';
    requiredElement("#mfa-code", "input").value = '';
    requiredElement("#mfa-challenge-panel", "section").hidden = false;
    clearMessage();
    requiredElement("#mfa-code", "input").focus();
    return true;
  }

  async function continueAuthorization(accessToken: string) {
    if (hostedAuth?.mfa && typeof hostedAuth.mfa.getAuthenticatorAssuranceLevel === 'function') {
      try {
        const { data: aalData } = await hostedAuth.mfa.getAuthenticatorAssuranceLevel();
        const requiresStepUp = requestedAcrValues.includes('aal2') || organizationMfaRequired;
        const needsStepUp = aalData && aalData.currentLevel !== 'aal2'
          && (aalData.nextLevel === 'aal2' || requiresStepUp);
        if (needsStepUp) {
          if (organizationMfaRequired && aalData.nextLevel !== 'aal2') {
            setMessage('error', t('mfaOrgRequiredHint'));
            return;
          }
          const handled = await showMfaChallenge();
          if (handled) return;
        }
      } catch {
        // Ignore AAL check errors on non-MFA mock clients.
      }
    }
    await finalizeAuthentication(accessToken);
  }

  async function submitConsent(action: 'approve' | 'deny') {
    const approveButton = requiredElement("#consent-approve", "button");
    const denyButton = requiredElement("#consent-deny", "button");
    approveButton.disabled = true;
    denyButton.disabled = true;
    try {
      const decision = await authorizationRequest('/consent', authorizationAccessToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(decodeSchema(ConsentInputSchema, { action })),
      });
      redirectToAuthorizationResult(decision);
    } catch (error) {
      if (isServiceFailure(error)) {
        showServiceFailure(async () => {
          await submitConsent(action);
        });
        return;
      }
      setMessage('error', responseMessage(error, t('authorizationFailed')));
    } finally {
      updateAuthorizationControls();
    }
  }

  // ─── Tab switching ────────────────────────────────────────────────
  function switchTab(tabName: string | undefined) {
    htmlElements('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset["tab"] === tabName));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `panel-${tabName}`));
    clearMessage();
  }

  htmlElements('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset["tab"]));
  });

  requiredElement("#forgot-password-link", "a").addEventListener('click', (e) => {
    e.preventDefault();
    switchTab('forgot');
  });

  requiredElement("#consent-approve", "button").addEventListener('click', () => {
    void submitConsent('approve');
  });
  requiredElement("#consent-deny", "button").addEventListener('click', () => {
    void submitConsent('deny');
  });

  function switchSignInMethod(method: 'password' | 'magic_link' | 'phone_otp') {
    activeSignInMethod = method;
    htmlElements('.method-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset['signinMethod'] === method);
    });
    requiredElement("#login-form", "form").hidden = method !== 'password';
    requiredElement("#magic-link-form", "form").hidden = method !== 'magic_link';
    requiredElement("#phone-otp-form", "form").hidden = method !== 'phone_otp';
    clearMessage();
  }

  function applySignInMethods(methods: string[] | undefined) {
    const list = Array.isArray(methods) ? methods : [];
    const enablePassword = list.length === 0 || list.some((m) => ['password', 'email', 'email_password'].includes(m));
    const enableMagicLink = list.includes('magic_link');
    const enablePhoneOtp = list.includes('phone_otp');

    const passwordBtn = requiredElement("#method-tab-password", "button");
    const magicBtn = requiredElement("#method-tab-magic-link", "button");
    const phoneBtn = requiredElement("#method-tab-phone-otp", "button");
    passwordBtn.hidden = !enablePassword;
    magicBtn.hidden = !enableMagicLink;
    phoneBtn.hidden = !enablePhoneOtp;

    const enabledCount = [enablePassword, enableMagicLink, enablePhoneOtp].filter(Boolean).length;
    requiredElement("#signin-method-tabs", "div").hidden = enabledCount <= 1;

    if (enablePassword) switchSignInMethod('password');
    else if (enableMagicLink) switchSignInMethod('magic_link');
    else if (enablePhoneOtp) switchSignInMethod('phone_otp');
    else switchSignInMethod('password');
  }

  htmlElements('.method-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset['signinMethod'];
      if (m === 'password' || m === 'magic_link' || m === 'phone_otp') {
        switchSignInMethod(m);
      }
    });
  });

  requiredElement("#sso-domain-btn", "button").addEventListener('click', () => {
    if (matchedEnterpriseSso) startConnectorAuthorization(matchedEnterpriseSso.connector_id);
  });

  // ─── Social login ────────────────────────────────────────────────
  function renderSocialButtons(connectors: PublicSignInConnector[]) {
    renderSocialButtonsDom(
      requiredElement("#social-section", "div"),
      requiredElement("#social-divider", "div"),
      connectors,
      (connector) => startConnectorAuthorization(connector.id),
    );
  }

  function renderBrandIllustration(content: unknown) {
    renderBrandIllustrationDom(requiredElement("#brand-illustration", "div"), content);
  }

  function renderBrandingContent(content: unknown) {
    renderBrandIllustration(content);
    const container = requiredElement("#custom-content", "div");
    container.replaceChildren();
    renderFeatureCards(container, normalizeContentItems(content));
  }

  // ─── Load phrases from API ────────────────────────────────────────
  async function loadPhrases(locale: string) {
    try {
      const res = await fetch(`${publicApiBase()}/phrases/${encodeURIComponent(locale)}`);
      if (!res.ok) return;
      const data = await readContract(res, sdkEndpoints.getPublicPhrases.result);
      if (data && data.phrases && typeof data.phrases === 'object' && Object.keys(data.phrases).length > 0) {
        phraseOverrides[locale] = phraseStrings(data.phrases);
      }
    } catch (error) {
      console.warn('Failed to load localized sign-in phrases', error);
    }
  }

  // ─── Load experience (branding + connectors + custom content) ───────────
  async function loadExperience() {
    const resolveParams = new URLSearchParams();
    if (authorizationId) resolveParams.set('authorization_id', authorizationId);
    if (requestedOrganizationId) resolveParams.set('organization_id', requestedOrganizationId);
    const qs = resolveParams.toString();
    const url = qs
      ? `${publicApiBase()}/sign-in-experience/resolve?${qs}`
      : `${publicApiBase()}/sign-in-experience/resolve`;
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        if (res.status >= 500) {
          showServiceFailure(() => init());
          return;
        }
        setMessage('error', authorizationId ? t('authorizationUnavailable') : t('passwordPolicyUnavailable'));
        return;
      }
      const experience = await readContract(res, sdkEndpoints.resolvePublicSignInExperience.result);
      if (!applyPasswordPolicy(experience.password_policy)) {
        setMessage('error', t('passwordPolicyUnavailable'));
        return;
      }
      defaultEmailDomain = experience.default_email_domain;
      enterpriseSsoDomains = experience.enterprise_sso_domains || [];
      configuredProfileFields = experience.profile_fields || [];
      configuredLegal = experience.legal;
      organizationMfaRequired = experience.organization_mfa_required === true;
      applySignInMethods(experience.sign_in_methods);
      renderCustomProfileFieldsDom(requiredElement("#signup-custom-fields", "div"), configuredProfileFields);
      renderLegalLinksDom(
        requiredElement("#legal-links", "div"),
        requiredElement("#signup-legal-agree-row", "label"),
        requiredElement("#signup-legal-agree-text", "span"),
        configuredLegal,
        t,
      );
      loadAndRenderCaptcha(experience.captcha);
      syncEmailDomainHint();
      const branding = experience.branding || {};

      // Branding
      if (branding.page_title) {
        hasCustomPageTitle = true;
        systemName = branding.page_title;
        document.title = branding.page_title;
        requiredElement("#title", "h1").textContent = branding.page_title;
        requiredElement("#footer", "div").textContent = renderFooter();
      }
      if (branding.description && branding.description.trim()) {
        const intro = requiredElement("#intro", "p");
        intro.textContent = branding.description.trim();
        intro.style.display = 'block';
      }
      applyResolvedVisualTheme(experience, ({ logoUrl, primaryColor }) => {
        if (primaryColor) {
          document.documentElement.style.setProperty('--primary', primaryColor);
        }
        if (logoUrl) {
          const logo = requiredElement("#logo", "img");
          logo.src = logoUrl;
          logo.style.display = 'block';
          requiredElement("#brand-mark", "div").style.display = 'none';
        }
      });
      if (branding.favicon_url) {
        const icon = document.createElement('link');
        icon.rel = 'icon';
        icon.href = branding.favicon_url;
        document.head.appendChild(icon);
      }
      if (branding.background_url) {
        document.body.classList.add('has-bg');
        document.body.style.backgroundImage = `url("${branding.background_url}")`;
      }
      if (branding.button_label) {
        hasCustomButtonLabel = true;
        requiredElement("#submit", "button").textContent = branding.button_label;
      }
      if (branding.custom_css) {
        requiredElement("#custom-style", "style").textContent = branding.custom_css;
      }

      renderBrandingContent(branding.content);

      // Social connectors
      if (experience.connectors && experience.connectors.length > 0) {
        renderSocialButtons(experience.connectors);
      }

      // Sign-up enabled
      if (experience.sign_up_enabled === true || experience.sign_up_enabled === undefined) {
        signUpEnabled = true;
        requiredElement("#tab-signup", "button").style.display = '';
        requiredElement("#signup-submit", "button").disabled = false;
      }

      // Forgot password link always visible (GoTrue supports it)
      requiredElement("#forgot-password-link", "a").style.display = '';
      requiredElement("#tab-forgot", "button").style.display = '';
    } catch (error) {
      if (isServiceFailure(error)) {
        showServiceFailure(() => init());
        return;
      }
      setMessage('error', authorizationId ? t('authorizationUnavailable') : t('passwordPolicyUnavailable'));
    }
  }

  // ─── Sign In ──────────────────────────────────────────────────────
  requiredElement('#email', 'input').addEventListener('input', syncEmailDomainHint);
  requiredElement('#email', 'input').addEventListener('change', syncEmailDomainHint);
  requiredElement("#login-form", "form").addEventListener('submit', async (event) => {
    event.preventDefault();
    if (authorizationUnavailable) {
      setMessage('error', t('authorizationRestart'));
      return;
    }
    const emailInput = requiredElement("#email", "input");
    const passwordInput = requiredElement("#password", "input");
    const address = normalizeEmailInput(emailInput.value);
    const password = passwordInput.value;
    emailInput.value = address;
    syncEmailDomainHint();
    if (!address) {
      setMessage('error', t('emailRequired'));
      emailInput.focus();
      return;
    }
    const email = defaultEmailDomain && !address.includes('@') ? `${address}@${defaultEmailDomain}` : address;
    if (!isValidEmail(email)) {
      setMessage('error', t('emailInvalid'));
      emailInput.focus();
      return;
    }
    if (!password) {
      setMessage('error', t('passwordRequired'));
      passwordInput.focus();
      return;
    }
    const token = requireCaptchaToken();
    if (token === null) return;
    const button = requiredElement("#submit", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('signingIn');
    try {
      if (!hostedAuth) {
        throw new Error(t('hostedAuthUnavailable'));
      }
      const { data, error } = token
        ? await hostedAuth.signInWithPassword({ email, password, options: { captchaToken: token } })
        : await hostedAuth.signInWithPassword({ email, password });
      if (error) {
        resetCaptchaWidget();
        if (isServiceFailure(error)) {
          showServiceFailure(async () => { window.location.reload(); });
          return;
        }
        setMessage('error', loginResponseMessage(error));
        return;
      }
      const session = data && data.session;
      if (!session || !session.access_token) {
        setMessage('error', t('loginFailed'));
        return;
      }
      await continueAuthorization(session.access_token);
    } catch (error) {
      resetCaptchaWidget();
      if (isServiceFailure(error)) {
        showServiceFailure(async () => { window.location.reload(); });
        return;
      }
      setMessage('error', responseMessage(error, t('networkError')));
    } finally {
      button.textContent = originalText;
      updateAuthorizationControls();
    }
  });

  // ─── Magic Link & Email OTP ───────────────────────────────────────
  requiredElement("#magic-link-form", "form").addEventListener('submit', async (event) => {
    event.preventDefault();
    const emailInput = requiredElement("#magic-email", "input");
    const address = normalizeEmailInput(emailInput.value);
    const email = defaultEmailDomain && !address.includes('@') ? `${address}@${defaultEmailDomain}` : address;
    if (!address || !isValidEmail(email)) {
      setMessage('error', address ? t('emailInvalid') : t('emailRequired'));
      emailInput.focus();
      return;
    }
    const token = requireCaptchaToken();
    if (token === null) return;
    const button = requiredElement("#magic-send-btn", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('sendingOtp');
    try {
      if (!hostedAuth) throw new Error(t('hostedAuthUnavailable'));
      const redirectUrl = new URL(window.location.href);
      const { error } = await hostedAuth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: redirectUrl.toString(),
          ...(token ? { captchaToken: token } : {}),
        },
      });
      if (error) {
        resetCaptchaWidget();
        setMessage('error', responseMessage(error, t('loginFailed')));
        return;
      }
      resetCaptchaWidget();
      requiredElement("#magic-otp-group", "div").hidden = false;
      setMessage('ok', t('magicLinkSent'));
    } catch (error) {
      resetCaptchaWidget();
      setMessage('error', responseMessage(error, t('networkError')));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  requiredElement("#magic-verify-btn", "button").addEventListener('click', async () => {
    const address = normalizeEmailInput(requiredElement("#magic-email", "input").value);
    const email = defaultEmailDomain && !address.includes('@') ? `${address}@${defaultEmailDomain}` : address;
    const code = requiredElement("#magic-otp-code", "input").value.trim();
    if (!code) {
      setMessage('error', t('otpCodeRequired'));
      return;
    }
    const button = requiredElement("#magic-verify-btn", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('verifyingOtp');
    try {
      if (!hostedAuth) throw new Error(t('hostedAuthUnavailable'));
      const { data, error } = await hostedAuth.verifyOtp({ email, token: code, type: 'email' });
      if (error || !data.session?.access_token) {
        setMessage('error', responseMessage(error, t('loginFailed')));
        return;
      }
      await continueAuthorization(data.session.access_token);
    } catch (error) {
      setMessage('error', responseMessage(error, t('networkError')));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  // ─── Phone OTP ────────────────────────────────────────────────────
  requiredElement("#phone-otp-form", "form").addEventListener('submit', async (event) => {
    event.preventDefault();
    const phoneInput = requiredElement("#phone-input", "input");
    const phone = phoneInput.value.trim();
    if (!phone) {
      setMessage('error', t('phoneRequired'));
      phoneInput.focus();
      return;
    }
    const token = requireCaptchaToken();
    if (token === null) return;
    const button = requiredElement("#phone-send-btn", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('sendingOtp');
    try {
      if (!hostedAuth) throw new Error(t('hostedAuthUnavailable'));
      const { error } = await hostedAuth.signInWithOtp({
        phone,
        options: { ...(token ? { captchaToken: token } : {}) },
      });
      if (error) {
        resetCaptchaWidget();
        setMessage('error', responseMessage(error, t('loginFailed')));
        return;
      }
      resetCaptchaWidget();
      requiredElement("#phone-otp-group", "div").hidden = false;
      setMessage('ok', t('smsOtpSent'));
    } catch (error) {
      resetCaptchaWidget();
      setMessage('error', responseMessage(error, t('networkError')));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  requiredElement("#phone-verify-btn", "button").addEventListener('click', async () => {
    const phone = requiredElement("#phone-input", "input").value.trim();
    const code = requiredElement("#phone-otp-code", "input").value.trim();
    if (!code) {
      setMessage('error', t('otpCodeRequired'));
      return;
    }
    const button = requiredElement("#phone-verify-btn", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('verifyingOtp');
    try {
      if (!hostedAuth) throw new Error(t('hostedAuthUnavailable'));
      const { data, error } = await hostedAuth.verifyOtp({ phone, token: code, type: 'sms' });
      if (error || !data.session?.access_token) {
        setMessage('error', responseMessage(error, t('loginFailed')));
        return;
      }
      await continueAuthorization(data.session.access_token);
    } catch (error) {
      setMessage('error', responseMessage(error, t('networkError')));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  // ─── MFA Challenge ────────────────────────────────────────────────
  requiredElement("#mfa-challenge-form", "form").addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = requiredElement("#mfa-code", "input").value.trim();
    if (!code) {
      setMessage('error', t('otpCodeRequired'));
      return;
    }
    const button = requiredElement("#mfa-submit", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('mfaVerifying');
    try {
      if (!hostedAuth?.mfa) throw new Error(t('hostedAuthUnavailable'));
      const { error } = await hostedAuth.mfa.verify({
        factorId: pendingMfaFactorId,
        challengeId: pendingMfaChallengeId,
        code,
      });
      if (error) {
        setMessage('error', responseMessage(error, t('mfaFailed')));
        return;
      }
      const { data: sessionData, error: sessionError } = await hostedAuth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        setMessage('error', t('loginFailed'));
        return;
      }
      requiredElement("#mfa-challenge-panel", "section").hidden = true;
      await finalizeAuthentication(sessionData.session.access_token);
    } catch (error) {
      setMessage('error', responseMessage(error, t('mfaFailed')));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  requiredElement("#mfa-cancel", "button").addEventListener('click', async () => {
    if (hostedAuth) {
      await hostedAuth.signOut({ scope: 'local' }).catch(() => {});
    }
    window.location.reload();
  });

  // ─── Sign Up ──────────────────────────────────────────────────────
  function syncSignupPasswordStrength() {
    const strengthBox = typeof document !== 'undefined' && typeof document.getElementById === 'function'
      ? document.getElementById('signup-password-strength')
      : null;
    const signupEmailEl = typeof document !== 'undefined' && typeof document.getElementById === 'function'
      ? (document.getElementById('signup-email') as HTMLInputElement | null)
      : null;
    const signupPasswordEl = typeof document !== 'undefined' && typeof document.getElementById === 'function'
      ? (document.getElementById('signup-password') as HTMLInputElement | null)
      : null;
    renderPasswordStrengthDom(
      strengthBox,
      signupPasswordEl?.value || '',
      passwordPolicy,
      { email: signupEmailEl?.value || '' },
      {
        labelWeak: t('strengthWeak'),
        labelFair: t('strengthFair'),
        labelGood: t('strengthGood'),
        labelStrong: t('strengthStrong'),
        ruleMinLength: t('passwordMinimum'),
        ruleUppercase: t('passwordUppercase'),
        ruleLowercase: t('passwordLowercase'),
        ruleNumber: t('passwordNumber'),
        ruleSymbol: t('passwordSymbol'),
        ruleNoPersonalInfo: t('ruleNoPersonalInfo'),
        ruleNotCommonWeak: t('ruleNotCommonWeak'),
      },
    );
  }
  const signupPwNode = typeof document !== 'undefined' && typeof document.getElementById === 'function'
    ? document.getElementById('signup-password')
    : null;
  if (signupPwNode && typeof signupPwNode.addEventListener === 'function') {
    signupPwNode.addEventListener('input', syncSignupPasswordStrength);
  }
  const signupEmailNode = typeof document !== 'undefined' && typeof document.getElementById === 'function'
    ? document.getElementById('signup-email')
    : null;
  if (signupEmailNode && typeof signupEmailNode.addEventListener === 'function') {
    signupEmailNode.addEventListener('input', syncSignupPasswordStrength);
  }

  requiredElement("#signup-form", "form").addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = requiredElement("#signup-submit", "button");
    const password = requiredElement("#signup-password", "input").value;
    if (!signUpEnabled || !passwordPolicy) {
      setMessage('error', t('passwordPolicyUnavailable'));
      return;
    }
    const policyError = passwordPolicyError(password);
    if (policyError) {
      setMessage('error', policyError);
      return;
    }
    const profileResult = collectCustomProfileFieldsDom(
      requiredElement("#signup-custom-fields", "div"),
      configuredProfileFields,
      t,
    );
    if (profileResult.error) {
      setMessage('error', profileResult.error);
      return;
    }
    if (configuredLegal?.require_agreement === true && !requiredElement("#signup-legal-agree", "input").checked) {
      setMessage('error', t('legalAgreementRequired'));
      return;
    }
    const token = requireCaptchaToken();
    if (token === null) return;
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('signingUp');
    try {
      const hasCustomData = Object.keys(profileResult.values).length > 0;
      const res = await fetch('/auth/v1/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(decodeSchema(SignupInputSchema, {
          email: requiredElement("#signup-email", "input").value,
          password,
          ...(hasCustomData ? { data: profileResult.values } : {}),
          ...(token ? { gotrue_meta_security: { captcha_token: token } } : {}),
        })),
      });
      if (!res.ok) {
        resetCaptchaWidget();
        const data: unknown = await res.json().catch(() => null);
        setMessage('error', responseMessage(data, t('signUpFailed')));
        return;
      }
      await readContract(res, SignupResultSchema);
      resetCaptchaWidget();
      setMessage('ok', t('signUpSuccess'));
      // Switch to sign-in tab after successful sign-up
      setTimeout(() => {
        switchTab('signin');
        requiredElement("#email", "input").value = requiredElement("#signup-email", "input").value;
        syncEmailDomainHint();
      }, 1500);
    } catch {
      resetCaptchaWidget();
      setMessage('error', t('networkError'));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  // ─── Forgot Password ──────────────────────────────────────────────
  requiredElement("#forgot-form", "form").addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = requireCaptchaToken();
    if (token === null) return;
    const button = requiredElement("#forgot-submit", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('sendingReset');
    try {
      const res = await fetch('/auth/v1/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(decodeSchema(RecoverInputSchema, {
          email: requiredElement("#forgot-email", "input").value,
          ...(token ? { gotrue_meta_security: { captcha_token: token } } : {}),
        })),
      });
      if (!res.ok) {
        resetCaptchaWidget();
        const data: unknown = await res.json().catch(() => null);
        setMessage('error', responseMessage(data, t('forgotFailed')));
        return;
      }
      await readContract(res, RecoverResultSchema);
      resetCaptchaWidget();
      setMessage('ok', t('forgotSuccess'));
    } catch {
      resetCaptchaWidget();
      setMessage('error', t('networkError'));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  // ─── Language switch ──────────────────────────────────────────────
  requiredElement("#language", "select").addEventListener('change', async () => {
    const locale = requiredElement("#language", "select").value;
    await loadPhrases(locale);
    applyLocale(locale, true);
  });

  // ─── Init ─────────────────────────────────────────────────────────
  async function init() {
    await loadPhrases(currentLocale);
    applyLocale(currentLocale);
    await loadExperience();
    if (forceLogin && hostedAuth) {
      const { error } = await hostedAuth.signOut({ scope: 'local' });
      const sessionAlreadyMissing = error && (error.status === 401 || error.name === 'AuthSessionMissingError');
      if (error && !sessionAlreadyMissing) {
        setMessage('error', responseMessage(error, t('networkError')));
      }
      return;
    }
    if (authorizationId && hostedAuth) {
      try {
        const magicLinkSession = await hostedAuth.consumeMagicLinkSessionFromUrl();
        if (magicLinkSession && magicLinkSession.access_token) {
          await continueAuthorization(magicLinkSession.access_token);
          return;
        }
      } catch (error) {
        setMessage('error', responseMessage(error, t('loginFailed')));
        return;
      }
      const { data, error } = await hostedAuth.getSession();
      if (!error && data && data.session && data.session.access_token) {
        await continueAuthorization(data.session.access_token);
      }
    }
  }
  void init().catch((error: unknown) => {
    if (isServiceFailure(error)) {
      showServiceFailure(() => init());
      return;
    }
    setMessage('error', responseMessage(error, t('authorizationFailed')));
  });
