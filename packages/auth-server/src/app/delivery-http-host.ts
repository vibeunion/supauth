import type { CompiledModule } from '../../generated/application.js';
import { withRequestContext } from '../auth/request-context.js';
import { createCompiledRuntime } from '../compiled-runtime.js';
import { createSupAuthHttpApplication } from '../http-application.js';
import { generateRequestId } from '../middleware/index.js';

const FUNCTION_PREFIXES = ['/functions/v1/supauth', '/supauth'];

function stripPrefix(pathname: string, prefix: string): string {
  if (pathname === prefix) return '/';
  if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length) || '/';
  return pathname;
}

function normalizeSupacloudRequest(request: Request): Request {
  const url = new URL(request.url);
  const originalPathname = url.pathname;
  for (const prefix of FUNCTION_PREFIXES) {
    url.pathname = stripPrefix(url.pathname, prefix);
  }
  if (url.pathname === '/api') {
    url.pathname = '/';
  } else if (url.pathname.startsWith('/api/')) {
    url.pathname = url.pathname.slice('/api'.length) || '/';
  }
  if (url.pathname === originalPathname) return request;
  return new Request(url, request);
}

export async function createDeliveryApplication(
  modules: readonly CompiledModule[],
  context: { signal: AbortSignal },
) {
  context.signal.throwIfAborted();
  const runtime = createCompiledRuntime(modules);
  const app = await runtime.resolve(services => createSupAuthHttpApplication(modules, services));
  let closed: boolean = false;
  if (context.signal.aborted) {
    closed = true;
    await runtime.close();
    context.signal.throwIfAborted();
  }
  return {
    fetch(request: Request): Promise<Response> {
      if (closed || context.signal.aborted) {
        return Promise.resolve(
          Response.json(
            { error: 'service_unavailable', message: 'SupAuth Application Runtime is shutting down' },
            { status: 503, headers: { 'cache-control': 'no-store' } },
          ),
        );
      }
      const normalized = normalizeSupacloudRequest(request);
      return runtime.run(() => {
        const requestId = normalized.headers.get('x-request-id') || generateRequestId();
        normalized.headers.set('x-request-id', requestId);
        return withRequestContext({ requestId }, () => app.handle(normalized));
      });
    },
    async ready(): Promise<boolean> {
      if (closed || context.signal.aborted) return false;
      await runtime.ready;
      return true;
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      await runtime.close();
    },
  };
}
