import { Type, decodeSchema, type Static } from './schema.js';

export const LEGAL_CONFIG = { type: 'legal', key: 'default' } as const;

export const LegalConfigSchema = Type.Object({
  terms_of_use_url: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  privacy_policy_url: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  require_agreement: Type.Optional(Type.Boolean()),
});

export type LegalConfig = Static<typeof LegalConfigSchema>;

const CONTROL_CHAR_OR_WHITESPACE = /[\u0000-\u0020\u007f\\]/;
const HTTPS_AUTHORITY_PATTERN = /^https:\/\/([^/?#]+)(?:[/?#]|$)/i;

export function isSafeLegalUrl(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2048 || CONTROL_CHAR_OR_WHITESPACE.test(trimmed)) return false;
  const match = HTTPS_AUTHORITY_PATTERN.exec(trimmed);
  const authority = match?.[1];
  if (!authority || authority.includes('@')) return false;
  const host = authority.replace(/:\d+$/, '');
  return host.length > 0;
}

export function readLegalConfig(config: { enabled: boolean; value: unknown } | null | undefined): LegalConfig | null {
  if (!config?.enabled) return null;
  try {
    const decoded = decodeSchema(LegalConfigSchema, config.value);
    const terms = typeof decoded.terms_of_use_url === 'string' && decoded.terms_of_use_url.trim()
      ? decoded.terms_of_use_url.trim()
      : null;
    const privacy = typeof decoded.privacy_policy_url === 'string' && decoded.privacy_policy_url.trim()
      ? decoded.privacy_policy_url.trim()
      : null;
    if (!isSafeLegalUrl(terms) || !isSafeLegalUrl(privacy)) return null;
    if (!terms && !privacy && !decoded.require_agreement) return null;
    return {
      terms_of_use_url: terms,
      privacy_policy_url: privacy,
      require_agreement: decoded.require_agreement === true,
    };
  } catch {
    return null;
  }
}
