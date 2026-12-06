import { errorRecord, textValue } from './dom.js';
import type { AccountConfig, AccountItem } from './contracts.js';

export type UrlValidation = { ok: true; url: string | null } | { ok: false };
export type AccountModule = {
  name: string; path: string; list: HTMLElement; emptyText: string; action: string;
};

const HOSTED_LOOPBACK_AUTHORITY_PATTERN = /^(?:localhost|127(?:\.\d{1,3}){3})(?::\d{1,5})?$/i;
const HOSTED_IPV4_OCTET_PATTERN = /^(?:0|[1-9]\d{0,2})$/;

function isCanonicalIpv4Loopback(hostname: string) {
  const octets = hostname.split('.');
  return octets.length === 4
    && octets[0] === '127'
    && octets.slice(1).every((octet) => HOSTED_IPV4_OCTET_PATTERN.test(octet) && Number(octet) <= 255);
}

function isLiteralLoopbackAuthority(authority: string) {
  if (/^\[::1\](?::\d{1,5})?$/i.test(authority)) return true;
  if (!HOSTED_LOOPBACK_AUTHORITY_PATTERN.test(authority)) return false;
  const hostname = authority.replace(/:\d{1,5}$/, '');
  return hostname.toLowerCase() === 'localhost' || isCanonicalIpv4Loopback(hostname);
}

function authorityFromExternalUrl(urlInput: string) {
  const schemeSeparator = urlInput.indexOf('://');
  if (schemeSeparator < 0) return '';
  return urlInput.slice(schemeSeparator + 3).split(/[/?#]/, 1)[0] ?? '';
}

function isExplicitExternalUrl(urlCandidate: string) {
  return /^https?:\/\//i.test(urlCandidate)
    && !/[\u0000-\u001f\u007f]/.test(urlCandidate)
    && !urlCandidate.includes('#')
    && !urlCandidate.includes('\\');
}

function hostedPageUsesLocalEnvironment() {
  return typeof window.location?.host === 'string'
    && isLiteralLoopbackAuthority(window.location.host);
}

function parseExternalDeleteAccountUrl(urlCandidate: string): UrlValidation {
  try {
    const externalUrl = new URL(urlCandidate);
    const authority = authorityFromExternalUrl(urlCandidate);
    if (authority.includes('@') || externalUrl.username || externalUrl.password || externalUrl.hash) {
      return { ok: false };
    }
    if (externalUrl.protocol === 'https:') return { ok: true, url: externalUrl.toString() };
    return hostedPageUsesLocalEnvironment() && isLiteralLoopbackAuthority(authority)
      ? { ok: true, url: externalUrl.toString() }
      : { ok: false };
  } catch (error) {
    if (error instanceof TypeError) return { ok: false };
    throw error;
  }
}

export function validateExternalDeleteAccountUrl(urlInput: unknown): UrlValidation {
  if (urlInput === null || urlInput === undefined || (typeof urlInput === 'string' && !urlInput.trim())) {
    return { ok: true, url: null };
  }
  if (typeof urlInput !== 'string') return { ok: false };
  const urlCandidate = urlInput.trim();
  return isExplicitExternalUrl(urlCandidate)
    ? parseExternalDeleteAccountUrl(urlCandidate)
    : { ok: false };
}

export function sanitizedDeleteAccountConfig(deleteAccount: AccountConfig['delete_account']) {
  const urlValidation = validateExternalDeleteAccountUrl(deleteAccount.url);
  return urlValidation.ok
    ? { ...deleteAccount, url: urlValidation.url }
    : { ...deleteAccount, enabled: false, url: null };
}

export function readableError(
  error: unknown,
  fallback: string,
  sessionExpiredText = '登录状态已失效，请重新登录。',
) {
  const code = textValue(errorRecord(error)["code"]);
  if (['session_missing', 'refresh_failed', 'invalid_token'].includes(code)) {
    return sessionExpiredText;
  }
  return fallback;
}

export function authErrorEndsSession(error: unknown) {
  return ['session_missing', 'refresh_failed'].includes(textValue(errorRecord(error)["code"]));
}

export function itemLabel(item: AccountItem, fallback: string) {
  if (!item || typeof item !== 'object') return fallback;
  const client = item.client && typeof item.client === 'object' ? item.client : {};
  return client.name || client.id || item.name || item.display_name || item.email || item.provider || item.id || fallback;
}

export function itemId(item: AccountItem) {
  if (!item || typeof item !== 'object') return '';
  const client = item.client && typeof item.client === 'object' ? item.client : {};
  return client.id || item.id || item.identity_id || '';
}

export class AccountRequestError extends Error {
  readonly sessionEnded: boolean;
  readonly status: number;
  constructor(readonly code: string, message: string, options: { sessionEnded?: boolean; status?: number } = {}) {
    super(message);
    this.name = 'AccountRequestError';
    this.code = code;
    this.sessionEnded = options.sessionEnded === true;
    this.status = options.status || 0;
  }
}

export function accountBffErrorCode(value: unknown) {
  const payload = errorRecord(value);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload["success"] !== false) return '';
  const error = errorRecord(payload["error"]);
  return error && typeof error === 'object' && !Array.isArray(error) && typeof error["code"] === 'string'
    ? error["code"]
    : '';
}

export function accountRequestHeaders(options: RequestInit) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return headers;
}

export function providerAuthorizationRedirect(candidateUrl: unknown) {
  if (typeof candidateUrl !== 'string') return null;
  try {
    const authorizationUrl = new URL(candidateUrl);
    if (!['http:', 'https:'].includes(authorizationUrl.protocol)
      || authorizationUrl.username
      || authorizationUrl.password) return null;
    return authorizationUrl.toString();
  } catch {
    return null;
  }
}
