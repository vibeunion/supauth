import { requiredElement, htmlElements, errorRecord, textValue } from "./dom.js";
import {
  sdkEndpoints, readContract, decodeSchema, AccountConfigSchema, AccountConfigResponseSchema,
  accountResponses, validateAccountRequest, type AccountConfig, type AccountItem, type ProviderLinking,
  type Branding, type AccountUser, type Enrollment,
} from './contracts.js';
import type { Static, TSchema } from '@supauth/shared';
import type { HostedAuthChangeEvent as AuthChangeEvent, HostedSession as Session } from './session-client.js';
import {
  AccountRequestError,
  accountBffErrorCode,
  accountRequestHeaders,
  authErrorEndsSession,
  itemId,
  providerAuthorizationRedirect,
  readableError,
  sanitizedDeleteAccountConfig,
  type AccountModule,
} from './account-helpers.js';
import {
  applyAccountBrandingDom,
  displayAccountUserDom,
  renderAccountModuleFailure,
  renderAccountModuleList,
  resetTotpEnrollmentDom,
  showTotpEnrollmentDom,
} from './account-render.js';
import { detectHostedLocale, HOSTED_LOCALE_STORAGE_KEY, normalizeHostedLocale } from './locale.js';
import { applyInitialAccountLocaleDom, createAccountTranslator, type AccountMessageKey } from './account-messages.js';
import { applyResolvedVisualTheme } from './theme-and-strength.js';

let currentLocale = detectHostedLocale('zh-CN');
let t = createAccountTranslator(currentLocale);
applyInitialAccountLocaleDom(currentLocale);

const apiBase = (window.__SUPAOAUTH_PUBLIC_API_BASE__ || '/v1/public').replace(/\/$/, '');
const hostedAuth = window.SupaOAuthHostedAuth;
const brand = requiredElement('#brand', 'section');
const brandMark = requiredElement("#brand-mark", "div");
const logo = requiredElement("#logo", "img");
const title = requiredElement("#account-title", "h1");
const lead = requiredElement("#account-lead", "p");
const loadAccountButton = requiredElement("#load-account", "button");
const logoutButtons = htmlElements('[data-logout-scope]');
const accountStatusNote = requiredElement("#account-status-note", "span");
const message = requiredElement("#account-message", "div");
const profileDetails = requiredElement("#profile-details", "div");
const profileForm = requiredElement("#profile-form", "form");
const profileEmail = requiredElement("#profile-email", "span");
const profilePhone = requiredElement("#profile-phone", "span");
const profileId = requiredElement("#profile-id", "span");
const profileName = requiredElement("#profile-name", "span");
const profileNameInput = requiredElement("#profile-name-input", "input");
const customProfileDetails = document.getElementById("custom-profile-details");
const customProfileInputs = document.getElementById("custom-profile-inputs");
const moduleGrid = requiredElement("#module-grid", "div");
const accountPanel = requiredElement("#account-panel", "section");
const accountSectionGrid = requiredElement('.account-section-grid', 'section');
const grantsList = requiredElement("#grants-list", "ul");
const identitiesList = requiredElement("#identities-list", "ul");
const identityLinkForm = requiredElement("#identity-link-form", "form");
const identityLinkProvider = requiredElement("#identity-link-provider", "select");
const mfaList = requiredElement("#mfa-list", "ul");
const startTotpEnrollButton = requiredElement("#start-totp-enroll", "button");
const totpEnroll = requiredElement("#totp-enroll", "div");
const totpQr = requiredElement("#totp-qr", "img");
const totpUri = requiredElement("#totp-uri", "div");
const totpOtpauth = requiredElement("#totp-otpauth", "a");
const totpFriendlyNameInput = requiredElement("#totp-friendly-name", "input");
const totpSecretWrap = requiredElement("#totp-secret-wrap", "div");
const totpSecret = requiredElement("#totp-secret", "code");
const totpCopySecretButton = requiredElement("#totp-copy-secret", "button");
const totpCancelEnrollButton = requiredElement("#totp-cancel-enroll", "button");
const startTotpEnrollHint = requiredElement("#start-totp-enroll-hint", "p");
const totpVerifyForm = requiredElement("#totp-verify-form", "form");
const totpCodeInput = requiredElement("#totp-code", "input");
const emailForm = requiredElement("#email-form", "form");
const phoneForm = requiredElement("#phone-form", "form");
const emailInput = requiredElement("#email-input", "input");
const phoneInput = requiredElement("#phone-input", "input");
const deleteAccountForm = requiredElement("#delete-account-form", "form");
const deleteConfirmationInput = requiredElement("#delete-confirmation", "input");
const deleteAccountLinkWrap = requiredElement("#delete-account-link-wrap", "p");
const deleteAccountLink = requiredElement("#delete-account-link", "a");
let pendingTotpFactorId = '';
let loadedMfaItems: AccountItem[] = [];
let mfaTotpEnrollEnabled = true;
let accountConfigLoaded = false;
let loadedBranding: Branding | null = null;
let currentStatusKey: AccountMessageKey | null = null;
let accountConfig: AccountConfig = {
  enabled: false,
  profile: { edit_mode: 'read_only', fields: ['name', 'email', 'phone'] },
  security: {
    password_change: true,
    mfa: false,
    email_change: false,
    phone_change: false,
  },
  grants: { enabled: false },
  identities: { enabled: false },
  delete_account: { enabled: false, url: null },
};
let providerLinkingCapability: ProviderLinking = {
  available: false,
  providers: [],
  redirect_to: null,
};

function applyBranding(branding: Branding | null) {
  loadedBranding = branding;
  applyAccountBrandingDom(branding, {
    brand,
    lead,
    logo,
    brandMark,
    customStyle: requiredElement('#custom-style', 'style'),
  }, currentLocale);
}

function applyMfaEnrollAvailability() {
  startTotpEnrollButton.disabled = !mfaTotpEnrollEnabled;
  startTotpEnrollHint.hidden = mfaTotpEnrollEnabled;
  startTotpEnrollHint.textContent = mfaTotpEnrollEnabled ? '' : t('mfaEnrollDisabledHint');
}

function applyMfaExperience(mfa: { totp_enroll_enabled?: boolean } | null | undefined) {
  if (mfa && mfa.totp_enroll_enabled === false) mfaTotpEnrollEnabled = false;
  if (mfa && mfa.totp_enroll_enabled === true) mfaTotpEnrollEnabled = true;
  applyMfaEnrollAvailability();
}

function moduleEnabled(name: string | null) {
  if (name === 'profile') return accountConfig.profile && accountConfig.profile.edit_mode !== 'disabled';
  if (name === 'security') return accountConfig.security && accountConfig.security.password_change;
  if (name === 'grants') return accountConfig.grants && accountConfig.grants.enabled;
  if (name === 'identities') return accountConfig.identities && accountConfig.identities.enabled;
  if (name === 'mfa') return accountConfig.security && accountConfig.security.mfa;
  if (name === 'contact') return accountConfig.security && (accountConfig.security.email_change || accountConfig.security.phone_change);
  if (name === 'delete-account') return accountConfig.delete_account && accountConfig.delete_account.enabled;
  return true;
}

function applyProviderLinkingCapability(capability: ProviderLinking | undefined) {
  const capabilityPayload: Partial<ProviderLinking> = capability?.available === true ? capability : {};
  providerLinkingCapability = {
    available: capabilityPayload.available === true,
    providers: Array.isArray(capabilityPayload.providers)
      ? capabilityPayload.providers.filter((provider) => typeof provider === 'string')
      : [],
    redirect_to: typeof capabilityPayload.redirect_to === 'string' ? capabilityPayload.redirect_to : null,
  };
  identityLinkProvider.replaceChildren();
  for (const provider of providerLinkingCapability.providers) {
    const option = document.createElement('option');
    option.value = provider;
    option.textContent = provider;
    identityLinkProvider.appendChild(option);
  }
  identityLinkForm.hidden = !moduleEnabled('identities')
    || !providerLinkingCapability.available
    || providerLinkingCapability.providers.length === 0
    || !providerLinkingCapability.redirect_to;
}

function applyAccountConfig(config: unknown, capabilities: { provider_linking: ProviderLinking } | undefined) {
  const next = decodeSchema(AccountConfigSchema, config);
  const deleteAccount = sanitizedDeleteAccountConfig({
    ...accountConfig.delete_account,
    ...(next.delete_account || {}),
  });
  accountConfig = {
    ...accountConfig,
    ...next,
    profile: { ...accountConfig.profile, ...(next.profile || {}) },
    security: { ...accountConfig.security, ...(next.security || {}) },
    grants: { ...accountConfig.grants, ...(next.grants || {}) },
    identities: { ...accountConfig.identities, ...(next.identities || {}) },
    delete_account: deleteAccount,
  };
  if (!accountConfig.enabled) {
    accountPanel.hidden = true;
    accountSectionGrid.hidden = true;
    setMessage('error', t('centerDisabled'));
    return;
  }

  accountPanel.hidden = false;
  accountSectionGrid.hidden = false;
  applyProviderLinkingCapability(capabilities && capabilities.provider_linking);

  htmlElements('[data-section]').forEach((element) => {
    const section = element.getAttribute('data-section');
    element.hidden = !moduleEnabled(section);
  });
  htmlElements('[data-module]').forEach((element) => {
    const moduleName = element.getAttribute('data-module');
    element.hidden = !moduleEnabled(moduleName);
  });

  profileForm.hidden = !(accountConfig.profile && accountConfig.profile.edit_mode === 'editable');
  emailForm.hidden = !(accountConfig.security && accountConfig.security.email_change);
  phoneForm.hidden = !(accountConfig.security && accountConfig.security.phone_change);
  deleteAccountForm.hidden = !accountConfig.delete_account?.enabled || !!accountConfig.delete_account.url;
  if (accountConfig.delete_account && accountConfig.delete_account.url) {
    deleteAccountLink.href = accountConfig.delete_account.url;
    deleteAccountLinkWrap.hidden = false;
  } else {
    deleteAccountLink.removeAttribute('href');
    deleteAccountLinkWrap.hidden = true;
  }
  applyProfileFields();
}

function applyProfileFields() {
  const fields = new Set((accountConfig.profile && accountConfig.profile.fields) || ['name', 'email', 'phone']);
  fields.add('id');
  htmlElements('[data-profile-field]').forEach((element) => {
    element.hidden = !fields.has(element.getAttribute('data-profile-field') ?? '');
  });
}

async function loadAccountConfig() {
  accountConfigLoaded = false;
  try {
    const response = await fetch(`${apiBase}/account/config`, { credentials: 'include' });
    if (!response.ok) {
      setMessage('error', t('configLoadFailed'));
      return false;
    }
    const configResponse = await readContract(response, AccountConfigResponseSchema);
    if (!response.ok
      || !configResponse
      || !configResponse.config
      || typeof configResponse.config !== 'object'
      || Array.isArray(configResponse.config)) {
      setMessage('error', t('configLoadFailed'));
      return false;
    }
    applyAccountConfig(configResponse.config, configResponse.capabilities);
    accountConfigLoaded = true;
    return accountConfig.enabled;
  } catch {
    accountConfigLoaded = false;
    setMessage('error', t('configConnectFailed'));
    return false;
  }
}

function setMessage(type: string, text: string) {
  message.className = `message active ${type}`;
  message.textContent = text;
}

function clearMessage() {
  message.className = 'message';
  message.textContent = '';
}

function resetAccountView() {
  profileDetails.classList.remove('active');
  profileForm.classList.remove('active');
  moduleGrid.classList.remove('active');
  loadedMfaItems = [];
  resetTotpEnrollment();
}

function showSignedOutState() {
  currentStatusKey = 'signedOutNote';
  accountStatusNote.textContent = t('signedOutNote');
  setMessage('info', t('signInPrompt'));
}

function showLoadingState() {
  currentStatusKey = 'loadingNote';
  accountStatusNote.textContent = t('loadingNote');
}

function showLoadedState() {
  currentStatusKey = 'loadedNote';
  accountStatusNote.textContent = t('loadedNote');
}

function showPartiallyLoadedState() {
  currentStatusKey = 'partialLoadedNote';
  accountStatusNote.textContent = t('partialLoadedNote');
}

function displayUser(user: AccountUser) {
  displayAccountUserDom(user, accountConfig, {
    profileDetails,
    profileForm,
    profileEmail,
    profilePhone,
    profileId,
    profileName,
    profileNameInput,
    emailInput,
    phoneInput,
    moduleGrid,
    customProfileDetails,
    customProfileInputs,
  });
}

function resetTotpEnrollment() {
  pendingTotpFactorId = '';
  totpFriendlyNameInput.value = '';
  resetTotpEnrollmentDom({
    totpEnroll,
    totpQr,
    totpUri,
    totpCodeInput,
    totpOtpauth,
    totpSecretWrap,
    totpSecret,
  });
}

function showTotpEnrollment(enrollment: Enrollment) {
  pendingTotpFactorId = showTotpEnrollmentDom(enrollment, {
    totpEnroll,
    totpQr,
    totpUri,
    totpCodeInput,
    totpOtpauth,
    totpSecretWrap,
    totpSecret,
  });
}

async function discardPendingTotpEnrollment(): Promise<void> {
  const factorId = pendingTotpFactorId;
  resetTotpEnrollment();
  if (!factorId) return;
  try {
    await accountFetch(`/account/mfa/${encodeURIComponent(factorId)}`, accountResponses.mutation, {
      method: 'DELETE',
    });
  } catch {
    // Best-effort cleanup so abandoned unverified factors do not accumulate.
  }
}

function copyTextWithFeedback(button: HTMLButtonElement, text: string): Promise<void> {
  if (!text) return Promise.resolve();
  const clipboard = (typeof navigator !== 'undefined' && navigator.clipboard)
    || (typeof window !== 'undefined' && window.navigator && window.navigator.clipboard);
  if (!clipboard || typeof clipboard.writeText !== 'function') return Promise.resolve();
  return clipboard.writeText(text).then(() => {
    button.textContent = t('copied');
    if (typeof setTimeout === 'function') {
      setTimeout(() => {
        button.textContent = t('copy');
      }, 1500);
    }
  }).catch(() => {});
}

function endAccountSession() {
  resetAccountView();
  showSignedOutState();
}

async function bannedAccountResponseError(status: number) {
  let localCleanupFailed = false;
  try {
    const { error: signOutError } = await hostedAuth.signOut({ scope: 'local' });
    localCleanupFailed = !!signOutError;
  } catch {
    localCleanupFailed = true;
  } finally {
    endAccountSession();
  }
  const message = localCleanupFailed
    ? t('bannedCleanupFailed')
    : t('bannedSignedOut');
  return new AccountRequestError('user_banned', message, { sessionEnded: true, status });
}

async function accountResponseError(status: number, payload: unknown) {
  if (status === 401) {
    endAccountSession();
    return new AccountRequestError('session_expired', t('sessionExpired'), {
      sessionEnded: true,
      status,
    });
  }
  if (status === 403 && accountBffErrorCode(payload) === 'user_banned') {
    return bannedAccountResponseError(status);
  }
  const message = status >= 500 ? t('serviceUnavailable') : t('requestFailed');
  return new AccountRequestError('request_failed', message, { status });
}

function accountNetworkError(error: unknown) {
  if (authErrorEndsSession(error)) {
    endAccountSession();
    return new AccountRequestError('session_expired', t('sessionExpired'), {
      sessionEnded: true,
    });
  }
  const code = textValue(errorRecord(error)["code"]);
  if (error instanceof TypeError || ['session_read_failed', 'refresh_retryable'].includes(code)) {
    return new AccountRequestError('network_error', t('networkError'));
  }
  if (code === 'request_not_replayable') {
    return new AccountRequestError('request_invalid', t('invalidRequest'));
  }
  throw error;
}

function reportAccountFailure(error: unknown, fallback: string) {
  const text = error instanceof AccountRequestError ? error.message : fallback;
  setMessage('error', text);
}

async function accountResponsePayload<S extends TSchema>(response: Response, schema: S): Promise<Static<S>> {
  const payload: unknown = await response.text().then((text): unknown => JSON.parse(text)).catch(() => null);
  if (!response.ok) throw await accountResponseError(response.status, payload);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || errorRecord(payload)["success"] === false) {
    throw await accountResponseError(response.status, payload);
  }
  try {
    return decodeSchema(schema, payload);
  } catch {
    throw new AccountRequestError('invalid_response', t('invalidResponse'));
  }
}

async function accountFetch<S extends TSchema>(path: string, schema: S, options: RequestInit = {}): Promise<Static<S>> {
  if (!hostedAuth) {
    throw new AccountRequestError('hosted_auth_unavailable', t('hostedAuthUnavailable'));
  }
  let response: Response;
  try {
    validateAccountRequest(path, options);
    response = await hostedAuth.authenticatedFetch(`${apiBase}${path}`, {
      ...options,
      headers: accountRequestHeaders(options),
    });
  } catch (error) {
    throw accountNetworkError(error);
  }
  return accountResponsePayload(response, schema);
}

async function loadAccountContent() {
  const accountPayload = await accountFetch('/account/me', accountResponses.user);
  displayUser(accountPayload.user);
  const moduleState = await loadAccountModules();
  if (!moduleState.ok) {
    showPartiallyLoadedState();
    setMessage('error', t('partialLoadError'));
    return;
  }
  showLoadedState();
  setMessage('ok', t('accountLoaded'));
}

async function loadAccount() {
  if (!accountConfigLoaded || !accountConfig.enabled) {
    setMessage('error', t('configLoadFailed'));
    return;
  }
  clearMessage();
  loadAccountButton.disabled = true;
  showLoadingState();
  try {
    await loadAccountContent();
  } catch (error) {
    reportAccountFailure(error, t('connectAccountFailed'));
  } finally {
    loadAccountButton.disabled = false;
  }
}

async function saveProfile(event: Event) {
  event.preventDefault();
  clearMessage();
  const name = profileNameInput.value.trim();
  if (!name) {
    setMessage('error', t('enterDisplayName'));
    return;
  }
  const profilePayload: Record<string, string> = { name };
  if (customProfileInputs) {
    customProfileInputs.querySelectorAll<HTMLInputElement>('input[data-custom-profile-field]').forEach((input) => {
      const key = input.dataset['customProfileField'];
      const val = input.value.trim();
      if (key && val) profilePayload[key] = val;
    });
  }
  const saveButton = requiredElement("#save-profile", "button");
  saveButton.disabled = true;
  try {
    const data = await accountFetch('/account/profile', accountResponses.user, {
      method: 'PATCH',
      body: JSON.stringify({ data: profilePayload }),
    });
    displayUser(data.user);
    setMessage('ok', t('profileUpdated'));
  } catch (error) {
    reportAccountFailure(error, t('saveProfileFailed'));
  } finally {
    saveButton.disabled = false;
  }
}

function enabledAccountModules(): AccountModule[] {
  const modules: AccountModule[] = [];
  if (moduleEnabled('grants')) {
    modules.push({ name: t('moduleGrantsName'), path: '/account/grants', list: grantsList, emptyText: t('moduleGrantsEmpty'), action: 'revoke-grant' });
  }
  if (moduleEnabled('identities')) {
    modules.push({ name: t('moduleIdentitiesName'), path: '/account/identities', list: identitiesList, emptyText: t('moduleIdentitiesEmpty'), action: 'unlink-identity' });
  }
  if (accountConfig.security && accountConfig.security.mfa) {
    modules.push({ name: t('moduleMfaName'), path: '/account/mfa', list: mfaList, emptyText: t('moduleMfaEmpty'), action: 'unenroll-mfa' });
  }
  return modules;
}

async function loadAccountModule(moduleDefinition: AccountModule) {
  const modulePayload = await accountFetch(moduleDefinition.path, accountResponses.items);
  if (!Array.isArray(modulePayload.items)) {
    throw new AccountRequestError('invalid_response', t('invalidResponse'));
  }
  return modulePayload.items;
}

async function loadAccountModules() {
  const accountModules = enabledAccountModules();
  const moduleOutcomes = await Promise.allSettled(accountModules.map(loadAccountModule));
  const blockingFailure = moduleOutcomes.find((outcome) => outcome.status === 'rejected'
    && (!(outcome.reason instanceof AccountRequestError) || outcome.reason.sessionEnded));
  if (blockingFailure && blockingFailure.status === 'rejected') throw blockingFailure.reason;

  const failedModules: string[] = [];
  moduleOutcomes.forEach((outcome, index) => {
    const moduleDefinition = accountModules[index];
    if (!moduleDefinition) throw new Error('Account module outcome has no definition');
    if (outcome.status === 'fulfilled') {
      if (moduleDefinition.path === '/account/mfa') loadedMfaItems = outcome.value;
      renderAccountModuleList(moduleDefinition.list, outcome.value, moduleDefinition.emptyText, moduleDefinition.action, currentLocale);
    } else {
      failedModules.push(moduleDefinition.name);
      renderAccountModuleFailure(moduleDefinition, currentLocale);
    }
  });
  return { ok: failedModules.length === 0, failedModules };
}

function accountModuleForAction(action: string | undefined) {
  return enabledAccountModules().find((moduleDefinition) => moduleDefinition.action === action) || null;
}

async function removeAccountModuleItem(moduleDefinition: AccountModule, id: string) {
  await accountFetch(`${moduleDefinition.path}/${encodeURIComponent(id)}`, accountResponses.mutation, { method: 'DELETE' });
  const items = await loadAccountModule(moduleDefinition);
  if (moduleDefinition.path === '/account/mfa') loadedMfaItems = items;
  renderAccountModuleList(moduleDefinition.list, items, moduleDefinition.emptyText, moduleDefinition.action, currentLocale);
  if (items.some((item) => itemId(item) === id)) {
    throw new AccountRequestError('mutation_not_confirmed', t('removalNotConfirmed'));
  }
}

async function startIdentityLink(event: Event) {
  event.preventDefault();
  if (identityLinkForm.hidden || !providerLinkingCapability.redirect_to) {
    setMessage('error', t('identityLinkUnavailable'));
    return;
  }
  const submitButton = requiredElement('button', 'button', identityLinkForm);
  submitButton.disabled = true;
  try {
    const linkResponse = await accountFetch('/account/identities/authorize', accountResponses.identity, {
      method: 'POST',
      body: JSON.stringify({
        provider: identityLinkProvider.value,
        redirect_to: providerLinkingCapability.redirect_to,
      }),
    });
    const redirectUrl = providerAuthorizationRedirect(linkResponse.authorization && linkResponse.authorization.url);
    if (!redirectUrl) {
      setMessage('error', t('identityLinkInvalidRedirect'));
      return;
    }
    window.location.assign(redirectUrl);
  } catch (error) {
    reportAccountFailure(error, t('identityLinkFailed'));
  } finally {
    submitButton.disabled = false;
  }
}

async function startTotpEnrollment() {
  clearMessage();
  if (!mfaTotpEnrollEnabled) {
    setMessage('error', t('mfaEnrollDisabledHint'));
    return;
  }
  const requestedFriendlyName = totpFriendlyNameInput.value.trim();
  startTotpEnrollButton.disabled = true;
  try {
    if (pendingTotpFactorId) await discardPendingTotpEnrollment();
    const data = await accountFetch('/account/mfa/totp/enroll', accountResponses.enrollment, {
      method: 'POST',
      body: JSON.stringify({
        friendly_name: requestedFriendlyName || 'Authenticator app',
        issuer: document.title || 'SupaOAuth',
      }),
    });
    if (!data.enrollment) {
      throw new AccountRequestError('invalid_response', t('mfaEnrollmentMissing'));
    }
    showTotpEnrollment(data.enrollment);
    setMessage('ok', t('mfaScanPrompt'));
  } catch (error) {
    reportAccountFailure(error, t('mfaStartFailed'));
  } finally {
    startTotpEnrollButton.disabled = !mfaTotpEnrollEnabled;
  }
}

async function verifyTotpEnrollment(event: Event) {
  event.preventDefault();
  const code = totpCodeInput.value.trim();
  if (!pendingTotpFactorId || !code) {
    setMessage('error', t('mfaEnterCodePrompt'));
    return;
  }
  const verifyButton = requiredElement('button', 'button', totpVerifyForm);
  verifyButton.disabled = true;
  try {
    const verificationResponse = await accountFetch(`/account/mfa/${encodeURIComponent(pendingTotpFactorId)}/verify`, accountResponses.verification, {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    const mfaSession = verificationResponse.session;
    if (!mfaSession
      || typeof mfaSession !== 'object'
      || typeof mfaSession.access_token !== 'string'
      || typeof mfaSession.refresh_token !== 'string') {
      setMessage('error', t('mfaMissingSession'));
      return;
    }
    const { data: savedSessionData, error: saveSessionError } = await hostedAuth.setSession({
      access_token: mfaSession.access_token,
      refresh_token: mfaSession.refresh_token,
    });
    if (saveSessionError || !savedSessionData?.session?.access_token) {
      setMessage('error', t('mfaSaveSessionError', {
        detail: readableError(saveSessionError, t('mfaSessionFallback'), t('sessionExpired')),
      }));
      return;
    }
    resetTotpEnrollment();
    const moduleState = await loadAccountModules();
    if (!moduleState.ok) {
      setMessage('error', t('mfaBoundPartialRefresh'));
      return;
    }
    setMessage('ok', t('mfaBoundUpgraded'));
  } catch (error) {
    const baseMessage = error instanceof AccountRequestError ? error.message : t('mfaVerifyFailed');
    setMessage('error', `${baseMessage} ${t('mfaClockSyncHint')}`);
  } finally {
    verifyButton.disabled = false;
  }
}

function isLastVerifiedMfaFactor(factorId: string): boolean {
  const target = loadedMfaItems.find((item) => itemId(item) === factorId);
  const targetStatus = target ? target.status : undefined;
  if (targetStatus !== undefined && targetStatus !== 'verified') return false;
  const verifiedItems = loadedMfaItems.filter((item) => item.status === undefined || item.status === 'verified');
  return verifiedItems.length <= 1;
}

async function handleModuleAction(event: Event) {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button[data-action]');
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  const id = button.dataset["id"];
  const action = button.dataset["action"];
  const moduleDefinition = accountModuleForAction(action);
  if (!id || !moduleDefinition) return;
  if (action === 'unenroll-mfa') {
    const confirmationText = isLastVerifiedMfaFactor(id)
      ? t('mfaUnenrollLastFactorConfirm')
      : t('mfaUnenrollConfirm');
    const confirmWindow = typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm.bind(window)
      : null;
    if (confirmWindow && !confirmWindow(confirmationText)) return;
  }
  button.disabled = true;
  try {
    await removeAccountModuleItem(moduleDefinition, id);
    setMessage('ok', t('moduleItemUpdated'));
  } catch (error) {
    reportAccountFailure(error, t('moduleItemUpdateFailed'));
  } finally {
    button.disabled = false;
  }
}

async function updateEmail(event: Event) {
  event.preventDefault();
  const email = emailInput.value.trim();
  if (!email) {
    setMessage('error', t('enterNewEmail'));
    return;
  }
  try {
    const data = await accountFetch('/account/email', accountResponses.user, {
      method: 'PATCH',
      body: JSON.stringify({ email }),
    });
    displayUser(data.user);
    setMessage('ok', t('emailChangeSubmitted'));
  } catch (error) {
    reportAccountFailure(error, t('emailChangeFailed'));
  }
}

async function updatePhone(event: Event) {
  event.preventDefault();
  const phone = phoneInput.value.trim();
  if (!phone) {
    setMessage('error', t('enterNewPhone'));
    return;
  }
  try {
    const data = await accountFetch('/account/phone', accountResponses.user, {
      method: 'PATCH',
      body: JSON.stringify({ phone }),
    });
    displayUser(data.user);
    setMessage('ok', t('phoneChangeSubmitted'));
  } catch (error) {
    reportAccountFailure(error, t('phoneChangeFailed'));
  }
}

async function deleteAccount(event: Event) {
  event.preventDefault();
  if (deleteConfirmationInput.value.trim() !== 'DELETE') {
    setMessage('error', t('confirmDeletePrompt'));
    return;
  }
  try {
    await accountFetch('/account', accountResponses.mutation, {
      method: 'DELETE',
      body: JSON.stringify({ confirmation: 'DELETE' }),
    });
    const { error } = await hostedAuth.signOut();
    resetAccountView();
    showSignedOutState();
    setMessage(error ? 'error' : 'ok', error
      ? t('deletedPartialSignOut', {
        detail: readableError(error, t('deleteServerRevokeFallback'), t('sessionExpired')),
      })
      : t('deletedSignedOut'));
  } catch (error) {
    reportAccountFailure(error, t('deleteAccountFailed'));
  }
}

async function signOutAccount(event: Event) {
  if (!hostedAuth) {
    setMessage('error', t('hostedAuthUnavailable'));
    return;
  }
  const button = event.currentTarget;
  if (!(button instanceof HTMLButtonElement)) return;
  const scope = button.dataset["logoutScope"];
  if (scope !== 'global' && scope !== 'local' && scope !== 'others') return;
  button.disabled = true;
  try {
    const { error } = await hostedAuth.signOut({ scope });
    if (error) {
      setMessage('error', readableError(error, t('signOutIncompleteFallback'), t('sessionExpired')));
      return;
    }
    if (scope === 'others') {
      setMessage('ok', t('signedOutOtherDevices'));
      return;
    }
    resetAccountView();
    showSignedOutState();
    setMessage('ok', t('signedOutOk'));
  } catch (error) {
    setMessage('error', t('signOutFailed', {
      detail: readableError(error, t('unknownError'), t('sessionExpired')),
    }));
  } finally {
    button.disabled = false;
  }
}

function handleAuthStateChange(event: AuthChangeEvent, session: Session | null) {
  if (event === 'TOKEN_REFRESHED' && session) {
    currentStatusKey = 'sessionRefreshedNote';
    accountStatusNote.textContent = t('sessionRefreshedNote');
  }
  if (event === 'SIGNED_OUT') {
    resetAccountView();
    showSignedOutState();
  }
}

function handleProfileCopyClick(event: Event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest('button[data-copy-target]');
  if (!(button instanceof HTMLButtonElement)) return;
  const targetId = button.dataset['copyTarget'];
  if (!targetId) return;
  const sourceText = document.getElementById(targetId)?.textContent || '';
  copyTextWithFeedback(button, sourceText);
}

function switchAccountLocale(nextValue: unknown) {
  const resolved = normalizeHostedLocale(nextValue) ?? 'zh-CN';
  currentLocale = resolved;
  t = createAccountTranslator(currentLocale);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HOSTED_LOCALE_STORAGE_KEY, currentLocale);
    }
  } catch {
    // Ignore storage quota or private mode restrictions.
  }
  applyInitialAccountLocaleDom(currentLocale);
  applyMfaEnrollAvailability();
  if (loadedBranding) {
    applyBranding(loadedBranding);
    if (loadedBranding.page_title) {
      title.textContent = `${loadedBranding.page_title} ${t('titlePrefixSuffix')}`;
    }
  }
  if (currentStatusKey) {
    accountStatusNote.textContent = t(currentStatusKey);
  }
  const selectEl = typeof document !== 'undefined' && typeof document.getElementById === 'function'
    ? document.getElementById('language')
    : null;
  if (selectEl && 'value' in selectEl) {
    (selectEl as HTMLSelectElement).value = currentLocale;
  }
}

const initialLanguageSelect = typeof document !== 'undefined' && typeof document.getElementById === 'function'
  ? document.getElementById('language')
  : null;
if (initialLanguageSelect) {
  if ('value' in initialLanguageSelect) {
    (initialLanguageSelect as HTMLSelectElement).value = currentLocale;
  }
  initialLanguageSelect.addEventListener('change', (event) => {
    const select = event.currentTarget as { value?: unknown } | null;
    switchAccountLocale(select?.value);
  });
}

fetch(`${apiBase}/sign-in-experience/resolve`, { credentials: 'include' })
  .then((response) => response.ok ? readContract(response, sdkEndpoints.resolvePublicSignInExperience.result) : null)
  .then((experience) => {
    const branding = experience && experience.branding ? experience.branding : null;
    if (experience) {
      applyMfaExperience(experience.mfa);
      const resolved = applyResolvedVisualTheme(experience, ({ logoUrl, primaryColor }) => {
        if (primaryColor) {
          document.documentElement.style.setProperty('--brand', primaryColor);
          document.documentElement.style.setProperty('--brand-dark', primaryColor);
        }
        if (logoUrl) {
          logo.src = logoUrl;
          logo.style.display = 'block';
          brandMark.style.display = 'none';
        }
      });
      applyBranding(branding ? {
        ...branding,
        logo_url: resolved.logoUrl ?? branding.logo_url ?? null,
        primary_color: resolved.primaryColor ?? branding.primary_color ?? null,
      } : null);
    } else {
      applyBranding(null);
    }
    if (branding && branding.page_title) title.textContent = `${branding.page_title} ${t('titlePrefixSuffix')}`;
  })
  .catch(() => {});

loadAccountButton.addEventListener('click', loadAccount);
logoutButtons.forEach((button) => button.addEventListener('click', signOutAccount));
profileDetails.addEventListener('click', handleProfileCopyClick);
profileForm.addEventListener('submit', saveProfile);
identityLinkForm.addEventListener('submit', startIdentityLink);
moduleGrid.addEventListener('click', handleModuleAction);
startTotpEnrollButton.addEventListener('click', startTotpEnrollment);
totpCancelEnrollButton.addEventListener('click', async () => {
  clearMessage();
  await discardPendingTotpEnrollment();
  setMessage('info', t('mfaEnrollmentCancelled'));
});
totpCopySecretButton.addEventListener('click', () => copyTextWithFeedback(totpCopySecretButton, totpSecret.textContent || ''));
totpVerifyForm.addEventListener('submit', verifyTotpEnrollment);
emailForm.addEventListener('submit', updateEmail);
phoneForm.addEventListener('submit', updatePhone);
deleteAccountForm.addEventListener('submit', deleteAccount);

if (hostedAuth) {
  hostedAuth.onAuthStateChange(handleAuthStateChange);
}

(async () => {
  const accountCenterAvailable = await loadAccountConfig();
  if (!accountCenterAvailable) return;
  if (!hostedAuth) {
    setMessage('error', t('hostedAuthUnavailable'));
    return;
  }
  try {
    const { data, error } = await hostedAuth.getSession();
    if (error) {
      resetAccountView();
      setMessage('error', t('restoreSessionFailed', {
        detail: readableError(error, t('unknownError'), t('sessionExpired')),
      }));
      return;
    }
    if (data.session) {
      await loadAccount();
    } else {
      showSignedOutState();
    }
  } catch (error) {
    resetAccountView();
    setMessage('error', t('restoreSessionFailed', {
      detail: readableError(error, t('unknownError'), t('sessionExpired')),
    }));
  }
})();
