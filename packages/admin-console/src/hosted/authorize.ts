import { requiredElement, htmlElements, errorRecord } from "./dom.js";
import {
  parsePasswordPolicy, type PasswordPolicy, sdkEndpoints, readContract, decodeSchema, phraseStrings,
  AuthorizationSchema, type Authorization, type AuthorizationDetails, ConsentInputSchema,
  SignupInputSchema, SignupResultSchema, RecoverInputSchema, RecoverResultSchema,
} from './contracts.js';
import type { PublicSignInConnector } from '@supauth/shared';
import {
  PASSWORD_POLICY_SYMBOLS,
  apiErrorCode,
  createApiError,
  defaultMessages,
  featureIcons,
  isInvalidCredentials,
  isServiceFailure,
  isValidEmail,
  normalizeContentItems,
  normalizeEmailInput,
  normalizeIllustration,
  normalizeLocale,
  publicApiBase,
  responseMessage,
  safeRedirectUrl,
} from './authorize-helpers.js';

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

  function passwordPolicyRequirements(policy: PasswordPolicy) {
    const requirements = [t('passwordMinimum').replace('{min}', String(policy.min_length))];
    if (policy.require_uppercase) requirements.push(t('passwordUppercase'));
    if (policy.require_lowercase) requirements.push(t('passwordLowercase'));
    if (policy.require_numbers) requirements.push(t('passwordNumber'));
    if (policy.require_symbols) requirements.push(t('passwordSymbol'));
    return requirements;
  }

  function renderPasswordPolicyHint() {
    const hint = requiredElement("#signup-password-hint", "p");
    hint.textContent = passwordPolicy ? passwordPolicyRequirements(passwordPolicy).join(' · ') : '';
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
    if (!passwordPolicy) return t('passwordPolicyUnavailable');
    const requirements = passwordPolicyRequirements(passwordPolicy);
    if (password.length < passwordPolicy.min_length) return requirements[0] ?? t('passwordPolicyUnavailable');
    if (passwordPolicy.require_uppercase && !/[A-Z]/.test(password)) return t('passwordUppercase');
    if (passwordPolicy.require_lowercase && !/[a-z]/.test(password)) return t('passwordLowercase');
    if (passwordPolicy.require_numbers && !/[0-9]/.test(password)) return t('passwordNumber');
    if (passwordPolicy.require_symbols && !Array.from(password).some((character) => PASSWORD_POLICY_SYMBOLS.includes(character))) {
      return t('passwordSymbol');
    }
    return '';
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
    if (!connectors || !connectors.length) return;
    const section = requiredElement("#social-section", "div");
    const divider = requiredElement("#social-divider", "div");
    const icons: Record<string, string> = {
      google: '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 019.5 24c0-1.59.28-3.14.78-4.59l-7.98-6.19A23.9 23.9 0 000 24c0 3.77.9 7.34 2.56 10.53l7.97-5.94z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 5.94C6.51 42.62 14.62 48 24 48z"/></svg>',
      github: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>',
    };

    for (const c of connectors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'social-btn';
      const icon = icons[c.id] || '';
      if (icon) btn.insertAdjacentHTML('afterbegin', icon);
      const connectorLabel = document.createElement('span');
      connectorLabel.textContent = String(c.name || c.id || 'SSO');
      btn.appendChild(connectorLabel);
      btn.addEventListener('click', () => {
        const url = new URL(`${publicApiBase()}/connectors/${encodeURIComponent(c.id)}/authorize`, window.location.origin);
        // Forward current OAuth params so the flow continues after social login
        const forward = ['client_id', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'nonce', 'resource'];
        for (const p of forward) {
          const val = params.get(p);
          if (val) url.searchParams.set(p, val);
        }
        if (authorizationId) url.searchParams.set('authorization_id', authorizationId);
        window.location.href = url.toString();
      });
      section.appendChild(btn);
    }
    section.style.display = 'flex';
    divider.style.display = 'flex';
  }

  function renderFeatureCards(container: HTMLElement, items: unknown[]) {
    const grid = document.createElement('div');
    grid.className = 'feature-grid';
    items.slice(0, 8).forEach((value) => {
      const item = errorRecord(value);
      const title = String(item["title"] || item["name"] || '').trim();
      const desc = String(item["desc"] || item["description"] || '').trim();
      if (!title && !desc) return;

      const card = document.createElement('div');
      card.className = 'feature-card';

      const icon = document.createElement('span');
      icon.className = 'feature-icon';
      const iconName = String(item["icon"] || 'shield').trim();
      icon.innerHTML = featureIcons[iconName] || featureIcons["shield"] || '';

      const text = document.createElement('span');
      text.className = 'feature-text';
      const titleEl = document.createElement('strong');
      titleEl.className = 'feature-title';
      titleEl.textContent = title;
      const descEl = document.createElement('span');
      descEl.className = 'feature-desc';
      descEl.textContent = desc;

      text.appendChild(titleEl);
      if (desc) text.appendChild(descEl);
      card.appendChild(icon);
      card.appendChild(text);
      grid.appendChild(card);
    });
    if (grid.childElementCount) container.appendChild(grid);
  }

  function renderBrandingContent(content: unknown) {
    renderBrandIllustration(content);
    const container = requiredElement("#custom-content", "div");
    container.replaceChildren();
    renderFeatureCards(container, normalizeContentItems(content));
  }

  function renderBrandIllustration(content: unknown) {
    const container = requiredElement("#brand-illustration", "div");
    const illustration = normalizeIllustration(content);
    container.replaceChildren();
    if (!illustration) {
      container.style.display = 'none';
      return;
    }
    container.innerHTML = illustration;
    container.style.display = 'block';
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
        throw new Error('登录组件加载失败，请刷新页面后重试。');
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
  requiredElement("#language", "select").addEventListener('change', async (event) => {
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
