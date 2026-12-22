import { textValue } from './dom.js';
import type { AccountConfig, AccountItem, AccountUser, Branding, Enrollment } from './contracts.js';
import { itemId, itemLabel, type AccountModule } from './account-helpers.js';
import type { HostedLocale } from './locale.js';

export interface AccountProfileElements {
  profileDetails: HTMLElement;
  profileForm: HTMLElement;
  profileEmail: HTMLElement;
  profilePhone: HTMLElement;
  profileId: HTMLElement;
  profileName: HTMLElement;
  profileNameInput: HTMLInputElement;
  emailInput: HTMLInputElement;
  phoneInput: HTMLInputElement;
  moduleGrid: HTMLElement;
  customProfileDetails?: HTMLElement | null;
  customProfileInputs?: HTMLElement | null;
}

export function applyAccountBrandingDom(
  branding: Branding | null,
  elements: {
    brand: HTMLElement;
    lead: HTMLElement;
    logo: HTMLImageElement;
    brandMark: HTMLElement;
    customStyle: HTMLStyleElement;
  },
  locale: HostedLocale = 'zh-CN',
): void {
  if (!branding) return;

  if (branding.page_title) {
    document.title = locale === 'en'
      ? `${branding.page_title} Account Center`
      : `${branding.page_title} 账户中心`;
    elements.brand.setAttribute('aria-label', branding.page_title);
    elements.lead.textContent = locale === 'en'
      ? `Manage your ${branding.page_title} profile, security settings, app grants, and sign-in identities.`
      : `管理你的 ${branding.page_title} 账号资料、安全设置、应用授权和登录身份。`;
  }

  if (branding.primary_color) {
    document.documentElement.style.setProperty('--brand', branding.primary_color);
    document.documentElement.style.setProperty('--brand-dark', branding.primary_color);
  }

  if (branding.logo_url) {
    elements.logo.src = branding.logo_url;
    elements.logo.style.display = 'block';
    elements.brandMark.style.display = 'none';
  }

  if (branding.background_url) {
    document.body.classList.add('has-bg');
    document.body.style.backgroundImage = `url("${branding.background_url}")`;
  }

  if (branding.custom_css) {
    elements.customStyle.textContent = branding.custom_css;
  }
}

export function displayAccountUserDom(
  user: AccountUser,
  config: AccountConfig,
  elements: AccountProfileElements,
): void {
  const metadata = user && user.user_metadata && typeof user.user_metadata === 'object'
    ? user.user_metadata
    : {};
  const name = textValue(metadata["name"]) || textValue(metadata["full_name"]) || textValue(metadata["display_name"]);
  elements.profileEmail.textContent = user.email || '-';
  elements.profilePhone.textContent = user.phone || '-';
  elements.profileId.textContent = user.id || '-';
  elements.profileName.textContent = name || '-';
  elements.profileNameInput.value = name || '';
  elements.emailInput.value = user.email || '';
  elements.phoneInput.value = user.phone || '';

  const standardFields = new Set(['id', 'email', 'phone', 'name']);
  const customFields = (config.profile?.fields || []).filter((f) => f && !standardFields.has(f));
  if (elements.customProfileDetails) {
    elements.customProfileDetails.replaceChildren();
    for (const fieldName of customFields) {
      const row = document.createElement('div');
      row.className = 'profile-row';
      row.dataset['profileField'] = fieldName;
      const labelEl = document.createElement('span');
      labelEl.className = 'profile-label';
      labelEl.textContent = fieldName;
      const valEl = document.createElement('span');
      valEl.className = 'profile-value';
      const rawVal = metadata[fieldName];
      valEl.textContent = rawVal === undefined || rawVal === null || rawVal === '' ? '-' : String(rawVal);
      row.appendChild(labelEl);
      row.appendChild(valEl);
      elements.customProfileDetails.appendChild(row);
    }
  }
  if (elements.customProfileInputs) {
    elements.customProfileInputs.replaceChildren();
    if (customFields.length > 0 && config.profile?.edit_mode === 'editable') {
      elements.customProfileInputs.hidden = false;
      for (const fieldName of customFields) {
        const input = document.createElement('input');
        input.type = 'text';
        input.dataset['customProfileField'] = fieldName;
        input.placeholder = fieldName;
        input.setAttribute('aria-label', fieldName);
        const rawVal = metadata[fieldName];
        input.value = rawVal === undefined || rawVal === null ? '' : String(rawVal);
        elements.customProfileInputs.appendChild(input);
      }
    } else {
      elements.customProfileInputs.hidden = true;
    }
  }

  elements.profileDetails.classList.add('active');
  if (config.profile && config.profile.edit_mode === 'editable') {
    elements.profileForm.classList.add('active');
  }
  elements.moduleGrid.classList.add('active');
}

export function renderAccountModuleList(
  list: HTMLElement,
  items: AccountItem[],
  emptyText: string,
  action: string,
  locale: HostedLocale = 'zh-CN',
): void {
  list.innerHTML = '';
  if (!items || items.length === 0) {
    const li = document.createElement('li');
    li.textContent = emptyText;
    list.appendChild(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    const id = itemId(item);
    label.textContent = itemLabel(item, id || (locale === 'en' ? 'Item' : '记录'));
    li.appendChild(label);
    if (action && id) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset["action"] = action;
      button.dataset["id"] = id;
      if (locale === 'en') {
        button.textContent = action === 'revoke-grant'
          ? 'Revoke grant'
          : action === 'unlink-identity'
            ? 'Unlink identity'
            : 'Remove MFA';
      } else {
        button.textContent = action === 'revoke-grant'
          ? '撤销授权'
          : action === 'unlink-identity'
            ? '解绑身份'
            : '解绑 MFA';
      }
      li.appendChild(button);
    }
    list.appendChild(li);
  }
}

export function renderAccountModuleFailure(
  moduleDefinition: AccountModule,
  locale: HostedLocale = 'zh-CN',
): void {
  moduleDefinition.list.innerHTML = '';
  const failure = document.createElement('li');
  failure.textContent = locale === 'en'
    ? `Failed to load ${moduleDefinition.name}. Please try again.`
    : `${moduleDefinition.name}加载失败，请重试。`;
  moduleDefinition.list.appendChild(failure);
}

export function resetTotpEnrollmentDom(elements: {
  totpEnroll: HTMLElement;
  totpQr: HTMLImageElement;
  totpUri: HTMLElement;
  totpCodeInput: HTMLInputElement;
  totpOtpauth?: HTMLAnchorElement | null;
  totpSecretWrap?: HTMLElement | null;
  totpSecret?: HTMLElement | null;
}): void {
  elements.totpEnroll.classList.remove('active');
  elements.totpQr.hidden = true;
  elements.totpQr.removeAttribute('src');
  elements.totpUri.hidden = true;
  elements.totpUri.textContent = '';
  if (elements.totpOtpauth) {
    elements.totpOtpauth.hidden = true;
    elements.totpOtpauth.removeAttribute('href');
  }
  if (elements.totpSecretWrap) elements.totpSecretWrap.hidden = true;
  if (elements.totpSecret) {
    elements.totpSecret.hidden = true;
    elements.totpSecret.textContent = '';
  }
  elements.totpCodeInput.value = '';
}

export function showTotpEnrollmentDom(
  enrollment: Enrollment,
  elements: {
    totpEnroll: HTMLElement;
    totpQr: HTMLImageElement;
    totpUri: HTMLElement;
    totpCodeInput: HTMLInputElement;
    totpOtpauth?: HTMLAnchorElement | null;
    totpSecretWrap?: HTMLElement | null;
    totpSecret?: HTMLElement | null;
  },
): string {
  const factorId = enrollment.factor_id || enrollment.id || '';
  const totp = enrollment.totp;
  const qrCode = typeof totp.qr_code === 'string' ? totp.qr_code : '';
  const uri = typeof totp.uri === 'string' ? totp.uri : '';
  if (qrCode && qrCode.startsWith('data:image/')) {
    elements.totpQr.src = qrCode;
    elements.totpQr.hidden = false;
  } else {
    elements.totpQr.hidden = true;
  }
  if (uri) {
    elements.totpUri.textContent = uri;
    elements.totpUri.hidden = false;
  } else {
    elements.totpUri.hidden = true;
  }
  if (elements.totpOtpauth) {
    // The otpauth URI stays in the DOM only for the active enrollment ceremony.
    const safeOtpauth = uri.startsWith('otpauth://') ? uri : '';
    if (safeOtpauth) {
      elements.totpOtpauth.href = safeOtpauth;
      elements.totpOtpauth.hidden = false;
    } else {
      elements.totpOtpauth.hidden = true;
      elements.totpOtpauth.removeAttribute('href');
    }
  }
  if (elements.totpSecretWrap && elements.totpSecret) {
    const secret = typeof totp.secret === 'string' ? totp.secret.trim() : '';
    if (secret) {
      elements.totpSecret.textContent = secret;
      elements.totpSecret.hidden = false;
      elements.totpSecretWrap.hidden = false;
    } else {
      elements.totpSecret.hidden = true;
      elements.totpSecret.textContent = '';
      elements.totpSecretWrap.hidden = true;
    }
  }
  elements.totpEnroll.classList.add('active');
  elements.totpCodeInput.focus();
  return factorId;
}
