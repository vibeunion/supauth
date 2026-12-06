export type HostedLocale = 'zh-CN' | 'en';

export const HOSTED_LOCALE_STORAGE_KEY = 'supaoauth.locale';

export function normalizeHostedLocale(value: unknown): HostedLocale | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace('_', '-').toLowerCase();
  if (!normalized) return null;
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh-CN';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  return null;
}

function readWindowSearch(): string {
  if (typeof window === 'undefined' || !window.location) return '';
  if (typeof window.location.search === 'string') return window.location.search;
  if (typeof window.location.href === 'string') {
    try {
      return new URL(window.location.href).search;
    } catch {
      return '';
    }
  }
  return '';
}

function readStoredHostedLocale(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(HOSTED_LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function detectHostedLocale(defaultLocale: HostedLocale = 'zh-CN'): HostedLocale {
  const candidates: unknown[] = [];
  const search = readWindowSearch();
  if (search) {
    try {
      const params = new URLSearchParams(search);
      const uiLocales = (params.get('ui_locales') || '').split(/\s+/).filter(Boolean);
      candidates.push(...uiLocales);
      const explicitLang = params.get('lang') || params.get('locale');
      if (explicitLang) candidates.push(explicitLang);
    } catch {
      // Ignore malformed query strings.
    }
  }

  const stored = readStoredHostedLocale();
  if (stored) candidates.push(stored);

  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) {
      candidates.push(...navigator.languages);
    }
    if (typeof navigator.language === 'string') {
      candidates.push(navigator.language);
    }
  }

  for (const candidate of candidates) {
    const resolved = normalizeHostedLocale(candidate);
    if (resolved) return resolved;
  }
  return defaultLocale;
}

export function createHostedTranslator<K extends string>(
  messages: Record<HostedLocale, Record<K, string>>,
  locale: HostedLocale,
) {
  return (key: K, params: Record<string, string | number> = {}): string => {
    const template = messages[locale][key] ?? messages['zh-CN'][key] ?? key;
    let output = template;
    for (const [name, value] of Object.entries(params)) {
      output = output.replaceAll(`{${name}}`, String(value));
    }
    return output;
  };
}

export function setElementTextIfPresent(selector: string, text: string): void {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  const element = document.querySelector(selector);
  if (element) element.textContent = text;
}

export function setElementAttributeIfPresent(selector: string, attr: string, value: string): void {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  const element = document.querySelector(selector);
  if (element && typeof element.setAttribute === 'function') {
    element.setAttribute(attr, value);
  }
}
