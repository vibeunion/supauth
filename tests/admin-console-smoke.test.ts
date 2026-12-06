import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import type { Browser, Page } from 'playwright';
import { chromium } from 'playwright';
import { responseForRequest } from '../packages/sdks/typescript/src/__tests__/domain-fixtures.js';

const smokeEnabled = process.env['RUN_ADMIN_SMOKE_BROWSER'] === '1';
const describeSmoke = smokeEnabled ? describe : describe.skip;

const repoRoot = resolve(import.meta.dir, '..');
const buildDir = resolve(repoRoot, 'packages/admin-console/build');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function staticAssetPath(pathname: string): string {
  const relative = pathname === '/admin' || pathname === '/admin/'
    ? 'index.html'
    : pathname.replace(/^\/admin\//, '');
  const candidate = resolve(buildDir, relative);
  if (
    candidate.startsWith(`${buildDir}/`)
    && existsSync(candidate)
    && statSync(candidate).isFile()
  ) {
    return candidate;
  }
  return resolve(buildDir, 'index.html');
}

function mockAdminApiPayload(apiPath: string, method: string): unknown {
  if (apiPath === '/v1/public/admin-sso-config') {
    return {
      enabled: false,
      issuer: '',
      client_id: '',
      redirect_uri: '',
      post_logout_redirect_uri: '',
      end_session_endpoint: '',
    };
  }
  if (apiPath === '/v1/auth/identity') {
    return {
      id: 'admin-smoke-1',
      email: 'admin@example.test',
      name: 'Smoke Admin',
      roles: ['admin'],
      permissions: ['*'],
      authorization_source: 'development_token',
      avatar: null,
    };
  }
  if (apiPath === '/v1/security-config') {
    return {
      id: 'security-config-1',
      adminAuthMode: 'token',
      adminAllowedEmails: [],
      adminAllowedDomains: [],
      rateLimitRpm: 300,
      rateLimitBurst: 60,
      bruteForceProtection: true,
      maxLoginAttempts: 5,
      lockoutDurationSec: 300,
      secretRotationReminderDays: 90,
      enforceHttps: true,
    };
  }
  if (apiPath === '/v1/auth-config/runtime-consistency') {
    return {
      checked_at: '2026-09-08T00:00:00.000Z',
      consistent: true,
      desired: {
        signups_enabled: true,
        enable_signup: true,
        disable_signup: false,
      },
      runtime: {
        signups_enabled: true,
        disable_signup: false,
      },
    };
  }
  if (apiPath === '/v1/auth-hooks/custom-access-token/status') {
    return {
      hook_name: 'custom-access-token',
      registered: true,
      verified: true,
      protocol: 'standard-webhooks-v1',
      version: '2.196.0',
      reason_code: null,
    };
  }
  if (apiPath === '/v1/auth-hooks/custom-access-token/config') {
    return {
      enabled: true,
      uri: 'https://auth.example.test/hooks/custom-access-token',
      secret_configured: true,
    };
  }
  if (apiPath === '/v1/webhooks/events') {
    return {
      events: ['user.created'],
      catalog: [{ type: 'user.created', guarantee: 'post_mutation' }],
    };
  }
  return responseForRequest(`http://127.0.0.1${apiPath}`, method);
}

function resolveChromiumExecutable(): string | undefined {
  const configured = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'];
  if (configured && existsSync(configured)) return configured;
  const defaultExecutable = chromium.executablePath();
  if (existsSync(defaultExecutable)) return defaultExecutable;
  let cursor = dirname(defaultExecutable);
  while (true) {
    if (existsSync(cursor)) {
      const candidates = readdirSync(cursor)
        .filter((entry) => entry.startsWith('chromium_headless_shell-'))
        .sort()
        .reverse();
      for (const entry of candidates) {
        const shellRoot = join(cursor, entry);
        for (const subDir of readdirSync(shellRoot)) {
          const binary = join(shellRoot, subDir, 'chrome-headless-shell');
          if (existsSync(binary) && statSync(binary).isFile()) return binary;
        }
      }
    }
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return undefined;
}

describeSmoke('Admin Console browser E2E smoke suite', () => {
  let server: ReturnType<typeof Bun.serve> | null = null;
  let browser: Browser | null = null;
  let baseUrl = '';

  beforeAll(async () => {
    const indexPath = join(buildDir, 'index.html');
    if (!existsSync(indexPath)) {
      throw new Error(
        `Missing Admin Console build at ${indexPath}. Run: bun run --filter '@supauth/admin-console' build`,
      );
    }

    server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        if (url.pathname.startsWith('/api/v1/')) {
          const apiPath = url.pathname.slice('/api'.length);
          try {
            const payload = mockAdminApiPayload(apiPath, request.method);
            return payload === undefined
              ? new Response(null, { status: 204 })
              : Response.json(payload);
          } catch (error) {
            return Response.json(
              {
                error: 'unmatched_smoke_route',
                message: error instanceof Error ? error.message : String(error),
              },
              { status: 404 },
            );
          }
        }
        if (url.pathname === '/') {
          return Response.redirect(`${url.origin}/admin/dashboard`, 302);
        }
        const assetPath = staticAssetPath(url.pathname);
        const contentType = MIME_TYPES[extname(assetPath)] || 'application/octet-stream';
        return new Response(Bun.file(assetPath), {
          headers: { 'content-type': contentType },
        });
      },
    });
    baseUrl = `http://127.0.0.1:${server.port}`;
    const executablePath = resolveChromiumExecutable();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });
  });

  afterAll(async () => {
    await browser?.close();
    await server?.stop(true);
  });

  async function openAuthedPage(locale: 'en' | 'zh-CN' = 'en'): Promise<{
    page: Page;
    pageErrors: Error[];
    unmatchedApiErrors: string[];
  }> {
    if (!browser) throw new Error('Playwright browser failed to initialize');
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      locale,
    });
    const page = await context.newPage();
    const pageErrors: Error[] = [];
    const unmatchedApiErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error));
    page.on('response', (response) => {
      if (response.url().includes('/api/v1/') && response.status() === 404) {
        unmatchedApiErrors.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.addInitScript((initialLocale) => {
      window.localStorage.setItem('supaoauth_admin_token', 'smoke-token');
      window.localStorage.setItem('supaoauth.locale', initialLocale);
    }, locale);
    return { page, pageErrors, unmatchedApiErrors };
  }

  test('renders core admin routes without uncaught runtime errors', async () => {
    const { page, pageErrors, unmatchedApiErrors } = await openAuthedPage('en');
    try {
      const routes: Array<{ path: string; heading: RegExp }> = [
        { path: '/admin/dashboard', heading: /Dashboard/i },
        { path: '/admin/roles', heading: /Roles/i },
        { path: '/admin/users', heading: /Users/i },
        { path: '/admin/organizations', heading: /Organizations/i },
        { path: '/admin/webhooks', heading: /Webhooks/i },
        { path: '/admin/connectors', heading: /Connectors/i },
        { path: '/admin/security', heading: /Security/i },
        { path: '/admin/audit-logs', heading: /Audit Logs/i },
      ];

      for (const route of routes) {
        await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'domcontentloaded' });
        await page.locator('h2').filter({ hasText: route.heading }).first().waitFor({ timeout: 10_000 });
      }

      expect(unmatchedApiErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  }, 30_000);

  test('supports filtering, DetailDrawer toggle, role tabs, and lazy zh-CN locale switching', async () => {
    const { page, pageErrors, unmatchedApiErrors } = await openAuthedPage('en');
    try {
      // 1. Webhooks page: filter search + open/close Create Drawer
      await page.goto(`${baseUrl}/admin/webhooks`, { waitUntil: 'domcontentloaded' });
      const searchInput = page.locator('input[type="search"]').first();
      await searchInput.waitFor({ timeout: 10_000 });
      await searchInput.fill('events.example.test');
      expect(await page.getByText('https://events.example.test/hook').isVisible()).toBe(true);
      await searchInput.fill('no-such-endpoint');
      await searchInput.fill('');

      await page.getByRole('button', { name: 'New Webhook' }).click();
      const drawerClose = page.getByRole('button', { name: /Close|Cancel/i }).first();
      await drawerClose.waitFor({ timeout: 5_000 });
      await drawerClose.click();

      // 2. Roles workspace: switch between Permissions / Assignments / Advanced tabs
      await page.goto(`${baseUrl}/admin/roles`, { waitUntil: 'domcontentloaded' });
      const assignmentsTab = page.getByRole('tab', { name: /Assignments/i }).first();
      await assignmentsTab.waitFor({ timeout: 10_000 });
      await assignmentsTab.click();
      await page.waitForFunction(
        () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes('Assignments') ?? false,
      );

      // 3. Locale toggle triggers lazy loading of zh-CN dictionary and updates UI
      const toggleButton = page.locator('[data-locale-toggle]');
      await toggleButton.waitFor({ timeout: 5_000 });
      await toggleButton.click();
      await page.waitForFunction(() => document.documentElement.lang === 'zh-CN');
      await page.getByRole('tab', { name: /角色分配/ }).first().waitFor({ timeout: 10_000 });

      expect(unmatchedApiErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  }, 30_000);
});
