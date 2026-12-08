import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { hostedPageNames, renderHostedPage, type HostedPageName } from '../packages/admin-console/src/hosted/build.js';

const runHostedSmoke =
  process.env['RUN_ADMIN_SMOKE_BROWSER'] === '1' ||
  process.env['RUN_HOSTED_SMOKE_BROWSER'] === '1';
const describeHostedSmoke = runHostedSmoke ? describe : describe.skip;
const screenshotsDir = process.env['HOSTED_SMOKE_SCREENSHOTS_DIR']?.trim() || '';

const strictHostedCsp =
  "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self';";

const smokeHostedAuthJs = `
window.SupaOAuthHostedAuth = {
  async getSession() {
    return {
      data: {
        session: {
          access_token: 'hosted-smoke-token',
          refresh_token: 'hosted-smoke-refresh',
          expires_in: 3600,
          token_type: 'bearer',
          user: {
            id: 'user-one',
            email: 'member@example.test',
            phone: '+8613800138000',
            user_metadata: { name: 'Smoke Member', full_name: 'Smoke Member' }
          }
        }
      },
      error: null
    };
  },
  async consumeMagicLinkSessionFromUrl() {
    return null;
  },
  onAuthStateChange() {
    return { data: { subscription: { unsubscribe() {} } } };
  },
  async signOut() {
    window.__SUPAOAUTH_SMOKE_SIGNED_OUT__ = true;
    return { error: null };
  },
  async signInWithPassword() {
    return { data: { session: null, user: null }, error: null };
  },
  async signInWithOAuth() {
    return { data: { url: '#oauth-redirect' }, error: null };
  },
  async authenticatedFetch(input, init) {
    return fetch(input, init);
  },
  mfa: {
    async listFactors() {
      return { data: { all: [], totp: [], phone: [] }, error: null };
    }
  }
};
`;

const smokeLogoSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2563eb"/><path d="M20 33l8 8 16-18" stroke="#ffffff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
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

function mockPublicApiPayload(url: URL, baseUrl: string): unknown {
  const path = url.pathname;
  if (path === '/v1/public/sign-in-experience/resolve') {
    return {
      branding: {
        page_title: 'SupaOAuth Smoke',
        logo_url: `${baseUrl}/smoke-logo.svg`,
        primary_color: '#2563eb',
      },
      sign_in_methods: ['email'],
      sign_up_enabled: true,
      password_policy: {
        min_length: 12,
        require_uppercase: true,
        require_lowercase: true,
        require_numbers: true,
        require_symbols: false,
      },
      connectors: [{ id: 'google', name: 'Google', type: 'social' }],
    };
  }
  if (path.startsWith('/v1/public/phrases/')) {
    const languageTag = decodeURIComponent(path.slice('/v1/public/phrases/'.length)) || 'zh-CN';
    return { language_tag: languageTag, phrases: {} };
  }
  if (path === '/v1/public/account/config') {
    return {
      success: true,
      config: {
        enabled: true,
        profile: { edit_mode: 'editable', fields: ['name', 'email', 'phone'] },
        security: { password_change: true, mfa: true, email_change: true, phone_change: true },
        grants: { enabled: true },
        identities: { enabled: true },
        delete_account: { enabled: true, url: null },
      },
      capabilities: {
        provider_linking: {
          available: true,
          providers: ['google'],
          redirect_to: null,
          source: 'gotrue',
          version: '2.196.0',
        },
      },
    };
  }
  if (path === '/v1/public/account/me') {
    return {
      success: true,
      user: {
        id: 'user-one',
        email: 'member@example.test',
        phone: '+8613800138000',
        user_metadata: { name: 'Smoke Member' },
      },
    };
  }
  if (path === '/v1/public/account/grants') {
    return {
      success: true,
      items: [{ id: 'grant-one', client: { id: 'client-one', name: 'Console' } }],
      total: 1,
    };
  }
  if (path === '/v1/public/account/identities') {
    return {
      success: true,
      items: [{ id: 'identity-one', identity_id: 'identity-one', provider: 'email', email: 'member@example.test' }],
      total: 1,
    };
  }
  if (path === '/v1/public/account/mfa') {
    return {
      success: true,
      items: [{ id: 'factor-one', factor_id: 'factor-one', name: 'Authenticator App' }],
      total: 1,
    };
  }
  if (path === '/v1/public/account-claims/config') {
    return {
      success: true,
      config: {
        enabled: true,
        external_type: 'member',
        password: {
          mode: 'set_on_claim',
          min_length: 12,
          require_uppercase: true,
          require_lowercase: true,
          require_numbers: true,
          require_symbols: false,
        },
        phrases: {},
      },
    };
  }
  return null;
}

describeHostedSmoke('Hosted end-user pages Chromium E2E smoke suite', () => {
  let server: ReturnType<typeof Bun.serve> | null = null;
  let browser: Browser | null = null;
  let baseUrl = '';
  const renderedPages = new Map<HostedPageName, string>();

  beforeAll(async () => {
    for (const pageName of hostedPageNames) {
      renderedPages.set(pageName, await renderHostedPage(pageName));
    }
    if (screenshotsDir) mkdirSync(screenshotsDir, { recursive: true });

    server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch(req) {
        const url = new URL(req.url);
        const path = url.pathname;
        if (path === '/hosted-auth.js') {
          return new Response(smokeHostedAuthJs, {
            status: 200,
            headers: { 'content-type': 'application/javascript; charset=utf-8' },
          });
        }
        if (path === '/smoke-logo.svg') {
          return new Response(smokeLogoSvg, {
            status: 200,
            headers: { 'content-type': 'image/svg+xml; charset=utf-8' },
          });
        }
        if (path.startsWith('/v1/public/')) {
          const payload = mockPublicApiPayload(url, `http://127.0.0.1:${server?.port ?? 0}`);
          if (payload === null) {
            return new Response(JSON.stringify({ error: 'unmatched_hosted_route', path }), { status: 404 });
          }
          return jsonResponse(payload);
        }
        const matchedPage = hostedPageNames.find((name) => path === `/${name}.html`);
        if (matchedPage) {
          const origin = `http://127.0.0.1:${server?.port ?? 0}`;
          const rawHtml = renderedPages.get(matchedPage) ?? '';
          const html = rawHtml
            .replace('window.__SUPAOAUTH_PUBLIC_API_BASE__ = null;', `window.__SUPAOAUTH_PUBLIC_API_BASE__ = ${JSON.stringify(`${origin}/v1/public`)};`)
            .replace('window.__SUPAOAUTH_POST_LOGOUT_REDIRECT__ = null;', `window.__SUPAOAUTH_POST_LOGOUT_REDIRECT__ = ${JSON.stringify(`${origin}/authorize.html?logged_out=1`)};`);
          return new Response(html, {
            status: 200,
            headers: {
              'content-type': 'text/html; charset=utf-8',
              'content-security-policy': strictHostedCsp,
            },
          });
        }
        return new Response('Not found', { status: 404 });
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
    await browser?.close().catch(() => undefined);
    server?.stop(true);
  });

  async function openHostedPage(viewport: { width: number; height: number } = { width: 1440, height: 960 }) {
    if (!browser) throw new Error('Playwright browser failed to initialize');
    const context = await browser.newContext({
      viewport,
      locale: 'zh-CN',
    });
    const page = await context.newPage();
    const pageErrors: Error[] = [];
    const cspViolations: string[] = [];
    const unmatchedApiErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error));
    page.on('console', (msg) => {
      const text = msg.text();
      if (text.includes('Content Security Policy')) {
        cspViolations.push(text);
      }
    });
    page.on('response', (response) => {
      if (response.url().includes('/v1/public/') && response.status() === 404) {
        unmatchedApiErrors.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.addInitScript(() => {
      window.localStorage.setItem('supaoauth.locale', 'zh-CN');
      const clipStub = {
        writeText: (value: string) => {
          document.documentElement.dataset['smokeCopied'] = value;
          return Promise.resolve();
        },
      };
      try {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: clipStub,
        });
      } catch {
        // Ignore read-only environments cleanly.
      }
    });
    return { page, pageErrors, cspViolations, unmatchedApiErrors };
  }

  test('renders all 6 hosted pages cleanly at desktop and mobile viewports under strict CSP', async () => {
    const pages: ReadonlyArray<{
      path: string;
      waitFor: string;
      desktopShot?: string;
      mobileShot?: string;
    }> = [
      { path: '/authorize.html?lang=zh-CN', waitFor: 'h1', desktopShot: 'authorize.png', mobileShot: 'mobile-authorize.png' },
      { path: '/account.html?lang=zh-CN', waitFor: '#load-account', desktopShot: 'account.png', mobileShot: 'mobile-account.png' },
      { path: '/change-password.html?lang=zh-CN', waitFor: '#password-policy-hint', desktopShot: 'change-password.png' },
      { path: '/claim.html?lang=zh-CN', waitFor: '#claim-title', desktopShot: 'claim.png' },
      { path: '/invite.html?lang=zh-CN&org_id=org-one&invitation_id=inv-one&token=tok-one&org_name=Acme', waitFor: '#invite-heading', desktopShot: 'invite.png' },
    ];

    for (const [label, viewport] of [
      ['desktop', { width: 1440, height: 960 }],
      ['mobile', { width: 390, height: 844 }],
    ] as const) {
      const { page, pageErrors, cspViolations, unmatchedApiErrors } = await openHostedPage(viewport);
      try {
        for (const item of pages) {
          await page.goto(`${baseUrl}${item.path}`, { waitUntil: 'networkidle' });
          await page.locator(item.waitFor).first().waitFor({ timeout: 10_000 });
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          );
          expect({ label, path: item.path, overflow }).toEqual({
            label,
            path: item.path,
            overflow: false,
          });
          if (item.path.startsWith('/account.html')) {
            await page.locator('#load-account').click();
            await page.locator('#account-panel').waitFor({ state: 'visible', timeout: 10_000 });
          }
          const shotName = label === 'desktop' ? item.desktopShot : item.mobileShot;
          if (screenshotsDir && shotName) {
            await page.screenshot({ path: join(screenshotsDir, shotName), fullPage: false });
          }
        }
        // logout.html immediately revokes session and redirects to __SUPAOAUTH_POST_LOGOUT_REDIRECT__.
        await page.goto(`${baseUrl}/logout.html?lang=zh-CN`, { waitUntil: 'networkidle' });
        await page.waitForURL('**/authorize.html?logged_out=1', { timeout: 10_000 });
        expect(unmatchedApiErrors).toEqual([]);
        expect(cspViolations).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await page.context().close().catch(() => undefined);
      }
    }
  }, 45_000);

  test('supports live #language switching and CSP-safe data-copy-target delegation on account.html', async () => {
    const { page, pageErrors, cspViolations, unmatchedApiErrors } = await openHostedPage();
    try {
      await page.goto(`${baseUrl}/account.html?lang=zh-CN`, { waitUntil: 'networkidle' });
      await page.locator('#load-account').click();
      await page.locator('#account-panel').waitFor({ state: 'visible', timeout: 10_000 });

      expect(await page.evaluate(() => document.documentElement.lang)).toBe('zh-CN');
      expect((await page.locator('#profile-email').textContent())?.trim()).toBe('member@example.test');

      await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 5_000 });

      const sectionHeadings = await page.locator('.account-section-card h2').allTextContents();
      expect(sectionHeadings.some((heading) => heading.includes('Security'))).toBe(true);
      expect((await page.locator('[data-copy-target="profile-email"]').textContent())?.trim()).toBe('Copy');

      await page.locator('[data-copy-target="profile-email"]').click();
      await page.waitForFunction(
        () => document.querySelector('[data-copy-target="profile-email"]')?.textContent?.trim() === 'Copied',
        null,
        { timeout: 5_000 },
      );
      const copied = await page.evaluate(
        () => document.documentElement.dataset['smokeCopied'],
      );
      expect(copied).toBe('member@example.test');

      await page.locator('#language').selectOption('zh-CN');
      await page.waitForFunction(() => document.documentElement.lang === 'zh-CN', null, { timeout: 5_000 });
      expect(unmatchedApiErrors).toEqual([]);
      expect(cspViolations).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  });

  test('supports live #language switching on change-password.html, authorize.html, claim.html, and invite.html', async () => {
    const { page, pageErrors, cspViolations, unmatchedApiErrors } = await openHostedPage();
    try {
      await page.goto(`${baseUrl}/change-password.html?lang=zh-CN`, { waitUntil: 'networkidle' });
      await page.locator('#password-policy-hint').waitFor({ state: 'visible', timeout: 10_000 });
      expect(await page.locator('#password-policy-hint').textContent()).toContain('12');

      await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 5_000 });
      expect((await page.locator('h1').textContent())?.trim()).toBe('Change Password');
      expect(await page.locator('#password-policy-hint').textContent()).toContain('At least 12 characters');

      await page.goto(`${baseUrl}/authorize.html?lang=en`, { waitUntil: 'networkidle' });
      await page.locator('#language').selectOption('zh-CN');
      await page.waitForFunction(() => document.documentElement.lang === 'zh-CN', null, { timeout: 5_000 });

      await page.goto(`${baseUrl}/claim.html?lang=zh-CN`, { waitUntil: 'networkidle' });
      await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 5_000 });

      await page.goto(`${baseUrl}/invite.html?lang=zh-CN&org_id=org-one&invitation_id=inv-one&token=tok-one&org_name=Acme`, { waitUntil: 'networkidle' });
      await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 5_000 });
      expect((await page.locator('#invite-heading').textContent())?.trim()).toBe('Organization Invitation');

      expect(unmatchedApiErrors).toEqual([]);
      expect(cspViolations).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.context().close().catch(() => undefined);
    }
  });
});
