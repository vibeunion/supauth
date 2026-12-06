import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const currentDir = dirname(fileURLToPath(import.meta.url));
const adminConsoleDir = resolve(currentDir, '..');

interface SmokeCliOptions {
  screenshotsDir: string | null;
  port: number;
}

interface TenantConfigItem {
  id: string;
  configType: string;
  key: string;
  value: Record<string, unknown>;
  enabled: boolean;
}

interface RouteMetrics {
  horizontalOverflow: boolean;
  tableCount: number;
  dataTableShellCount: number;
  breadcrumbs: string[];
}

interface SmokeSummary {
  checkedAt: string;
  routes: Record<string, RouteMetrics>;
  assertions: Record<string, boolean>;
}

function parseArgs(argv: readonly string[]): SmokeCliOptions {
  let screenshotsDir: string | null = null;
  let port = 4193;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--screenshots' && next) {
      screenshotsDir = resolve(process.cwd(), next);
      i += 1;
    } else if (arg === '--port' && next) {
      port = Number(next) || port;
      i += 1;
    }
  }
  return { screenshotsDir, port };
}

function startPreviewServer(port: number): Promise<ChildProcess> {
  const proc = spawn(
    'bunx',
    ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: adminConsoleDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NODE_ENV: 'production' },
    },
  );
  let outputBuf = '';
  return new Promise((resolveReady, rejectReady) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        rejectReady(new Error(`vite preview timeout on port ${port}: ${outputBuf}`));
      }
    }, 15_000);
    const onData = (chunk: Buffer | string): void => {
      const text = String(chunk);
      outputBuf += text;
      if (!settled && (text.includes(String(port)) || text.includes('Local:'))) {
        settled = true;
        clearTimeout(timer);
        resolveReady(proc);
      }
    };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    proc.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectReady(new Error(`vite preview exited early with code ${String(code)}: ${outputBuf}`));
      }
    });
  });
}

function createApiMocks(): {
  tenantConfigItems: TenantConfigItem[];
  routes: Record<string, unknown>;
} {
  const issuer = 'https://auth-prod.supacloud.example.com/auth/v1';
  const projectRef = 'lhevaxecbonjjdbardgi-prod';
  const signInExperience = {
    branding: {
      page_title: 'SupaCloud Identity',
      primary_color: '#2563eb',
      logo_url: null,
      favicon_url: null,
      description: 'Unified enterprise authentication portal',
      button_label: 'Continue',
      background_url: null,
      custom_css: null,
      content: null,
    },
    sign_in_methods: ['password', 'magic_link'],
    sign_up_enabled: true,
    require_email_verification: true,
    password_policy: {
      min_length: 8,
      require_uppercase: true,
      require_lowercase: true,
      require_numbers: true,
      require_symbols: false,
    },
    mfa: { enabled: false, methods: [] },
    terms_of_use_url: null,
    privacy_policy_url: null,
  };

  const tenantConfigItems: TenantConfigItem[] = [
    {
      id: 'tc-email-domain',
      configType: 'sign_in',
      key: 'default_email_domain',
      value: { domain: 'example.com' },
      enabled: true,
    },
    {
      id: 'tc-profile-1',
      configType: 'profile_field',
      key: 'department',
      value: { name: 'department', label: 'Department', type: 'text', required: false },
      enabled: true,
    },
  ];

  const routes: Record<string, unknown> = {
    '/api/v1/public/admin-sso-config': {
      enabled: false,
      issuer: '',
      client_id: '',
      redirect_uri: '',
      post_logout_redirect_uri: '',
      end_session_endpoint: '',
    },
    '/api/v1/auth/identity': {
      id: 'admin-01',
      email: 'ops.lead@supacloud.example.com',
      name: '张运维 (Owner)',
      avatar: null,
      roles: ['owner'],
      permissions: ['*'],
      authorization_source: 'rbac_projection',
    },
    '/api/v1/projects/current': {
      id: projectRef,
      ref: projectRef,
      project_ref: projectRef,
      name: 'SupaCloud Production',
      region: 'ap-southeast-1',
    },
    '/api/v1/capabilities': {
      runtime_mode: 'gotrue',
      capabilities: {
        enterprise_sso: {
          source: 'supacloud',
          version: 'v1',
          last_verified_at: '2026-12-06T00:00:00Z',
          available: true,
          reason_code: null,
        },
        account_center: {
          source: 'supacloud',
          version: 'v1',
          last_verified_at: '2026-12-06T00:00:00Z',
          available: true,
          reason_code: null,
        },
        custom_ui: {
          source: 'supacloud',
          version: 'v1',
          last_verified_at: '2026-12-06T00:00:00Z',
          available: true,
          reason_code: null,
        },
        mfa: {
          source: 'gotrue',
          version: 'v1',
          last_verified_at: '2026-12-06T00:00:00Z',
          available: true,
          reason_code: null,
        },
      },
    },
    '/api/v1/sign-in-experience': signInExperience,
    '/api/v1/public/sign-in-experience': signInExperience,
    '/api/v1/auth-config': {
      enable_signup: true,
      disable_signup: false,
      enable_confirmations: true,
      external_anonymous_users_enabled: false,
      jwt_expiry: 3600,
      password_min_length: 8,
      mfa_max_enrolled_factors: 5,
      password_required_characters: 'lower_upper_digit',
      password_hibp_enabled: false,
      security_captcha_enabled: false,
      mfa_totp_enroll_enabled: true,
      mfa_totp_verify_enabled: true,
    },
    '/api/v1/runtime/oauth-server': {
      enabled: true,
      signing_alg: 'RS256',
      allow_dynamic_registration: false,
    },
    '/api/v1/runtime/discovery': {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      userinfo_endpoint: `${issuer}/oauth/userinfo`,
      jwks_uri: `${issuer}/.well-known/jwks.json`,
    },
    '/api/v1/runtime/jwks': {
      keys: [{ kty: 'RSA', kid: 'key-2026-01', use: 'sig', alg: 'RS256' }],
    },
    '/api/v1/security-config/status': {
      admin_auth_mode: 'rbac_projection',
      token_auth_allowed: false,
      rate_limit_rpm: 120,
      brute_force_protection: true,
      enforce_https: true,
      warnings: [],
      warning_codes: [],
    },
    '/api/v1/auth-hooks/custom-access-token/status': {
      hook_name: 'custom-access-token',
      registered: true,
      verified: true,
      protocol: 'standard-webhooks-v1',
      version: 'v1',
      reason_code: null,
    },
    '/api/v1/auth-hooks/custom-access-token/config': {
      enabled: true,
      uri: 'https://functions.supacloud.example.com/custom-access-token',
      secret_configured: true,
    },
    '/api/v1/compatibility': [
      { check_id: 'jwt-claims', status: 'pass', message: 'Supabase required claims preserved' },
    ],
    '/api/v1/tenant-config': {
      items: tenantConfigItems,
      total: tenantConfigItems.length,
    },
    '/api/v1/applications': {
      total: 2,
      page: 1,
      limit: 25,
      items: [
        {
          client_id: 'app-portal-web',
          client_name: '统一门户 Web 应用',
          client_type: 'confidential',
          redirect_uris: ['https://portal.example.com/auth/callback', 'https://portal.example.com/silent'],
          grant_types: ['authorization_code', 'refresh_token'],
          token_endpoint_auth_method: 'client_secret_basic',
          created_at: '2026-10-12T08:00:00Z',
        },
        {
          client_id: 'app-mobile-spa',
          client_name: '移动端 H5 / SPA',
          client_type: 'public',
          redirect_uris: ['https://m.example.com/callback'],
          grant_types: ['authorization_code'],
          token_endpoint_auth_method: 'none',
          created_at: '2026-10-15T10:30:00Z',
        },
      ],
    },
    '/api/v1/applications/app-portal-web': {
      client_id: 'app-portal-web',
      client_name: '统一门户 Web 应用',
      client_type: 'confidential',
      redirect_uris: ['https://portal.example.com/auth/callback'],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'client_secret_basic',
      created_at: '2026-10-12T08:00:00Z',
    },
    '/api/v1/users': {
      total: 52,
      page: 1,
      limit: 25,
      items: [
        {
          id: 'usr-9f2a-1101',
          aud: 'authenticated',
          email: 'alice.chen@example.com',
          role: 'authenticated',
          app_metadata: { provider: 'email' },
          user_metadata: { name: 'Alice Chen' },
          factors: [{ id: 'fac-1', factor_type: 'totp', status: 'verified', friendly_name: '1Password' }],
          created_at: '2026-10-01T08:00:00Z',
          last_sign_in_at: '2026-12-05T14:20:00Z',
        },
        {
          id: 'usr-8b4c-2202',
          aud: 'authenticated',
          email: 'bob.wu@example.com',
          role: 'authenticated',
          app_metadata: { provider: 'github' },
          user_metadata: { name: 'Bob Wu' },
          factors: [],
          created_at: '2026-10-18T09:15:00Z',
          last_sign_in_at: '2026-12-04T09:05:00Z',
        },
      ],
    },
    '/api/v1/organizations': {
      total: 1,
      page: 1,
      limit: 20,
      items: [
        {
          id: 'org-core-01',
          name: '核心研发部',
          slug: 'core-engineering',
          project_ref: projectRef,
          description: 'Core engineering team',
          branding: { logo_url: null, primary_color: null },
          jit_enabled: false,
          jit_domains: [],
          created_at: '2026-11-01T08:00:00Z',
          updated_at: '2026-11-01T08:00:00Z',
        },
      ],
    },
    '/api/v1/connectors': {
      total: 2,
      items: [
        { id: 'github', name: 'GitHub', enabled: true, type: 'social' },
        { id: 'google', name: 'Google', enabled: true, type: 'social' },
      ],
    },
    '/api/v1/connectors/factories': {
      total: 1,
      items: [
        { id: 'wechat-web', name: 'WeChat Web', protocol: 'oauth2', category: 'china', enabled: true },
      ],
    },
    '/api/v1/resources': {
      total: 1,
      items: [
        {
          id: 'res-orders-api',
          name: 'Orders API',
          indicator: 'https://api.example.com/orders',
          scopes: [{ id: 'scp-1', name: 'orders:read', description: 'Read orders' }],
          created_at: '2026-10-10T08:00:00Z',
          updated_at: '2026-10-10T08:00:00Z',
        },
      ],
    },
    '/api/v1/roles': {
      total: 2,
      items: [
        {
          id: 'role-platform-admin',
          name: '平台管理员',
          description: '管理应用、连接器、组织与用户权限',
          permissions: [
            { id: 'p-1', name: 'applications.read', description: '查看应用' },
            { id: 'p-2', name: 'users.read', description: '查看用户' },
          ],
          created_at: '2026-10-10T08:00:00Z',
          updated_at: '2026-11-12T08:00:00Z',
        },
        {
          id: 'role-auditor',
          name: '审计专员',
          description: '只读合规审计访问',
          permissions: [{ id: 'p-3', name: 'audit.read', description: '查看审计日志' }],
          created_at: '2026-10-15T08:00:00Z',
          updated_at: '2026-11-20T08:00:00Z',
        },
      ],
    },
    '/api/v1/webhooks': {
      total: 2,
      items: [
        {
          id: 'wh-orders-sync',
          url: 'https://hooks.example.com/supauth/events',
          events: ['user.created', 'application.secret_rotated'],
          enabled: true,
          has_secret: true,
          created_at: '2026-10-12T08:00:00Z',
          updated_at: '2026-12-01T08:00:00Z',
        },
        {
          id: 'wh-audit-siem',
          url: 'https://siem.corp.internal/ingest',
          events: ['user.suspended'],
          enabled: false,
          has_secret: false,
          created_at: '2026-11-01T09:00:00Z',
          updated_at: '2026-11-01T09:00:00Z',
        },
      ],
    },
    '/api/v1/webhooks/events': {
      events: ['user.created', 'user.updated', 'user.suspended', 'application.secret_rotated'],
      catalog: [
        { type: 'user.created', guarantee: 'post_mutation' },
        { type: 'application.secret_rotated', guarantee: 'transactional' },
      ],
    },
    '/api/v1/enterprise-sso': {
      total: 1,
      items: [
        {
          id: 'sso-okta-corp',
          connector_id: 'okta-corp-oidc',
          sso_protocol: 'oidc',
          domains: ['corp.example.com'],
          jit_provisioning: true,
        },
      ],
    },
    '/api/v1/audit': {
      total: 1,
      limit: 50,
      next_cursor: null,
      items: [
        {
          id: 'aud-1001',
          event_type: 'application.secret_rotated',
          actor_id: 'ops.lead@supacloud.example.com',
          actor_type: 'admin',
          resource_type: 'application',
          resource_id: 'app-portal-web',
          status: 200,
          method: 'POST',
          path: '/v1/applications/app-portal-web/rotate-secret',
          details: { client_type: 'confidential' },
          created_at: '2026-12-05T18:10:00Z',
        },
      ],
    },
    '/api/v1/audit/integrity': {
      status: 'verified',
      consistent: true,
      reason: null,
      total_event_count: 1482,
      verified_event_count: 1482,
      checkpoint: {
        project_ref: projectRef,
        last_event_id: 'aud-1001',
        last_event_hash: 'sha256:9f84c2e17ab3d4c55e89101f44b2a9d3128ce744',
        event_count: 1482,
        updated_at: '2026-12-05T18:10:00Z',
      },
    },
  };

  return { tenantConfigItems, routes };
}

async function main(): Promise<void> {
  const { screenshotsDir, port } = parseArgs(process.argv.slice(2));
  if (screenshotsDir) mkdirSync(screenshotsDir, { recursive: true });

  const server = await startPreviewServer(port);
  const browser = await chromium.launch({ channel: 'chrome' });
  const baseUrl = `http://127.0.0.1:${port}`;
  const mocks = createApiMocks();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const summary: SmokeSummary = { checkedAt: new Date().toISOString(), routes: {}, assertions: {} };

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('supaoauth_admin_token', 'smoke-preview-token');
      window.localStorage.setItem('supaoauth.locale', 'zh-CN');
    });

    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.method() !== 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok' }),
        });
        return;
      }
      if (url.pathname === '/api/v1/tenant-config' && url.searchParams.get('type')) {
        const type = url.searchParams.get('type');
        const filtered = mocks.tenantConfigItems.filter((item) => item.configType === type);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: filtered, total: filtered.length }),
        });
        return;
      }
      const match = mocks.routes[url.pathname];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(match ?? { items: [], total: 0 }),
      });
    });

    const routes: ReadonlyArray<{ key: string; path: string; waitFor: string }> = [
      { key: 'dashboard', path: '/admin/dashboard', waitFor: 'h2' },
      { key: 'get-started', path: '/admin/get-started', waitFor: 'h2' },
      { key: 'applications', path: '/admin/applications', waitFor: 'table' },
      { key: 'application-detail', path: '/admin/applications/app-portal-web/settings', waitFor: 'h2' },
      { key: 'users', path: '/admin/users', waitFor: 'table' },
      { key: 'roles', path: '/admin/roles', waitFor: 'h2' },
      { key: 'webhooks', path: '/admin/webhooks', waitFor: 'table' },
      { key: 'organizations', path: '/admin/organizations', waitFor: 'h2' },
      { key: 'connectors', path: '/admin/connectors', waitFor: 'h2' },
      { key: 'enterprise-sso', path: '/admin/enterprise-sso', waitFor: 'table' },
      { key: 'security', path: '/admin/security/password', waitFor: 'h2' },
      { key: 'customize-jwt', path: '/admin/customize-jwt', waitFor: 'h2' },
      { key: 'audit-logs', path: '/admin/audit-logs', waitFor: 'table' },
      { key: 'sign-in-methods', path: '/admin/sign-in-experience/sign-up-and-sign-in', waitFor: 'h2' },
      { key: 'tenant-oidc', path: '/admin/tenant-settings/oidc-configs', waitFor: 'h2' },
    ];

    for (const target of routes) {
      await page.goto(`${baseUrl}${target.path}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(target.waitFor, { timeout: 10_000 });
      await page.waitForTimeout(200);
      const metrics: RouteMetrics = await page.evaluate(() => ({
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        tableCount: document.querySelectorAll('table').length,
        dataTableShellCount: document.querySelectorAll('[data-svadmin-table-shell], .svadmin-data-table-shell').length,
        breadcrumbs: Array.from(document.querySelectorAll('nav[aria-label] li, [data-breadcrumbs] *'))
          .map((el) => (el.textContent || '').trim())
          .filter(Boolean),
      }));
      if (metrics.horizontalOverflow) {
        throw new Error(`Horizontal overflow detected on ${target.path}`);
      }
      summary.routes[target.key] = metrics;
      if (screenshotsDir) {
        await page.screenshot({ path: resolve(screenshotsDir, `${target.key}.png`), fullPage: false });
      }
    }

    // 1. Assert localized breadcrumb tail on /admin/applications/app-portal-web/settings
    await page.goto(`${baseUrl}/admin/applications/app-portal-web/settings`, { waitUntil: 'networkidle' });
    await page.waitForSelector('h2', { timeout: 10_000 });
    const headerText = await page.locator('main').innerText();
    if (!headerText.includes('设置') || /\bsettings\b/.test(headerText.split('\n')[0] || '')) {
      throw new Error(`Expected localized detail breadcrumb segment "设置", got first line: ${headerText.split('\n')[0] ?? ''}`);
    }
    summary.assertions['localizedBreadcrumb'] = true;

    // 2. Assert zero-reload reactive locale toggle via [data-locale-toggle]
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-smoke-marker', 'alive');
    });
    const toggleBtn = page.locator('[data-locale-toggle]');
    await toggleBtn.waitFor({ state: 'visible', timeout: 5_000 });
    await toggleBtn.click();
    await page.waitForTimeout(250);
    const markerAfterToggle = await page.evaluate(() => document.documentElement.getAttribute('data-smoke-marker'));
    const btnTextEn = await toggleBtn.innerText();
    if (markerAfterToggle !== 'alive' || !btnTextEn.includes('中文')) {
      throw new Error(`Expected zero-reload toggle to English, marker=${String(markerAfterToggle)}, btn=${btnTextEn}`);
    }
    await toggleBtn.click();
    await page.waitForTimeout(250);
    summary.assertions['reactiveLocaleToggle'] = true;

    // 3. Assert ⌘K ActionPalette quick actions
    await page.locator('[data-quick-jump-trigger]').click();
    await page.waitForTimeout(250);
    const bodyWithPalette = await page.locator('body').innerText();
    if (!bodyWithPalette.includes('新建应用') || !bodyWithPalette.includes('新建角色')) {
      throw new Error('ActionPalette did not render localized quick actions');
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    summary.assertions['commandPaletteQuickActions'] = true;

    // 4. Assert SVAdmin ConfirmDialog opens cleanly on destructive action and cancels
    await page.goto(`${baseUrl}/admin/applications`, { waitUntil: 'networkidle' });
    await page.waitForSelector('table', { timeout: 10_000 });
    const deleteButtons = page.locator('table button', { hasText: /删除|Delete/ });
    await deleteButtons.first().click();
    await page.waitForTimeout(200);
    const confirmDialog = page.locator('[role="dialog"], [role="alertdialog"]');
    await confirmDialog.first().waitFor({ state: 'visible', timeout: 5_000 });
    await confirmDialog.locator('button', { hasText: /取消|Cancel/ }).first().click();
    await page.waitForTimeout(150);
    summary.assertions['confirmDialog'] = true;

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(
        `Runtime errors observed: console=${JSON.stringify(consoleErrors)}, page=${JSON.stringify(pageErrors)}`,
      );
    }

    if (screenshotsDir) {
      writeFileSync(resolve(screenshotsDir, 'smoke-summary.json'), JSON.stringify(summary, null, 2));
    }
    console.log(`UI smoke check passed (${routes.length} routes, 4 interactive assertions, 0 console/page errors).`);
    await context.close();
  } finally {
    await browser.close();
    server.kill('SIGTERM');
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
