import { resolveDocumentLocale, syncDocumentLocale } from './document-locale.js';
import { ensureLocaleLoaded } from './i18n.js';

export type ConsoleLocale = 'zh-CN' | 'en';

export const localeState = $state<{ current: ConsoleLocale }>({
  current: 'en',
});

function detectInitialLocale(): ConsoleLocale {
  const candidates: (string | null | undefined)[] = [];
  try {
    candidates.push(globalThis.localStorage?.getItem('supaoauth.locale'));
  } catch {
    // Ignore storage read restrictions.
  }
  if (typeof globalThis.navigator !== 'undefined') {
    if (globalThis.navigator.languages?.length) {
      candidates.push(...globalThis.navigator.languages);
    }
    if (globalThis.navigator.language) {
      candidates.push(globalThis.navigator.language);
    }
  }
  if (typeof globalThis.document !== 'undefined') {
    candidates.push(globalThis.document.documentElement?.lang);
  }
  return resolveDocumentLocale(candidates) as ConsoleLocale;
}

export async function syncInitialLocale(): Promise<ConsoleLocale> {
  const next = detectInitialLocale();
  await ensureLocaleLoaded(next);
  localeState.current = next;
  if (typeof globalThis.document !== 'undefined') {
    syncDocumentLocale(globalThis.document.documentElement, next);
  }
  return next;
}

export async function setConsoleLocale(next: ConsoleLocale): Promise<ConsoleLocale> {
  try {
    globalThis.localStorage?.setItem('supaoauth.locale', next);
  } catch {
    // Ignore storage write restrictions.
  }
  if (typeof globalThis.document !== 'undefined') {
    syncDocumentLocale(globalThis.document.documentElement, next);
  }
  await ensureLocaleLoaded(next);
  localeState.current = next;
  return next;
}

export function toggleConsoleLocale(): Promise<ConsoleLocale> {
  const current = localeState.current || detectInitialLocale();
  const next: ConsoleLocale = current === 'zh-CN' ? 'en' : 'zh-CN';
  return setConsoleLocale(next);
}
