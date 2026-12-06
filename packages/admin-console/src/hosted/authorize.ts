import { requiredElement, htmlElements } from "./dom.js";
import {
  parsePasswordPolicy, type PasswordPolicy, sdkEndpoints, readContract, decodeSchema, phraseStrings,
  AuthorizationSchema, type Authorization, type AuthorizationDetails, ConsentInputSchema,
  SignupInputSchema, SignupResultSchema, RecoverInputSchema, RecoverResultSchema,
} from './contracts.js';
import type { PublicSignInConnector } from '@supauth/shared';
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
  passwordPolicyRequirementsList,
  passwordPolicyValidationError,
  renderBrandIllustrationDom,
  renderFeatureCards,
  renderSocialButtonsDom,
} from './authorize-render.js';
import { normalizeContentItems } from './authorize-helpers.js';

  const hostedAuth = window.SupaOAuthHostedAuth;
  const params = new URLSearchParams(window.location.search);
  const authorizationId = params.get('authorization_id') || '';
  const forceLogin = (params.get('prompt') || '').split(/\s+/).includes('login');
  let authorizationAccessToken = '';
  let authorizationUnavailable = false;
  let serviceFailureActive = false;
  let hasCustomPageTitle = false;
  let hasCustomButtonLabel = false;
  let signUpEnabled = false;
  let passwordPolicy: PasswordPolicy | null = null;
  let defaultEmailDomain: string | undefined;
  let systemName = 'SupaOAuth';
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
    requiredElement("#or-text", "span").textContent = t('or');
    requiredElement("#consent-title", "h2").textContent = t('consentTitle');
    requiredElement("#consent-description", "p").textContent = t('consentDescription');
    requiredElement("#consent-scopes-label", "p").textContent = t('consentScopes');
    requiredElement("#consent-approve", "button").textContent = t('approve');
    requiredElement("#consent-deny", "button").textContent = t('deny');
    requiredElement("#footer", "div").textContent = renderFooter();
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

  function syncEmailDomainHint() {
    const input = requiredElement('#email', 'input');
    const hint = requiredElement('#login-email-domain', 'span');
    const explicitEmail = normalizeEmailInput(input.value).includes('@');
    hint.hidden = !defaultEmailDomain;
    hint.style.visibility = explicitEmail ? 'hidden' : '';
    hint.textContent = defaultEmailDomain ? `@${defaultEmailDomain}` : '';
    if (defaultEmailDomain && !explicitEmail) input.setAttribute('aria-describedby', hint.id);
    else input.removeAttribute('aria-describedby');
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

    const scopeList = requiredElement("#consent-scopes", "ul");
    scopeList.replaceChildren();
    for (const scope of scopeNames(authorization.scope)) {
      const scopeItem = document.createElement('li');
      scopeItem.textContent = scope;
      scopeList.appendChild(scopeItem);
    }
    requiredElement("#consent-panel", "section").hidden = false;
    clearMessage();
  }

  async function continueAuthorization(accessToken: string) {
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

  // ─── Social login ────────────────────────────────────────────────
  function renderSocialButtons(connectors: PublicSignInConnector[]) {
    renderSocialButtonsDom(
      requiredElement("#social-section", "div"),
      requiredElement("#social-divider", "div"),
      connectors,
      (connector) => {
        const url = new URL(`${publicApiBase()}/connectors/${encodeURIComponent(connector.id)}/authorize`, window.location.origin);
        // Forward current OAuth params so the flow continues after social login
        const forward = ['client_id', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'nonce', 'resource'];
        for (const parameterName of forward) {
          const val = params.get(parameterName);
          if (val) url.searchParams.set(parameterName, val);
        }
        if (authorizationId) url.searchParams.set('authorization_id', authorizationId);
        window.location.href = url.toString();
      },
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
    const url = authorizationId
      ? `${publicApiBase()}/sign-in-experience/resolve?authorization_id=${encodeURIComponent(authorizationId)}`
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
      if (branding.primary_color) {
        document.documentElement.style.setProperty('--primary', branding.primary_color);
      }
      if (branding.logo_url) {
        const logo = requiredElement("#logo", "img");
        logo.src = branding.logo_url;
        logo.style.display = 'block';
        requiredElement("#brand-mark", "div").style.display = 'none';
      }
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
    const button = requiredElement("#submit", "button");
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('signingIn');
    try {
      if (!hostedAuth) {
        throw new Error(t('hostedAuthUnavailable'));
      }
      const { data, error } = await hostedAuth.signInWithPassword({ email, password });
      if (error) {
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

  // ─── Sign Up ──────────────────────────────────────────────────────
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
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = t('signingUp');
    try {
      const res = await fetch('/auth/v1/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(decodeSchema(SignupInputSchema, {
          email: requiredElement("#signup-email", "input").value,
          password,
        })),
      });
      if (!res.ok) {
        const data: unknown = await res.json().catch(() => null);
        setMessage('error', responseMessage(data, t('signUpFailed')));
        return;
      }
      await readContract(res, SignupResultSchema);
      setMessage('ok', t('signUpSuccess'));
      // Switch to sign-in tab after successful sign-up
      setTimeout(() => {
        switchTab('signin');
        requiredElement("#email", "input").value = requiredElement("#signup-email", "input").value;
        syncEmailDomainHint();
      }, 1500);
    } catch {
      setMessage('error', t('networkError'));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  // ─── Forgot Password ──────────────────────────────────────────────
  requiredElement("#forgot-form", "form").addEventListener('submit', async (event) => {
    event.preventDefault();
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
        })),
      });
      if (!res.ok) {
        const data: unknown = await res.json().catch(() => null);
        setMessage('error', responseMessage(data, t('forgotFailed')));
        return;
      }
      await readContract(res, RecoverResultSchema);
      setMessage('ok', t('forgotSuccess'));
    } catch {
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
