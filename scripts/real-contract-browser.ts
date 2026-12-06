import type { Browser, BrowserContext, Response as BrowserResponse } from 'playwright';
import { decodeSchema } from '../packages/shared/src/schema.js';
import { AdminIdentitySchema, AdminSsoConfigSchema } from '../packages/shared/src/admin-auth-contracts.js';
import { SupaOAuthClient } from '../packages/sdks/typescript/src/index.js';
import { type AcceptanceTarget, type PhaseResult } from './real-contract-acceptance-contract.js';
import { ServiceAcceptanceError, runOwnedWebhook } from './real-contract-services.js';
import {
  allowedBrowserOrigin,
  browserAuthorizationDetails,
  browserAuthorizationRequest,
  browserChannel,
  browserConfiguration,
  browserConsentUrl,
  browserDiscovery,
  BrowserIdentityReceiptSchema,
  browserMfaUser,
  browserMfaVerification,
  browserOAuthCallback,
  browserTotpCode,
  ChallengeSchema,
  completeBrowserWebhookList,
  endpoint,
  fail,
  loadBrowserIdentityReceipt,
  PasswordSessionSchema,
  PausedResponseSchema,
  permittedBrowserMfaBody,
  permittedBrowserRedirect,
  permittedBrowserRequest,
  permittedBrowserSdkRead,
  permittedToggle,
  readBrowserList,
  responseAt,
  safeCode,
  sameBrowserOrigin,
  TIMEOUT,
  validateBrowserIdentityReceipt,
  waitUntil,
  type BrowserAuthPost,
  type BrowserCode,
  type BrowserOAuthAttempt,
} from './real-contract-browser-helpers.js';

export {
  browserChannel,
  browserTotpCode,
  sameBrowserOrigin,
  validateBrowserIdentityReceipt,
  loadBrowserIdentityReceipt,
  browserConfiguration,
  browserMfaUser,
  browserMfaVerification,
  permittedBrowserMfaBody,
  permittedToggle,
  browserAuthorizationRequest,
  browserAuthorizationDetails,
  browserOAuthCallback,
  permittedBrowserRequest,
  permittedBrowserRedirect,
  permittedBrowserSdkRead,
  browserDiscovery,
  browserConsentUrl,
  completeBrowserWebhookList,
  BrowserIdentityReceiptSchema,
  type BrowserOAuthAttempt,
  type BrowserAuthPost,
};

export async function runBrowserAcceptance(
  target: AcceptanceTarget,
  env: Record<string, string | undefined>,
): Promise<PhaseResult> {
  let checks = 0;
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let result: PhaseResult = { phase: 'browser', status: 'blocked', checks, code: 'BROWSER_CONFIG_REQUIRED' };
  let pageErrors = 0;
  let consoleErrors = 0;
  let blockedRequests = 0;
  let guardFailed = false;
  let writeRequests = 0;
  let listRequests = 0;
  let sdkReads = 0;
  let blockedSockets = 0;
  let mfaChallenges = 0;
  let mfaVerifications = 0;
  try {
    const config = browserConfiguration(target, env);
    target = config.target;
    checks++;
    try {
      const { chromium } = await import('playwright');
      browser = await chromium.launch({
        headless: true, ...(config.channel === undefined ? {} : { channel: config.channel }),
      });
    } catch {
      fail('BROWSER_UNAVAILABLE');
    }
    context = await browser.newContext({
      serviceWorkers: 'block', acceptDownloads: false, locale: 'en-US',
      viewport: { width: 1440, height: 1000 },
    });
    context.setDefaultTimeout(TIMEOUT);
    context.setDefaultNavigationTimeout(TIMEOUT);
    const page = await context.newPage();
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors++; });
    page.on('pageerror', () => { pageErrors++; });
    page.on('dialog', (dialog) => { void dialog.dismiss().catch(() => { guardFailed = true; }); });
    const authPosts = new Map<string, BrowserAuthPost>();
    const passwordUrl = `${target.runtimeUrl}/token?grant_type=password`;
    let ssoClientId: string | null = null;
    let authorizationEndpoint: string | null = null;
    let oauthTokenUrl: string | null = null;
    let attempt: BrowserOAuthAttempt | null = null;
    let authorizationId: string | null = null;
    let consentUrl: string | null = null;
    let authorizationReady = false;
    let passwordBearer: string | null = null;
    let passwordUserId: string | null = null;
    let expectedCallback: string | null = null;
    let callbackObserved = false;
    let ownedWriteUrl: string | null = null;
    const listUrl = endpoint(target, '/v1/webhooks');
    const identityUrl = endpoint(target, '/v1/auth/identity');
    let ssoReady = false;
    let identityToken: string | null = null;
    let identityInvalid = false;
    let responseInvalid = false;
    let mfaBearer: string | null = null;
    let mfaChallengeId: string | null = null;
    let mfaCode: string | null = null;
    let mfaSubmitted = false;
    let mfaVerified = false;
    let mfaVerifiedToken: string | null = null;
    const factorBase = config.mfa ? `${target.runtimeUrl}/factors/${config.mfa.factorId}` : null;
    const pending = new Set<Promise<void>>();
    const monitorResponse = async (response: BrowserResponse) => {
      if (responseAt(response, endpoint(target, '/v1/public/admin-sso-config')) && response.ok()) {
        const payload: unknown = await response.json();
        const sso = decodeSchema(AdminSsoConfigSchema, payload);
        if (!sso.enabled || !sso.client_id || sso.issuer !== target.runtimeUrl
          || sso.redirect_uri !== `${config.origin}/admin`
          || (config.identity && sso.client_id !== config.identity.client.readback.id)) fail('BROWSER_SSO_REQUIRED');
        ssoClientId = sso.client_id;
        ssoReady = true;
      }
      if (responseAt(response, `${target.runtimeUrl}/.well-known/openid-configuration`) && response.ok()) {
        const payload: unknown = await response.json();
        const discovery = browserDiscovery(payload, target);
        authorizationEndpoint = discovery.authorization_endpoint;
        oauthTokenUrl = discovery.token_endpoint;
      }
      if (response.url() === passwordUrl && response.request().method() === 'POST') {
        if (!response.ok()) fail('BROWSER_LOGIN_BLOCKED');
        const payload: unknown = await response.json();
        const session = decodeSchema(PasswordSessionSchema, payload);
        if (session.user.email !== config.email
          || (config.identity && session.user.id !== config.identity.user.readback.id)) {
          fail('BROWSER_IDENTITY_MISMATCH');
        }
        passwordBearer = `Bearer ${session.access_token}`;
        passwordUserId = session.user.id;
      }
      if (consentUrl && responseAt(response, consentUrl.slice(0, -'/consent'.length)) && response.ok()) {
        const payload: unknown = await response.json();
        if (!attempt || !authorizationId || !passwordUserId || !passwordBearer
          || await response.request().headerValue('authorization') !== passwordBearer
          || !browserAuthorizationDetails(payload, attempt, authorizationId, passwordUserId)) {
          fail('BROWSER_IDENTITY_MISMATCH');
        }
        authorizationReady = true;
      }
      if (consentUrl && response.url() === consentUrl && response.request().method() === 'POST') {
        if (!response.ok() || !authorizationReady || !attempt || !oauthTokenUrl) fail('BROWSER_LOGIN_BLOCKED');
        const payload: unknown = await response.json();
        const callback = browserOAuthCallback(payload, attempt, target.runtimeUrl);
        expectedCallback = callback.url;
        authPosts.set(oauthTokenUrl, {
          kind: 'oauth-code', clientId: attempt.clientId, redirectUri: attempt.redirectUri,
          code: callback.code, codeChallenge: attempt.codeChallenge,
        });
      }
      if (config.mfa && responseAt(response, `${target.runtimeUrl}/user`) && response.ok()) {
        const payload: unknown = await response.json();
        const bearer = await response.request().headerValue('authorization');
        if (!browserMfaUser(payload, config.mfa) || !bearer?.startsWith('Bearer ') || bearer.length <= 7) {
          fail('BROWSER_IDENTITY_MISMATCH');
        }
        mfaBearer = bearer;
      }
      if (factorBase && response.url() === `${factorBase}/challenge`
        && response.request().method() === 'POST') {
        if (!response.ok() || mfaChallenges !== 1) fail('BROWSER_MFA_FAILED');
        const payload: unknown = await response.json();
        const challenge = decodeSchema(ChallengeSchema, payload);
        if (challenge.expires_at * 1_000 <= Date.now()) fail('BROWSER_MFA_FAILED');
        mfaChallengeId = challenge.id;
        if (!config.mfa || !mfaBearer || !mfaCode) fail('BROWSER_MFA_FAILED');
        authPosts.set(`${factorBase}/verify`, {
          kind: 'mfa-verify', factorId: config.mfa.factorId, bearer: mfaBearer,
          challengeId: mfaChallengeId, code: mfaCode,
        });
      }
      if (factorBase && config.mfa && response.url() === `${factorBase}/verify`
        && response.request().method() === 'POST') {
        if (!response.ok() || mfaVerifications !== 1) fail('BROWSER_MFA_FAILED');
        const payload: unknown = await response.json();
        mfaVerifiedToken = browserMfaVerification(payload, config.mfa);
        // 会话仅由真实 UI/SDK 应用；runner 只将令牌用于核对之后的真实身份请求。
        mfaVerified = true;
      }
      if (responseAt(response, identityUrl) && response.ok()) {
        const payload: unknown = await response.json();
        const identity = decodeSchema(AdminIdentitySchema, payload);
        if (!identity.id || identity.email.toLowerCase() !== config.email.toLowerCase()
          || (config.identity && identity.id !== config.identity.user.readback.id)
          || identity.authorization_source === 'development_token'
          || !identity.roles.length) {
          identityInvalid = true;
          return;
        }
        const authorization = await response.request().headerValue('authorization');
        if (!authorization?.startsWith('Bearer ') || authorization.length <= 7) {
          identityInvalid = true;
          return;
        }
        const token = authorization.slice(7);
        if (config.mfa && (!mfaVerifiedToken || token !== mfaVerifiedToken)) return;
        identityToken = token;
      }
    };
    page.on('response', (response) => {
      const task = monitorResponse(response).catch(() => { responseInvalid = true; });
      pending.add(task);
      void task.finally(() => { pending.delete(task); });
    });
    await context.routeWebSocket('**/*', (socket) => {
      blockedSockets++;
      const destination = new URL(socket.url());
      destination.protocol = destination.protocol === 'wss:' ? 'https:' : 'http:';
      if (!allowedBrowserOrigin(destination.href, config.origins)) blockedRequests++;
      socket.close();
    });
    await context.route('**/*', async (route) => {
      try {
        const request = route.request();
        await Promise.all(pending);
        let permittedPage = false;
        try { permittedPage = request.frame().page() === page; } catch { /* 无主页面的请求不放行。 */ }
        const url = new URL(request.url());
        if (request.method() === 'GET'
          && `${url.origin}${url.pathname}` === `${target.runtimeUrl}/oauth/authorize`) {
          if (!ssoClientId || !authorizationEndpoint || attempt || !permittedPage || !request.isNavigationRequest()) {
            fail('BROWSER_SSO_REQUIRED');
          }
          attempt = browserAuthorizationRequest(
            request.url(), authorizationEndpoint, ssoClientId, `${config.origin}/admin`,
          );
        }
        if (request.method() === 'GET' && url.origin === config.origin && url.pathname === '/admin'
          && (url.searchParams.has('code') || url.searchParams.has('error'))) {
          if (!permittedPage || !request.isNavigationRequest()
            || expectedCallback === null || request.url() !== expectedCallback) fail('BROWSER_LOGIN_BLOCKED');
          callbackObserved = true;
        }
        const contentType = await request.headerValue('content-type');
        const authorization = await request.headerValue('authorization');
        let permitted = permittedPage && blockedRequests === 0
          && !responseInvalid && !identityInvalid && !guardFailed && permittedBrowserRequest(
          request.url(), request.method(), config.origins, authPosts, ownedWriteUrl, request.postData(),
          contentType, authorization,
        );
        if (request.method() === 'POST' && request.url() === oauthTokenUrl && !callbackObserved) permitted = false;
        if (factorBase && config.mfa && request.method() === 'POST'
          && (request.url() === `${factorBase}/challenge` || request.url() === `${factorBase}/verify`)) {
          const action = request.url() === `${factorBase}/challenge` ? 'challenge' : 'verify';
          permitted = permitted && mfaSubmitted && mfaBearer !== null && authorization === mfaBearer
            && (action === 'challenge' ? mfaChallenges === 0 : mfaVerifications === 0);
          if (permitted) {
            if (action === 'challenge') mfaChallenges++;
            else mfaVerifications++;
          }
        }
        if (request.method() === 'POST') authPosts.delete(request.url());
        if (!permitted || (request.method() === 'PUT' && writeRequests !== 0)) {
          blockedRequests++;
          await route.abort('blockedbyclient');
          return;
        }
        if (request.method() === 'PUT') writeRequests++;
        if (request.method() === 'GET' && new URL(request.url()).pathname === new URL(listUrl).pathname) {
          listRequests++;
        }
        await route.continue();
      } catch {
        guardFailed = true;
        await route.abort('blockedbyclient').catch(() => { guardFailed = true; });
      }
    });
    // Playwright route 不覆盖重定向的后续跳；在真实响应继续前检查 Location。
    const cdp = await context.newCDPSession(page);
    cdp.on('Fetch.requestPaused', (input: unknown) => {
      const handle = async () => {
        const paused = decodeSchema(PausedResponseSchema, input);
        const locations = (paused.responseHeaders ?? [])
          .filter((header) => header.name.toLowerCase() === 'location');
        const redirect = paused.responseStatusCode !== undefined
          && [301, 302, 303, 307, 308].includes(paused.responseStatusCode);
        if (!allowedBrowserOrigin(paused.request.url, config.origins)
          || (redirect && (locations.length !== 1 || !locations.every((header) =>
            permittedBrowserRedirect(header.value, paused.request.url, paused.request.method, config.origins))))) {
          blockedRequests++;
          await cdp.send('Fetch.failRequest', { requestId: paused.requestId, errorReason: 'BlockedByClient' });
          return;
        }
        if (attempt && redirect && paused.request.url === attempt.authorizationUrl) {
          const location = locations[0]?.value;
          if (!location || authorizationId !== null) fail('BROWSER_SSO_REQUIRED');
          const hostedUrl = new URL(location, paused.request.url).href;
          consentUrl = browserConsentUrl(hostedUrl, target);
          authorizationId = new URL(hostedUrl).searchParams.get('authorization_id');
          if (!authorizationId) fail('BROWSER_SSO_REQUIRED');
        }
        await cdp.send('Fetch.continueRequest', { requestId: paused.requestId });
      };
      void handle().catch(() => {
        guardFailed = true;
        void page.close().catch(() => { guardFailed = true; });
      });
    });
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Response' }] });
    const ensureGuards = () => {
      if (guardFailed) fail('BROWSER_GUARD_FAILED');
      if (blockedRequests) fail('BROWSER_NETWORK_BLOCKED');
      if (responseInvalid) fail('BROWSER_CONTRACT_INVALID');
      if (identityInvalid) fail('BROWSER_IDENTITY_MISMATCH');
      if (pageErrors) fail('BROWSER_PAGE_ERRORS');
    };
    await page.goto(`${config.origin}/admin/webhooks`, { waitUntil: 'domcontentloaded' });
    await waitUntil(page, async () => {
      ensureGuards();
      return ssoReady && await page.locator('#login-form').isVisible();
    }, 'BROWSER_SSO_REQUIRED');
    if (!attempt || !authorizationId || !consentUrl || browserConsentUrl(page.url(), target) !== consentUrl) {
      fail('BROWSER_SSO_REQUIRED');
    }
    await page.locator('#email').fill(config.email);
    await page.locator('#password').fill(config.password);
    authPosts.set(passwordUrl, { kind: 'password', email: config.email, password: config.password });
    await page.locator('#submit').click();
    let consentClicked = false;
    await waitUntil(page, async () => {
      ensureGuards();
      if (!consentClicked && await page.locator('#consent-approve').isVisible()) {
        await Promise.all(pending);
        ensureGuards();
        if (!authorizationReady || !passwordBearer || !authorizationId || !consentUrl
          || browserConsentUrl(page.url(), target) !== consentUrl) fail('BROWSER_LOGIN_BLOCKED');
        authPosts.set(consentUrl, { kind: 'consent', authorizationId, bearer: passwordBearer });
        consentClicked = true;
        await page.locator('#consent-approve').click();
      }
      return identityToken !== null && (!config.mfa || mfaVerified);
    }, 'BROWSER_LOGIN_BLOCKED', async () => {
      if (!config.mfa || !factorBase) fail('BROWSER_MFA_UNSUPPORTED');
      if (mfaSubmitted) {
        if (await page.getByRole('alert').isVisible()) fail('BROWSER_MFA_FAILED');
        return;
      }
      await Promise.all(pending);
      ensureGuards();
      if (!mfaBearer || !sameBrowserOrigin(page.url(), config.origin)) fail('BROWSER_IDENTITY_MISMATCH');
      await page.locator('#admin-mfa-factor').selectOption(config.mfa.factorId);
      if (await page.locator('#admin-mfa-factor').inputValue() !== config.mfa.factorId) {
        fail('BROWSER_IDENTITY_MISMATCH');
      }
      // 避免复用 main 的 enrollment 验证码，并为网络留出完整时间窗口。
      await page.waitForTimeout(30_000 - Date.now() % 30_000 + 50);
      mfaCode = await browserTotpCode(config.mfa.secret);
      await page.locator('#admin-mfa-code').fill(mfaCode);
      authPosts.set(`${factorBase}/challenge`, {
        kind: 'mfa-challenge', factorId: config.mfa.factorId, bearer: mfaBearer,
      });
      mfaSubmitted = true;
      await page.getByRole('button', { name: '验证并继续', exact: true }).click();
    });
    if (!identityToken) fail('BROWSER_IDENTITY_MISMATCH');
    checks += 2;
    let sdkOwnedId: string | null = null;
    const sdk = new SupaOAuthClient({
      baseUrl: target.baseUrl, accessToken: identityToken,
      fetch: async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
        if (!permittedBrowserSdkRead(url, method, target, sdkOwnedId)) {
          fail('BROWSER_NETWORK_BLOCKED');
        }
        sdkReads++;
        return fetch(input, {
          ...init, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT),
        });
      },
    });
    const project = await sdk.getProject();
    if ((project.ref ?? project.project_ref) !== target.projectRef
      || (project.ref !== undefined && project.project_ref !== undefined && project.ref !== project.project_ref)) {
      fail('BROWSER_PROJECT_MISMATCH');
    }
    checks++;
    const refreshList = async () => {
      const responsePromise = page.waitForResponse((response) => responseAt(response, listUrl));
      // 提前附加失败处理，导航失败时不留下未处理的等待异常。
      void responsePromise.catch(() => undefined);
      await page.goto(`${config.origin}/admin/webhooks`, { waitUntil: 'domcontentloaded' });
      const items = await readBrowserList(await responsePromise);
      await page.getByRole('heading', { name: 'Webhooks', exact: true }).waitFor();
      ensureGuards();
      return items;
    };
    const listed = await refreshList();
    const sdkListed = completeBrowserWebhookList(await sdk.listWebhooks());
    if (JSON.stringify(listed.map((item) => item.id).sort())
      !== JSON.stringify(sdkListed.map((item) => item.id).sort())) fail('BROWSER_DOM_MISMATCH');
    checks += 2;
    await runOwnedWebhook(target, async (owned) => {
      sdkOwnedId = owned.id;
      const before = (await refreshList()).filter((item) => item.id === owned.id && item.url === owned.marker);
      if (before.length !== 1 || before[0]?.enabled !== false || before[0].events.length !== 0) {
        fail('BROWSER_CONTRACT_INVALID');
      }
      const link = page.getByRole('link', { name: owned.marker, exact: true });
      if (await link.count() !== 1
        || await link.getAttribute('href') !== `/admin/webhooks/${encodeURIComponent(owned.id)}/settings`) {
        fail('BROWSER_DOM_MISMATCH');
      }
      const row = page.locator('div.rounded-xl').filter({ has: link });
      const toggle = row.getByRole('button', { name: 'Enable', exact: true });
      await toggle.waitFor();
      ownedWriteUrl = `${listUrl}/${encodeURIComponent(owned.id)}`;
      const afterPromise = page.waitForResponse((response) => writeRequests === 1 && responseAt(response, listUrl));
      void afterPromise.catch(() => undefined);
      try {
        await toggle.click();
        const after = (await readBrowserList(await afterPromise)).filter((item) => item.id === owned.id);
        if (after.length !== 1 || after[0]?.url !== owned.marker
          || !after[0].enabled || after[0].events.length !== 0) fail('BROWSER_WRITE_UNCONFIRMED');
        await row.getByRole('button', { name: 'Disable', exact: true }).waitFor();
        await waitUntil(page, () => row.getByRole('button', { name: 'Disable', exact: true }).isEnabled(),
          'BROWSER_WRITE_UNCONFIRMED');
        const readback = await sdk.getWebhook(owned.id);
        if (readback.id !== owned.id || readback.url !== owned.marker
          || !readback.enabled || readback.events.length !== 0 || writeRequests !== 1) {
          fail('BROWSER_WRITE_UNCONFIRMED');
        }
        ensureGuards();
        checks += 4;
      } finally {
        ownedWriteUrl = null;
        sdkOwnedId = null;
      }
    });
    checks++;
    await Promise.all(pending);
    ensureGuards();
    result = { phase: 'browser', status: 'passed', checks, code: 'BROWSER_SCOPED_PASSED' };
  } catch (error) {
    const code = safeCode(error);
    const blocked: readonly BrowserCode[] = [
      'BROWSER_CONFIG_REQUIRED', 'BROWSER_CONFIG_INVALID', 'BROWSER_DEBUG_FORBIDDEN',
      'BROWSER_UNAVAILABLE', 'BROWSER_NETWORK_BLOCKED', 'BROWSER_GUARD_FAILED',
      'BROWSER_SSO_REQUIRED', 'BROWSER_MFA_UNSUPPORTED', 'BROWSER_LOGIN_BLOCKED',
    ];
    result = {
      phase: 'browser', status: blocked.includes(code) ? 'blocked' : 'failed', checks,
      code: error instanceof ServiceAcceptanceError ? error.code : code,
    };
  } finally {
    let cleanupFailed = false;
    try { await context?.close(); } catch { cleanupFailed = true; }
    try { await browser?.close(); } catch { cleanupFailed = true; }
    if (cleanupFailed) result = {
      phase: 'browser', status: 'failed', checks,
      code: `BROWSER_CLEANUP_FAILED:prior=${result.code}`,
    };
  }
  // 只输出计数，不输出页面错误、请求地址、凭据、trace 或截图。
  return { ...result, code: `${result.code}:pageErrors=${pageErrors}:consoleErrors=${consoleErrors}:blockedRequests=${blockedRequests}:uiPuts=${writeRequests}:uiListGets=${listRequests}:sdkReads=${sdkReads}:blockedSockets=${blockedSockets}:mfaChallenges=${mfaChallenges}:mfaVerifications=${mfaVerifications}` };
}
