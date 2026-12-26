import { describe, expect, spyOn, test } from 'bun:test';
import { Elysia } from './http-fixture.js';
import type { CompiledModule } from '@supacloud/host';
import { ApiContractError } from '../utils/api-contract.js';
import { observabilityMiddleware } from '../middleware/index.js';
import { SupaCloudApiError } from '../supacloud/adapter.js';
import { applyCorsHeaders } from '../http/cors.js';
import { createSupAuthHttpApplication } from '../http-application.js';

const expectedHeaders = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'content-security-policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'",
};

const nativeApp = new Elysia()
  .use(observabilityMiddleware)
  .get('/ok', () => ({ success: true }))
  .get(
    '/raw',
    () =>
      new Response('<!doctype html>', {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Strict-Transport-Security': 'max-age=0',
          'X-Content-Type-Options': 'off',
          'X-Frame-Options': 'ALLOW',
          'Referrer-Policy': 'unsafe-url',
          'Permissions-Policy': '*',
        },
      }),
  )
  .get(
    '/route-csp',
    () =>
      new Response('<!doctype html>', {
        headers: {
          'Content-Security-Policy':
            "default-src 'none'; frame-ancestors 'none'",
        },
      }),
  )
  .get('/error', () => {
    throw new ApiContractError(502, 'upstream_failed', 'Upstream failed');
  })
  .get('/validation-400', () => {
    throw new SupaCloudApiError(
      400,
      JSON.stringify({
        message: 'slug must contain 2 to 120 URL-safe characters',
        code: 'VALIDATION_ERROR',
      }),
      '/v1/organizations',
    );
  })
  .get('/validation-422', () => {
    throw new SupaCloudApiError(
      422,
      JSON.stringify({ code: 'VALIDATION_ERROR', message: 'internal detail' }),
      '/v1/organizations',
    );
  })
  .get('/unknown-400', () => {
    throw new SupaCloudApiError(
      400,
      JSON.stringify({ code: 'CONFLICT', message: 'duplicate organization' }),
      '/v1/organizations',
    );
  })
  .get('/upstream-500', () => {
    throw new SupaCloudApiError(
      500,
      'internal upstream failure',
      '/v1/organizations',
    );
  });

const app = {
  async handle(request: Request) {
    return applyCorsHeaders(request, await nativeApp.handle(request), [
      'https://client.example.test',
    ]);
  },
};

function expectSecurityHeaders(response: Response) {
  for (const [name, expected] of Object.entries(expectedHeaders)) {
    expect(response.headers.get(name)).toBe(expected);
  }
}

describe('Function security response headers', () => {
  test('protects successful responses', async () => {
    const response = await app.handle(
      new Request('https://auth.example.test/ok'),
    );

    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
  });

  test('overrides conflicting headers on raw hosted-page responses', async () => {
    const response = await app.handle(
      new Request('https://auth.example.test/raw', {
        headers: { Origin: 'https://client.example.test' },
      }),
    );

    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('access-control-allow-origin')).toBe(
      'https://client.example.test',
    );
    expectSecurityHeaders(response);
  });

  test('preserves a stricter route-specific CSP', async () => {
    const response = await app.handle(
      new Request('https://auth.example.test/route-csp'),
    );

    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
  });

  test('protects normalized error responses', async () => {
    const response = await app.handle(
      new Request('https://auth.example.test/error'),
    );

    expect(response.status).toBe(502);
    expectSecurityHeaders(response);
  });

  test.each([400, 422])(
    'normalizes structured %d validation errors without exposing upstream details',
    async (status) => {
      const response = await app.handle(
        new Request(`https://auth.example.test/validation-${status}`),
      );

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        success: false,
        error: {
          code: 'validation_error',
          message: 'Request validation failed',
          correlation_id: expect.any(String),
          details: { path: '/v1/organizations' },
        },
      });
      expectSecurityHeaders(response);
    },
  );

  test('preserves unknown 400 and sanitized 5xx behavior', async () => {
    const badRequest = await app.handle(
      new Request('https://auth.example.test/unknown-400'),
    );
    const unavailable = await app.handle(
      new Request('https://auth.example.test/upstream-500'),
    );

    expect(badRequest.status).toBe(400);
    expect(await badRequest.json()).toMatchObject({
      error: {
        code: 'supacloud_upstream_error',
        message: '{"code":"CONFLICT","message":"duplicate organization"}',
      },
    });
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({
      error: {
        code: 'supacloud_upstream_error',
        message: 'SupaCloud Management API is unavailable',
      },
    });
  });

  test('exposes response headers instead of echoing request header names in CORS', async () => {
    const response = await app.handle(
      new Request('https://auth.example.test/ok', {
        headers: {
          Origin: 'https://client.example.test',
          Authorization: 'Bearer secret-token',
          'X-Custom-Probe': 'probe',
        },
      }),
    );

    expect(response.headers.get('access-control-allow-origin')).toBe(
      'https://client.example.test',
    );
    expect(response.headers.get('access-control-expose-headers')).toBe(
      'x-request-id, retry-after',
    );
  });

  test('preserves upstream Retry-After headers in top-level errorMapper 503 responses', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const errorLog = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const probeModule: CompiledModule = {
        name: 'RetryAfterProbeModule',
        createServices: () => ({ RetryAfterProbeController: {} }),
        controllers: [
          {
            path: '/v1',
            serviceKey: 'RetryAfterProbeController',
            scope: 'application',
            routes: [
              {
                method: 'GET',
                path: 'probe-503-suggested',
                handler: 'probeSuggested',
                invoker: () => {
                  throw new SupaCloudApiError(503, 'warming up', '/v1/test', 7);
                },
              },
              {
                method: 'GET',
                path: 'probe-503-default',
                handler: 'probeDefault',
                invoker: () => {
                  throw new SupaCloudApiError(503, 'warming up', '/v1/test');
                },
              },
            ],
          },
        ],
        registerRoutes(register) {
          for (const controller of this.controllers) {
            for (const route of controller.routes) {
              if (route.method !== 'GET') continue;
              register(controller, route, `${controller.path}/${route.path}`);
            }
          }
        },
        commands: [],
        jobs: [],
      };
      const httpApp = createSupAuthHttpApplication([probeModule], {
        RetryAfterProbeModule: { RetryAfterProbeController: {} },
      });

      const suggested = await httpApp.handle(
        new Request('https://auth.example.test/v1/probe-503-suggested'),
      );
      const defaulted = await httpApp.handle(
        new Request('https://auth.example.test/v1/probe-503-default'),
      );

      expect(suggested.status).toBe(503);
      expect(suggested.headers.get('retry-after')).toBe('7');
      expect(defaulted.status).toBe(503);
      expect(defaulted.headers.get('retry-after')).toBe('2');
    } finally {
      warn.mockRestore();
      errorLog.mockRestore();
    }
  });
});
