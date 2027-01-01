import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import type { Browser, Page } from 'playwright';
import { chromium } from 'playwright';
import {
  factory,
  integrity,
  responseForRequest,
  sso,
} from '../packages/sdks/typescript/src/__tests__/domain-fixtures.js';

const smokeEnabled = process.env['RUN_ADMIN_SMOKE_BROWSER'] === '1';
const describeSmoke = smokeEnabled ? describe : describe.skip;

const repoRoot = resolve(import.meta.dir, '..');
const buildDir = resolve(repoRoot, 'packages/admin-console/build');
const screenshotsDir = process.env['ADMIN_SMOKE_SCREENSHOTS_DIR']
  ? resolve(repoRoot, process.env['ADMIN_SMOKE_SCREENSHOTS_DIR'])
  : null;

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

function mockAdminApiPayload(url: URL, method: string): unknown {
  const apiPath = url.pathname.slice('/api'.length);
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
  if (apiPath === '/v1/projects/current') {
    return {
      id: 'project-one',
      ref: 'project-one',
      project_ref: 'project-one',
      name: 'SupaOAuth Smoke Project',
      region: 'ap-southeast-1',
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
  if (apiPath === '/v1/sign-in-experience/custom-ui-assets' && method === 'GET') {
    return {
      status: 'disabled',
      configured: false,
      enabled: false,
      lifecycle_state: null,
      assets_id: null,
      content_sha256: null,
      uploaded_at: null,
      file_count: 0,
      files: [],
      cleanup_pending: false,
      audit_pending: false,
    };
  }
  if (apiPath.startsWith('/v1/enterprise-sso/') && method === 'GET') {
    return sso;
  }
  if (apiPath === '/v1/capabilities' && method === 'GET') {
    return {
      runtime_mode: 'ferriskey',
      capabilities: {
        rbac: {
          available: true,
          reason_code: null,
          source: 'supacloud',
          version: null,
          last_verified_at: '2026-09-08T00:00:00.000Z',
        },
        tenant_collaborators_v1: {
          available: true,
          reason_code: null,
          source: 'supacloud',
          version: null,
          last_verified_at: '2026-09-08T00:00:00.000Z',
        },
      },
    };
  }
  if (apiPath === '/v1/audit/integrity') {
    return integrity;
  }
  if (apiPath === '/v1/connectors/factories') {
    return {
      items: [factory],
      total: 1,
      page: 1,
      limit: 50,
    };
  }
  if (apiPath === '/v1/tenant-config' && method === 'GET' && url.searchParams.get('type')) {
    const requestedType = url.searchParams.get('type');
    const items = [
      {
        id: 'tc-email-domain',
        configType: 'sign_in',
        key: 'default_email_domain',
        value: { domain: 'example.com' },
        enabled: true,
      },
    ].filter((entry) => entry.configType === requestedType);
    return { items, total: items.length };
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
    if (screenshotsDir) mkdirSync(screenshotsDir, { recursive: true });

    server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        if (url.pathname.startsWith('/api/v1/')) {
          try {
            const payload = mockAdminApiPayload(url, request.method);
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

  async function openAuthedPage(
    locale: 'en' | 'zh-CN' = 'en',
    viewport: { width: number; height: number } = { width: 1440, height: 960 },
  ): Promise<{
    page: Page;
    pageErrors: Error[];
    unmatchedApiErrors: string[];
  }> {
    if (!browser) throw new Error('Playwright browser failed to initialize');
    const context = await browser.newContext({
      viewport,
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
      if (window.top !== window.self) return;
      window.localStorage.setItem('supaoauth_admin_token', 'smoke-token');
      if (!window.localStorage.getItem('supaoauth.locale')) {
        window.localStorage.setItem('supaoauth.locale', initialLocale);
      }
    }, locale);
    return { page, pageErrors, unmatchedApiErrors };
  }

  test('renders all core and secondary admin routes without overflow, missing landmarks, or runtime errors', async () => {
    const { page, pageErrors, unmatchedApiErrors } = await openAuthedPage('en');
    try {
      const routes: ReadonlyArray<{ path: string; waitFor: string; screenshotName?: string }> = [
        { path: '/admin/dashboard', waitFor: 'h2', screenshotName: 'dashboard.png' },
        { path: '/admin/get-started', waitFor: 'h2' },
        { path: '/admin/applications', waitFor: 'table' },
        { path: '/admin/applications/client-one/settings', waitFor: 'h2' },
        { path: '/admin/applications/client-one/guide', waitFor: '[data-application-guide]', screenshotName: 'application-guide.png' },
        { path: '/admin/users', waitFor: 'table', screenshotName: 'users.png' },
        { path: '/admin/users/user-one/roles', waitFor: '[data-user-detail-assign-role]', screenshotName: 'user-detail.png' },
        { path: '/admin/roles', waitFor: 'h2' },
        { path: '/admin/roles/role-one/general', waitFor: 'h2' },
        { path: '/admin/webhooks', waitFor: 'table' },
        { path: '/admin/webhooks/webhook-one/settings', waitFor: 'h2' },
        { path: '/admin/organizations', waitFor: 'h2', screenshotName: 'organizations.png' },
        { path: '/admin/organizations/org-one/settings', waitFor: 'h2' },
        { path: '/admin/api-resources', waitFor: 'table' },
        { path: '/admin/api-resources/resource-one/general', waitFor: 'h2' },
        { path: '/admin/connectors', waitFor: 'h2' },
        { path: '/admin/enterprise-sso', waitFor: 'table' },
        { path: '/admin/enterprise-sso/sso-one/connection', waitFor: 'h2' },
        { path: '/admin/mfa', waitFor: 'h2' },
        { path: '/admin/organization-template', waitFor: 'h2' },
        { path: '/admin/security/password', waitFor: 'h2' },
        { path: '/admin/customize-jwt', waitFor: 'h2' },
        { path: '/admin/audit-logs', waitFor: 'table', screenshotName: 'audit-logs.png' },
        { path: '/admin/audit-logs/audit-one', waitFor: 'h2' },
        { path: '/admin/sign-in-experience/branding', waitFor: 'h2' },
        { path: '/admin/sign-in-experience/sign-up-and-sign-in', waitFor: 'h2', screenshotName: 'sign-in-methods.png' },
        { path: '/admin/sign-in-experience/collect-user-profile', waitFor: 'h2' },
        { path: '/admin/sign-in-experience/account-center', waitFor: 'h2' },
        { path: '/admin/sign-in-experience/content', waitFor: 'h2' },
        { path: '/admin/sign-in-experience/custom-ui', waitFor: 'h2' },
        { path: '/admin/tenant-settings/settings', waitFor: 'h2' },
        { path: '/admin/tenant-settings/domains', waitFor: 'h2' },
        { path: '/admin/tenant-settings/members', waitFor: 'table' },
        { path: '/admin/tenant-settings/oidc-configs', waitFor: 'h2' },
        { path: '/admin/tenant-settings/diagnostics', waitFor: 'h2' },
        { path: '/admin/tenant-settings/advanced', waitFor: 'h2' },
      ];

      for (const route of routes) {
        await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'networkidle' });
        await page.locator(route.waitFor).first().waitFor({ timeout: 10_000 });
        await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 5_000 }).catch(() => undefined);
        const layoutAudit = await page.evaluate(() => {
          const visibleUnlabeledButtons = Array.from(document.querySelectorAll('button'))
            .filter((btn) => {
              if (btn.hasAttribute('aria-hidden')) return false;
              if (btn.closest('details:not([open])')) return false;
              if (typeof btn.checkVisibility === 'function') {
                return btn.checkVisibility({ checkVisibilityCSS: true });
              }
              return btn.offsetParent !== null;
            })
            .filter((btn) => {
              const label =
                (btn.innerText || btn.textContent || '').trim() ||
                btn.getAttribute('aria-label')?.trim() ||
                btn.getAttribute('title')?.trim() ||
                btn.getAttribute('aria-labelledby')?.trim();
              return !label;
            })
            .map((btn) => btn.outerHTML.slice(0, 120));
          const visibleUnlabeledControls = Array.from(
            document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
              'input:not([type="hidden"]), select, textarea',
            ),
          )
            .filter((control) => {
              if (control.hasAttribute('aria-hidden')) return false;
              if (control.closest('details:not([open])')) return false;
              if (typeof control.checkVisibility === 'function') {
                return control.checkVisibility({ checkVisibilityCSS: true });
              }
              return control instanceof HTMLElement && control.offsetParent !== null;
            })
            .filter((control) => {
              const hasLabel = control.labels !== null && control.labels.length > 0;
              const accessibleName =
                control.getAttribute('aria-label')?.trim() ||
                control.getAttribute('aria-labelledby')?.trim() ||
                control.getAttribute('title')?.trim();
              return !hasLabel && !accessibleName;
            })
            .map((control) => control.outerHTML.slice(0, 120));
          return {
            path: window.location.pathname,
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
            hasMain: document.querySelector('main') !== null,
            hasNav: document.querySelector('nav') !== null,
            visibleUnlabeledButtons,
            visibleUnlabeledControls,
          };
        });
        expect({ path: route.path, horizontalOverflow: layoutAudit.horizontalOverflow }).toEqual({
          path: route.path,
          horizontalOverflow: false,
        });
        expect(layoutAudit.hasMain).toBe(true);
        expect(layoutAudit.hasNav).toBe(true);
        expect(layoutAudit.visibleUnlabeledButtons).toEqual([]);
        expect({ path: route.path, visibleUnlabeledControls: layoutAudit.visibleUnlabeledControls }).toEqual({
          path: route.path,
          visibleUnlabeledControls: [],
        });
        if (screenshotsDir && route.screenshotName) {
          await page.screenshot({ path: join(screenshotsDir, route.screenshotName), fullPage: false });
        }
      }

      expect(unmatchedApiErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  }, 45_000);

  test('supports global perspective sidebar folding, slash search hotkey, and UnsavedChangesBar with Toast', async () => {
    const { page, pageErrors, unmatchedApiErrors } = await openAuthedPage('en');
    try {
      // 1. Global perspective switcher deduplicated on desktop (only topbar group visible) & folds irrelevant nav sections
      await page.goto(`${baseUrl}/admin/dashboard`, { waitUntil: 'domcontentloaded' });
      const devPerspectiveBtn = page.locator('[data-global-perspective-option="developer"]');
      await devPerspectiveBtn.waitFor({ state: 'visible', timeout: 10_000 });
      expect(await page.locator('[data-perspective-option]').first().isVisible()).toBe(false);
      await devPerspectiveBtn.click();
      await page.waitForFunction(
        () =>
          document.getElementById('desktop-navigation-nav.section.users')?.getAttribute('aria-expanded') === 'false' &&
          document.getElementById('desktop-navigation-nav.section.tenant')?.getAttribute('aria-expanded') === 'false',
      );
      await page.locator('[data-global-perspective-option="overview"]').click();
      await page.waitForFunction(
        () => document.getElementById('desktop-navigation-nav.section.users')?.getAttribute('aria-expanded') === 'true',
      );

      // 2. Global "/" search hotkey focuses visible filter input inside main content
      await page.goto(`${baseUrl}/admin/applications`, { waitUntil: 'domcontentloaded' });
      await page.locator('table').first().waitFor({ timeout: 10_000 });
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await page.keyboard.press('/');
      const focusedSearchInMain = await page.evaluate(
        () =>
          document.activeElement instanceof HTMLInputElement &&
          Boolean(document.getElementById('admin-main-content')?.contains(document.activeElement)),
      );
      expect(focusedSearchInMain).toBe(true);

      // 3. UnsavedChangesBar discard & save triggers SVAdmin Toast notification
      await page.goto(`${baseUrl}/admin/sign-in-experience/content`, { waitUntil: 'domcontentloaded' });
      const introInput = page.locator('#login-description');
      await introInput.waitFor({ state: 'visible', timeout: 10_000 });
      await introInput.fill('Unsaved test intro draft');
      const unsavedBar = page.locator('[data-unsaved-changes-bar]');
      await unsavedBar.waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('[data-unsaved-discard]').click();
      await unsavedBar.waitFor({ state: 'hidden', timeout: 5_000 });

      await introInput.fill('Saved test intro draft');
      await unsavedBar.waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('[data-unsaved-save]').click();
      await page.getByText('Changes saved').first().waitFor({ timeout: 5_000 });

      // 4. Application quickstart guide renders client_id, issuer, and interactive snippet tabs
      await page.goto(`${baseUrl}/admin/applications/client-one/guide`, { waitUntil: 'networkidle' });
      await page.locator('[data-application-guide]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByText('https://auth.example.test').first().waitFor({ timeout: 5_000 });
      await page.locator('[data-guide-tab="curl"]').click();
      const curlSnippet = await page.locator('[data-guide-snippet]').innerText();
      expect(curlSnippet).toContain('client-one');
      expect(curlSnippet).toContain('curl');

      // 5. Users breadcrumbs deduplication, BatchActionBar & keyboard-accessible row menu (focus + Escape close)
      await page.goto(`${baseUrl}/admin/users`, { waitUntil: 'networkidle' });
      const desktopBreadcrumb = await page.locator('.svadmin-breadcrumbs').first().innerText();
      expect(desktopBreadcrumb).toContain('Directory');
      expect(desktopBreadcrumb).toContain('Users');
      expect(desktopBreadcrumb).not.toMatch(/Users\s*\/\s*Users/);

      const firstRowCheckbox = page.locator('tbody tr input[type="checkbox"]').first();
      await firstRowCheckbox.waitFor({ state: 'visible', timeout: 10_000 });
      await firstRowCheckbox.check();
      const batchBar = page.locator('[data-users-batch-bar]');
      await batchBar.waitFor({ state: 'visible', timeout: 5_000 });
      await batchBar.getByRole('button', { name: /Clear|清空/ }).click();
      await batchBar.waitFor({ state: 'hidden', timeout: 5_000 });

      const menuTrigger = page.locator('[data-row-menu-trigger]').first();
      await menuTrigger.waitFor({ state: 'visible', timeout: 5_000 });
      await menuTrigger.click();
      const rowMenu = page.locator('[role="menu"]').first();
      await rowMenu.waitFor({ state: 'visible', timeout: 5_000 });
      await page.waitForFunction(
        () => document.activeElement?.getAttribute('role') === 'menuitem',
        null,
        { timeout: 3_000 },
      );
      await page.keyboard.press('Escape');
      await rowMenu.waitFor({ state: 'hidden', timeout: 5_000 });

      // 6. Users status filter & ? KeyboardShortcutsModal & User Detail assign-role control
      const statusFilter = page.locator('[data-users-status-filter]');
      await statusFilter.selectOption('suspended');
      await page.waitForFunction(() => window.location.search.includes('status=suspended'));
      await statusFilter.selectOption('all');

      await page.keyboard.press('?');
      const shortcutsDialog = page.locator('[role="dialog"]').first();
      await shortcutsDialog.waitFor({ state: 'visible', timeout: 5_000 });
      await page.getByText('Keyboard shortcuts').first().waitFor({ timeout: 5_000 });
      await page.keyboard.press('Escape');
      await shortcutsDialog.waitFor({ state: 'hidden', timeout: 5_000 });

      await page.goto(`${baseUrl}/admin/users/user-one/roles`, { waitUntil: 'networkidle' });
      await page.locator('[data-user-detail-assign-role]').waitFor({ state: 'visible', timeout: 10_000 });
      const userDetailBreadcrumb = await page.locator('.svadmin-breadcrumbs').first().innerText();
      expect(userDetailBreadcrumb).toContain('Directory');
      expect(userDetailBreadcrumb).toContain('Roles');

      // 7. Organizations single footer count, Roles zero-risk neutral tone, and ApiResources URL query sync
      await page.goto(`${baseUrl}/admin/organizations`, { waitUntil: 'networkidle' });
      await page.getByText('1 organization').first().waitFor({ timeout: 10_000 });
      const orgMainText = await page.locator('main').innerText();
      expect(orgMainText).not.toContain('Total: 1');

      await page.goto(`${baseUrl}/admin/roles`, { waitUntil: 'networkidle' });
      const roleMetricsText = await page.evaluate(() => {
        const card = Array.from(document.querySelectorAll('div')).find((el) =>
          el.textContent?.includes('High-risk roles') && el.querySelector('p.text-2xl'),
        );
        return card?.querySelector('p.text-2xl')?.className || '';
      });
      expect(roleMetricsText).toContain('text-surface-950');
      expect(roleMetricsText).not.toContain('text-red-600');

      await page.goto(`${baseUrl}/admin/api-resources?q=orders`, { waitUntil: 'networkidle' });
      const apiSearchInput = page.locator('[data-svadmin-filter-toolbar] input[type="search"]').first();
      await apiSearchInput.waitFor({ state: 'visible', timeout: 10_000 });
      expect(await apiSearchInput.inputValue()).toBe('orders');

      // 8. AuditLogs string bigint count singular ("1 event") and Dashboard clean context strip + singular connectors/orgs
      await page.goto(`${baseUrl}/admin/audit-logs`, { waitUntil: 'networkidle' });
      await page.getByText('1 event').first().waitFor({ timeout: 10_000 });
      expect(await page.locator('main').innerText()).not.toContain('1 events');

      await page.goto(`${baseUrl}/admin/dashboard`, { waitUntil: 'networkidle' });
      await page.getByText('1/1 connector · 1 org').first().waitFor({ timeout: 10_000 });
      const contextStripText = await page.locator('main .rounded-lg').first().innerText();
      expect(contextStripText).not.toContain('N/A');

      expect(unmatchedApiErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  }, 45_000);

  test('renders key routes cleanly at mobile 390x844 viewport with working navigation drawer', async () => {
    const { page, pageErrors, unmatchedApiErrors } = await openAuthedPage('zh-CN', { width: 390, height: 844 });
    try {
      const mobileRoutes: ReadonlyArray<{ path: string; waitFor: string; screenshotName?: string }> = [
        { path: '/admin/dashboard', waitFor: 'h2', screenshotName: 'mobile-dashboard.png' },
        { path: '/admin/applications', waitFor: 'table' },
        { path: '/admin/applications/client-one/guide', waitFor: '[data-application-guide]' },
        { path: '/admin/users', waitFor: 'table', screenshotName: 'mobile-users.png' },
        { path: '/admin/users/user-one/roles', waitFor: '[data-user-detail-assign-role]' },
        { path: '/admin/roles', waitFor: 'h2', screenshotName: 'mobile-roles.png' },
        { path: '/admin/webhooks', waitFor: 'table' },
        { path: '/admin/audit-logs', waitFor: 'table' },
        { path: '/admin/sign-in-experience/sign-up-and-sign-in', waitFor: 'h2' },
      ];

      for (const route of mobileRoutes) {
        await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'networkidle' });
        await page.locator(route.waitFor).first().waitFor({ timeout: 10_000 });
        await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 5_000 }).catch(() => undefined);
        const mobileAudit = await page.evaluate(() => {
          const innerWidth = window.innerWidth;
          const scrollWidth = document.documentElement.scrollWidth;
          return {
            overflow: scrollWidth > innerWidth,
            scrollWidth,
            innerWidth,
          };
        });
        expect({ path: route.path, ...mobileAudit }).toEqual({
          path: route.path,
          overflow: false,
          scrollWidth: mobileAudit.innerWidth,
          innerWidth: mobileAudit.innerWidth,
        });
        if (screenshotsDir && route.screenshotName) {
          await page.screenshot({ path: join(screenshotsDir, route.screenshotName), fullPage: false });
        }
      }

      // Assert only the single mobile quick-jump trigger is visible at 390x844
      expect(await page.locator('[data-mobile-quick-jump-trigger]').isVisible()).toBe(true);
      expect(await page.locator('[data-quick-jump-trigger]').isVisible()).toBe(false);

      await page.goto(`${baseUrl}/admin/users`, { waitUntil: 'networkidle' });
      const mobileUsersBreadcrumb = await page.locator('.svadmin-breadcrumbs').first().innerText();
      expect(mobileUsersBreadcrumb).toContain('用户目录');
      expect(mobileUsersBreadcrumb).not.toMatch(/用户\s*\/\s*用户/);
      await page.locator('[data-svadmin-filter-toolbar] button').filter({ hasText: '筛选' }).waitFor({ state: 'visible', timeout: 5_000 });
      expect(await page.locator('[data-svadmin-filter-toolbar]').innerText()).not.toContain('Filters');

      const openDrawerBtn = page.locator('button[aria-controls="mobile-admin-navigation"]');
      await openDrawerBtn.waitFor({ state: 'visible', timeout: 5_000 });
      await openDrawerBtn.click();
      const drawer = page.locator('#mobile-admin-navigation');
      await drawer.waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('[data-mobile-perspective-option="developer"]').click();
      await page.waitForFunction(
        () => document.getElementById('mobile-navigation-nav.section.tenant')?.getAttribute('aria-expanded') === 'false',
      );
      await page.locator('[data-mobile-perspective-option="overview"]').click();
      await page.waitForFunction(
        () => document.getElementById('mobile-navigation-nav.section.tenant')?.getAttribute('aria-expanded') === 'true',
      );
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden', timeout: 5_000 });

      expect(unmatchedApiErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  }, 45_000);

  test('supports filtering, DetailDrawer, role tabs, lazy zh-CN toggle, quick jump palette, and ConfirmDialog', async () => {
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

      // 2. Roles workspace: switch to Assignments tab
      await page.goto(`${baseUrl}/admin/roles`, { waitUntil: 'domcontentloaded' });
      const assignmentsTab = page.getByRole('tab', { name: /Assignments/i }).first();
      await assignmentsTab.waitFor({ timeout: 10_000 });
      await assignmentsTab.click();
      await page.waitForFunction(
        () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes('Assignments') ?? false,
      );

      // 3. Zero-reload lazy zh-CN locale switch + localized detail breadcrumb check
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-smoke-marker', 'alive');
      });
      const toggleButton = page.locator('[data-locale-toggle]');
      await toggleButton.waitFor({ timeout: 5_000 });
      await toggleButton.click();
      await page.waitForFunction(() => document.documentElement.lang === 'zh-CN');
      await page.getByRole('tab', { name: /角色分配/ }).first().waitFor({ timeout: 10_000 });
      const markerAfterToggle = await page.evaluate(
        () => document.documentElement.getAttribute('data-smoke-marker'),
      );
      expect(markerAfterToggle).toBe('alive');

      // 4. Localized breadcrumb segment on detail route
      await page.goto(`${baseUrl}/admin/applications/client-one/settings`, { waitUntil: 'domcontentloaded' });
      await page.locator('h2').first().waitFor({ timeout: 10_000 });
      const mainFirstLine = await page.locator('main').innerText();
      expect(mainFirstLine.includes('设置')).toBe(true);

      // 5. Lazy quick jump palette trigger
      await page.locator('[data-quick-jump-trigger]').click();
      await page.getByText('新建应用').first().waitFor({ timeout: 10_000 });
      await page.getByText('新建角色').first().waitFor({ timeout: 5_000 });
      await page.keyboard.press('Escape');

      // 6. Lazy ConfirmDialog opens cleanly on destructive action and cancels
      await page.goto(`${baseUrl}/admin/applications`, { waitUntil: 'domcontentloaded' });
      await page.locator('table').first().waitFor({ timeout: 10_000 });
      await page.locator('table button', { hasText: /删除|Delete/ }).first().click();
      const confirmDialog = page.locator('[role="dialog"], [role="alertdialog"]').first();
      await confirmDialog.waitFor({ state: 'visible', timeout: 10_000 });
      await confirmDialog.locator('button', { hasText: /取消|Cancel/ }).first().click();

      expect(unmatchedApiErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  }, 45_000);
});
