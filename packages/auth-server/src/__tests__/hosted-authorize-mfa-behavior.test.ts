import { describe, expect, test } from 'bun:test';
import vm from 'node:vm';
import { renderHostedPage } from '../../../admin-console/src/hosted/build.js';

const authorizeHtml = await renderHostedPage('authorize');

type EventListener = (event: FakeEvent) => unknown;

class FakeClassList {
  readonly names = new Set<string>();
  add(...names: string[]) { names.forEach((name) => this.names.add(name)); }
  remove(...names: string[]) { names.forEach((name) => this.names.delete(name)); }
  toggle(name: string, force?: boolean) {
    const enabled = force === undefined ? !this.names.has(name) : force;
    if (enabled) this.names.add(name);
    else this.names.delete(name);
    return enabled;
  }
  contains(name: string) { return this.names.has(name); }
}

class FakeElement {
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly classList = new FakeClassList();
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, EventListener[]>();
  readonly style = {
    display: '',
    visibility: '',
    backgroundImage: '',
    setProperty: (_name: string, _value: string) => {},
  };
  alt = '';
  checked = false;
  className = '';
  content = '';
  disabled = false;
  hidden = false;
  href = '';
  minLength = 0;
  rel = '';
  src = '';
  textContent = '';
  type = '';
  value = '';

  constructor(readonly id = '', readonly tagName = 'DIV') {}
  get localName() { return this.tagName.toLowerCase(); }
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  matches(selector: string): boolean {
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    return this.localName === selector.toLowerCase();
  }
  readonly controls = new Map<string, FakeElement>();
  readonly elements = { namedItem: (name: string) => this.controls.get(name) ?? null };
  get childElementCount() { return this.children.length; }
  set innerHTML(_markup: string) { this.replaceChildren(); }
  addEventListener(type: string, listener: EventListener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  appendChild(child: FakeElement) { this.children.push(child); return child; }
  insertAdjacentHTML(_position: string, _markup: string) {}
  replaceChildren(...children: FakeElement[]) { this.children.splice(0, this.children.length, ...children); }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === 'minlength') this.minLength = Number(value);
  }
  getAttribute(name: string) { return this.attributes.get(name) || null; }
  focused = false;
  removeAttribute(name: string) {
    this.attributes.delete(name);
    if (name === 'src') this.src = '';
    if (name === 'href') this.href = '';
  }
  focus() { this.focused = true; }
  async dispatch(type: string) {
    const event = { currentTarget: this, preventDefault() {}, target: this };
    const listeners = this.listeners.get(type) || [];
    await Promise.all(listeners.map((listener) => listener(event)));
  }
}

interface FakeEvent {
  currentTarget: FakeElement;
  preventDefault(): void;
  target: FakeElement;
}

class FakeDocument {
  readonly body = new FakeElement('body', 'BODY');
  readonly documentElement = new FakeElement('html', 'HTML');
  readonly head = new FakeElement('head', 'HEAD');
  readonly elements = new Map<string, FakeElement>();
  title = '';

  constructor(html: string) {
    const tagPattern = /<([a-z][\w-]*)\b([^>]*)>/gi;
    for (const match of html.matchAll(tagPattern)) {
      const [, tag, attributes] = match;
      if (!tag || attributes === undefined) continue;
      const id = attributes.match(/\bid="([^"]+)"/)?.[1];
      if (!id) continue;
      const element = new FakeElement(id, tag.toUpperCase());
      const className = attributes.match(/\bclass="([^"]*)"/)?.[1] || '';
      element.className = className;
      element.classList.add(...className.split(/\s+/).filter(Boolean));
      element.disabled = /\bdisabled(?:\s|=|$)/.test(attributes);
      element.hidden = /\bhidden(?:\s|=|$)/.test(attributes);
      element.minLength = Number(attributes.match(/\bminlength="(\d+)"/)?.[1] || 0);
      element.style.display = attributes.match(/\bstyle="[^"]*display:\s*([^;" ]+)/)?.[1] || '';
      for (const dataAttribute of attributes.matchAll(/\bdata-([a-z0-9-]+)="([^"]*)"/gi)) {
        if (!dataAttribute[1] || dataAttribute[2] === undefined) continue;
        const key = dataAttribute[1].replace(/-([a-z])/g, (_value, letter: string) => letter.toUpperCase());
        element.dataset[key] = dataAttribute[2];
      }
      this.elements.set(id, element);
    }
  }

  element(id: string) {
    const element = this.elements.get(id);
    if (!element) throw new Error(`Hosted page element is missing: ${id}`);
    return element;
  }

  getElementById(id: string) { return this.elements.get(id) || null; }

  createElement(tagName: string) { return new FakeElement('', tagName.toUpperCase()); }

  querySelector(selector: string) {
    if (selector.startsWith('#')) return this.getElementById(selector.slice(1));
    if (selector === 'meta[name="supaoauth-api-base"]') return null;
    return null;
  }

  querySelectorAll(selector: string) {
    return [...this.elements.values()].filter((element) => element.matches(selector));
  }
}

const otpauthUri = 'otpauth://totp/SupaOAuth:user@example.test?secret=JBSWY3DPEHPK3PXP&issuer=SupaOAuth';

interface MfaFactorFixture {
  id: string;
  factor_type?: string;
  status?: string;
  friendly_name?: string;
}

interface MfaOptions {
  policyMode: 'off' | 'user_controlled' | 'prompt_only' | 'organization_required';
  totpEnrollEnabled: boolean;
  totpVerifyEnabled: boolean;
  organizationMfaRequired?: boolean;
  currentLevel?: 'aal1' | 'aal2';
  nextLevel?: 'aal1' | 'aal2';
  verifiedTotp?: boolean;
  phoneVerifyEnabled?: boolean;
  totpFactors?: MfaFactorFixture[];
  phoneFactors?: MfaFactorFixture[];
  allFactors?: MfaFactorFixture[];
  listFactorsError?: { message?: string } | null;
  aalError?: { message?: string } | null;
  aalThrows?: boolean;
  promptTrigger?: 'sign_in_only' | 'sign_in_and_sign_up';
  promptCooldownDays?: number;
  userId?: string;
  search?: string;
  signupResult?: unknown;
}

function inlineBodyScript(html: string) {
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  const source = scripts.at(-1)?.[1];
  if (!source) throw new Error('Hosted page inline script was not found.');
  const initialization = /^[ \t]*(?:void\s+)?((?:init|loadExperience)\(\)(?:\.catch\([\s\S]*?\))?);\s*(\}\)\(\);)\s*$/gm;
  if ([...source.matchAll(initialization)].length !== 1) {
    throw new Error('Expected exactly one terminal hosted page initialization.');
  }
  return source.replace(initialization, 'globalThis.__hostedReady = $1;\n$2');
}

async function executeAuthorizePage(
  options: MfaOptions,
  existingStorage?: Map<string, string>,
) {
  const document = new FakeDocument(authorizeHtml);
  const storage = existingStorage ?? new Map<string, string>();
  const clipboardCalls: string[] = [];
  const hostedAuthCalls = {
    startOidcAuthorize: [] as Array<Record<string, unknown>>,
    enroll: [] as Array<{ factorType: string; friendlyName?: string; issuer?: string }>,
    challenge: [] as Array<{ factorId: string }>,
    verify: [] as Array<{ factorId: string; challengeId: string; code: string }>,
    unenroll: [] as Array<{ factorId: string }>,
    setSession: [] as Array<{ access_token: string; refresh_token: string }>,
  };
  const pageOrigin = `${'https'}://auth.example.test`;
  const pageLocation: Record<string, unknown> = {
    href: `${pageOrigin}/login.html`,
    search: options.search || '',
    origin: pageOrigin,
    protocol: 'https:',
    hostname: 'auth.example.test',
    port: '',
    reload: () => {},
  };
  let currentSession = {
    access_token: 'aal1-token',
    refresh_token: 'refresh-aal1',
    ...(options.userId ? { user: { id: options.userId } } : {}),
  };
  let pendingCallbackResult: { session: { access_token: string; refresh_token: string }; redirectTo?: string } | null = null;
  const totpFactors = options.totpFactors ?? (options.verifiedTotp
    ? [{ id: 'factor-verified', factor_type: 'totp', status: 'verified' }]
    : []);
  const phoneFactors = options.phoneFactors ?? [];
  const allFactors = options.allFactors ?? [...totpFactors, ...phoneFactors];
  const hostedAuth = {
    getSession: async () => ({ data: { session: currentSession }, error: null }),
    startOidcAuthorize: async (authorizeOptions?: Record<string, unknown>) => {
      hostedAuthCalls.startOidcAuthorize.push(authorizeOptions || {});
      return { url: `${pageOrigin}/auth/v1/oauth/authorize` };
    },
    exchangeOidcCodeFromUrl: async () => {
      const result = pendingCallbackResult;
      pendingCallbackResult = null;
      return result;
    },
    setSession: async (session: { access_token: string; refresh_token: string }) => {
      hostedAuthCalls.setSession.push(session);
      currentSession = { ...currentSession, ...session };
      return { data: { session: { access_token: session.access_token } }, error: null };
    },
    signOut: async () => ({ error: null }),
    mfa: {
      getAuthenticatorAssuranceLevel: async () => {
        if (options.aalThrows) throw new Error(options.aalError?.message || 'aal check failed');
        return {
          data: options.aalError ? null : {
            currentLevel: options.currentLevel ?? 'aal1',
            nextLevel: options.nextLevel ?? (options.verifiedTotp ? 'aal2' : 'aal1'),
          },
          error: options.aalError ?? null,
        };
      },
      listFactors: async () => ({
        data: options.listFactorsError ? null : {
          all: allFactors,
          totp: totpFactors,
          phone: phoneFactors,
        },
        error: options.listFactorsError ?? null,
      }),
      enroll: async (params: { factorType: string; friendlyName?: string; issuer?: string }) => {
        hostedAuthCalls.enroll.push(params);
        return {
          data: {
            id: 'factor-new',
            type: 'totp',
            totp: {
              qr_code: 'data:image/svg+xml;utf-8,<svg></svg>',
              secret: 'JBSWY3DPEHPK3PXP',
              uri: otpauthUri,
            },
          },
          error: null,
        };
      },
      challenge: async (params: { factorId: string }) => {
        hostedAuthCalls.challenge.push(params);
        return { data: { id: 'challenge-new' }, error: null };
      },
      verify: async (params: { factorId: string; challengeId: string; code: string }) => {
        hostedAuthCalls.verify.push(params);
        if (params.code !== '123456') return { data: null, error: { message: 'invalid code' } };
        return {
          data: {
            access_token: 'aal2-token',
            refresh_token: 'refresh-aal2',
            token_type: 'bearer',
            expires_in: 3600,
            user: { id: 'user-1' },
          },
          error: null,
        };
      },
      unenroll: async (params: { factorId: string }) => {
        hostedAuthCalls.unenroll.push(params);
        return { data: { id: params.factorId }, error: null };
      },
    },
  };
  const window = {
    __SUPAOAUTH_PUBLIC_API_BASE__: '/v1/public',
    SupaOAuthHostedAuth: hostedAuth,
    location: pageLocation,
  };
  const publicFetch = async (url: string) => {
    if (url.includes('/phrases/')) return Response.json({ language_tag: 'en', phrases: {} });
    return Response.json({
      branding: {},
      connectors: [],
      sign_in_methods: ['password'],
      sign_up_enabled: true,
      password_policy: {
        min_length: 8,
        require_uppercase: false,
        require_lowercase: false,
        require_numbers: false,
        require_symbols: false,
      },
      organization_mfa_required: options.organizationMfaRequired === true,
      mfa: {
        policy_mode: options.policyMode,
        prompt_trigger: options.promptTrigger ?? 'sign_in_only',
        prompt_cooldown_days: options.promptCooldownDays ?? 7,
        totp_enroll_enabled: options.totpEnrollEnabled,
        totp_verify_enabled: options.totpVerifyEnabled,
        phone_enroll_enabled: false,
        phone_verify_enabled: options.phoneVerifyEnabled === true,
        max_enrolled_factors: 10,
      },
    });
  };
  const context = vm.createContext({
    Array,
    Error,
    Headers,
    Map,
    Promise,
    Response,
    String,
    URL,
    URLSearchParams,
    console,
    document,
    HTMLElement: FakeElement,
    HTMLInputElement: FakeElement,
    fetch: publicFetch,
    globalThis: null,
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    navigator: {
      language: 'en',
      languages: ['en'],
      clipboard: {
        writeText: async (text: string) => {
          clipboardCalls.push(text);
        },
      },
    },
    setTimeout: (callback: () => void) => { callback(); return 1; },
    window,
  });
  context["globalThis"] = context;
  const pageScript = inlineBodyScript(authorizeHtml).replace(
    'globalThis.__hostedReady = init()',
    'globalThis.__runHostedInit = () => init(); globalThis.__hostedReady = init()',
  );
  vm.runInContext(pageScript, context);
  await context["__hostedReady"];
  return {
    document,
    storage,
    clipboardCalls,
    hostedAuthCalls,
    location: pageLocation,
    async submitLogin() {
      document.element('email').value = 'user@example.test';
      document.element('password').value = 'ValidPass12!';
      await document.element('login-form').dispatch('submit');
      pendingCallbackResult = {
        session: { access_token: 'aal1-token', refresh_token: 'refresh-aal1' },
        redirectTo: '/account',
      };
      await context["__runHostedInit"]();
    },
    async submitSignup() {
      document.element('signup-email').value = 'new-user@example.test';
      document.element('signup-password').value = 'ValidPass12!';
      await document.element('signup-form').dispatch('submit');
      const signupRec = (options.signupResult && typeof options.signupResult === 'object')
        ? (options.signupResult as Record<string, unknown>)
        : {};
      if (typeof signupRec["access_token"] === 'string' && typeof signupRec["refresh_token"] === 'string') {
        await hostedAuth.setSession({
          access_token: signupRec["access_token"],
          refresh_token: signupRec["refresh_token"],
        });
        pendingCallbackResult = {
          session: {
            access_token: signupRec["access_token"],
            refresh_token: signupRec["refresh_token"],
          },
          redirectTo: '/account',
        };
        await context["__runHostedInit"]();
      }
    },
  };
}

function expectNoSecretPersisted(storage: Map<string, string>) {
  for (const value of storage.values()) {
    expect(value).not.toContain('JBSWY3DPEHPK3PXP');
    expect(value).not.toContain('otpauth://');
  }
}

describe('hosted authorize MFA inline enrollment and prompt policy', () => {
  test('off policy leaves the existing sign-in flow unchanged even with TOTP enabled', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll).toEqual([]);
    expect(page.document.element('mfa-prompt-panel').hidden).toBe(true);
    expect(page.document.element('mfa-enroll-panel').hidden).toBe(true);
    expect(page.location["href"]).toBe('/account');
  });

  test('organization-required MFA enrolls TOTP inline with QR, otpauth link and AAL2 upgrade', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      organizationMfaRequired: true,
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll).toHaveLength(1);
    expect(page.hostedAuthCalls.enroll[0]).toMatchObject({ factorType: 'totp' });
    expect(page.document.element('mfa-enroll-panel').hidden).toBe(false);
    expect(page.document.element('mfa-enroll-qr').src).toBe('data:image/svg+xml;utf-8,<svg></svg>');
    expect(page.document.element('mfa-enroll-otpauth').hidden).toBe(false);
    expect(page.document.element('mfa-enroll-otpauth').href).toBe(otpauthUri);
    expect(page.location["href"]).not.toBe('/account');
    expectNoSecretPersisted(page.storage);

    page.document.element('mfa-enroll-code').value = '123456';
    await page.document.element('mfa-enroll-form').dispatch('submit');

    expect(page.hostedAuthCalls.challenge).toEqual([{ factorId: 'factor-new' }]);
    expect(page.hostedAuthCalls.verify).toEqual([
      { factorId: 'factor-new', challengeId: 'challenge-new', code: '123456' },
    ]);
    expect(page.hostedAuthCalls.setSession).toEqual([
      { access_token: 'aal2-token', refresh_token: 'refresh-aal2' },
    ]);
    expect(page.document.element('mfa-enroll-panel').hidden).toBe(true);
    expect(page.document.element('mfa-enroll-otpauth').href).toBe('');
    expect(page.location["href"]).toBe('/account');
    expectNoSecretPersisted(page.storage);
  });

  test('required MFA blocks clearly when TOTP enrollment is disabled', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'organization_required',
      totpEnrollEnabled: false,
      totpVerifyEnabled: false,
      organizationMfaRequired: true,
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll).toEqual([]);
    expect(page.document.element('mfa-enroll-panel').hidden).toBe(true);
    expect(page.document.element('message').className).toContain('error');
    expect(page.document.element('message').textContent).toContain('authenticator enrollment is disabled');
    expect(page.location["href"]).not.toBe('/account');
  });

  test('required MFA blocks when verification is disabled even if enrollment is enabled', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: false,
      organizationMfaRequired: true,
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll).toEqual([]);
    expect(page.document.element('message').className).toContain('error');
    expect(page.document.element('message').textContent).toContain('authenticator enrollment is disabled');
    expect(page.location["href"]).not.toBe('/account');
  });

  test('prompt_only shows a skippable guidance prompt after sign-in', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'prompt_only',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll).toEqual([]);
    expect(page.document.element('mfa-prompt-panel').hidden).toBe(false);
    expect(page.location["href"]).not.toBe('/account');

    await page.document.element('mfa-prompt-skip').dispatch('click');

    expect(page.document.element('mfa-prompt-panel').hidden).toBe(true);
    expect(page.hostedAuthCalls.enroll).toEqual([]);
    expect(page.location["href"]).toBe('/account');
  });

  test('prompt_only lets the user start enrollment or skip from the inline panel', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'prompt_only',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
    });

    await page.submitLogin();
    await page.document.element('mfa-prompt-enroll').dispatch('click');

    expect(page.hostedAuthCalls.enroll).toHaveLength(1);
    expect(page.document.element('mfa-enroll-panel').hidden).toBe(false);
    expect(page.document.element('mfa-enroll-otpauth').href).toBe(otpauthUri);
    expect(page.document.element('mfa-enroll-cancel').textContent).toBe('Skip for now');

    await page.document.element('mfa-enroll-cancel').dispatch('click');

    expect(page.document.element('mfa-enroll-panel').hidden).toBe(true);
    expect(page.hostedAuthCalls.verify).toEqual([]);
    expect(page.hostedAuthCalls.setSession).toEqual([]);
    expect(page.location["href"]).toBe('/account');
    expectNoSecretPersisted(page.storage);
  });

  test('prompt_only does not prompt users who already have a verified TOTP factor', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'prompt_only',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      currentLevel: 'aal2',
      nextLevel: 'aal2',
      verifiedTotp: true,
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll).toEqual([]);
    expect(page.document.element('mfa-prompt-panel').hidden).toBe(true);
    expect(page.location["href"]).toBe('/account');
  });

  test('prompt_only does not prompt when TOTP enrollment is disabled', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'prompt_only',
      totpEnrollEnabled: false,
      totpVerifyEnabled: false,
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll).toEqual([]);
    expect(page.document.element('mfa-prompt-panel').hidden).toBe(true);
    expect(page.location["href"]).toBe('/account');
  });

  test('enrollment displays the manual setup key, copies it, and honors a custom friendly name', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      organizationMfaRequired: true,
    });
    page.document.element('mfa-enroll-name').value = 'Work phone';
    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll[0]).toMatchObject({
      factorType: 'totp',
      friendlyName: 'Work phone',
    });
    expect(page.document.element('mfa-enroll-secret').hidden).toBe(false);
    expect(page.document.element('mfa-enroll-secret').textContent).toBe('JBSWY3DPEHPK3PXP');
    expect(page.document.element('mfa-enroll-secret-wrap').hidden).toBe(false);

    await page.document.element('mfa-enroll-copy-secret').dispatch('click');
    expect(page.clipboardCalls).toEqual(['JBSWY3DPEHPK3PXP']);
    expectNoSecretPersisted(page.storage);
  });

  test('blank friendly names avoid duplicate existing factor names', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      organizationMfaRequired: true,
      totpFactors: [],
      allFactors: [{
        id: 'factor-old',
        factor_type: 'totp',
        status: 'unverified',
        friendly_name: 'Authenticator app',
      }],
    });

    await page.submitLogin();

    expect(page.hostedAuthCalls.enroll[0]).toMatchObject({
      factorType: 'totp',
      friendlyName: 'Authenticator app 2',
    });
  });

  test('canceling enrollment unenrolls the pending factor in abort and skip modes', async () => {
    const abortPage = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      organizationMfaRequired: true,
    });
    await abortPage.submitLogin();
    await abortPage.document.element('mfa-enroll-cancel').dispatch('click');

    expect(abortPage.hostedAuthCalls.unenroll).toEqual([{ factorId: 'factor-new' }]);
    expect(abortPage.document.element('mfa-enroll-panel').hidden).toBe(true);

    const skipPage = await executeAuthorizePage({
      policyMode: 'prompt_only',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
    });
    await skipPage.submitLogin();
    await skipPage.document.element('mfa-prompt-enroll').dispatch('click');
    await skipPage.document.element('mfa-enroll-cancel').dispatch('click');

    expect(skipPage.hostedAuthCalls.unenroll).toEqual([{ factorId: 'factor-new' }]);
    expect(skipPage.document.element('mfa-enroll-panel').hidden).toBe(true);
    expect(skipPage.location["href"]).toBe('/account');
  });

  test('challenge verification persists the upgraded session and resets failures with an NTP hint', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      verifiedTotp: true,
    });
    await page.submitLogin();

    expect(page.hostedAuthCalls.challenge).toEqual([{ factorId: 'factor-verified' }]);
    expect(page.document.element('mfa-challenge-panel').hidden).toBe(false);

    page.document.element('mfa-code').value = '000000';
    await page.document.element('mfa-challenge-form').dispatch('submit');
    expect(page.document.element('message').textContent).toContain('NTP');
    expect(page.document.element('mfa-code').value).toBe('');
    expect(page.document.element('mfa-code').focused).toBe(true);
    expect(page.hostedAuthCalls.setSession).toEqual([]);

    page.document.element('mfa-code').value = '123456';
    await page.document.element('mfa-challenge-form').dispatch('submit');
    expect(page.hostedAuthCalls.setSession).toEqual([
      { access_token: 'aal2-token', refresh_token: 'refresh-aal2' },
    ]);
    expect(page.document.element('mfa-challenge-panel').hidden).toBe(true);
    expect(page.location["href"]).toBe('/account');
  });

  test('challenge selector switches between verified TOTP and phone factors', async () => {
    const totpFactor = {
      id: 'totp-factor',
      factor_type: 'totp',
      status: 'verified',
      friendly_name: 'Phone app',
    };
    const phoneFactor = {
      id: 'phone-factor',
      factor_type: 'phone',
      status: 'verified',
      friendly_name: 'Mobile SMS',
    };
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      phoneVerifyEnabled: true,
      verifiedTotp: true,
      totpFactors: [totpFactor],
      phoneFactors: [phoneFactor],
    });
    await page.submitLogin();

    expect(page.document.element('mfa-factor-select-wrap').hidden).toBe(false);
    expect(page.document.element('mfa-factor-select').children.map((option) => option.value))
      .toEqual(['totp-factor', 'phone-factor']);
    expect(page.hostedAuthCalls.challenge).toEqual([{ factorId: 'totp-factor' }]);

    const select = page.document.element('mfa-factor-select');
    select.value = 'phone-factor';
    await select.dispatch('change');

    expect(page.hostedAuthCalls.challenge).toEqual([
      { factorId: 'totp-factor' },
      { factorId: 'phone-factor' },
    ]);
    expect(page.document.element('mfa-code').value).toBe('');
    page.document.element('mfa-code').value = '123456';
    await page.document.element('mfa-challenge-form').dispatch('submit');

    expect(page.hostedAuthCalls.verify.at(-1)).toEqual({
      factorId: 'phone-factor',
      challengeId: 'challenge-new',
      code: '123456',
    });
  });

  test('phone factors stay hidden when phone verification is disabled', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'off',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      verifiedTotp: true,
      phoneVerifyEnabled: false,
      phoneFactors: [{
        id: 'phone-factor',
        factor_type: 'phone',
        status: 'verified',
        friendly_name: 'Mobile SMS',
      }],
    });
    await page.submitLogin();

    expect(page.document.element('mfa-factor-select-wrap').hidden).toBe(true);
    expect(page.document.element('mfa-factor-select').children.map((option) => option.value))
      .toEqual(['factor-verified']);
  });

  test('required step-up fails closed when the AAL check errors or throws', async () => {
    const variants: Array<{
      search: string;
      organizationMfaRequired: boolean;
      aalError?: { message: string };
      aalThrows?: boolean;
    }> = [
      { search: '', organizationMfaRequired: true, aalError: { message: 'aal unavailable' } },
      { search: '?acr_values=aal2', organizationMfaRequired: false, aalThrows: true },
    ];
    for (const variant of variants) {
      const page = await executeAuthorizePage({
        policyMode: 'off',
        totpEnrollEnabled: true,
        totpVerifyEnabled: true,
        organizationMfaRequired: variant.organizationMfaRequired,
        search: variant.search,
        ...(variant.aalError ? { aalError: variant.aalError } : {}),
        ...(variant.aalThrows ? { aalThrows: true } : {}),
      });
      await page.submitLogin();

      expect(page.document.element('message').className).toContain('error');
      expect(page.document.element('message').textContent.length).toBeGreaterThan(0);
      expect(page.location["href"]).not.toBe('/account');
      expect(page.document.element('mfa-enroll-panel').hidden).toBe(true);
      expect(page.document.element('mfa-challenge-panel').hidden).toBe(true);
    }
  });

  test('prompt_only persists skip state per user and disables persistence when cooldown is zero', async () => {
    const sharedStorage = new Map<string, string>();
    const copts: MfaOptions = {
      policyMode: 'prompt_only',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      userId: 'user-1',
      promptCooldownDays: 7,
    };
    const first = await executeAuthorizePage({ ...copts }, sharedStorage);
    await first.submitLogin();
    expect(first.document.element('mfa-prompt-panel').hidden).toBe(false);
    await first.document.element('mfa-prompt-skip').dispatch('click');
    expect([...sharedStorage.keys()].some((key) => key.includes('user-1'))).toBe(true);

    const second = await executeAuthorizePage({ ...copts }, sharedStorage);
    await second.submitLogin();
    expect(second.document.element('mfa-prompt-panel').hidden).toBe(true);
    expect(second.location["href"]).toBe('/account');

    const zeroStorage = new Map<string, string>();
    const zeroOptions: MfaOptions = { ...copts, promptCooldownDays: 0 };
    const third = await executeAuthorizePage({ ...zeroOptions }, zeroStorage);
    await third.submitLogin();
    await third.document.element('mfa-prompt-skip').dispatch('click');
    expect(zeroStorage.size).toBe(0);

    const fourth = await executeAuthorizePage({ ...zeroOptions }, zeroStorage);
    await fourth.submitLogin();
    expect(fourth.document.element('mfa-prompt-panel').hidden).toBe(false);
  });

  test('prompt_trigger sign_in_and_sign_up routes active sign-up sessions into MFA prompting', async () => {
    const signupSession = {
      access_token: 'signup-access',
      refresh_token: 'signup-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'user-1',
        aud: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: '2026-01-01T00:00:00.000Z',
      },
    };
    const page = await executeAuthorizePage({
      policyMode: 'prompt_only',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      promptTrigger: 'sign_in_and_sign_up',
      signupResult: signupSession,
    });
    await page.submitSignup();

    expect(page.hostedAuthCalls.setSession).toEqual([
      { access_token: 'signup-access', refresh_token: 'signup-refresh' },
    ]);
    expect(page.document.element('mfa-prompt-panel').hidden).toBe(false);
    expect(page.location["href"]).not.toBe('/account');

    await page.document.element('mfa-prompt-skip').dispatch('click');
    expect(page.location["href"]).toBe('/account');
  });

  test('prompt_trigger sign_in_only routes FerrisKey OIDC sign-up via prompt=create', async () => {
    const page = await executeAuthorizePage({
      policyMode: 'prompt_only',
      totpEnrollEnabled: true,
      totpVerifyEnabled: true,
      promptTrigger: 'sign_in_only',
    });
    await page.submitSignup();

    expect(page.hostedAuthCalls.startOidcAuthorize).toEqual([
      expect.objectContaining({
        prompt: 'create',
        loginHint: 'new-user@example.test',
      }),
    ]);
    expect(page.hostedAuthCalls.setSession).toEqual([]);
    expect(page.document.element('mfa-prompt-panel').hidden).toBe(true);
  });
});
