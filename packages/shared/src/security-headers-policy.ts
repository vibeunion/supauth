import { Type, type Static } from './schema.js';

export const SECURITY_HEADERS_POLICY_CONFIG = {
  type: 'security_headers_policy',
  key: 'default',
} as const;

export const CoopPolicySchema = Type.Union([
  Type.Literal('same-origin'),
  Type.Literal('same-origin-allow-popups'),
  Type.Literal('unsafe-none'),
]);
export type CoopPolicy = Static<typeof CoopPolicySchema>;

export const SecurityHeadersPolicySchema = Type.Object({
  coop_policy: CoopPolicySchema,
  extra_script_src: Type.Array(Type.String()),
  extra_connect_src: Type.Array(Type.String()),
  extra_frame_src: Type.Array(Type.String()),
  extra_img_src: Type.Array(Type.String()),
});
export type SecurityHeadersPolicy = Static<typeof SecurityHeadersPolicySchema>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

const SAFE_CSP_ORIGIN_RE = /^https:\/\/(?:[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/;

/**
 * Only allows strict HTTPS origin values (`https://host[:port]`) with no path,
 * query, fragment, credentials, whitespace, semicolons, or wildcards.
 */
export function isSafeCspOrigin(origin: string): boolean {
  const trimmed = origin.trim();
  if (!trimmed || trimmed.length > 512) return false;
  const match = SAFE_CSP_ORIGIN_RE.exec(trimmed);
  if (!match) return false;
  const portText = match[1];
  if (portText !== undefined) {
    const port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  }
  return true;
}

function normalizeOriginList(raw: unknown, fieldName: string): string[] {
  if (raw === undefined) return [];
  if (!isUnknownArray(raw)) {
    throw new Error(`${fieldName} must be an array of HTTPS origins`);
  }
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new Error(`${fieldName} contains a non-string origin`);
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!isSafeCspOrigin(trimmed)) {
      throw new Error(`${fieldName} contains an invalid CSP origin: ${trimmed}`);
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      normalized.push(trimmed);
    }
  }
  return normalized.slice(0, 20);
}

/**
 * Normalizes and validates user input for COOP + CSP allowlists.
 */
export function normalizeSecurityHeadersPolicy(input: unknown): SecurityHeadersPolicy {
  if (!isPlainRecord(input)) {
    throw new Error('Security headers policy must be an object');
  }
  const rawCoop = input['coop_policy'] ?? 'same-origin';
  if (rawCoop !== 'same-origin' && rawCoop !== 'same-origin-allow-popups' && rawCoop !== 'unsafe-none') {
    throw new Error('coop_policy must be same-origin, same-origin-allow-popups, or unsafe-none');
  }
  return {
    coop_policy: rawCoop,
    extra_script_src: normalizeOriginList(input['extra_script_src'], 'extra_script_src'),
    extra_connect_src: normalizeOriginList(input['extra_connect_src'], 'extra_connect_src'),
    extra_frame_src: normalizeOriginList(input['extra_frame_src'], 'extra_frame_src'),
    extra_img_src: normalizeOriginList(input['extra_img_src'], 'extra_img_src'),
  };
}

/**
 * Safely reads persisted security headers policy with secure defaults on invalid/missing data.
 */
export function readSecurityHeadersPolicy(record: unknown): SecurityHeadersPolicy {
  const defaults: SecurityHeadersPolicy = {
    coop_policy: 'same-origin',
    extra_script_src: [],
    extra_connect_src: [],
    extra_frame_src: [],
    extra_img_src: [],
  };
  const rec = isPlainRecord(record) ? record : null;
  if (!rec) return defaults;
  if (typeof rec['enabled'] === 'boolean' && !rec['enabled']) return defaults;
  const val = isPlainRecord(rec['value']) ? rec['value'] : rec;
  try {
    return normalizeSecurityHeadersPolicy(val);
  } catch {
    return defaults;
  }
}

/**
 * Merges validated HTTPS origins into script-src, connect-src, frame-src, and img-src
 * without relaxing object-src, base-uri, form-action, or frame-ancestors.
 */
export function mergeCspAllowlist(basePolicy: string, policy: SecurityHeadersPolicy): string {
  const additions: Record<string, string[]> = {
    'script-src': policy.extra_script_src.filter(isSafeCspOrigin),
    'connect-src': policy.extra_connect_src.filter(isSafeCspOrigin),
    'frame-src': policy.extra_frame_src.filter(isSafeCspOrigin),
    'img-src': policy.extra_img_src.filter(isSafeCspOrigin),
  };
  const hasAdditions = Object.values(additions).some((list) => list.length > 0);
  if (!hasAdditions) return basePolicy;

  const directives = basePolicy
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  const seenDirectives = new Set<string>();

  const updated = directives.map((directive) => {
    const tokens = directive.split(/\s+/).filter(Boolean);
    const name = (tokens[0] || '').toLowerCase();
    seenDirectives.add(name);
    const extra = additions[name];
    if (!extra || extra.length === 0) return directive;
    const tokenSet = new Set(tokens.slice(1));
    for (const origin of extra) tokenSet.add(origin);
    return `${name} ${[...tokenSet].join(' ')}`;
  });

  for (const [name, extra] of Object.entries(additions)) {
    if (extra.length > 0 && !seenDirectives.has(name)) {
      updated.push(`${name} ${extra.join(' ')}`);
    }
  }

  return updated.join('; ');
}
