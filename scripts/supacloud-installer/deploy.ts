import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { definedStringOptions } from '../cli-options.js';
import { SUPAUTH_CUSTOM_UI_FALLBACK_ROUTE } from '../supacloud-app-contract.js';
import { isRecord, isUnknownArray } from '../tooling-values.js';
import type { SupacloudClient } from './client.js';
import { hostnameFromUrl, uniqueHostnames } from './config.js';
import type { ResolvedInstallConfig } from './types.js';

function isLoopbackManagementUpstream(upstream: string) {
  try {
    const parsed = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(upstream) ? upstream : `http://${upstream}`);
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return parsed.port === '9090' && ['127.0.0.1', 'localhost', '::1'].includes(hostname);
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}

function httpsRedirectRouteId(hostname: string) {
  const digest = createHash('sha256').update(hostname).digest('hex').slice(0, 20);
  return `supauth-https-${digest}`;
}

function textBundleFile(filePath: string, relativePath: string) {
  const bytes = readFileSync(filePath);
  if (bytes.includes(0)) throw new Error(`Admin static artifact is binary: ${relativePath}`);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(`Admin static artifact is not valid UTF-8 text: ${relativePath}`);
    throw error;
  }
}

function directoryTextEntries(root: string, directory: string): Array<[string, string]> {
  return readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
    .flatMap((entry): Array<[string, string]> => {
      const entryPath = join(directory, entry.name);
      const relativePath = relative(root, entryPath).split(sep).join('/');
      const entryStat = lstatSync(entryPath);
      if (entryStat.isSymbolicLink()) throw new Error(`Admin static artifact must not contain symlinks: ${relativePath}`);
      if (entryStat.isDirectory()) return directoryTextEntries(root, entryPath);
      if (!entryStat.isFile()) throw new Error(`Admin static artifact must contain only regular files: ${relativePath}`);
      return [[relativePath, textBundleFile(entryPath, relativePath)]];
    });
}

function adminStaticTextEntries(adminStaticDirPath: string) {
  const rootStat = lstatSync(adminStaticDirPath);
  if (rootStat.isSymbolicLink()) throw new Error('Admin static artifact directory must not be a symlink');
  if (!rootStat.isDirectory()) throw new Error('Admin static artifact must be a directory');
  return directoryTextEntries(adminStaticDirPath, adminStaticDirPath);
}

export function functionBundleFiles(functionBundlePath: string, adminStaticDirPath: string) {
  const files: Record<string, string> = {
    'index.ts': readFileSync(functionBundlePath, 'utf8'),
  };
  for (const [relativePath, staticSource] of adminStaticTextEntries(adminStaticDirPath)) {
    files[`admin-console/build/${relativePath}`] = staticSource;
  }
  return files;
}

export function supauthFunctionCapabilities() {
  return {
    secrets: [
      'APP_SUPAUTH_DATABASE_URL',
      'EDGEFN_SUPAUTH_SUPACLOUD_API_URL',
      'EDGEFN_SUPAUTH_SUPACLOUD_INTERNAL_API_URL',
      'EDGEFN_SUPAUTH_SUPACLOUD_INTERNAL_TOKEN',
      'EDGEFN_SUPAUTH_SUPACLOUD_PROJECT_REF',
      'EDGEFN_SUPAUTH_SUPACLOUD_RUNTIME_URL',
      'EDGEFN_SUPAUTH_SUPACLOUD_RUNTIME_INTERNAL_URL',
      'EDGEFN_SUPAUTH_SUPAOAUTH_BFF_SIGNING_SECRET',
      'EDGEFN_SUPAUTH_CORS_ORIGINS',
      'EDGEFN_SUPAUTH_ADMIN_SSO_ISSUER',
      'EDGEFN_SUPAUTH_ADMIN_SSO_CLIENT_ID',
      'EDGEFN_SUPAUTH_ADMIN_SSO_JWKS_URI',
      'EDGEFN_SUPAUTH_ADMIN_SSO_AUDIENCE',
      'EDGEFN_SUPAUTH_ADMIN_SSO_REDIRECT_URI',
      'EDGEFN_SUPAUTH_ADMIN_SSO_POST_LOGOUT_REDIRECT_URI',
      'EDGEFN_SUPAUTH_ADMIN_SSO_REQUIRE_AAL2',
      'EDGEFN_SUPAUTH_ADMIN_SSO_ALLOWED_EMAILS',
      'EDGEFN_SUPAUTH_ADMIN_SSO_ALLOWED_DOMAINS',
      'EDGEFN_SUPAUTH_SUPAUTH_PUBLIC_URL',
      'EDGEFN_SUPAUTH_SUPAUTH_INSTALLED_BASE_URL',
      'EDGEFN_SUPAUTH_SUPAUTH_OAUTH_AUTHORIZATION_PROJECT_REF',
    ],
    bindings: ['project_api'],
  };
}

function functionListEntry(entry: unknown) {
  if (!isRecord(entry)) {
    throw new Error('SupaCloud Function list response entries must be objects');
  }
  const slug = entry['slug'];
  if (typeof slug !== 'string') {
    throw new Error('SupaCloud Function list response entry slug must be a string');
  }
  return {
    slug,
    ...(Object.hasOwn(entry, 'version') ? { version: entry['version'] } : {}),
    ...(Object.hasOwn(entry, 'activation_id') ? { activation_id: entry['activation_id'] } : {}),
  };
}

const SUPACLOUD_ACTIVATION_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

interface ExpectedFunctionState {
  activeVersion: string;
  activationId: string;
  activationIdWasReported: boolean;
}

function expectedActiveFunctionState(functions: unknown): ExpectedFunctionState {
  if (!isUnknownArray(functions)) throw new Error('SupaCloud Function list response must be an array');
  const matchingFunctions = functions.map(functionListEntry).filter(({ slug }) => slug === 'supauth');
  if (matchingFunctions.length > 1) {
    throw new Error('SupaCloud Function list response contains duplicate supauth entries');
  }
  const matchingFunction = matchingFunctions[0];
  if (!matchingFunction) {
    return { activeVersion: 'absent', activationId: 'legacy', activationIdWasReported: false };
  }

  const version = matchingFunction.version;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
    throw new Error('SupaCloud Function supauth version must be a non-negative safe integer');
  }
  if (!Object.hasOwn(matchingFunction, 'activation_id')) {
    return { activeVersion: String(version), activationId: 'legacy', activationIdWasReported: false };
  }

  const activationId = matchingFunction.activation_id;
  if (activationId !== 'legacy'
    && (typeof activationId !== 'string' || !SUPACLOUD_ACTIVATION_ID_PATTERN.test(activationId))) {
    throw new Error('SupaCloud Function supauth activation_id must be a canonical UUID or legacy');
  }
  return { activeVersion: String(version), activationId, activationIdWasReported: true };
}

function isUnsupportedActivationIdContract(error: unknown) {
  return error instanceof Error
    && error.message.includes(' failed with 400:')
    && /expected_activation_id/i.test(error.message)
    && /(unknown|unexpected|unsupported|additional|not allowed|not permitted)/i.test(error.message);
}

export async function deployFunction(input: {
  client: SupacloudClient;
  projectRef: string;
  files: Record<string, string>;
}) {
  const functionsResponse = await input.client.request(`/v1/projects/${input.projectRef}/functions`);
  let functions: unknown;
  try {
    functions = await functionsResponse.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('SupaCloud Function list response must be valid JSON');
    throw error;
  }
  const expectedState = expectedActiveFunctionState(functions);
  const bundlePath = `/v1/projects/${input.projectRef}/functions/supauth/bundle`;
  const bundleBody = {
    files: input.files,
    entrypoint: 'index.ts',
    minify: false,
    capabilities: supauthFunctionCapabilities(),
    expected_active_version: expectedState.activeVersion,
    expected_activation_id: expectedState.activationId,
    verify_jwt: false,
  };

  try {
    await input.client.request(bundlePath, {
      method: 'POST',
      body: JSON.stringify(bundleBody),
    });
  } catch (error) {
    // SupaCloud 0.57+ requires activation CAS.  Older servers omit the ID
    // from their list response and reject this otherwise harmless field.
    if (expectedState.activationIdWasReported || !isUnsupportedActivationIdContract(error)) throw error;
    const { expected_activation_id: _legacyActivationId, ...legacyBundleBody } = bundleBody;
    await input.client.request(bundlePath, {
      method: 'POST',
      body: JSON.stringify(legacyBundleBody),
    });
  }
}

const hostedRoutePaths = [
  '/api/*',
  '/v1/*',
  '/v1/public/*',
  '/oauth/*',
  '/login',
  '/login.html',
  '/authorize.html',
  '/hosted-auth.js',
  '/account',
  '/account.html',
  '/account/*',
  '/change-password',
  '/change-password.html',
  '/claim',
  '/claim.html',
  '/favicon.ico',
  '/favicon.svg',
  '/admin/api/*',
  '/admin/*',
  '/',
];

const hostedLogoutRoutePaths = ['/logout', '/logout.html'];
const adminRootRoutePaths = ['/admin'];
// The hosted route is at SupaCloud's 20-path limit; keep this separate so legacy
// Custom UI paths reach the Function's fixed, non-cacheable 404.
const customUiFallbackRoutePaths = [SUPAUTH_CUSTOM_UI_FALLBACK_ROUTE];
const apiRoutePaths = ['/api/*', '/v1/*', '/v1/public/*', '/oauth/*', '/swagger*'];

const preservedRuntimeRoutes = [
  { id: 'supauth-runtime-rest', path: ['/rest/v1*'] },
  { id: 'supauth-runtime-storage', path: ['/storage/v1*'] },
  { id: 'supauth-runtime-realtime', path: ['/realtime/v1/websocket*'] },
  { id: 'supauth-runtime-functions', path: ['/functions/v1*'] },
] as const;

function normalizeCorsOrigins(value: unknown): string[] {
  if (isUnknownArray(value)) {
    return value.filter((origin): origin is string => typeof origin === 'string' && origin.trim().length > 0);
  }
  if (typeof value === 'string') {
    return value.split(',').map((origin) => origin.trim()).filter(Boolean);
  }
  return [];
}

// 派生来源在前、既有来源在后；去重保持稳定顺序，避免重复执行时改动路由内容。
export function mergeCorsOrigins(derived: string[], inherited?: string[]) {
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const origin of [...derived, ...(inherited ?? [])]) {
    const trimmed = origin.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    merged.push(trimmed);
  }
  return merged;
}

// 读取项目已有网关路由的 CORS 配置；用户未显式指定 CORS_ORIGINS 时用它继承历史白名单。
export async function existingGatewayRouteCors(
  client: SupacloudClient,
  projectRef: string,
): Promise<Record<string, string[]>> {
  const inherited: Record<string, string[]> = {};
  try {
    const response = await client.request(`/v1/projects/${projectRef}/gateway/routes`);
    const payload: unknown = await response.json().catch(() => null);
    const routes = isRecord(payload) && isUnknownArray(payload["routes"]) ? payload["routes"] : [];
    for (const route of routes) {
      if (!isRecord(route) || typeof route["id"] !== 'string') continue;
      const origins = normalizeCorsOrigins(route["cors"]);
      if (origins.length > 0) inherited[route["id"]] = origins;
    }
  } catch {
    // 读不到既有路由时退化为派生来源，不阻塞安装。
    return {};
  }
  return inherited;
}

async function upsertGatewayRoute(input: {
  client: SupacloudClient;
  projectRef: string;
  id: string;
  host: string;
  path: string[];
  corsOrigins: string[];
  inheritedCors: Record<string, string[]>;
  edgeRuntimeUpstream: string;
  upstreamHostHeader?: string;
  priority: number;
}) {
  await input.client.request(`/v1/projects/${input.projectRef}/gateway/routes`, {
    method: 'POST',
    body: JSON.stringify({
      id: input.id,
      hosts: [input.host],
      path: input.path,
      upstream: input.edgeRuntimeUpstream,
      rewrite_uri: '/functions/v1/supauth{http.request.uri.path}',
      priority: input.priority,
      enabled: true,
      cors: mergeCorsOrigins(input.corsOrigins, input.inheritedCors[input.id]),
      ...(input.upstreamHostHeader ? { headers: { Host: input.upstreamHostHeader } } : {}),
    }),
  });
}

async function upsertPreservedRuntimeRoute(input: {
  client: SupacloudClient;
  projectRef: string;
  id: string;
  hosts: string[];
  path: string[];
  upstreamHost: string;
}) {
  await input.client.request(`/v1/projects/${input.projectRef}/gateway/routes`, {
    method: 'POST',
    body: JSON.stringify({
      id: input.id,
      hosts: input.hosts,
      path: input.path,
      upstream: '127.0.0.1:9090',
      headers: {
        Host: input.upstreamHost,
        'X-Forwarded-Host': '{http.request.host}',
        'X-Forwarded-Proto': '{http.request.scheme}',
      },
      priority: 105,
      enabled: true,
    }),
  });
}

async function upsertHttpsRedirectRoute(input: {
  client: SupacloudClient;
  projectRef: string;
  hostname: string;
}) {
  await input.client.request(`/v1/projects/${input.projectRef}/gateway/routes`, {
    method: 'POST',
    body: JSON.stringify({
      id: httpsRedirectRouteId(input.hostname),
      hosts: [input.hostname],
      path: '/*',
      protocol: 'http',
      redirect_to: `https://${input.hostname}{http.request.uri}`,
      redirect_status: 308,
      priority: 1000,
      enabled: true,
    }),
  });
}

export async function configureGatewayRoutes(input: {
  client: SupacloudClient;
  projectRef: string;
  baseUrl: string;
  runtimeUrl: string;
  apiUrl: string;
  corsOrigins: string[];
  inheritExistingCors?: boolean;
  edgeRuntimeUpstream: string;
}) {
  const host = hostnameFromUrl(input.baseUrl);
  if (!host) throw new Error('SUPAUTH_PUBLIC_URL or SUPACLOUD_INSTALLED_BASE_URL is required for gateway route binding');
  const upstreamHostHeader = isLoopbackManagementUpstream(input.edgeRuntimeUpstream) ? host : undefined;
  // 只有用户未显式指定 CORS_ORIGINS 时才继承既有路由来源，避免静默收窄白名单。
  const inheritedCors = input.inheritExistingCors === false
    ? {}
    : await existingGatewayRouteCors(input.client, input.projectRef);
  const routeDefaults = {
    client: input.client,
    projectRef: input.projectRef,
    corsOrigins: input.corsOrigins,
    inheritedCors,
    edgeRuntimeUpstream: input.edgeRuntimeUpstream,
    ...definedStringOptions({ upstreamHostHeader }),
  };

  await upsertGatewayRoute({
    ...routeDefaults,
    id: 'supauth-function-hosted',
    host,
    path: hostedRoutePaths,
    priority: 100,
  });

  await upsertGatewayRoute({
    ...routeDefaults,
    id: 'supauth-function-custom-ui-fallback',
    host,
    path: customUiFallbackRoutePaths,
    priority: 100,
  });

  await upsertGatewayRoute({
    ...routeDefaults,
    id: 'supauth-function-logout',
    host,
    path: hostedLogoutRoutePaths,
    priority: 100,
  });

  await upsertGatewayRoute({
    ...routeDefaults,
    id: 'supauth-function-admin-root',
    host,
    path: adminRootRoutePaths,
    priority: 100,
  });

  const runtimeApiHost = hostnameFromUrl(input.apiUrl);
  const runtimeApiSuffix = runtimeApiHost.split('.').slice(1).join('.');
  if (runtimeApiSuffix) {
    const runtimeHosts = uniqueHostnames([input.baseUrl, input.apiUrl]);
    const upstreamHost = `${input.projectRef}.api.${runtimeApiSuffix}`;
    for (const route of preservedRuntimeRoutes) {
      await upsertPreservedRuntimeRoute({
        client: input.client,
        projectRef: input.projectRef,
        id: route.id,
        hosts: runtimeHosts,
        path: [...route.path],
        upstreamHost,
      });
    }
  }

  if (input.apiUrl) {
    await upsertGatewayRoute({
      ...routeDefaults,
      id: 'supauth-api',
      host: hostnameFromUrl(input.apiUrl),
      path: apiRoutePaths,
      priority: 110,
    });
  }

  for (const hostname of uniqueHostnames([input.baseUrl, input.runtimeUrl, input.apiUrl])) {
    await upsertHttpsRedirectRoute({
      client: input.client,
      projectRef: input.projectRef,
      hostname,
    });
  }
}

export function gatewayRouteDetail(config: ResolvedInstallConfig) {
  const functionHosts = uniqueHostnames([config.baseUrl, config.apiUrl]);
  const redirectHosts = uniqueHostnames([config.baseUrl, config.runtimeUrl, config.apiUrl]);
  return `${functionHosts.join(', ')} -> /functions/v1/supauth; HTTP 308 -> HTTPS: ${redirectHosts.join(', ')}`;
}

export function splitSqlStatements(sql: string) {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarQuoteTag = '';

  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1] || '';

    if (inLineComment) {
      current += char;
      if (char === '\n') inLineComment = false;
      continue;
    }

    if (inBlockComment) {
      current += char;
      if (char === '*' && next === '/') {
        current += next;
        index += 1;
        inBlockComment = false;
      }
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote && !dollarQuoteTag && char === '-' && next === '-') {
      current += char + next;
      index += 1;
      inLineComment = true;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote && !dollarQuoteTag && char === '/' && next === '*') {
      current += char + next;
      index += 1;
      inBlockComment = true;
      continue;
    }

    if (!inDoubleQuote && !dollarQuoteTag && char === "'") {
      current += char;
      if (inSingleQuote && next === "'") {
        current += next;
        index += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      continue;
    }

    if (!inSingleQuote && !dollarQuoteTag && char === '"') {
      current += char;
      inDoubleQuote = !inDoubleQuote;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote && char === '$') {
      const match = sql.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (match) {
        const tag = match[0];
        if (!dollarQuoteTag) {
          dollarQuoteTag = tag;
          current += tag;
          index += tag.length - 1;
          continue;
        }
        if (dollarQuoteTag === tag) {
          dollarQuoteTag = '';
          current += tag;
          index += tag.length - 1;
          continue;
        }
      }
    }

    if (!inSingleQuote && !inDoubleQuote && !dollarQuoteTag && char === ';') {
      const statement = current.trim();
      if (statement) statements.push(statement);
      current = '';
      continue;
    }

    current += char;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements.filter((statement) => statement.replace(/--.*$/gm, '').trim().length > 0);
}

export async function runSupacloudMigration(client: SupacloudClient, projectRef: string, name: string, sql: string) {
  const statements = splitSqlStatements(sql);
  for (const statement of statements) {
    await client.request(`/v1/projects/${projectRef}/database/query`, {
      method: 'POST',
      body: JSON.stringify({
        sql: statement,
        mode: 'admin',
        admin: true,
      }),
    });
  }
  return { name, statements: statements.length };
}
