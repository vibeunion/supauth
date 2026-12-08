import { errorRecord } from './dom.js';
import type { PasswordPolicy } from './contracts.js';
import type { PublicEffectiveSignInExperience, PublicProfileField, PublicSignInConnector } from '@supauth/shared';
import {
  PASSWORD_POLICY_SYMBOLS,
  featureIcons,
  normalizeContentItems,
  normalizeIllustration,
} from './authorize-helpers.js';

export function passwordPolicyRequirementsList(
  policy: PasswordPolicy,
  t: (key: string) => string,
): string[] {
  const requirements = [t('passwordMinimum').replace('{min}', String(policy.min_length))];
  if (policy.require_uppercase) requirements.push(t('passwordUppercase'));
  if (policy.require_lowercase) requirements.push(t('passwordLowercase'));
  if (policy.require_numbers) requirements.push(t('passwordNumber'));
  if (policy.require_symbols) requirements.push(t('passwordSymbol'));
  return requirements;
}

export function passwordPolicyValidationError(
  password: string,
  policy: PasswordPolicy | null,
  t: (key: string) => string,
): string {
  if (!policy) return t('passwordPolicyUnavailable');
  const requirements = passwordPolicyRequirementsList(policy, t);
  if (password.length < policy.min_length) return requirements[0] ?? t('passwordPolicyUnavailable');
  if (policy.require_uppercase && !/[A-Z]/.test(password)) return t('passwordUppercase');
  if (policy.require_lowercase && !/[a-z]/.test(password)) return t('passwordLowercase');
  if (policy.require_numbers && !/[0-9]/.test(password)) return t('passwordNumber');
  if (policy.require_symbols && !Array.from(password).some((character) => PASSWORD_POLICY_SYMBOLS.includes(character))) {
    return t('passwordSymbol');
  }
  return '';
}

const SOCIAL_BUTTON_ICONS: Record<string, string> = {
  google: '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 019.5 24c0-1.59.28-3.14.78-4.59l-7.98-6.19A23.9 23.9 0 000 24c0 3.77.9 7.34 2.56 10.53l7.97-5.94z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 5.94C6.51 42.62 14.62 48 24 48z"/></svg>',
  github: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>',
};

export function renderSocialButtonsDom(
  section: HTMLElement,
  divider: HTMLElement,
  connectors: PublicSignInConnector[],
  onSelect: (connector: PublicSignInConnector) => void,
): void {
  if (!connectors || !connectors.length) return;
  for (const c of connectors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'social-btn';
    const icon = SOCIAL_BUTTON_ICONS[c.id] || '';
    if (icon) btn.insertAdjacentHTML('afterbegin', icon);
    const connectorLabel = document.createElement('span');
    connectorLabel.textContent = String(c.name || c.id || 'SSO');
    btn.appendChild(connectorLabel);
    btn.addEventListener('click', () => onSelect(c));
    section.appendChild(btn);
  }
  section.style.display = 'flex';
  divider.style.display = 'flex';
}

export function renderFeatureCards(container: HTMLElement, items: unknown[]): void {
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

export function renderBrandIllustrationDom(container: HTMLElement, content: unknown): void {
  const illustration = normalizeIllustration(content);
  container.replaceChildren();
  if (!illustration) {
    container.style.display = 'none';
    return;
  }
  container.innerHTML = illustration;
  container.style.display = 'block';
}

export function renderBrandingContentDom(
  illustrationContainer: HTMLElement,
  contentContainer: HTMLElement,
  content: unknown,
): void {
  renderBrandIllustrationDom(illustrationContainer, content);
  contentContainer.replaceChildren();
  renderFeatureCards(contentContainer, normalizeContentItems(content));
}

export function renderCustomProfileFieldsDom(
  container: HTMLElement,
  fields: PublicProfileField[] | undefined,
): void {
  container.replaceChildren();
  if (!fields || fields.length === 0) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  for (const field of fields) {
    const fieldName = field.name.trim();
    if (!fieldName) continue;
    const labelText = (field.label || fieldName) + (field.required ? ' *' : '');
    const fieldId = `signup-field-${fieldName.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const fieldType = (field.type || 'text').toLowerCase();

    if (fieldType === 'checkbox') {
      const wrap = document.createElement('label');
      wrap.className = 'legal-agree';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = fieldId;
      input.dataset['profileField'] = fieldName;
      if (field.required) input.required = true;
      const span = document.createElement('span');
      span.textContent = labelText;
      wrap.appendChild(input);
      wrap.appendChild(span);
      container.appendChild(wrap);
      continue;
    }

    const label = document.createElement('label');
    label.htmlFor = fieldId;
    label.textContent = labelText;
    container.appendChild(label);

    if (fieldType === 'select' && Array.isArray(field.options) && field.options.length > 0) {
      const select = document.createElement('select');
      select.id = fieldId;
      select.className = 'custom-field-input';
      select.dataset['profileField'] = fieldName;
      if (field.required) select.required = true;
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = field.placeholder || labelText;
      select.appendChild(emptyOpt);
      for (const option of field.options) {
        const opt = document.createElement('option');
        opt.value = option;
        opt.textContent = option;
        select.appendChild(opt);
      }
      container.appendChild(select);
      continue;
    }

    const input = document.createElement('input');
    input.id = fieldId;
    input.dataset['profileField'] = fieldName;
    input.type = ['email', 'tel', 'url', 'number'].includes(fieldType) ? fieldType : 'text';
    if (field.placeholder) input.placeholder = field.placeholder;
    if (field.required) input.required = true;
    container.appendChild(input);
  }
}

export function collectCustomProfileFieldsDom(
  container: HTMLElement,
  fields: PublicProfileField[] | undefined,
  t: (key: string) => string,
): { values: Record<string, string | boolean>; error: string | null } {
  const values: Record<string, string | boolean> = {};
  if (!fields || fields.length === 0) return { values, error: null };
  for (const field of fields) {
    const fieldName = field.name.trim();
    if (!fieldName) continue;
    const control = container.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-profile-field="${CSS.escape(fieldName)}"]`);
    if (!control) continue;
    const label = field.label || fieldName;
    if (control instanceof HTMLInputElement && control.type === 'checkbox') {
      if (field.required && !control.checked) {
        return { values, error: t('customFieldRequired').replace('{field}', label) };
      }
      values[fieldName] = control.checked;
    } else {
      const val = control.value.trim();
      if (field.required && !val) {
        return { values, error: t('customFieldRequired').replace('{field}', label) };
      }
      if (val) values[fieldName] = val;
    }
  }
  return { values, error: null };
}

function safeLegalHref(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function renderLegalLinksDom(
  linksEl: HTMLElement,
  agreeRow: HTMLElement,
  agreeText: HTMLElement,
  legal: PublicEffectiveSignInExperience['legal'],
  t: (key: string) => string,
): void {
  linksEl.replaceChildren();
  const termsHref = safeLegalHref(legal?.terms_of_use_url);
  const privacyHref = safeLegalHref(legal?.privacy_policy_url);
  if (!termsHref && !privacyHref) {
    linksEl.hidden = true;
    agreeRow.hidden = true;
    return;
  }
  linksEl.hidden = false;
  const prefix = document.createElement('span');
  prefix.textContent = `${t('legalPrefix')} `;
  linksEl.appendChild(prefix);

  if (termsHref) {
    const termsLink = document.createElement('a');
    termsLink.href = termsHref;
    termsLink.target = '_blank';
    termsLink.rel = 'noopener noreferrer';
    termsLink.textContent = t('legalTerms');
    linksEl.appendChild(termsLink);
  }
  if (termsHref && privacyHref) {
    const sep = document.createElement('span');
    sep.textContent = ` ${t('legalAnd')} `;
    linksEl.appendChild(sep);
  }
  if (privacyHref) {
    const privacyLink = document.createElement('a');
    privacyLink.href = privacyHref;
    privacyLink.target = '_blank';
    privacyLink.rel = 'noopener noreferrer';
    privacyLink.textContent = t('legalPrivacy');
    linksEl.appendChild(privacyLink);
  }

  agreeRow.hidden = legal?.require_agreement !== true;
  agreeText.textContent = [
    termsHref ? t('legalTerms') : '',
    privacyHref ? t('legalPrivacy') : '',
  ].filter(Boolean).join(` ${t('legalAnd')} `);
}

const SCOPE_TRANSLATION_KEYS: Record<string, string> = {
  openid: 'scopeOpenid',
  profile: 'scopeProfile',
  email: 'scopeEmail',
  phone: 'scopePhone',
  offline_access: 'scopeOfflineAccess',
};

export function scopeDisplayLabel(scope: string, t: (key: string) => string): string {
  const key = SCOPE_TRANSLATION_KEYS[scope];
  return key ? t(key) : scope;
}
