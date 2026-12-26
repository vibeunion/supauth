// Observability middleware — request ID, structured logs, audit correlation

import { frameworkErrorCode } from '@supacloud/host';
import {
  enterRequestContext,
  getCurrentRequestId,
} from '../auth/request-context.js';
import { SupaCloudApiError } from '../supacloud/adapter.js';
import { ApiContractError, isRecord } from '../utils/api-contract.js';
import { jsonWireValue } from '../utils/server-contract.js';
import { decodeSchema, type Static } from '../../../shared/src/schema.js';
import { ServerErrorSchema } from '../../../shared/src/server-contracts.js';
import { runtimeEnv } from '../config/platform-env.js';

export type ResponseHeaderMap = Record<string, string | number>;

export interface SupAuthObservabilityPlugin {
  readonly kind: 'observability';
  readonly name: 'observability';
  readonly fetch: (request: Request) => Promise<Response>;
  readonly handle: (request: Request) => Promise<Response>;
  onRequest(request: Request, headers: ResponseHeaderMap): void;
  derive(request: Request): { requestId: string; startTime: number };
  onAfterHandle(
    request: Request,
    responseValue: unknown,
    headers: ResponseHeaderMap,
  ): void;
  mapResponse(
    request: Request,
    responseValue: unknown,
    headers: ResponseHeaderMap,
  ): Response | undefined;
  onError(
    request: Request,
    error: unknown,
    set: { status?: number | string | undefined; headers: ResponseHeaderMap },
    explicitCode?: string | number,
  ): Static<typeof ServerErrorSchema>;
}

const securityResponseHeaders: Readonly<Record<string, string>> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'content-security-policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'",
};

function applySecurityResponseHeaders(
  headers: ResponseHeaderMap | Headers,
): void {
  for (const [name, value] of Object.entries(securityResponseHeaders)) {
    if (headers instanceof Headers) {
      if (name === 'content-security-policy' && headers.has(name)) continue;
      headers.set(name, value);
      continue;
    }
    if (
      name === 'content-security-policy' &&
      Object.keys(headers).some(
        (headerName) => headerName.toLowerCase() === name,
      )
    )
      continue;
    headers[name] = value;
  }
}

function protectRawResponse(response: Response, requestId: string): Response {
  const headers = new Headers(response.headers);
  applySecurityResponseHeaders(headers);
  headers.set('x-request-id', requestId);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function safeRequestUrl(request: Request): string {
  try {
    const url = new URL(request.url);
    return `${url.origin}${url.pathname}`;
  } catch {
    return request.url.split(/[?#]/, 1)[0] || '/';
  }
}

export function generateRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface ObservedRequest {
  requestId: string;
  startTime: number;
  responseLogged: boolean;
  errorLogged: boolean;
}

const observedRequests = new WeakMap<Request, ObservedRequest>();

export function beginObservedRequest(
  request: Request,
  headers?: ResponseHeaderMap | Headers,
): ObservedRequest {
  let observed = observedRequests.get(request);
  if (!observed) {
    const requestId =
      request.headers.get('x-request-id') || generateRequestId();
    request.headers.set('x-request-id', requestId);
    observed = {
      requestId,
      startTime: performance.now(),
      responseLogged: false,
      errorLogged: false,
    };
    observedRequests.set(request, observed);
    if (!getCurrentRequestId()) enterRequestContext({ requestId });
  }
  if (headers) {
    applySecurityResponseHeaders(headers);
    if (headers instanceof Headers)
      headers.set('x-request-id', observed.requestId);
    else headers['x-request-id'] = observed.requestId;
  }
  return observed;
}

function logObservedResponse(request: Request): ObservedRequest {
  const observed = beginObservedRequest(request);
  if (!observed.responseLogged && runtimeEnv('LOG_LEVEL') === 'debug') {
    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'request',
        request_id: observed.requestId,
        method: request.method,
        url: safeRequestUrl(request),
        duration_ms: Math.round(performance.now() - observed.startTime),
      }),
    );
  }
  observed.responseLogged = true;
  return observed;
}

export function protectObservedResponse(
  request: Request,
  response: Response,
): Response {
  return protectRawResponse(response, logObservedResponse(request).requestId);
}

export function mapObservedError(
  request: Request,
  error: unknown,
  explicitFrameworkCode?: string | number,
): NormalizedApiError {
  const observed = beginObservedRequest(request);
  let normalizedError: NormalizedApiError;
  try {
    normalizedError = normalizeApiError(
      error,
      observed.requestId,
      explicitFrameworkCode,
    );
  } catch {
    normalizedError = errorBody({
      status: 500,
      code: 'internal_server_error',
      message: 'Internal server error',
      correlationId: observed.requestId,
    });
  }
  if (!observed.errorLogged) {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'request_error',
        request_id: observed.requestId,
        method: request.method,
        url: safeRequestUrl(request),
        error: normalizedError.body.error.code,
        duration_ms: Math.round(performance.now() - observed.startTime),
      }),
    );
    observed.errorLogged = true;
  }
  return normalizedError;
}

function standaloneNotFound(request: Request): Promise<Response> {
  beginObservedRequest(request);
  const normalized = mapObservedError(request, undefined, 'NOT_FOUND');
  return Promise.resolve(
    protectObservedResponse(
      request,
      Response.json(normalized.body, { status: normalized.status }),
    ),
  );
}

export const observabilityMiddleware: SupAuthObservabilityPlugin = {
  kind: 'observability',
  name: 'observability',
  fetch: standaloneNotFound,
  handle: standaloneNotFound,
  onRequest(request, headers) {
    beginObservedRequest(request, headers);
  },
  derive(request) {
    const { requestId, startTime } = beginObservedRequest(request);
    return { requestId, startTime };
  },
  onAfterHandle(request, responseValue, headers) {
    beginObservedRequest(request, headers);
    if (!(responseValue instanceof Response)) logObservedResponse(request);
  },
  mapResponse(request, responseValue, headers) {
    if (!(responseValue instanceof Response)) return undefined;
    const csp = responseValue.headers.get('content-security-policy');
    if (csp !== null) headers['content-security-policy'] = csp;
    return protectObservedResponse(request, responseValue);
  },
  onError(request, error, set, explicitCode) {
    beginObservedRequest(request, set.headers);
    const normalizedError = mapObservedError(request, error, explicitCode);
    set.status = normalizedError.status;
    for (const [name, value] of Object.entries(
      apiErrorHeaders(error, normalizedError.status),
    )) {
      set.headers[name] = value;
    }
    return normalizedError.body;
  },
};

const DEFAULT_RETRY_AFTER_SECONDS = 2;

/** 把上游建议的 Retry-After 透传给下游，无建议时用保守默认值。 */
export function apiErrorHeaders(
  error: unknown,
  status: number,
): Record<string, string> {
  if (status !== 503) return {};
  const suggested =
    error instanceof SupaCloudApiError ? error.retryAfterSeconds : undefined;
  const seconds =
    suggested === undefined
      ? DEFAULT_RETRY_AFTER_SECONDS
      : Math.max(1, Math.ceil(suggested));
  return { 'retry-after': String(seconds) };
}

interface NormalizedApiError {
  status: number;
  body: Static<typeof ServerErrorSchema>;
}

interface ApiErrorContract {
  status: number;
  code: string;
  message: string;
  correlationId: string;
  details?: Record<string, unknown>;
}

function classifyFrameworkCode(
  error: unknown,
  explicitFrameworkCode?: string | number,
): string {
  const raw = explicitFrameworkCode ?? frameworkErrorCode(error);
  return typeof raw === 'string' || typeof raw === 'number'
    ? String(raw).trim().toUpperCase().replaceAll('-', '_')
    : '';
}

function normalizeApiError(
  error: unknown,
  correlationId: string,
  explicitFrameworkCode?: string | number,
): NormalizedApiError {
  if (error instanceof ApiContractError) {
    return errorBody({
      status: error.status,
      code: error.code,
      message: error.message,
      correlationId,
      ...(error.details === undefined ? {} : { details: error.details }),
    });
  }
  if (error instanceof SupaCloudApiError)
    return normalizeSupaCloudApiError(error, correlationId);
  const code = classifyFrameworkCode(error, explicitFrameworkCode);
  const errorStatus =
    isRecord(error) && typeof error['status'] === 'number'
      ? error['status']
      : undefined;
  const fallback =
    code === 'NOT_FOUND'
      ? { status: 404, code: 'not_found', message: 'Route not found' }
      : code === 'PARSE' ||
          code === 'INVALID_COOKIE_SIGNATURE' ||
          (code === 'INVALID_COOKIE' && errorStatus === 400)
        ? { status: 400, code: 'invalid_request', message: 'Invalid request' }
        : code === 'VALIDATION'
          ? {
              status: 422,
              code: 'validation_error',
              message: 'Request validation failed',
            }
          : {
              status: 500,
              code: 'internal_server_error',
              message: 'Internal server error',
            };
  return errorBody({ ...fallback, correlationId });
}

function normalizeSupaCloudApiError(
  error: SupaCloudApiError,
  correlationId: string,
): NormalizedApiError {
  if (isStructuredValidationError(error)) {
    return errorBody({
      status: error.status,
      code: 'validation_error',
      message: 'Request validation failed',
      correlationId,
      details: { path: error.path },
    });
  }
  const unavailable = error.status >= 500;
  return errorBody({
    status:
      error.status === 501 || error.status === 404
        ? error.status
        : unavailable
          ? 503
          : error.status,
    code:
      error.status === 501
        ? 'capability_unavailable'
        : error.status === 404
          ? 'not_found'
          : 'supacloud_upstream_error',
    message: unavailable
      ? 'SupaCloud Management API is unavailable'
      : error.body,
    correlationId,
    details: { path: error.path },
  });
}

function parsedErrorRecord(body: string): Record<string, unknown> | null {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch (parseError) {
    if (parseError instanceof SyntaxError) return null;
    throw parseError;
  }
  return isRecord(payload) ? payload : null;
}

function isStructuredValidationError(error: SupaCloudApiError): boolean {
  if (error.status !== 400 && error.status !== 422) return false;
  const payload = parsedErrorRecord(error.body);
  if (!payload) return false;
  const nestedError = isRecord(payload['error']) ? payload['error'] : null;
  return [payload['code'], nestedError?.['code']].some(
    (code) =>
      typeof code === 'string' && code.toLowerCase() === 'validation_error',
  );
}

function errorBody(contract: ApiErrorContract): NormalizedApiError {
  return {
    status: contract.status,
    body: decodeSchema(
      ServerErrorSchema,
      jsonWireValue({
        success: false,
        error: {
          code: contract.code,
          message: contract.message,
          correlation_id: contract.correlationId,
          ...(contract.details ? { details: contract.details } : {}),
        },
      }),
    ),
  };
}

export { getCurrentRequestId } from '../auth/request-context.js';
