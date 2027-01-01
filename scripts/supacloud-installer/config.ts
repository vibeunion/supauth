import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseAdminSsoRequireAal2 } from '../../packages/auth-server/src/auth/admin-sso-aal2-policy.js';
import { definedStringOptions } from '../cli-options.js';
import { decodeArtifactManifest } from '../supacloud-app-contract.js';
import { isUnknownArray, parseJson } from '../tooling-values.js';
import { csvEntries } from './client.js';
import { ADMIN_SSO_ENV, type InstallSupacloudAppOptions, type ResolvedInstallConfig } from './types.js';

function parseEnvFile(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  const content = readFileSync(path, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([^=\s]+)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (key === undefined || rawValue === undefined) continue;
    let value = rawValue.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function firstValue(sources: Record<string, string | undefined>[], names: string[]) {
  for (const source of sources) {
    for (const name of names) {
      const value = source[name];
      if (value) return value;
    }
  }
  return '';
}

export function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

export function supacloudProjectBaseUrl(runtimeUrl: string) {
  const parsedRuntimeUrl = new URL(runtimeUrl);
  if (parsedRuntimeUrl.href.includes('?') || parsedRuntimeUrl.href.includes('#')) {
    throw new Error('SUPACLOUD_RUNTIME_URL must not include a query string or fragment');
  }
  parsedRuntimeUrl.pathname = parsedRuntimeUrl.pathname.replace(/\/auth\/v1\/?$/, '');
  return stripTrailingSlash(parsedRuntimeUrl.toString());
}

function urlOrigin(rawUrl: string) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(`CORS origin must use http(s): ${rawUrl}`);
    throw error;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`CORS origin must use http(s): ${rawUrl}`);
  }
  return url.origin;
}

function uniqueOrigins(rawOrigins: string[]) {
  const origins: string[] = [];
  const seen = new Set<string>();
  for (const rawOrigin of rawOrigins) {
    const trimmed = rawOrigin.trim();
    if (!trimmed) continue;
    const origin = urlOrigin(trimmed);
    if (seen.has(origin)) continue;
    seen.add(origin);
    origins.push(origin);
  }
  return origins;
}

export function adminSsoRedirectUri(config: ResolvedInstallConfig) {
  return config.adminSsoRedirectUri || new URL('/admin', config.baseUrl).toString();
}

export function hostnameFromUrl(url: string) {
  if (!url) return '';
  return new URL(url).hostname;
}

export function uniqueHostnames(urls: string[]) {
  const hostnames: string[] = [];
  const seen = new Set<string>();
  for (const url of urls) {
    const hostname = hostnameFromUrl(url);
    if (!hostname || seen.has(hostname)) continue;
    seen.add(hostname);
    hostnames.push(hostname);
  }
  return hostnames;
}

export function configuredAdminAllowlistCount(config: ResolvedInstallConfig) {
  return csvEntries(config.adminSsoAllowedEmails).length;
}

export function resolveConfig(options: InstallSupacloudAppOptions): ResolvedInstallConfig {
  const root = resolve(options.root || new URL('../..', import.meta.url).pathname);
  const artifactDir = resolve(root, options.artifactDir || 'artifacts/supacloud-app');
  const fileEnv = options.envFile ? parseEnvFile(resolve(root, options.envFile)) : {};
  const cliEnv: Record<string, string | undefined> = {
    SUPACLOUD_API_URL: options.supacloudApiUrl,
    SUPACLOUD_FUNCTION_API_URL: options.functionApiUrl,
    SUPACLOUD_PROJECT_REF: options.projectRef,
    SUPACLOUD_API_TOKEN: options.token,
    SUPAOAUTH_BFF_SIGNING_SECRET: options.bffSigningSecret,
    SUPACLOUD_GATEWAY_ADMIN_TOKEN: options.gatewayAdminToken,
    SUPACLOUD_RUNTIME_URL: options.runtimeUrl,
    SUPACLOUD_RUNTIME_INTERNAL_URL: options.runtimeInternalUrl,
    SUPAUTH_OAUTH_AUTHORIZATION_PROJECT_REF: options.oauthAuthorizationProjectRef,
    SUPAUTH_PUBLIC_URL: options.baseUrl,
    SUPAUTH_SITE_URL: options.siteUrl,
    SUPAUTH_API_URL: options.apiUrl,
    CORS_ORIGINS: isUnknownArray(options.corsOrigins) ? options.corsOrigins.join(',') : options.corsOrigins,
    SUPACLOUD_EDGE_RUNTIME_UPSTREAM: options.edgeRuntimeUpstream,
    SUPACLOUD_DATABASE_URL: options.databaseUrl,
    SUPACLOUD_FUNCTION_DATABASE_URL: options.functionDatabaseUrl,
    RUNTIME_MODE: options.runtimeMode,
    [ADMIN_SSO_ENV.issuer]: options.adminSsoIssuer,
    [ADMIN_SSO_ENV.clientId]: options.adminSsoClientId,
    [ADMIN_SSO_ENV.jwksUri]: options.adminSsoJwksUri,
    [ADMIN_SSO_ENV.audience]: options.adminSsoAudience,
    [ADMIN_SSO_ENV.redirectUri]: options.adminSsoRedirectUri,
    [ADMIN_SSO_ENV.postLogoutRedirectUri]: options.adminSsoPostLogoutRedirectUri,
    [ADMIN_SSO_ENV.requireAal2]: options.adminSsoRequireAal2,
    [ADMIN_SSO_ENV.allowedEmails]: options.adminSsoAllowedEmails,
    [ADMIN_SSO_ENV.allowedDomains]: options.adminSsoAllowedDomains,
  };
  const sources = [cliEnv, fileEnv, process.env];

  const supacloudApiUrl = firstValue(sources, [
    'SUPACLOUD_API_URL',
    'SUPACLOUD_INTERNAL_API_URL',
    'SUPACLOUD_MANAGEMENT_API_URL',
    'SUPABASE_URL',
  ]);
  const functionApiUrl = firstValue(sources, [
    'SUPACLOUD_FUNCTION_API_URL',
    'SUPACLOUD_FUNCTION_INTERNAL_API_URL',
  ]) || supacloudApiUrl;
  const projectRef = firstValue(sources, ['SUPACLOUD_PROJECT_REF', 'PROJECT_REF', 'SUPABASE_PROJECT_REF']);
  const token = firstValue(sources, [
    'SUPACLOUD_API_TOKEN',
    'SUPACLOUD_MASTER_TOKEN',
    'SUPACLOUD_INTERNAL_TOKEN',
    'SUPACLOUD_SERVICE_TOKEN',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]);
  const gatewayAdminToken = firstValue(sources, [
    'SUPACLOUD_GATEWAY_ADMIN_TOKEN',
    'SUPACLOUD_ADMIN_TOKEN',
  ]);
  const bffSigningSecret = firstValue(sources, ['SUPAOAUTH_BFF_SIGNING_SECRET']);
  // SupaCloud 0.50.2 的 runtime env 会用权威 SUPABASE_URL 覆盖项目 API 地址；
  // 旧的自定义 SUPACLOUD_RUNTIME_URL 可能仍指向托管认证域名，不能用于 Function 直连探针。
  const runtimeUrl = firstValue(sources, ['SUPABASE_URL', 'SUPACLOUD_RUNTIME_URL', 'OAUTH_RUNTIME_URL']);
  const runtimeInternalUrl = firstValue(sources, [
    'OAUTH_RUNTIME_INTERNAL_URL',
    'SUPACLOUD_RUNTIME_INTERNAL_URL',
    'GOTRUE_INTERNAL_URL',
  ]);
  const oauthAuthorizationProjectRef = firstValue(sources, [
    'SUPAUTH_OAUTH_AUTHORIZATION_PROJECT_REF',
    'OAUTH_AUTHORIZATION_PROJECT_REF',
    'GOTRUE_AUTHORIZATION_PROJECT_REF',
  ]);
  const databaseUrl = firstValue(sources, ['SUPACLOUD_DATABASE_URL', 'SUPABASE_DB_URL']);
  const functionDatabaseUrl = firstValue(sources, [
    'SUPACLOUD_FUNCTION_DATABASE_URL',
    'APP_SUPAUTH_DATABASE_URL',
  ]) || databaseUrl;
  const rawRuntimeMode = firstValue(sources, ['RUNTIME_MODE']).trim();
  if (rawRuntimeMode === 'gotrue') {
    console.warn(
      '[supaoauth-installer][migration] Legacy RUNTIME_MODE="gotrue" detected in project configuration; normalizing installation target to runtimeMode="ferriskey".',
    );
  }
  const runtimeMode = !rawRuntimeMode || rawRuntimeMode === 'gotrue' ? 'ferriskey' : rawRuntimeMode;
  const baseUrl = firstValue(sources, ['SUPAUTH_PUBLIC_URL', 'AUTH_PUBLIC_URL', 'SUPAUTH_INSTALLED_BASE_URL', 'SUPAUTH_BASE_URL']);
  const siteUrl = firstValue(sources, ['SUPAUTH_SITE_URL']);
  const apiUrl = firstValue(sources, ['SUPAUTH_API_URL', 'AUTH_API_URL']);
  const configuredCorsOrigins = firstValue(sources, ['CORS_ORIGINS']);
  const edgeRuntimeUpstream = firstValue(sources, ['SUPACLOUD_EDGE_RUNTIME_UPSTREAM', 'EDGE_RUNTIME_UPSTREAM']);
  const adminSsoIssuer = firstValue(sources, [ADMIN_SSO_ENV.issuer]).trim();
  const adminSsoClientId = firstValue(sources, [ADMIN_SSO_ENV.clientId]).trim();

  return {
    root,
    artifactDir,
    ...definedStringOptions({ manifestPath: options.manifestPath }),
    supacloudApiUrl: stripTrailingSlash(supacloudApiUrl),
    functionApiUrl: stripTrailingSlash(functionApiUrl),
    projectRef,
    token,
    bffSigningSecret,
    gatewayAdminToken,
    runtimeUrl: stripTrailingSlash(runtimeUrl),
    runtimeInternalUrl: stripTrailingSlash(runtimeInternalUrl),
    oauthAuthorizationProjectRef,
    baseUrl: stripTrailingSlash(baseUrl),
    siteUrl: stripTrailingSlash(siteUrl),
    apiUrl: stripTrailingSlash(apiUrl),
    corsOrigins: uniqueOrigins([
      ...configuredCorsOrigins.split(','),
      baseUrl,
      apiUrl,
    ]),
    // 未显式提供 CORS_ORIGINS 时，安装器只把 base/api 来源作为新路由的默认值，
    // 并继承已有路由的项目级来源，避免把历史白名单静默收窄。
    corsOriginsExplicit: csvEntries(configuredCorsOrigins).length > 0,
    edgeRuntimeUpstream: edgeRuntimeUpstream || '127.0.0.1:9090',
    databaseUrl,
    functionDatabaseUrl,
    runtimeMode,
    adminSsoIssuer: stripTrailingSlash(adminSsoIssuer),
    adminSsoClientId,
    adminSsoJwksUri: firstValue(sources, [ADMIN_SSO_ENV.jwksUri]).trim(),
    adminSsoAudience: firstValue(sources, [ADMIN_SSO_ENV.audience]).trim(),
    adminSsoRedirectUri: firstValue(sources, [ADMIN_SSO_ENV.redirectUri]).trim(),
    adminSsoPostLogoutRedirectUri: firstValue(sources, [ADMIN_SSO_ENV.postLogoutRedirectUri]).trim(),
    adminSsoRequireAal2: firstValue(sources, [ADMIN_SSO_ENV.requireAal2]).trim(),
    adminSsoAllowedEmails: firstValue(sources, [ADMIN_SSO_ENV.allowedEmails]).trim(),
    adminSsoAllowedDomains: firstValue(sources, [ADMIN_SSO_ENV.allowedDomains]).trim(),
    dryRun: options.dryRun === true,
  };
}

function requireAdminSsoIssuer(config: ResolvedInstallConfig) {
  let issuer: URL;
  try {
    issuer = new URL(config.adminSsoIssuer);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(`${ADMIN_SSO_ENV.issuer} must be an absolute URL`);
    throw error;
  }
  if (!['http:', 'https:'].includes(issuer.protocol)
    || issuer.username
    || issuer.password
    || issuer.search
    || issuer.hash) {
    throw new Error(`${ADMIN_SSO_ENV.issuer} must be an http(s) URL without credentials, query, or fragment`);
  }
  if (!config.dryRun && issuer.protocol !== 'https:') {
    throw new Error(`${ADMIN_SSO_ENV.issuer} must use HTTPS for production installation`);
  }
}

function requireAdminSsoRedirectUri(config: ResolvedInstallConfig) {
  let redirectUri: URL;
  try {
    redirectUri = new URL(adminSsoRedirectUri(config));
  } catch (error) {
    if (error instanceof TypeError) throw new Error(`${ADMIN_SSO_ENV.redirectUri} must be an absolute URL`);
    throw error;
  }
  if (!['http:', 'https:'].includes(redirectUri.protocol) || redirectUri.username || redirectUri.password || redirectUri.hash) {
    throw new Error(`${ADMIN_SSO_ENV.redirectUri} must be an http(s) URL without credentials or a fragment`);
  }
  if (!config.dryRun && redirectUri.protocol !== 'https:') {
    throw new Error(`${ADMIN_SSO_ENV.redirectUri} must use HTTPS for production installation`);
  }
}

export function requireConfig(config: ResolvedInstallConfig) {
  const missing: string[] = [];
  if (!config.supacloudApiUrl) missing.push('SUPACLOUD_API_URL');
  if (!config.projectRef) missing.push('SUPACLOUD_PROJECT_REF');
  if (!config.token) missing.push('SUPACLOUD_API_TOKEN');
  if (!config.bffSigningSecret) missing.push('SUPAOAUTH_BFF_SIGNING_SECRET');
  if (!config.runtimeUrl) missing.push('SUPACLOUD_RUNTIME_URL');
  if (!config.databaseUrl) missing.push('SUPACLOUD_DATABASE_URL');
  if (!config.functionDatabaseUrl) missing.push('SUPACLOUD_FUNCTION_DATABASE_URL');
  if (!config.adminSsoIssuer) missing.push(ADMIN_SSO_ENV.issuer);
  if (!config.adminSsoClientId) missing.push(ADMIN_SSO_ENV.clientId);
  if (!config.adminSsoRedirectUri && !config.baseUrl) {
    missing.push(`${ADMIN_SSO_ENV.redirectUri} or SUPAUTH_PUBLIC_URL`);
  }
  if (missing.length > 0) {
    throw new Error(`Missing required install configuration: ${missing.join(', ')}`);
  }
  supacloudProjectBaseUrl(config.runtimeUrl);
  if (config.bffSigningSecret.length < 32) {
    throw new Error('SUPAOAUTH_BFF_SIGNING_SECRET must be at least 32 characters');
  }
  if (config.bffSigningSecret === config.token) {
    throw new Error('SUPAOAUTH_BFF_SIGNING_SECRET must be independent from the SupaCloud token');
  }
  if (config.runtimeMode !== 'ferriskey') {
    throw new Error('RUNTIME_MODE must be "ferriskey" (legacy "gotrue" is auto-migrated)');
  }
  parseAdminSsoRequireAal2(config.adminSsoRequireAal2);
  requireAdminSsoIssuer(config);
  requireAdminSsoRedirectUri(config);
}

export function readManifest(root: string, artifactDir: string, manifestPath?: string) {
  const path = manifestPath ? resolve(root, manifestPath) : resolve(artifactDir, 'supacloud-app-manifest.json');
  return decodeArtifactManifest(parseJson(readFileSync(path, 'utf8')));
}

function pathEscapesRoot(root: string, candidate: string) {
  const relativePath = relative(root, candidate);
  return relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath);
}

function artifactLocation(
  realRoot: string,
  manifest: ReturnType<typeof decodeArtifactManifest>,
  key: keyof ReturnType<typeof decodeArtifactManifest>['artifacts'],
) {
  const value = manifest.artifacts[key];
  if (!value || typeof value !== 'string') throw new Error(`Manifest artifact is missing: ${key}`);
  const declaredPath = resolve(realRoot, value);
  if (pathEscapesRoot(realRoot, declaredPath)) {
    throw new Error(`Manifest artifact escapes the repository root: ${key}`);
  }
  if (!existsSync(declaredPath)) throw new Error(`Manifest artifact file is missing: ${value}`);
  const realPath = realpathSync(declaredPath);
  if (pathEscapesRoot(realRoot, realPath)) {
    throw new Error(`Manifest artifact resolves outside the repository root: ${key}`);
  }
  return { declaredPath, realPath };
}

function assertNoSymlinkSegments(root: string, artifactPath: string, key: string) {
  let currentPath = root;
  for (const segment of relative(root, artifactPath).split(sep).filter(Boolean)) {
    currentPath = join(currentPath, segment);
    if (lstatSync(currentPath).isSymbolicLink()) {
      throw new Error(`Manifest artifact path must not contain symlinks: ${key}`);
    }
  }
}

export function validatedDeployArtifactPaths(root: string, manifest: ReturnType<typeof decodeArtifactManifest>) {
  const realRoot = realpathSync(root);
  const functionBundle = artifactLocation(realRoot, manifest, 'function_bundle');
  const adminStaticDir = artifactLocation(realRoot, manifest, 'admin_static_dir');
  artifactLocation(realRoot, manifest, 'openapi');
  const functionStat = lstatSync(functionBundle.declaredPath);
  if (functionStat.isSymbolicLink() || !functionStat.isFile()) {
    throw new Error('Manifest function_bundle must be a regular file and must not be a symlink');
  }
  assertNoSymlinkSegments(realRoot, adminStaticDir.declaredPath, 'admin_static_dir');
  return {
    functionBundlePath: functionBundle.realPath,
    adminStaticDirPath: adminStaticDir.realPath,
  };
}

export function userManagedProjectSecrets(config: ResolvedInstallConfig) {
  return [
    { name: 'APP_SUPAUTH_DATABASE_URL', value: config.functionDatabaseUrl },
    // CORS 是项目级通用运行时配置；其余 SupAuth 管理配置使用 Function
    // 专属变量，避免与 SupaCloud 的系统托管名称空间冲突。
    // 仅在用户显式配置 CORS_ORIGINS 时写入，否则保留项目既有白名单。
    ...(config.corsOriginsExplicit && config.corsOrigins.length > 0
      ? [{ name: 'CORS_ORIGINS', value: config.corsOrigins.join(',') }]
      : []),
  ];
}

export function supauthFunctionRuntimeSecrets(config: ResolvedInstallConfig) {
  return [
    { name: 'RUNTIME_MODE', value: 'ferriskey' },
    { name: 'SUPACLOUD_API_URL', value: config.functionApiUrl },
    { name: 'SUPACLOUD_INTERNAL_API_URL', value: config.functionApiUrl },
    { name: 'SUPACLOUD_MASTER_TOKEN', value: config.token },
    { name: 'SUPACLOUD_INTERNAL_TOKEN', value: config.token },
    { name: 'SUPACLOUD_PROJECT_REF', value: config.projectRef },
    { name: 'SUPACLOUD_RUNTIME_URL', value: config.runtimeUrl },
    ...(config.runtimeInternalUrl
      ? [{ name: 'SUPACLOUD_RUNTIME_INTERNAL_URL', value: config.runtimeInternalUrl }]
      : []),
    { name: 'SUPAOAUTH_BFF_SIGNING_SECRET', value: config.bffSigningSecret },
    { name: 'CORS_ORIGINS', value: config.corsOrigins.join(',') },
    { name: ADMIN_SSO_ENV.issuer, value: config.adminSsoIssuer },
    { name: ADMIN_SSO_ENV.clientId, value: config.adminSsoClientId },
    ...(config.adminSsoJwksUri
      ? [{ name: ADMIN_SSO_ENV.jwksUri, value: config.adminSsoJwksUri }]
      : []),
    ...(config.adminSsoAudience
      ? [{ name: ADMIN_SSO_ENV.audience, value: config.adminSsoAudience }]
      : []),
    { name: ADMIN_SSO_ENV.redirectUri, value: adminSsoRedirectUri(config) },
    ...(config.adminSsoPostLogoutRedirectUri
      ? [{ name: ADMIN_SSO_ENV.postLogoutRedirectUri, value: config.adminSsoPostLogoutRedirectUri }]
      : []),
    {
      name: ADMIN_SSO_ENV.requireAal2,
      value: parseAdminSsoRequireAal2(config.adminSsoRequireAal2) ? 'true' : 'false',
    },
    ...(config.baseUrl
      ? [
        { name: 'SUPAUTH_PUBLIC_URL', value: config.baseUrl },
        { name: 'SUPAUTH_INSTALLED_BASE_URL', value: config.baseUrl },
      ]
      : []),
    ...(config.oauthAuthorizationProjectRef
      ? [{ name: 'SUPAUTH_OAUTH_AUTHORIZATION_PROJECT_REF', value: config.oauthAuthorizationProjectRef }]
      : []),
    ...(config.adminSsoAllowedEmails
      ? [{ name: ADMIN_SSO_ENV.allowedEmails, value: config.adminSsoAllowedEmails }]
      : []),
    ...(config.adminSsoAllowedDomains
      ? [{ name: ADMIN_SSO_ENV.allowedDomains, value: config.adminSsoAllowedDomains }]
      : []),
  ];
}
