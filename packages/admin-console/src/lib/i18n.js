import {
  resolveDocumentLocale,
  syncDocumentLocale,
} from "./document-locale.js";
import { en } from "./i18n/en.js";

/** @type {Record<string, Record<string, string>>} */
const dictionaries = {
  en,
  "en-US": en,
};

/** @type {Promise<void> | null} */
let zhLoadPromise = null;

function storedLocale() {
  try {
    return globalThis.localStorage?.getItem("supaoauth.locale") || null;
  } catch (error) {
    if (typeof error === "object" && error !== null && "name" in error && error.name === "SecurityError") return null;
    throw error;
  }
}

function localeCandidates() {
  /** @type {string[]} */
  const candidates = [];
  const stored = storedLocale();
  if (stored) candidates.push(stored);
  if (typeof navigator !== "undefined") {
    if (navigator.languages?.length) candidates.push(...navigator.languages);
    if (navigator.language) candidates.push(navigator.language);
  }
  candidates.push("en");
  return candidates;
}

function preferredLocale() {
  const locale = resolveDocumentLocale(localeCandidates());
  syncDocumentLocale(globalThis.document?.documentElement, locale);
  return locale;
}

/**
 * Lazily load non-default locale dictionaries before switching or rendering.
 * @param {string | null | undefined} [targetLocale]
 * @returns {Promise<string>}
 */
export async function ensureLocaleLoaded(targetLocale) {
  const locale = targetLocale
    ? resolveDocumentLocale([targetLocale])
    : preferredLocale();
  if (locale === "zh-CN" && !dictionaries["zh-CN"]) {
    if (!zhLoadPromise) {
      zhLoadPromise = import("./i18n/zh-CN.js")
        .then((mod) => {
          dictionaries["zh-CN"] = mod.zhCN;
          dictionaries["zh"] = mod.zhCN;
        })
        .catch((error) => {
          zhLoadPromise = null;
          throw error;
        });
    }
    await zhLoadPromise;
  }
  return locale;
}

/**
 * @param {string} key
 * @param {Record<string, string | number | boolean | null | undefined>} [params]
 */
export function t(key, params = {}) {
  const locale = preferredLocale();
  const dictionary = dictionaries[locale] || en;
  const template = dictionary[key] || en[key] || key;
  return Object.entries(params).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    template,
  );
}
