import {
  comparePatternRouteSpecificity,
  extractRequestPathname,
  matchNativeRouteSegments,
  parseNativeRouteSegments,
  type BunNativeCompiledPatternSegment,
  type ExtractBunNativeRouteParams,
} from '@supacloud/host';
import {
  Type,
  decodeSchema,
  type TSchema,
} from '../../../shared/src/schema.js';
import type { AdminPrincipal } from '../auth/admin-permissions.js';
import type { AdminSession, SupAuthAdminGuardPlugin } from '../auth/index.js';
import type {
  HttpInvocation,
  HttpOperationOptions,
} from '../http/operation.js';
import type { SupAuthObservabilityPlugin } from '../middleware/index.js';
import { ApiContractError, isRecord } from '../utils/api-contract.js';
import type { ServerContractContext } from '../utils/server-contract.js';

export { Type as t };

type TestAdminAccess =
  | { status: 'authenticated'; session: AdminSession }
  | { status: 'unauthenticated' }
  | {
      status: 'forbidden';
      reason: 'admin_mfa_required' | 'admin_access_forbidden';
    };

export interface TestResponseSet {
  status?: number | string | undefined;
  headers: Record<string, string | number>;
}

export interface TestRouteContext<Path extends string = string> {
  request: Request;
  params: ExtractBunNativeRouteParams<Path>;
  query: Record<string, string | undefined>;
  body: unknown;
  headers: Record<string, string | undefined>;
  set: TestResponseSet;
  requestId?: string | undefined;
  startTime?: number | undefined;
  adminAccess?: TestAdminAccess | null | undefined;
  adminPrincipal?: AdminPrincipal | null | undefined;
  adminCorrelationId?: string | undefined;
}

export interface TestRouteDetail {
  hide?: boolean | undefined;
  summary?: string | undefined;
  tags?: readonly string[] | undefined;
  requestBody?: unknown;
  parameters?: unknown;
  responses?: unknown;
  'x-supauth-contract'?: unknown;
  'x-supauth-input-schema'?: unknown;
  'x-supauth-normalized-input'?: unknown;
  [key: string]: unknown;
}

export type TestBeforeHandleHook = (
  context: ServerContractContext,
) => unknown | Promise<unknown>;
export type TestAfterHandleHook = (
  context: ServerContractContext & {
    responseValue: unknown;
    set: TestResponseSet;
  },
) => unknown | Promise<unknown>;

export interface TestRouteOptions {
  parse?: 'none' | undefined;
  body?: TSchema | undefined;
  detail?: TestRouteDetail | undefined;
  beforeHandle?: TestBeforeHandleHook | undefined;
  afterHandle?: TestAfterHandleHook | undefined;
}

export interface TestRegisteredRoute {
  readonly method: string;
  readonly path: string;
  readonly hooks: {
    readonly parse?: 'none' | undefined;
    readonly body?: TSchema | undefined;
    readonly detail?: TestRouteDetail | undefined;
    readonly beforeHandle?: readonly TestBeforeHandleHook[] | undefined;
    readonly afterHandle?: readonly TestAfterHandleHook[] | undefined;
  };
}

export type TestRouteHandler<Path extends string = string> = (
  context: TestRouteContext<Path>,
) => unknown | Promise<unknown>;

export type TestErrorHandler = (context: {
  request: Request;
  error: unknown;
  set: TestResponseSet;
}) => unknown | Promise<unknown>;

type TestPlugin =
  TestHttpApp | SupAuthObservabilityPlugin | SupAuthAdminGuardPlugin;

interface CompiledTestRoute {
  readonly method: string;
  readonly path: string;
  readonly order: number;
  readonly segments: readonly BunNativeCompiledPatternSegment[];
  readonly options: TestRouteOptions;
  readonly guards: readonly SupAuthAdminGuardPlugin[];
  readonly beforeHandlers: readonly ((
    context: TestRouteContext<string>,
  ) => unknown | Promise<unknown>)[];
  readonly handler: (
    context: TestRouteContext<string>,
  ) => unknown | Promise<unknown>;
}

const STATUS_BY_PHRASE: Readonly<Record<string, number>> = {
  OK: 200,
  Created: 201,
  Accepted: 202,
  'No Content': 204,
  'Moved Permanently': 301,
  Found: 302,
  'See Other': 303,
  'Temporary Redirect': 307,
  'Permanent Redirect': 308,
  'Bad Request': 400,
  Unauthorized: 401,
  Forbidden: 403,
  'Not Found': 404,
  Conflict: 409,
  'Unprocessable Entity': 422,
  'Too Many Requests': 429,
  'Internal Server Error': 500,
  'Not Implemented': 501,
  'Bad Gateway': 502,
  'Service Unavailable': 503,
  'Gateway Timeout': 504,
};

function normalizeTestPath(path: string): string {
  const collapsed = `/${path}`.replace(/\/+/g, '/');
  return collapsed.length > 1 && collapsed.endsWith('/')
    ? collapsed.replace(/\/+$/, '')
    : collapsed;
}

function resolveNumericStatus(
  status: number | string | undefined,
  fallback = 200,
): number {
  if (status === undefined) return fallback;
  if (typeof status === 'number') return status;
  if (/^\d{3}$/.test(status)) return Number(status);
  return STATUS_BY_PHRASE[status] ?? fallback;
}

function buildHeaders(raw: Record<string, string | number>): Headers {
  return new Headers(
    Object.entries(raw).map(([key, value]): [string, string] => [
      key,
      String(value),
    ]),
  );
}

function toResponse(
  value: unknown,
  set: TestResponseSet,
  defaultStatus = 200,
): Response {
  const extraHeaders = buildHeaders(set.headers);
  if (value instanceof Response) {
    if ([...extraHeaders].length === 0) return value;
    const merged = new Headers(value.headers);
    for (const [name, content] of extraHeaders) {
      if (name === 'set-cookie') merged.append(name, content);
      else if (!merged.has(name)) merged.set(name, content);
    }
    return new Response(value.body, {
      status: value.status,
      statusText: value.statusText,
      headers: merged,
    });
  }
  const status = resolveNumericStatus(set.status, defaultStatus);
  if (
    status === 204 ||
    status === 205 ||
    status === 304 ||
    value === undefined ||
    value === null
  ) {
    return new Response(null, { status, headers: extraHeaders });
  }
  if (typeof value === 'string') {
    if (!extraHeaders.has('content-type')) {
      extraHeaders.set('content-type', 'text/plain;charset=utf-8');
    }
    return new Response(value, { status, headers: extraHeaders });
  }
  if (
    value instanceof Blob ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value) ||
    value instanceof FormData ||
    value instanceof URLSearchParams ||
    value instanceof ReadableStream
  ) {
    if (ArrayBuffer.isView(value)) {
      const copy = new Uint8Array(value.byteLength);
      copy.set(
        new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
      );
      return new Response(copy, { status, headers: extraHeaders });
    }
    return new Response(value, { status, headers: extraHeaders });
  }
  if (!extraHeaders.has('content-type')) {
    extraHeaders.set('content-type', 'application/json');
  }
  return new Response(JSON.stringify(value), { status, headers: extraHeaders });
}

function parseQueryRecord(rawUrl: string): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of new URL(rawUrl).searchParams.entries()) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype')
      continue;
    result[key] = value;
  }
  return result;
}

async function parseTestRequestBody(
  request: Request,
  options: TestRouteOptions,
): Promise<unknown> {
  if (
    options.parse === 'none' ||
    request.method === 'GET' ||
    request.method === 'HEAD' ||
    request.body === null
  ) {
    return undefined;
  }
  const copy = request.clone();
  const mediaType = request.headers
    .get('content-type')
    ?.split(';')[0]
    ?.trim()
    .toLowerCase();
  if (mediaType === 'application/json' || mediaType?.endsWith('+json')) {
    const raw = await copy.text();
    if (raw.length === 0) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      throw Object.assign(new Error('Bad Request'), {
        code: 'PARSE',
        status: 400,
      });
    }
  }
  if (
    mediaType === 'multipart/form-data' ||
    mediaType === 'application/x-www-form-urlencoded'
  ) {
    const form = await copy.formData();
    return Object.fromEntries(
      [...new Set(form.keys())].map((name) => {
        const values = form.getAll(name);
        return [name, values.length === 1 ? values[0] : values];
      }),
    );
  }
  if (!mediaType || mediaType.startsWith('text/')) {
    return copy.text();
  }
  return copy.arrayBuffer();
}

function isObservabilityPlugin(
  plugin: TestPlugin,
): plugin is SupAuthObservabilityPlugin {
  return 'kind' in plugin && plugin.kind === 'observability';
}

function isAdminGuardPlugin(
  plugin: TestPlugin,
): plugin is SupAuthAdminGuardPlugin {
  return 'kind' in plugin && plugin.kind === 'admin-auth-guard';
}

/**
 * 面向 auth-server 路由组单测的零 Elysia 轻量 HTTP 测试宿主，
 * 底层直接复用 `@supacloud/host` 的路径分段与优先级匹配器。
 */
export class TestHttpApp {
  private readonly entries: CompiledTestRoute[] = [];
  private readonly observabilityPlugins: SupAuthObservabilityPlugin[] = [];
  private readonly adminGuards: SupAuthAdminGuardPlugin[] = [];
  private readonly beforeHandlers: Array<
    (context: TestRouteContext<string>) => unknown | Promise<unknown>
  > = [];
  private readonly errorHandlers: TestErrorHandler[] = [];
  private nextOrder = 0;

  constructor(_options?: { name?: string }) {}

  get routes(): readonly TestRegisteredRoute[] {
    return this.entries.map((entry) => {
      const afterHooks: TestAfterHandleHook[] = [
        ...(entry.options.afterHandle ? [entry.options.afterHandle] : []),
        ...(this.observabilityPlugins.length > 0
          ? [
              (
                ctx: ServerContractContext & {
                  responseValue: unknown;
                  set: TestResponseSet;
                },
              ) => {
                for (const obs of this.observabilityPlugins) {
                  obs.onAfterHandle(
                    ctx.request,
                    ctx.responseValue,
                    ctx.set.headers,
                  );
                }
              },
            ]
          : []),
      ];
      const beforeHooks: TestBeforeHandleHook[] = [
        ...(entry.options.beforeHandle ? [entry.options.beforeHandle] : []),
      ];
      return {
        method: entry.method,
        path: entry.path,
        hooks: {
          ...(entry.options.parse === undefined
            ? {}
            : { parse: entry.options.parse }),
          ...(entry.options.body === undefined
            ? {}
            : { body: entry.options.body }),
          ...(entry.options.detail === undefined
            ? {}
            : { detail: entry.options.detail }),
          beforeHandle: beforeHooks,
          afterHandle: afterHooks,
        },
      };
    });
  }

  compile(): this {
    return this;
  }

  use(plugin: TestPlugin): this {
    if (isObservabilityPlugin(plugin)) {
      if (!this.observabilityPlugins.includes(plugin)) {
        this.observabilityPlugins.push(plugin);
      }
      return this;
    }
    if (isAdminGuardPlugin(plugin)) {
      if (!this.adminGuards.includes(plugin)) {
        this.adminGuards.push(plugin);
      }
      return this;
    }
    for (const obs of plugin.observabilityPlugins) {
      if (!this.observabilityPlugins.includes(obs))
        this.observabilityPlugins.push(obs);
    }
    for (const entry of plugin.entries) {
      const mergedGuards = [...this.adminGuards];
      for (const guard of entry.guards) {
        if (!mergedGuards.includes(guard)) mergedGuards.push(guard);
      }
      this.entries.push({
        ...entry,
        order: this.nextOrder++,
        guards: mergedGuards,
        beforeHandlers: [...this.beforeHandlers, ...entry.beforeHandlers],
      });
    }
    for (const guard of plugin.adminGuards) {
      if (!this.adminGuards.includes(guard)) this.adminGuards.push(guard);
    }
    for (const before of plugin.beforeHandlers) {
      this.beforeHandlers.push(before);
    }
    for (const errHandler of plugin.errorHandlers) {
      this.errorHandlers.push(errHandler);
    }
    return this;
  }

  onBeforeHandle(
    handler: (context: TestRouteContext<string>) => unknown | Promise<unknown>,
  ): this {
    this.beforeHandlers.push(handler);
    return this;
  }

  onError(handler: TestErrorHandler): this {
    this.errorHandlers.push(handler);
    return this;
  }

  route<Path extends string>(
    method: string,
    path: Path,
    handler: TestRouteHandler<Path>,
  ): this;
  route<Path extends string>(
    method: string,
    path: Path,
    options: TestRouteOptions,
    handler: TestRouteHandler<Path>,
  ): this;
  route<Path extends string>(
    method: string,
    path: Path,
    optionsOrHandler: TestRouteOptions | TestRouteHandler<Path>,
    maybeHandler?: TestRouteHandler<Path>,
  ): this {
    const cleanPath = normalizeTestPath(path);
    const parsed = parseNativeRouteSegments(cleanPath);
    const options: TestRouteOptions =
      typeof optionsOrHandler === 'function' ? {} : optionsOrHandler;
    const typedHandler =
      typeof optionsOrHandler === 'function' ? optionsOrHandler : maybeHandler;
    if (!typedHandler) {
      throw new Error(`Missing route handler for ${method} ${cleanPath}`);
    }
    const erasedHandler = (
      ctx: TestRouteContext<string>,
    ): unknown | Promise<unknown> =>
      typedHandler(ctx as TestRouteContext<Path>);
    this.entries.push({
      method: method.toUpperCase(),
      path: cleanPath,
      order: this.nextOrder++,
      segments: parsed.segments,
      options,
      guards: [...this.adminGuards],
      beforeHandlers: [...this.beforeHandlers],
      handler: erasedHandler,
    });
    return this;
  }

  get<Path extends string>(path: Path, handler: TestRouteHandler<Path>): this;
  get<Path extends string>(
    path: Path,
    options: TestRouteOptions,
    handler: TestRouteHandler<Path>,
  ): this;
  get<Path extends string>(
    path: Path,
    optionsOrHandler: TestRouteOptions | TestRouteHandler<Path>,
    maybeHandler?: TestRouteHandler<Path>,
  ): this {
    return typeof optionsOrHandler === 'function'
      ? this.route('GET', path, optionsOrHandler)
      : this.route(
          'GET',
          path,
          optionsOrHandler,
          maybeHandler as TestRouteHandler<Path>,
        );
  }

  post<Path extends string>(path: Path, handler: TestRouteHandler<Path>): this;
  post<Path extends string>(
    path: Path,
    options: TestRouteOptions,
    handler: TestRouteHandler<Path>,
  ): this;
  post<Path extends string>(
    path: Path,
    optionsOrHandler: TestRouteOptions | TestRouteHandler<Path>,
    maybeHandler?: TestRouteHandler<Path>,
  ): this {
    return typeof optionsOrHandler === 'function'
      ? this.route('POST', path, optionsOrHandler)
      : this.route(
          'POST',
          path,
          optionsOrHandler,
          maybeHandler as TestRouteHandler<Path>,
        );
  }

  put<Path extends string>(path: Path, handler: TestRouteHandler<Path>): this;
  put<Path extends string>(
    path: Path,
    options: TestRouteOptions,
    handler: TestRouteHandler<Path>,
  ): this;
  put<Path extends string>(
    path: Path,
    optionsOrHandler: TestRouteOptions | TestRouteHandler<Path>,
    maybeHandler?: TestRouteHandler<Path>,
  ): this {
    return typeof optionsOrHandler === 'function'
      ? this.route('PUT', path, optionsOrHandler)
      : this.route(
          'PUT',
          path,
          optionsOrHandler,
          maybeHandler as TestRouteHandler<Path>,
        );
  }

  patch<Path extends string>(path: Path, handler: TestRouteHandler<Path>): this;
  patch<Path extends string>(
    path: Path,
    options: TestRouteOptions,
    handler: TestRouteHandler<Path>,
  ): this;
  patch<Path extends string>(
    path: Path,
    optionsOrHandler: TestRouteOptions | TestRouteHandler<Path>,
    maybeHandler?: TestRouteHandler<Path>,
  ): this {
    return typeof optionsOrHandler === 'function'
      ? this.route('PATCH', path, optionsOrHandler)
      : this.route(
          'PATCH',
          path,
          optionsOrHandler,
          maybeHandler as TestRouteHandler<Path>,
        );
  }

  delete<Path extends string>(
    path: Path,
    handler: TestRouteHandler<Path>,
  ): this;
  delete<Path extends string>(
    path: Path,
    options: TestRouteOptions,
    handler: TestRouteHandler<Path>,
  ): this;
  delete<Path extends string>(
    path: Path,
    optionsOrHandler: TestRouteOptions | TestRouteHandler<Path>,
    maybeHandler?: TestRouteHandler<Path>,
  ): this {
    return typeof optionsOrHandler === 'function'
      ? this.route('DELETE', path, optionsOrHandler)
      : this.route(
          'DELETE',
          path,
          optionsOrHandler,
          maybeHandler as TestRouteHandler<Path>,
        );
  }

  private match(
    method: string,
    pathname: string,
  ): { route: CompiledTestRoute; params: Record<string, string> } | undefined {
    const upper = method.toUpperCase();
    const parts =
      pathname === '/'
        ? []
        : pathname.split('/').filter((part) => part.length > 0);
    const candidates = this.entries
      .filter(
        (entry) =>
          entry.method === upper ||
          (upper === 'HEAD' && entry.method === 'GET'),
      )
      .sort(comparePatternRouteSpecificity);
    for (const candidate of candidates) {
      const matchedParams = matchNativeRouteSegments(candidate.segments, parts);
      if (matchedParams !== undefined) {
        return { route: candidate, params: matchedParams };
      }
    }
    return undefined;
  }

  private finalizeOutput(
    request: Request,
    rawValue: unknown,
    set: TestResponseSet,
    defaultStatus = 200,
  ): Response {
    for (const obs of this.observabilityPlugins) {
      obs.onAfterHandle(request, rawValue, set.headers);
    }
    for (const obs of this.observabilityPlugins) {
      const mapped = obs.mapResponse(request, rawValue, set.headers);
      if (mapped !== undefined) {
        return request.method === 'HEAD' && mapped.body !== null
          ? new Response(null, {
              status: mapped.status,
              statusText: mapped.statusText,
              headers: mapped.headers,
            })
          : mapped;
      }
    }
    const response = toResponse(rawValue, set, defaultStatus);
    return request.method === 'HEAD' && response.body !== null
      ? new Response(null, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        })
      : response;
  }

  fetch = (request: Request): Promise<Response> => this.handle(request);

  async handle(
    input: Request | string | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const request = input instanceof Request ? input : new Request(input, init);
    const set: TestResponseSet = { headers: {} };
    for (const obs of this.observabilityPlugins) {
      obs.onRequest(request, set.headers);
    }

    try {
      const pathname = extractRequestPathname(request.url);
      const matched = this.match(request.method, pathname);
      if (!matched) {
        throw Object.assign(new Error('Not Found'), {
          code: 'NOT_FOUND',
          status: 404,
        });
      }

      const headers = Object.fromEntries(request.headers);
      const query = parseQueryRecord(request.url);
      const ctx: TestRouteContext<string> = {
        request,
        params: matched.params,
        query,
        body: undefined,
        headers,
        set,
      };

      for (const obs of this.observabilityPlugins) {
        const derived = obs.derive(request);
        ctx.requestId = derived.requestId;
        ctx.startTime = derived.startTime;
      }

      for (const guard of matched.route.guards) {
        const derived = await guard.derive(request, headers);
        ctx.adminAccess = derived.adminAccess;
        ctx.adminPrincipal = derived.adminPrincipal;
        ctx.adminCorrelationId = derived.adminCorrelationId;
        const denied = await guard.beforeHandle(request, headers, derived);
        if (denied !== undefined) {
          return this.finalizeOutput(request, denied, set);
        }
      }

      for (const beforeHook of matched.route.beforeHandlers) {
        const early = await beforeHook(ctx);
        if (early !== undefined) {
          return this.finalizeOutput(request, early, set);
        }
      }

      ctx.body = await parseTestRequestBody(request, matched.route.options);
      if (matched.route.options.body) {
        try {
          decodeSchema(matched.route.options.body, ctx.body);
        } catch {
          throw Object.assign(new Error('Validation failed'), {
            code: 'VALIDATION',
            status: 422,
          });
        }
      }

      let responseValue: unknown;
      if (matched.route.options.beforeHandle) {
        const early = await matched.route.options.beforeHandle(ctx);
        responseValue =
          early === undefined ? await matched.route.handler(ctx) : early;
      } else {
        responseValue = await matched.route.handler(ctx);
      }

      if (matched.route.options.afterHandle) {
        await matched.route.options.afterHandle({ ...ctx, responseValue });
      }

      return this.finalizeOutput(request, responseValue, set);
    } catch (error) {
      for (const customErrorHandler of this.errorHandlers) {
        const handled = await customErrorHandler({ request, error, set });
        if (handled !== undefined) {
          return this.finalizeOutput(
            request,
            handled,
            set,
            resolveNumericStatus(set.status, 500),
          );
        }
      }
      const firstObs = this.observabilityPlugins[0];
      if (firstObs) {
        const body = firstObs.onError(request, error, set);
        return this.finalizeOutput(
          request,
          body,
          set,
          resolveNumericStatus(set.status, 500),
        );
      }
      if (error instanceof ApiContractError) {
        set.status = error.status;
        return toResponse(
          {
            success: false,
            error: { code: error.code, message: error.message },
          },
          set,
          error.status,
        );
      }
      const status =
        isRecord(error) && typeof error['status'] === 'number'
          ? error['status']
          : 500;
      set.status = status;
      return toResponse(
        {
          message:
            error instanceof Error ? error.message : 'Internal Server Error',
        },
        set,
        status,
      );
    }
  }
}

export { TestHttpApp as Elysia };

interface TestOperation {
  readonly method: string;
  readonly path: string;
  readonly options: Pick<
    HttpOperationOptions,
    'detail' | 'beforeHandle' | 'afterHandle'
  >;
  invoke(input: HttpInvocation): Promise<Response>;
}

interface TestOperationGroup {
  readonly prefix: string;
  readonly operations:
    Readonly<Record<string, TestOperation>> | readonly TestOperation[];
}

/** 仅用于业务操作的单元测试；生产路由仍由 compiled runtime 注册。 */
export function operationTestPlugin(
  input: TestOperationGroup | readonly TestOperationGroup[],
): TestHttpApp {
  const app = new TestHttpApp();
  const groups = 'prefix' in input ? [input] : input;
  for (const group of groups) {
    for (const operation of Object.values(group.operations)) {
      // invoke 内部已执行完整的契约 before/after 校验；这里仅保留 hooks 元数据供边界单测读取。
      const declaredAfter = operation.options.afterHandle;
      app.route(
        operation.method,
        `${group.prefix}${operation.path}`,
        {
          parse: 'none',
          ...(operation.options.detail === undefined
            ? {}
            : { detail: operation.options.detail }),
          ...(declaredAfter === undefined
            ? {}
            : {
                afterHandle: async () => {
                  void declaredAfter;
                },
              }),
        },
        ({ request, params, query }) =>
          operation.invoke({ request, params, query }),
      );
    }
  }
  return app;
}
