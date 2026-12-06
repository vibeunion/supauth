import { textValue } from './dom.js';
import type { AccountConfig, AccountItem, AccountUser, Branding, Enrollment } from './contracts.js';
import { itemId, itemLabel, type AccountModule } from './account-helpers.js';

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
): void {
  if (!branding) return;

  if (branding.page_title) {
    document.title = `${branding.page_title} 账户中心`;
    elements.brand.setAttribute('aria-label', branding.page_title);
    elements.lead.textContent = `管理你的 ${branding.page_title} 账号资料、安全设置、应用授权和登录身份。`;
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
    label.textContent = itemLabel(item, id || '记录');
    li.appendChild(label);
    if (action && id) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset["action"] = action;
      button.dataset["id"] = id;
      button.textContent = action === 'revoke-grant'
        ? '撤销授权'
        : action === 'unlink-identity'
          ? '解绑身份'
          : '解绑 MFA';
      li.appendChild(button);
    }
    list.appendChild(li);
  }
}

export function renderAccountModuleFailure(moduleDefinition: AccountModule): void {
  moduleDefinition.list.innerHTML = '';
  const failure = document.createElement('li');
  failure.textContent = `${moduleDefinition.name}加载失败，请重试。`;
  moduleDefinition.list.appendChild(failure);
}

export function resetTotpEnrollmentDom(elements: {
  totpEnroll: HTMLElement;
  totpQr: HTMLImageElement;
  totpUri: HTMLElement;
  totpCodeInput: HTMLInputElement;
}): void {
  elements.totpEnroll.classList.remove('active');
  elements.totpQr.hidden = true;
  elements.totpQr.removeAttribute('src');
  elements.totpUri.hidden = true;
  elements.totpUri.textContent = '';
  elements.totpCodeInput.value = '';
}

export function showTotpEnrollmentDom(
  enrollment: Enrollment,
  elements: {
    totpEnroll: HTMLElement;
    totpQr: HTMLImageElement;
    totpUri: HTMLElement;
    totpCodeInput: HTMLInputElement;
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
  elements.totpEnroll.classList.add('active');
  elements.totpCodeInput.focus();
  return factorId;
}
