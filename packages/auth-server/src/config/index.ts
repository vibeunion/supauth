// SupaOAuth server configuration — loaded from server-side env only (no VITE_)

import { firstRuntimeEnv, runtimeEnv } from './platform-env.js';

export interface ServerConfig {
  port: number;
  host: string;
  nodeEnv: string;
  supacloudApiUrl: string;
  supacloudMasterToken: string;
  supabaseServiceRoleKey: string;
  supaoauthBffSigningSecret: string;
  projectRef: string;
  oauthAuthorizationProjectRef: string;
  oauthRuntimeUrl: string;
  oauthRuntimeInternalUrl: string;
  publicBaseUrl: string;
  trustProxyHeaders: boolean;
  /** The only supported auth runtime. FerrisKey OIDC 2.1 owns users, sessions and tokens. */
  runtimeMode: 'ferriskey';
  /** True when an existing project still supplied legacy RUNTIME_MODE=gotrue and was auto-migrated. */
  runtimeModeMigratedFromLegacyGotrue: boolean;
  databaseUrl: string;
  corsOrigins: string[];
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

const MIN_BFF_SIGNING_SECRET_LENGTH = 32;

let _config: ServerConfig | null = null;
let _configFingerprint: string | null = null;

function configFingerprint() {
  return JSON.stringify([
    runtimeEnv('SUPACLOUD_API_URL'),
    runtimeEnv('SUPACLOUD_INTERNAL_API_URL'),
    runtimeEnv('SUPACLOUD_INTERNAL_SUPABASE_URL'),
    runtimeEnv('SUPACLOUD_MASTER_TOKEN'),
    runtimeEnv('SUPACLOUD_INTERNAL_TOKEN'),
    runtimeEnv('PROJECT_REF'),
    runtimeEnv('SUPACLOUD_PROJECT_REF'),
    runtimeEnv('SUPABASE_PROJECT_REF'),
    runtimeEnv('SUPABASE_URL'),
    runtimeEnv('SUPACLOUD_RUNTIME_URL'),
    runtimeEnv('SUPACLOUD_RUNTIME_INTERNAL_URL'),
    runtimeEnv('SUPAOAUTH_BFF_SIGNING_SECRET'),
    runtimeEnv('SUPAUTH_PUBLIC_URL'),
    runtimeEnv('SUPAUTH_INSTALLED_BASE_URL'),
    runtimeEnv('SUPACLOUD_DATABASE_URL'),
    runtimeEnv('APP_SUPAUTH_DATABASE_URL'),
    runtimeEnv('NODE_ENV'),
    runtimeEnv('RUNTIME_MODE'),
  ]);
}

function env(...names: string[]): string {
  return firstRuntimeEnv(...names);
}

function booleanEnv(name: string, defaultValue = false) {
  const value = runtimeEnv(name);
  if (value === undefined || value === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isLoopbackUrl(value: string) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return hostname === 'localhost'
      || hostname === 'localhost.localdomain'
      || hostname === '::1'
      || /^127(?:\.\d{1,3}){3}$/.test(hostname);
  } catch {
    return false;
  }
}

function supacloudManagementApiUrl() {
  const configured = env(
    'SUPACLOUD_API_URL',
    'SUPACLOUD_INTERNAL_API_URL',
    'SUPACLOUD_MANAGEMENT_API_URL',
    'SUPACLOUD_INTERNAL_SUPABASE_URL',
  );
  const projectApiUrl = runtimeEnv('SUPABASE_URL') || '';
  // SupaCloud's project_api binding is the Function-reachable control-plane
  // origin. Do not let a host-only loopback fallback select port 9090.
  if (isLoopbackUrl(configured) && isHttpUrl(projectApiUrl)) {
    return projectApiUrl;
  }
  return configured;
}

function logLevelEnv(): ServerConfig['logLevel'] {
  const value = runtimeEnv('LOG_LEVEL');
  if (value === undefined || value === '') return 'info';
  if (value === 'debug' || value === 'info' || value === 'warn' || value === 'error') return value;
  throw new Error('LOG_LEVEL must be debug, info, warn, or error');
}

export function normalizeRuntimeMode(raw: string | undefined): {
  runtimeMode: 'ferriskey';
  migratedFromLegacyGotrue: boolean;
} {
  const configured = raw?.trim();
  if (!configured || configured === 'ferriskey') {
    return { runtimeMode: 'ferriskey', migratedFromLegacyGotrue: false };
  }
  if (configured === 'gotrue') {
    console.warn(
      '[supaoauth][migration] Legacy RUNTIME_MODE="gotrue" detected; auto-migrated to single-track runtimeMode="ferriskey". Update project env/secrets to RUNTIME_MODE=ferriskey.',
    );
    return { runtimeMode: 'ferriskey', migratedFromLegacyGotrue: true };
  }
  throw new Error(
    'RUNTIME_MODE must be "ferriskey" (legacy "gotrue" is auto-migrated)',
  );
}

export function loadConfig(): ServerConfig {
  const runtimeUrl = env('OAUTH_RUNTIME_URL', 'SUPACLOUD_RUNTIME_URL', 'SUPABASE_URL');
  const normalizedMode = normalizeRuntimeMode(runtimeEnv('RUNTIME_MODE'));

  _config = {
    port: parseInt(runtimeEnv('PORT') || '4010', 10),
    host: runtimeEnv('HOST') || '0.0.0.0',
    nodeEnv: runtimeEnv('NODE_ENV') || 'development',
    supacloudApiUrl: supacloudManagementApiUrl(),
    supacloudMasterToken: env('SUPACLOUD_MASTER_TOKEN', 'SUPACLOUD_INTERNAL_TOKEN', 'SUPACLOUD_SERVICE_TOKEN'),
    supabaseServiceRoleKey: env('SUPABASE_SERVICE_ROLE_KEY'),
    supaoauthBffSigningSecret: env('SUPAOAUTH_BFF_SIGNING_SECRET'),
    projectRef: env('PROJECT_REF', 'SUPACLOUD_PROJECT_REF', 'SUPABASE_PROJECT_REF'),
    oauthAuthorizationProjectRef: env(
      'SUPACLOUD_AUTH_AUTHORITY_REF',
      'SUPAUTH_OAUTH_AUTHORIZATION_PROJECT_REF',
      'OAUTH_AUTHORIZATION_PROJECT_REF',
      'GOTRUE_AUTHORIZATION_PROJECT_REF',
    ),
    oauthRuntimeUrl: runtimeUrl,
    // OAuth 专用内部地址必须优先，避免遗留的 SupaCloud 地址把已更新的 GoTrue 运行地址覆盖。
    oauthRuntimeInternalUrl: env('OAUTH_RUNTIME_INTERNAL_URL', 'SUPACLOUD_RUNTIME_INTERNAL_URL', 'GOTRUE_INTERNAL_URL') || runtimeUrl,
    publicBaseUrl: env('SUPAUTH_PUBLIC_URL', 'AUTH_PUBLIC_URL', 'SUPAUTH_INSTALLED_BASE_URL', 'SUPAUTH_BASE_URL', 'OAUTH_PUBLIC_BASE_URL'),
    trustProxyHeaders: booleanEnv('TRUST_PROXY_HEADERS'),
    runtimeMode: normalizedMode.runtimeMode,
    runtimeModeMigratedFromLegacyGotrue: normalizedMode.migratedFromLegacyGotrue,
    databaseUrl: env('SUPACLOUD_DATABASE_URL', 'SUPABASE_DB_URL', 'DATABASE_URL'),
    corsOrigins: (runtimeEnv('CORS_ORIGINS') || 'http://localhost:5173')
      .split(',')
      .map(origin => origin.trim())
      .filter(Boolean),
    logLevel: logLevelEnv(),
  };
  _configFingerprint = configFingerprint();
  return _config;
}

export function getConfig(): ServerConfig {
  const fingerprint = configFingerprint();
  return _config && _configFingerprint === fingerprint ? _config : loadConfig();
}

export function validateBffSigningSecret(config: Pick<ServerConfig, 'supaoauthBffSigningSecret' | 'supacloudMasterToken'>): string | undefined {
  const secret = config.supaoauthBffSigningSecret;
  if (!secret) return 'SUPAOAUTH_BFF_SIGNING_SECRET is required';
  if (secret.length < MIN_BFF_SIGNING_SECRET_LENGTH) {
    return 'SUPAOAUTH_BFF_SIGNING_SECRET must be at least 32 characters';
  }
  if (secret === config.supacloudMasterToken) {
    return 'SUPAOAUTH_BFF_SIGNING_SECRET must be independent from the SupaCloud token';
  }
  return undefined;
}

export function validateConfig(config: ServerConfig): string[] {
  const errors: string[] = [];
  if (!config.supacloudApiUrl) {
    errors.push('SUPACLOUD_API_URL, SUPACLOUD_INTERNAL_API_URL, or SUPACLOUD_INTERNAL_SUPABASE_URL is required');
  }
  if (!config.supacloudMasterToken) errors.push('SUPACLOUD_MASTER_TOKEN or SUPACLOUD_INTERNAL_TOKEN is required');
  if (!config.supabaseServiceRoleKey) errors.push('SUPABASE_SERVICE_ROLE_KEY is required');
  if (!config.projectRef) errors.push('PROJECT_REF or SUPACLOUD_PROJECT_REF is required');
  if (!config.oauthRuntimeUrl) errors.push('OAUTH_RUNTIME_URL, SUPACLOUD_RUNTIME_URL, or SUPABASE_URL is required');
  if (config.publicBaseUrl && !isHttpUrl(config.publicBaseUrl)) {
    errors.push('SUPAUTH_PUBLIC_URL or AUTH_PUBLIC_URL must be a valid http(s) URL');
  }
  if (config.nodeEnv === 'production' && !config.publicBaseUrl) {
    errors.push('SUPAUTH_PUBLIC_URL or AUTH_PUBLIC_URL is required when NODE_ENV=production');
  }
  if (!config.databaseUrl) errors.push('DATABASE_URL or SUPACLOUD_DATABASE_URL is required');
  const bffSigningSecretError = validateBffSigningSecret(config);
  if (bffSigningSecretError) errors.push(bffSigningSecretError);
  if (config.runtimeMode !== 'ferriskey') {
    errors.push('RUNTIME_MODE must be "ferriskey" (legacy "gotrue" is auto-migrated)');
  }
  return errors;
}

export function enforceStartupConfig(config: ServerConfig): void {
  const errors = validateConfig(config);
  if (errors.length === 0) return;

  const errorDetails = errors.join('; ');
  if (config.nodeEnv === 'production') {
    throw new Error(`SupaOAuth configuration is invalid: ${errorDetails}`);
  }

  console.warn('SupaOAuth config warnings:', errorDetails);
}
