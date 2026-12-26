import {
  createApplication,
  parseLowercaseHeaders,
  type CompiledController,
  type CompiledModule,
  type CompiledRoute,
} from '@supacloud/host';
import { enforceStartupConfig, getConfig } from './config/index.js';
import {
  apiErrorHeaders,
  beginObservedRequest,
  mapObservedError,
  protectObservedResponse,
} from './middleware/index.js';
import { applyCorsHeaders, handleCorsPreflight } from './http/cors.js';
import { buildSupAuthOpenApi, swaggerHtml } from './http/documentation.js';
import { httpOperations } from './http/operations.js';
import type { HttpInvocation } from './http/operation.js';
import { isRecord } from './utils/api-contract.js';

export interface SupAuthRuntimeRoute {
  readonly method: string;
  readonly path: string;
  readonly hooks: {
    readonly body?: unknown;
    readonly detail: Record<string, unknown>;
  };
}

export interface SupAuthHttpApplication {
  readonly routes: readonly SupAuthRuntimeRoute[];
  readonly server: null;
  handle(
    input: Request | string | URL,
    options?: RequestInit,
  ): Promise<Response>;
}

function normalizePath(path: string): string {
  return path.replace(/\/+/g, '/').replace(/\/+$/, '') || '/';
}

function routeKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${normalizePath(path)}`;
}

function parseRequestQuery(rawUrl: string): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  for (const [key, value] of new URL(rawUrl).searchParams.entries()) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype')
      continue;
    if (Object.hasOwn(query, key)) {
      const existing = query[key];
      if (Array.isArray(existing)) existing.push(value);
      else query[key] = [existing, value];
    } else {
      query[key] = value;
    }
  }
  return query;
}

export function createSupAuthHttpApplication(
  modules: readonly CompiledModule[],
  services: Record<string, Record<string, unknown>>,
): SupAuthHttpApplication {
  const config = getConfig();
  enforceStartupConfig(config);

  const operationOptions = new Map(
    httpOperations.map(
      (operation) =>
        [
          routeKey(operation.method, operation.path),
          operation.options,
        ] as const,
    ),
  );
  const headAliases = new Map<string, string>();
  const registeredRoutes: Array<{
    method: string;
    path: string;
    initialDetail?: Record<string, unknown>;
  }> = [];
  const matchedRequests = new WeakSet<Request>();

  const errorMapper = (
    error: unknown,
    context: { request: Request; frameworkCode?: string | number | undefined },
  ): Response => {
    const failure = mapObservedError(
      context.request,
      error,
      context.frameworkCode,
    );
    return Response.json(failure.body, {
      status: failure.status,
      headers: apiErrorHeaders(error, failure.status),
    });
  };

  const adaptedModules: CompiledModule[] = [];
  for (const module of modules) {
    const owned = services[module.name];
    if (!owned) throw new Error(`Missing compiled services for ${module.name}`);
    const controllerMap = new Map<CompiledController, CompiledController>();
    const headRoutesByController = new Map<
      CompiledController,
      CompiledRoute[]
    >();

    const controllers: CompiledController[] = module.controllers.map(
      (controller) => {
        const aliases: CompiledRoute[] = [];
        for (const route of controller.routes) {
          if (
            route.method !== 'GET' ||
            controller.routes.some(
              (candidate) =>
                candidate.method === 'HEAD' && candidate.path === route.path,
            )
          )
            continue;
          const path = normalizePath(`${controller.path}/${route.path}`);
          headAliases.set(routeKey('HEAD', path), routeKey('GET', path));
          aliases.push({ ...route, method: 'HEAD' });
        }
        const nextController: CompiledController = {
          ...controller,
          routes: [...controller.routes, ...aliases],
        };
        controllerMap.set(controller, nextController);
        headRoutesByController.set(nextController, aliases);
        return nextController;
      },
    );

    const adaptedModule: CompiledModule = {
      name: module.name,
      createServices: () => owned,
      ...(module.createRequestScope
        ? { createRequestScope: module.createRequestScope }
        : {}),
      ...(module.destroyRequestScope
        ? { destroyRequestScope: module.destroyRequestScope }
        : {}),
      ...(module.aspects ? { aspects: module.aspects } : {}),
      ...(module.aspectPipeline
        ? { aspectPipeline: module.aspectPipeline }
        : {}),
      controllers,
      commands: module.commands ?? [],
      jobs: module.jobs ?? [],
      registerRoutes(register) {
        if (module.registerRoutes) {
          module.registerRoutes((origController, origRoute, rawPath) => {
            const targetController =
              controllerMap.get(origController) ?? origController;
            const cleanPath = normalizePath(rawPath);
            registeredRoutes.push({
              method: origRoute.method,
              path: cleanPath,
            });
            register(targetController, origRoute, cleanPath);
          });
        } else {
          for (const controller of controllers) {
            const aliases = headRoutesByController.get(controller) ?? [];
            for (const route of controller.routes) {
              if (aliases.includes(route)) continue;
              const cleanPath = normalizePath(
                `${controller.path}/${route.path}`,
              );
              registeredRoutes.push({ method: route.method, path: cleanPath });
              register(controller, route, cleanPath);
            }
          }
        }
        for (const controller of controllers) {
          const aliases = headRoutesByController.get(controller) ?? [];
          for (const headRoute of aliases) {
            const cleanPath = normalizePath(
              `${controller.path}/${headRoute.path}`,
            );
            registeredRoutes.push({ method: 'HEAD', path: cleanPath });
            register(controller, headRoute, cleanPath);
          }
        }
      },
    };
    adaptedModules.push(adaptedModule);
  }

  const openApi = buildSupAuthOpenApi(httpOperations);
  const swaggerDetail: Record<string, unknown> = {
    hide: true,
    'x-supauth-contract': {
      request: 'none',
      response: 'html',
      source: 'infra.swagger.ui',
    },
  };
  const swaggerJsonDetail: Record<string, unknown> = {
    hide: true,
    'x-supauth-contract': {
      request: 'none',
      response: 'protocol',
      source: 'infra.swagger.openapi',
    },
  };
  const swaggerHeadDetail: Record<string, unknown> = {
    hide: true,
    'x-supauth-contract': {
      request: 'none',
      response: 'empty',
      source: 'infra.swagger.ui',
    },
  };
  const swaggerJsonHeadDetail: Record<string, unknown> = {
    hide: true,
    'x-supauth-contract': {
      request: 'none',
      response: 'empty',
      source: 'infra.swagger.openapi',
    },
  };
  const corsDetail: Record<string, unknown> = {
    hide: true,
    'x-supauth-contract': {
      request: 'protocol',
      response: 'empty',
      source: 'infra.cors.preflight',
    },
  };

  const infraControllerService = {
    getSwagger: () => swaggerHtml(),
    getSwaggerJson: () => Response.json(openApi),
    headSwagger: () => new Response(null, { headers: swaggerHtml().headers }),
    headSwaggerJson: () =>
      new Response(null, { headers: { 'content-type': 'application/json' } }),
    optionsPreflight: () => new Response(null, { status: 204 }),
  };

  const infraRoutes: Array<{
    route: CompiledRoute;
    fullPath: string;
    detail: Record<string, unknown>;
  }> = [
    {
      fullPath: '/swagger',
      detail: swaggerDetail,
      route: {
        method: 'GET',
        path: '/swagger',
        handler: 'getSwagger',
        nativeResponse: true,
        invoker: () => infraControllerService.getSwagger(),
      },
    },
    {
      fullPath: '/swagger/json',
      detail: swaggerJsonDetail,
      route: {
        method: 'GET',
        path: '/swagger/json',
        handler: 'getSwaggerJson',
        nativeResponse: true,
        invoker: () => infraControllerService.getSwaggerJson(),
      },
    },
    {
      fullPath: '/swagger',
      detail: swaggerHeadDetail,
      route: {
        method: 'HEAD',
        path: '/swagger',
        handler: 'headSwagger',
        nativeResponse: true,
        invoker: () => infraControllerService.headSwagger(),
      },
    },
    {
      fullPath: '/swagger/json',
      detail: swaggerJsonHeadDetail,
      route: {
        method: 'HEAD',
        path: '/swagger/json',
        handler: 'headSwaggerJson',
        nativeResponse: true,
        invoker: () => infraControllerService.headSwaggerJson(),
      },
    },
    {
      fullPath: '/',
      detail: corsDetail,
      route: {
        method: 'OPTIONS',
        path: '/',
        handler: 'optionsPreflight',
        nativeResponse: true,
        invoker: () => infraControllerService.optionsPreflight(),
      },
    },
    {
      fullPath: '/*',
      detail: corsDetail,
      route: {
        method: 'OPTIONS',
        path: '/*',
        handler: 'optionsPreflight',
        nativeResponse: true,
        invoker: () => infraControllerService.optionsPreflight(),
      },
    },
  ];

  const infraController: CompiledController = {
    path: '',
    serviceKey: 'infraController',
    scope: 'application',
    routes: infraRoutes.map((item) => item.route),
  };

  const infrastructureModule: CompiledModule = {
    name: '__supauth_infrastructure__',
    createServices: () => ({ infraController: infraControllerService }),
    controllers: [infraController],
    commands: [],
    jobs: [],
    registerRoutes(register) {
      for (const item of infraRoutes) {
        registeredRoutes.push({
          method: item.route.method,
          path: item.fullPath,
          initialDetail: item.detail,
        });
        register(infraController, item.route, item.fullPath);
      }
    },
  };

  const hostApp = createApplication<HttpInvocation>({
    name: 'supauth-http',
    modules: [...adaptedModules, infrastructureModule],
    requestContext: (request, context): HttpInvocation => {
      matchedRequests.add(request);
      return {
        request,
        ...(Object.keys(context.params).length === 0
          ? {}
          : { params: context.params }),
        query: parseRequestQuery(request.url),
        headers: parseLowercaseHeaders(request.headers),
      };
    },
    errorMapper,
  });

  return {
    get routes(): readonly SupAuthRuntimeRoute[] {
      return registeredRoutes.map((entry) => {
        const key = routeKey(entry.method, entry.path);
        const headSource = headAliases.get(key);
        const operation = operationOptions.get(headSource ?? key);
        const baseDetail: Record<string, unknown> = entry.initialDetail
          ? { ...entry.initialDetail }
          : {};
        if (!operation) {
          return {
            method: entry.method,
            path: entry.path,
            hooks: { detail: baseDetail },
          };
        }
        const detail: Record<string, unknown> = {
          ...baseDetail,
          ...operation.detail,
        };
        if (headSource) {
          detail['hide'] = true;
          const contract = detail['x-supauth-contract'];
          if (isRecord(contract))
            detail['x-supauth-contract'] = { ...contract, response: 'empty' };
          const responses = detail['responses'];
          if (isRecord(responses))
            detail['responses'] = Object.fromEntries(
              Object.entries(responses).map(([status, response]) => {
                if (!isRecord(response)) return [status, response];
                const emptyResponse = { ...response };
                delete emptyResponse['content'];
                delete emptyResponse['x-supauth-response-alternatives'];
                return [status, emptyResponse];
              }),
            );
        }
        return {
          method: entry.method,
          path: entry.path,
          hooks: {
            ...(operation.body === undefined ? {} : { body: operation.body }),
            detail,
          },
        };
      });
    },
    get server() {
      return null;
    },
    async handle(input, options) {
      const request =
        input instanceof Request ? input : new Request(input, options);
      beginObservedRequest(request);
      let response: Response;
      try {
        const preflight = handleCorsPreflight(request, config.corsOrigins);
        if (preflight) {
          response = preflight;
        } else {
          const candidate = await hostApp.handle(request);
          response =
            !matchedRequests.has(request) &&
            (candidate.status === 404 || candidate.status === 405)
              ? errorMapper(undefined, { request, frameworkCode: 'NOT_FOUND' })
              : candidate;
        }
      } catch (error) {
        response = errorMapper(error, { request });
      }
      if (request.method === 'HEAD' && response.body !== null) {
        response = new Response(null, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      }
      return applyCorsHeaders(
        request,
        protectObservedResponse(request, response),
        config.corsOrigins,
      );
    },
  };
}
