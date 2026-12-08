import {
  evaluatePasswordStrength,
  type PasswordStrengthCheckId,
  type PublicEffectiveSignInExperience,
} from '@supauth/shared';
import type { PasswordPolicy } from './contracts.js';

let activeMediaQuery: MediaQueryList | null = null;
let activeMediaListener: (() => void) | null = null;

export interface ResolvedVisualTheme {
  mode: 'light' | 'dark' | 'system';
  isDark: boolean;
  logoUrl: string | null;
  primaryColor: string | null;
}

function prefersSystemDark(): boolean {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function applyResolvedVisualTheme(
  experience: PublicEffectiveSignInExperience,
  onThemeApplied: (resolved: ResolvedVisualTheme) => void,
): ResolvedVisualTheme {
  const mode = experience.theme?.mode
    || (typeof document !== 'undefined'
      ? (document.documentElement?.getAttribute('data-theme-mode') as 'light' | 'dark' | 'system' | null)
      : null)
    || 'light';

  const computeAndApply = () => {
    const isDark = mode === 'dark' || (mode === 'system' && prefersSystemDark());
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-theme-mode', mode);
      document.documentElement.dataset['theme'] = isDark ? 'dark' : 'light';
    }
    const branding = experience.branding || {};
    const orgBranding = experience.organization_branding;
    const logoUrl = isDark
      ? (orgBranding?.dark_logo_url || experience.theme?.dark_logo_url || branding.logo_url || null)
      : (branding.logo_url || null);
    const primaryColor = isDark
      ? (experience.theme?.dark_primary_color || branding.primary_color || null)
      : (branding.primary_color || null);
    const resolved: ResolvedVisualTheme = { mode, isDark, logoUrl, primaryColor };
    onThemeApplied(resolved);
    return resolved;
  };

  if (activeMediaQuery && activeMediaListener && typeof activeMediaQuery.removeEventListener === 'function') {
    activeMediaQuery.removeEventListener('change', activeMediaListener);
    activeMediaQuery = null;
    activeMediaListener = null;
  }

  const initial = computeAndApply();
  if (mode === 'system' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof mq.addEventListener === 'function') {
      const listener = () => { computeAndApply(); };
      mq.addEventListener('change', listener);
      activeMediaQuery = mq;
      activeMediaListener = listener;
    }
  }
  return initial;
}

export interface StrengthTranslationKeys {
  labelWeak: string;
  labelFair: string;
  labelGood: string;
  labelStrong: string;
  ruleMinLength: string;
  ruleUppercase: string;
  ruleLowercase: string;
  ruleNumber: string;
  ruleSymbol: string;
  ruleNoPersonalInfo: string;
  ruleNotCommonWeak: string;
}

export function renderPasswordStrengthDom(
  container: HTMLElement | null,
  password: string,
  policy: PasswordPolicy | null,
  context: { email?: string; username?: string },
  labels: StrengthTranslationKeys,
): void {
  if (!container || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
  container.replaceChildren();
  if (!policy || !password) {
    container.hidden = true;
    return;
  }

  const result = evaluatePasswordStrength(password, policy, context);
  container.hidden = false;
  container.dataset['strengthScore'] = String(result.score);

  const header = document.createElement('div');
  header.className = 'strength-header';
  const scoreText = result.score <= 1
    ? labels.labelWeak
    : result.score === 2
      ? labels.labelFair
      : result.score === 3
        ? labels.labelGood
        : labels.labelStrong;
  const labelSpan = document.createElement('span');
  labelSpan.className = 'strength-label';
  labelSpan.textContent = scoreText;
  header.appendChild(labelSpan);

  const bar = document.createElement('div');
  bar.className = 'strength-bars';
  for (let i = 1; i <= 4; i += 1) {
    const seg = document.createElement('span');
    seg.className = i <= result.score ? 'strength-bar active' : 'strength-bar';
    bar.appendChild(seg);
  }
  container.appendChild(header);
  container.appendChild(bar);

  const ruleTextMap: Record<PasswordStrengthCheckId, string> = {
    min_length: labels.ruleMinLength.replace('{min}', String(policy.min_length)),
    uppercase: labels.ruleUppercase,
    lowercase: labels.ruleLowercase,
    number: labels.ruleNumber,
    symbol: labels.ruleSymbol,
    personal_info: labels.ruleNoPersonalInfo,
    common_weak: labels.ruleNotCommonWeak,
  };

  const list = document.createElement('ul');
  list.className = 'strength-checklist';
  for (const check of result.checks) {
    if (!check.required && check.id !== 'personal_info' && check.id !== 'common_weak') continue;
    const li = document.createElement('li');
    li.className = check.passed ? 'rule-ok' : 'rule-pending';
    li.textContent = `${check.passed ? '✓' : '○'} ${ruleTextMap[check.id]}`;
    list.appendChild(li);
  }
  container.appendChild(list);
}
