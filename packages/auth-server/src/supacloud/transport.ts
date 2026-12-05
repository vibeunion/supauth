import { isRecord } from '../utils/api-contract.js';
import { pathSegment } from './storage-paths.js';

export type ConnectorRuntimeKind = 'builtin_oauth' | 'custom_oidc' | 'saml';

type GatewayRouteProbe = {
  name: string;
  path: string;
  acceptedStatuses: readonly number[];
};

export const SUPABASE_RUNTIME_ROUTE_PROBES = [
  { name: 'gotrue_health', path: '/auth/v1/health', acceptedStatuses: [200] },
  { name: 'postgrest_root', path: '/rest/v1/', acceptedStatuses: [200, 401, 406] },
  { name: 'storage_buckets', path: '/storage/v1/bucket', acceptedStatuses: [200, 401] },
  { name: 'realtime_ws', path: '/realtime/v1/websocket', acceptedStatuses: [200, 400, 403, 426] },
  { name: 'functions_root', path: '/functions/v1/', acceptedStatuses: [200, 401, 404] },
] as const satisfies readonly GatewayRouteProbe[];

export class SupaCloudApiError extends Error {
  status: number;
  body: string;
  path: string;
  /** 上游显式建议的重试等待时间（秒），用于下游 503 的 Retry-After。 */
  retryAfterSeconds?: number;

  constructor(status: number, body: string, path: string, retryAfterSeconds?: number) {
    super(`SupaCloud ${status}: ${body}`);
    this.name = 'SupaCloudApiError';
    this.status = status;
    this.body = body;
    this.path = path;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** 幂等且无请求体时才允许自动重放，避免重复写入。 */
export const RETRYABLE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** 5xx 只重试明确的网关/瞬时故障；500 也可能是确定性错误，故不重试。 */
export const RETRYABLE_STATUSES = new Set([502, 503, 504]);
export const TRANSIENT_MAX_ATTEMPTS = 2;
const TRANSIENT_RETRY_BASE_MS = 200;
const TRANSIENT_RETRY_MAX_MS = 2_000;

export function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const at = Date.parse(header);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, (at - Date.now()) / 1000);
}

export function retryDelayMs(attempt: number, retryAfterSeconds: number | undefined): number {
  const suggested = retryAfterSeconds === undefined
    ? TRANSIENT_RETRY_BASE_MS * attempt
    : retryAfterSeconds * 1000;
  return Math.min(Math.max(0, suggested), TRANSIENT_RETRY_MAX_MS);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isSupaCloudApiError(error: unknown, statuses?: number[]): error is SupaCloudApiError {
  if (!(error instanceof SupaCloudApiError)) return false;
  return statuses ? statuses.includes(error.status) : true;
}

export function queryString(params: Record<string, unknown>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    query.set(key, value instanceof Date ? value.toISOString() : String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

export function runtimeAuthorizationRequest(
  providerId: string,
  runtimeKind: ConnectorRuntimeKind,
  redirectTo?: string,
): { path: string; init: RequestInit } {
  if (runtimeKind === 'saml') {
    return {
      path: '/auth/v1/sso',
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider_id: providerId,
          ...(redirectTo ? { redirect_to: redirectTo } : {}),
          skip_http_redirect: true,
        }),
      },
    };
  }
  const query = new URLSearchParams({ provider: providerId, skip_http_redirect: 'true' });
  if (redirectTo) query.set('redirect_to', redirectTo);
  return { path: `/auth/v1/authorize?${query}`, init: { method: 'GET' } };
}

export function runtimeApiUrl(baseUrl: string, requestPath: string) {
  const runtimeUrl = new URL(baseUrl);
  const parsedRequest = new URL(requestPath, 'http://runtime.invalid');
  const basePath = runtimeUrl.pathname.replace(/\/+$/, '');
  const normalizedPath = parsedRequest.pathname;
  const appendedPath = basePath.endsWith('/auth/v1') && normalizedPath.startsWith('/auth/v1/')
    ? normalizedPath.slice('/auth/v1'.length)
    : normalizedPath;
  runtimeUrl.pathname = `${basePath}${appendedPath}`.replace(/\/+/g, '/');
  runtimeUrl.search = parsedRequest.search;
  runtimeUrl.hash = '';
  return runtimeUrl.toString();
}

export function safeRuntimeAuthorizationUrl(response: Response, payload: unknown) {
  const payloadUrl = payload && typeof payload === 'object' && 'url' in payload
    ? payload.url
    : null;
  const candidate = response.headers.get('location') || payloadUrl;
  if (typeof candidate !== 'string') throw new Error('Authentication runtime did not return an authorization URL');

  const authorizationUrl = new URL(candidate);
  if (!['http:', 'https:'].includes(authorizationUrl.protocol)
    || authorizationUrl.username
    || authorizationUrl.password) {
    throw new Error('Authentication runtime returned an unsafe authorization URL');
  }
  return authorizationUrl.toString();
}

export function bffAuditExport(payload: unknown): unknown {
  if (!isRecord(payload)) return payload;
  const record = { ...payload };
  if (!Object.hasOwn(record, 'download_url')) return record;
  const exportId = typeof record["id"] === 'string' ? record["id"] : null;
  record["download_url"] = exportId ? `/v1/audit/export/${pathSegment(exportId)}/download` : null;
  return record;
}

export function auditDownloadResponse(response: Response): Response {
  const headers = new Headers();
  for (const name of ['content-type', 'content-disposition', 'x-content-sha256', 'cache-control']) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function storageFallbackUrl(runtimeUrl: string): string {
  return trimTrailingSlash(runtimeUrl).replace(/\/auth\/v1$/, '');
}

export function resolveProjectUrl(input: {
  explicitUrl?: string;
  baseUrl: string;
  template?: string;
  defaultProjectRef: string;
  targetProjectRef: string;
}): { url: string; projectScoped: boolean } {
  if (input.explicitUrl) {
    return { url: trimTrailingSlash(input.explicitUrl), projectScoped: true };
  }

  if (input.template) {
    return {
      url: trimTrailingSlash(input.template.replaceAll('{projectRef}', input.targetProjectRef)),
      projectScoped: true,
    };
  }

  const baseUrl = trimTrailingSlash(input.baseUrl);
  if (!input.targetProjectRef || input.targetProjectRef === input.defaultProjectRef) {
    return { url: baseUrl, projectScoped: true };
  }

  if (!input.defaultProjectRef) {
    return { url: baseUrl, projectScoped: false };
  }

  try {
    const url = new URL(baseUrl);
    if (url.hostname === input.defaultProjectRef || url.hostname.startsWith(`${input.defaultProjectRef}.`)) {
      // hostname is {defaultRef} or {defaultRef}.*.host — replace only the leading segment
      url.hostname = url.hostname.replace(input.defaultProjectRef, input.targetProjectRef);
      return { url: trimTrailingSlash(url.toString()), projectScoped: true };
    }
  } catch {
    // Fall through to conservative string replacement.
  }

  if (baseUrl.includes(input.defaultProjectRef)) {
    return {
      url: trimTrailingSlash(baseUrl.replace(input.defaultProjectRef, input.targetProjectRef)),
      projectScoped: true,
    };
  }

  return { url: baseUrl, projectScoped: false };
}
