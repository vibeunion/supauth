import { Type, type Static } from './schema.js';

export const SIGN_IN_THEME_CONFIG = {
  type: 'sign_in_theme',
  key: 'default',
} as const;

export const SignInThemeModeSchema = Type.Union([
  Type.Literal('light'),
  Type.Literal('dark'),
  Type.Literal('system'),
]);
export type SignInThemeMode = Static<typeof SignInThemeModeSchema>;

export const SignInThemeConfigSchema = Type.Object({
  mode: SignInThemeModeSchema,
  dark_logo_url: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  dark_primary_color: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});
export type SignInThemeConfig = Static<typeof SignInThemeConfigSchema>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const CONTROL_CHAR_OR_WHITESPACE = /[\u0000-\u0020\u007f\\]/;
const HTTP_OR_HTTPS_AUTHORITY = /^(https?):\/\/([^/?#]+)(?:[/?#]|$)/i;

/**
 * Validates that a theme URL uses https://, loopback http://, or a safe relative path.
 */
export function isSafeThemeUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2048 || CONTROL_CHAR_OR_WHITESPACE.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  const match = HTTP_OR_HTTPS_AUTHORITY.exec(trimmed);
  const scheme = match?.[1]?.toLowerCase();
  const authority = match?.[2];
  if (!scheme || !authority || authority.includes('@')) return false;
  const host = authority.replace(/:\d+$/, '').toLowerCase();
  if (!host) return false;
  if (scheme === 'https') return true;
  return host === 'localhost' || host === '127.0.0.1';
}

/**
 * Validates that a CSS color value is a hex color (#rgb, #rrggbb, #rrggbbaa).
 */
export function isSafeHexColor(rawColor: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(rawColor.trim());
}

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Normalizes a tenant-config record or raw payload into SignInThemeConfig.
 */
export function readSignInThemeConfig(record: unknown): SignInThemeConfig {
  const rec = isPlainRecord(record) ? record : null;
  const enabled = rec && typeof rec['enabled'] === 'boolean' ? rec['enabled'] : true;
  const val = rec && isPlainRecord(rec['value']) ? rec['value'] : rec;
  if (!enabled || !val) {
    return {
      mode: 'light',
      dark_logo_url: null,
      dark_primary_color: null,
    };
  }
  const rawMode = val['mode'];
  const mode: SignInThemeMode = rawMode === 'dark' || rawMode === 'system' || rawMode === 'light'
    ? rawMode
    : 'light';
  const rawLogo = normalizeOptionalString(val['dark_logo_url']);
  const rawColor = normalizeOptionalString(val['dark_primary_color']);
  return {
    mode,
    dark_logo_url: rawLogo && isSafeThemeUrl(rawLogo) ? rawLogo : null,
    dark_primary_color: rawColor && isSafeHexColor(rawColor) ? rawColor : null,
  };
}
