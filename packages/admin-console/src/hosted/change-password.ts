import { requiredElement, requiredInput, htmlElements, errorRecord, textValue } from "./dom.js";
import {
  parsePasswordPolicy, type PasswordPolicy, sdkEndpoints, readContract,
  decodeSchema, ChangePasswordInputSchema, ChangePasswordResultSchema,
} from './contracts.js';
import {
  createHostedTranslator,
  detectHostedLocale,
  HOSTED_LOCALE_STORAGE_KEY,
  normalizeHostedLocale,
  setElementTextIfPresent,
} from './locale.js';
import { applyResolvedVisualTheme, renderPasswordStrengthDom } from './theme-and-strength.js';

const CHANGE_PASSWORD_MESSAGES = {
  'zh-CN': {
    documentTitleSuffix: '修改密码',
    heading: '修改密码',
    lead: '使用当前密码验证身份，然后设置一个新的登录密码。',
    emailLabel: '登录邮箱',
    currentPasswordLabel: '当前密码',
    newPasswordLabel: '新密码',
    confirmPasswordLabel: '确认新密码',
    submitLabel: '更新密码',
    submittingLabel: '更新中...',
    footerBeforeLink: '忘记当前密码时，请返回 ',
    footerLink: '登录页',
    footerAfterLink: ' 使用“忘记密码”邮件重置。',
    minChars: '至少 {min} 个字符',
    requireUppercase: '一个大写字母',
    requireLowercase: '一个小写字母',
    requireNumbers: '一个数字',
    requireSymbols: '一个符号',
    policyUnavailable: '密码策略暂时不可用，当前无法修改密码。',
    tooShort: '新密码至少需要 {min} 个字符。',
    missingUpper: '新密码必须包含一个大写字母。',
    missingLower: '新密码必须包含一个小写字母。',
    missingNumber: '新密码必须包含一个数字。',
    missingSymbol: '新密码必须包含一个符号。',
    strengthWeak: '弱密码',
    strengthFair: '一般强度',
    strengthGood: '较强密码',
    strengthStrong: '高强度密码',
    ruleNoPersonalInfo: '不包含邮箱用户名',
    ruleNotCommonWeak: '非常见弱口令',
    tooManyRequests: '尝试次数过多，请稍后再试。',
    invalidCurrentPassword: '当前密码不正确，请检查后重试。',
    passwordMismatch: '两次输入的新密码不一致。',
    weakPassword: '新密码不符合密码策略要求。',
    passwordUnchanged: '新密码不能与当前密码相同。',
    serverError: '系统暂时无法修改密码，请稍后重试或联系管理员。',
    genericError: '无法修改密码，请检查输入后重试。',
    missingFields: '请填写所有字段。',
    passwordUpdated: '密码已更新。下次登录请使用新密码。',
    updateFailed: '修改密码失败，请稍后重试。',
  },
  en: {
    documentTitleSuffix: 'Change Password',
    heading: 'Change Password',
    lead: 'Verify your identity with your current password, then set a new sign-in password.',
    emailLabel: 'Email',
    currentPasswordLabel: 'Current password',
    newPasswordLabel: 'New password',
    confirmPasswordLabel: 'Confirm new password',
    submitLabel: 'Update password',
    submittingLabel: 'Updating...',
    footerBeforeLink: 'Forgot your current password? Return to the ',
    footerLink: 'sign-in page',
    footerAfterLink: ' to reset it by email.',
    minChars: 'At least {min} characters',
    requireUppercase: 'an uppercase letter',
    requireLowercase: 'a lowercase letter',
    requireNumbers: 'a number',
    requireSymbols: 'a symbol',
    policyUnavailable: 'Password policy is temporarily unavailable. Password changes are disabled.',
    tooShort: 'New password must be at least {min} characters long.',
    missingUpper: 'New password must include an uppercase letter.',
    missingLower: 'New password must include a lowercase letter.',
    missingNumber: 'New password must include a number.',
    missingSymbol: 'New password must include a symbol.',
    strengthWeak: 'Weak password',
    strengthFair: 'Fair password',
    strengthGood: 'Good password',
    strengthStrong: 'Strong password',
    ruleNoPersonalInfo: 'Does not contain your email name',
    ruleNotCommonWeak: 'Not a common weak password',
    tooManyRequests: 'Too many attempts. Please try again later.',
    invalidCurrentPassword: 'Current password is incorrect. Check it and try again.',
    passwordMismatch: 'The new passwords do not match.',
    weakPassword: 'New password does not satisfy the password policy requirements.',
    passwordUnchanged: 'New password must be different from your current password.',
    serverError: 'Unable to update your password right now. Try again later or contact an administrator.',
    genericError: 'Could not update password. Check your inputs and try again.',
    missingFields: 'Please fill in all fields.',
    passwordUpdated: 'Password updated. Use your new password next time you sign in.',
    updateFailed: 'Failed to update password. Please try again later.',
  },
} as const;

let currentLocale = detectHostedLocale('zh-CN');
let t = createHostedTranslator(CHANGE_PASSWORD_MESSAGES, currentLocale);

const apiBase = (window.__SUPAOAUTH_PUBLIC_API_BASE__ || '/v1/public').replace(/\/$/, '');
const brand = requiredElement("#brand", "section");
const brandMark = requiredElement("#brand-mark", "div");
const logo = requiredElement("#logo", "img");
const title = requiredElement("#page-title", "h1");
const form = requiredElement("#password-form", "form");
const submit = requiredElement("#submit", "button");
const message = requiredElement("#message", "div");
const passwordPolicyHint = requiredElement("#password-policy-hint", "p");
const newPasswordInput = requiredElement("#new-password", "input");
const confirmPasswordInput = requiredElement("#confirm-password", "input");
const PASSWORD_POLICY_SYMBOLS = "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";
let passwordPolicy: PasswordPolicy | null = null;
let loadedBrandTitle = '';

function applyChangePasswordLocaleDom() {
  if (typeof document === 'undefined') return;
  if (document.documentElement) document.documentElement.lang = currentLocale;
  document.title = loadedBrandTitle
    ? `${loadedBrandTitle} - ${t('documentTitleSuffix')}`
    : `SupaOAuth - ${t('documentTitleSuffix')}`;
  title.textContent = t('heading');
  submit.textContent = t('submitLabel');
  setElementTextIfPresent('#brand .lead', t('lead'));
  setElementTextIfPresent('label[for="email"]', t('emailLabel'));
  setElementTextIfPresent('label[for="current-password"]', t('currentPasswordLabel'));
  setElementTextIfPresent('label[for="new-password"]', t('newPasswordLabel'));
  setElementTextIfPresent('label[for="confirm-password"]', t('confirmPasswordLabel'));
  const footerEl = typeof document.querySelector === 'function' ? document.querySelector('.footer') : null;
  if (footerEl && typeof document.createTextNode === 'function' && typeof footerEl.replaceChildren === 'function') {
    const link = footerEl.querySelector('a');
    footerEl.replaceChildren(
      document.createTextNode(t('footerBeforeLink')),
      ...(link ? [Object.assign(link, { textContent: t('footerLink') })] : []),
      document.createTextNode(t('footerAfterLink')),
    );
  }
  if (passwordPolicy) {
    passwordPolicyHint.textContent = passwordPolicyRequirements(passwordPolicy).join(' · ');
  }
  const languageSelect = typeof document.getElementById === 'function' ? document.getElementById('language') : null;
  if (languageSelect && 'value' in languageSelect) {
    (languageSelect as HTMLSelectElement).value = currentLocale;
  }
}

applyChangePasswordLocaleDom();
const initialLanguageSelect = typeof document !== 'undefined' && typeof document.getElementById === 'function'
  ? document.getElementById('language')
  : null;
if (initialLanguageSelect) {
  initialLanguageSelect.addEventListener('change', (event) => {
    const select = event.currentTarget as { value?: unknown } | null;
    currentLocale = normalizeHostedLocale(select?.value) ?? 'zh-CN';
    t = createHostedTranslator(CHANGE_PASSWORD_MESSAGES, currentLocale);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(HOSTED_LOCALE_STORAGE_KEY, currentLocale);
      }
    } catch {
      // Ignore storage errors.
    }
    applyChangePasswordLocaleDom();
  });
}

function setMessage(kind: string, text: string) {
  message.className = `message active ${kind}`;
  message.textContent = text;
}

function brandInitials(text: string) {
  const value = String(text || '').trim();
  if (!value) return 'SA';
  const letters = value.match(/[A-Za-z0-9]/g);
  if (letters && letters.length) return letters.slice(0, 2).join('').toUpperCase();
  return Array.from(value).slice(0, 2).join('');
}

function normalizeEmail(value: string) {
  return String(value || '').trim().toLowerCase();
}

function passwordPolicyRequirements(policy: PasswordPolicy) {
  const requirements = [t('minChars', { min: policy.min_length })];
  if (policy.require_uppercase) requirements.push(t('requireUppercase'));
  if (policy.require_lowercase) requirements.push(t('requireLowercase'));
  if (policy.require_numbers) requirements.push(t('requireNumbers'));
  if (policy.require_symbols) requirements.push(t('requireSymbols'));
  return requirements;
}

function applyPasswordPolicy(candidate: unknown) {
  const parsed = parsePasswordPolicy(candidate);
  if (!parsed) return false;
  passwordPolicy = parsed;
  for (const input of [newPasswordInput, confirmPasswordInput]) {
    input.minLength = parsed.min_length;
    input.setAttribute('minlength', String(parsed.min_length));
  }
  passwordPolicyHint.textContent = passwordPolicyRequirements(parsed).join(' · ');
  submit.disabled = false;
  return true;
}

function passwordPolicyError(password: string) {
  if (!passwordPolicy) return t('policyUnavailable');
  if (password.length < passwordPolicy.min_length) return t('tooShort', { min: passwordPolicy.min_length });
  if (passwordPolicy.require_uppercase && !/[A-Z]/.test(password)) return t('missingUpper');
  if (passwordPolicy.require_lowercase && !/[a-z]/.test(password)) return t('missingLower');
  if (passwordPolicy.require_numbers && !/[0-9]/.test(password)) return t('missingNumber');
  if (passwordPolicy.require_symbols && !Array.from(password).some((character) => PASSWORD_POLICY_SYMBOLS.includes(character))) {
    return t('missingSymbol');
  }
  return '';
}

async function loadExperience() {
  try {
    const response = await fetch(`${apiBase}/sign-in-experience/resolve`, { credentials: 'include' });
    if (!response.ok) {
      setMessage('error', t('policyUnavailable'));
      return;
    }
    const experience = await readContract(response, sdkEndpoints.resolvePublicSignInExperience.result);
    if (!experience || typeof experience !== 'object' || !applyPasswordPolicy(experience.password_policy)) {
      setMessage('error', t('policyUnavailable'));
      return;
    }
    const branding = experience && typeof experience === 'object' ? experience.branding || {} : {};
    if (branding.page_title) {
      loadedBrandTitle = branding.page_title;
      document.title = `${branding.page_title} - ${t('documentTitleSuffix')}`;
      brand.setAttribute('aria-label', branding.page_title);
      brandMark.textContent = brandInitials(branding.page_title);
    }
    applyResolvedVisualTheme(experience, ({ logoUrl, primaryColor }) => {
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
    if (branding.custom_css) {
      requiredElement("#custom-style", "style").textContent = branding.custom_css;
    }
  } catch {
    setMessage('error', t('policyUnavailable'));
  }
}

function errorMessage(response: Response, data: unknown) {
  const code = textValue(errorRecord(errorRecord(data)["error"])["code"]);
  if (response.status === 429) return t('tooManyRequests');
  if (response.status === 401 || code === 'oidc_bearer_required' || code === 'invalid_token') {
    return currentLocale === 'zh-CN'
      ? '当前登录会话已过期或未建立，请先完成单点登录认证后再修改密码。'
      : 'An active FerrisKey OIDC session is required. Please sign in first.';
  }
  if (code === 'account_email_mismatch') {
    return currentLocale === 'zh-CN'
      ? '输入的邮箱与当前已登录账号不匹配。'
      : 'The entered email does not match your signed-in account.';
  }
  if (code === 'invalid_current_password') return t('invalidCurrentPassword');
  if (code === 'password_mismatch') return t('passwordMismatch');
  if (['password_too_short', 'password_requires_uppercase', 'password_requires_lowercase',
    'password_requires_number', 'password_requires_symbol', 'weak_password'].includes(code)) {
    return t('weakPassword');
  }
  if (code === 'password_unchanged') return t('passwordUnchanged');
  if (response.status >= 500) return t('serverError');
  return t('genericError');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = normalizeEmail(requiredInput(form, "email").value);
  const currentPassword = requiredInput(form, "current_password").value;
  const newPassword = requiredInput(form, "new_password").value;
  const confirmPassword = requiredInput(form, "confirm_password").value;
  requiredInput(form, "email").value = email;

  if (!passwordPolicy) {
    setMessage('error', t('policyUnavailable'));
    return;
  }

  if (!email || !newPassword || !confirmPassword) {
    setMessage('error', t('missingFields'));
    return;
  }
  if (newPassword !== confirmPassword) {
    setMessage('error', t('passwordMismatch'));
    return;
  }
  if (currentPassword && currentPassword === newPassword) {
    setMessage('error', t('passwordUnchanged'));
    return;
  }
  const policyError = passwordPolicyError(newPassword);
  if (policyError) {
    setMessage('error', policyError);
    return;
  }

  submit.disabled = true;
  submit.textContent = t('submittingLabel');
  try {
    const hostedAuth = window.SupaOAuthHostedAuth;
    const requestInit: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(decodeSchema(ChangePasswordInputSchema, {
        email,
        ...(currentPassword ? { current_password: currentPassword } : {}),
        new_password: newPassword,
        confirm_password: confirmPassword,
      })),
    };
    const response = hostedAuth && typeof hostedAuth.authenticatedFetch === 'function'
      ? await hostedAuth.authenticatedFetch(`${apiBase}/account-password/change`, requestInit)
      : await fetch(`${apiBase}/account-password/change`, requestInit);
    if (!response.ok) {
      const data: unknown = await response.json().catch(() => null);
      setMessage('error', errorMessage(response, data));
      return;
    }
    await readContract(response, ChangePasswordResultSchema);
    requiredInput(form, "current_password").value = '';
    requiredInput(form, "new_password").value = '';
    requiredInput(form, "confirm_password").value = '';
    setMessage('success', t('passwordUpdated'));
  } catch (err) {
    const code = textValue(errorRecord(err)["code"]);
    if (code === 'session_missing' || code === 'refresh_failed') {
      setMessage(
        'error',
        currentLocale === 'zh-CN'
          ? '当前登录会话已过期或未建立，请先完成单点登录认证后再修改密码。'
          : 'An active FerrisKey OIDC session is required. Please sign in first.',
      );
      return;
    }
    setMessage('error', t('updateFailed'));
  } finally {
    submit.disabled = false;
    submit.textContent = t('submitLabel');
  }
});

function syncChangePasswordStrength() {
  const strengthBox = typeof document !== 'undefined' && typeof document.getElementById === 'function'
    ? document.getElementById('change-password-strength')
    : null;
  const emailNode = typeof document !== 'undefined' && typeof document.getElementById === 'function'
    ? (document.getElementById('email') as HTMLInputElement | null)
    : null;
  renderPasswordStrengthDom(
    strengthBox,
    newPasswordInput.value || '',
    passwordPolicy,
    { email: emailNode?.value || '' },
    {
      labelWeak: t('strengthWeak'),
      labelFair: t('strengthFair'),
      labelGood: t('strengthGood'),
      labelStrong: t('strengthStrong'),
      ruleMinLength: t('minChars'),
      ruleUppercase: t('requireUppercase'),
      ruleLowercase: t('requireLowercase'),
      ruleNumber: t('requireNumbers'),
      ruleSymbol: t('requireSymbols'),
      ruleNoPersonalInfo: t('ruleNoPersonalInfo'),
      ruleNotCommonWeak: t('ruleNotCommonWeak'),
    },
  );
}

if (typeof newPasswordInput.addEventListener === 'function') {
  newPasswordInput.addEventListener('input', syncChangePasswordStrength);
}

loadExperience();
