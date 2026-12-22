import { strictDefined, strictProperty, strictString } from './helpers/strict-values.js';
import { describe, expect, it } from 'bun:test';
import { GOTRUE_PASSWORD_CHARACTER_POLICIES } from '../utils/password-policy.js';

describe('Sign-in experience repository — module structure', () => {
  it('exports global and application-level experience functions', async () => {
    const repo = await import('../repositories/sign-in-experience.js');
    const expectedFns = [
      'getSignInExperience',
      'updateSignInExperience',
      'getApplicationSignInExperience',
      'upsertApplicationSignInExperience',
      'deleteApplicationSignInExperience',
      'resolveSignInExperience',
      'mergeSupaCloudBrandingDefaults',
    ] as const;

    for (const fn of expectedFns) {
      expect(typeof repo[fn]).toBe('function');
    }
  });

  it('uses SupaCloud project fields as tenant-level branding defaults', async () => {
    const { mergeSupaCloudBrandingDefaults } = await import('../repositories/sign-in-experience.js');
    const branding = mergeSupaCloudBrandingDefaults({
      page_title: 'SupaOAuth',
      logo_url: null,
      favicon_url: null,
      primary_color: null,
    }, {
      project: {
        name: 'Volt',
        config: {
          branding: {
            logo_url: 'https://assets.example.com/volt-logo.png',
            primary_color: '#635bff',
          },
        },
      },
    });

    expect(branding.page_title).toBe('Volt');
    expect(branding.logo_url).toBe('https://assets.example.com/volt-logo.png');
    expect(branding.primary_color).toBe('#635bff');
  });

  it('uses SupaCloud OAuth client metadata as application branding defaults', async () => {
    const { mergeSupaCloudBrandingDefaults } = await import('../repositories/sign-in-experience.js');
    const branding = mergeSupaCloudBrandingDefaults({
      page_title: 'SupaOAuth',
      logo_url: 'https://assets.example.com/tenant-logo.png',
      favicon_url: null,
      primary_color: '#0a2540',
    }, {
      application: {
        client_name: 'Volt Studio',
        logo_uri: 'https://assets.example.com/volt-studio-logo.png',
        primary_color: '#00d4ff',
      },
    });

    // stock 全局标题时，应用 client_name 回填标题
    expect(branding.page_title).toBe('Volt Studio');
    expect(branding.logo_url).toBe('https://assets.example.com/volt-studio-logo.png');
    expect(branding.primary_color).toBe('#00d4ff');
  });

  it('prefers the requesting application name over the shared project name for the system title', async () => {
    const { mergeSupaCloudBrandingDefaults } = await import('../repositories/sign-in-experience.js');
    const branding = mergeSupaCloudBrandingDefaults({
      page_title: 'SupaOAuth',
      logo_url: null,
      favicon_url: null,
      primary_color: null,
    }, {
      project: { name: 'supauth-logout-e2e' },
      application: { client_name: '西谷失效分析系统' },
    });

    // Issue #3436：共享认证项目的内部名称不得覆盖请求方应用名。
    expect(branding.page_title).toBe('西谷失效分析系统');
  });

  for (const applicationTitle of ['SupaOAuth', 'SupaOAuth Sign In']) {
    for (const globalTitle of [null, 'SupaOAuth', 'SupaOAuth Sign In']) {
      it(`preserves application title "${applicationTitle}" over the project with global title ${JSON.stringify(globalTitle)}`, async () => {
        const { mergeSupaCloudBrandingDefaults } = await import('../repositories/sign-in-experience.js');
        const branding = mergeSupaCloudBrandingDefaults({
          page_title: globalTitle,
        }, {
          project: { name: 'supauth-logout-e2e' },
          application: { client_name: applicationTitle },
        });

        expect(branding.page_title).toBe(applicationTitle);
      });
    }
  }

  it('falls back to the SupaCloud project name only when the application provides none', async () => {
    const { mergeSupaCloudBrandingDefaults } = await import('../repositories/sign-in-experience.js');
    const branding = mergeSupaCloudBrandingDefaults({
      page_title: null,
      logo_url: null,
      favicon_url: null,
      primary_color: null,
    }, {
      project: { name: 'Volt' },
      application: {},
    });

    expect(branding.page_title).toBe('Volt');
  });

  it('preserves a non-stock tenant-level system name against application metadata', async () => {
    const { mergeSupaCloudBrandingDefaults } = await import('../repositories/sign-in-experience.js');
    const branding = mergeSupaCloudBrandingDefaults({
      page_title: '西谷智灯枢鉴系统',
      logo_url: null,
      favicon_url: null,
      primary_color: null,
      background_url: 'https://assets.example.com/bg.png',
      button_label: '进入枢鉴',
      custom_css: 'body { color: #102019; }',
    }, {
      application: {
        client_name: 'SupAuth Admin Console',
        button_label: 'App Login',
      },
    });

    // 显式租户系统名不应被 OAuth client 元数据覆盖
    expect(branding.page_title).toBe('西谷智灯枢鉴系统');
    expect(branding.background_url).toBe('https://assets.example.com/bg.png');
    expect(branding.button_label).toBe('进入枢鉴');
    expect(branding.custom_css).toBe('body { color: #102019; }');
  });

  it('keeps third-party connectors closed by default for public sign-in', async () => {
    const { resolvePublicConnectors } = await import('../routes/sign-in-experience.js');
    const connectors = resolvePublicConnectors([
      { id: 'github', name: 'GitHub', type: 'social', enabled: true },
      { id: 'google', name: 'Google', type: 'social', enabled: true },
    ], []);

    expect(connectors).toEqual([]);
  });

  it('only exposes explicitly enabled third-party connectors for public sign-in', async () => {
    const { resolvePublicConnectors } = await import('../routes/sign-in-experience.js');
    const connectors = resolvePublicConnectors([
      { id: 'github', name: 'GitHub', type: 'social', enabled: true },
      { id: 'google', name: 'Google', type: 'social', enabled: false },
      { id: 'email', name: 'Email', type: 'credential', enabled: true },
    ], [
      { id: 'github', provider_id: 'github', name: 'GitHub Login', category: 'social', enabled: true },
      { id: 'google', provider_id: 'google', name: 'Google Login', category: 'social', enabled: true },
      { id: 'email', provider_id: 'email', name: 'Email', category: 'credential', enabled: true },
    ]);

    expect(connectors).toEqual([{
      id: 'github',
      name: 'GitHub Login',
      type: 'social',
      runtime_kind: 'builtin_oauth',
    }]);
  });

  it('preserves enterprise connector runtime kind for public OIDC/SAML routing', async () => {
    const { resolvePublicConnectors } = await import('../routes/sign-in-experience.js');
    const connectors = resolvePublicConnectors([], [
      {
        id: 'custom:workos',
        provider_id: 'custom:workos',
        name: 'WorkOS',
        category: 'enterprise_sso',
        runtime_kind: 'custom_oidc',
        enabled: true,
      },
      {
        id: 'saml-provider-id',
        provider_id: 'saml-provider-id',
        name: 'Acme SAML',
        category: 'enterprise_sso',
        runtime_kind: 'saml',
        enabled: true,
      },
    ]);

    expect(connectors).toEqual([
      { id: 'custom:workos', name: 'WorkOS', type: 'enterprise_sso', runtime_kind: 'custom_oidc' },
      { id: 'saml-provider-id', name: 'Acme SAML', type: 'enterprise_sso', runtime_kind: 'saml' },
    ]);
  });

  it('resolves SupaCloud branding sources when Promise.allSettled is unavailable', async () => {
    const { resolveSupaCloudSignInSourceRequests } = await import('../routes/sign-in-experience.js');
    const allSettledDescriptor = Object.getOwnPropertyDescriptor(Promise, 'allSettled');
    Object.defineProperty(Promise, 'allSettled', { configurable: true, value: undefined });

    let sourceRequest: ReturnType<typeof resolveSupaCloudSignInSourceRequests>;
    try {
      sourceRequest = resolveSupaCloudSignInSourceRequests(
        Promise.reject(new Error('project unavailable')),
        Promise.resolve({ client_name: 'Application One' }),
      );
    } finally {
      if (allSettledDescriptor) {
        Object.defineProperty(Promise, 'allSettled', allSettledDescriptor);
      }
    }

    expect(await strictDefined(sourceRequest)).toEqual({
      project: null,
      application: { client_name: 'Application One' },
    });
  });

  it('isolates rejected and invalid SupaCloud branding sources', async () => {
    const { resolveSupaCloudSignInSourceRequests } = await import('../routes/sign-in-experience.js');
    const cases = [
      {
        requests: [Promise.resolve({ name: 'Tenant One' }), Promise.reject(new Error('application unavailable'))],
        expected: { project: { name: 'Tenant One' }, application: null },
      },
      {
        requests: [Promise.reject(new Error('project unavailable')), Promise.reject(new Error('application unavailable'))],
        expected: { project: null, application: null },
      },
      {
        requests: [Promise.resolve('invalid project response'), Promise.resolve(null)],
        expected: { project: null, application: null },
      },
    ] as const;

    for (const testCase of cases) {
      const [projectRequest, applicationRequest] = testCase.requests;
      expect(await resolveSupaCloudSignInSourceRequests(projectRequest, applicationRequest)).toEqual(testCase.expected);
    }
  });

  it('builds GoTrue API URLs with the /auth/v1 prefix exactly once', async () => {
    const { buildGoTrueApiUrl, buildRawGoTrueApiUrl } = await import('../routes/sign-in-experience.js');

    expect(buildGoTrueApiUrl('https://auth.example.test', '/user')).toBe('https://auth.example.test/auth/v1/user');
    expect(buildGoTrueApiUrl('https://auth.example.test/auth/v1', '/user')).toBe('https://auth.example.test/auth/v1/user');
    expect(buildGoTrueApiUrl('https://auth.example.test/base/', 'oauth/authorizations/authz/consent')).toBe(
      'https://auth.example.test/base/auth/v1/oauth/authorizations/authz/consent',
    );

    expect(buildRawGoTrueApiUrl('http://127.0.0.1:3367', '/user')).toBe('http://127.0.0.1:3367/user');
    expect(buildRawGoTrueApiUrl('http://127.0.0.1:3367/', 'oauth/authorizations/authz/consent')).toBe(
      'http://127.0.0.1:3367/oauth/authorizations/authz/consent',
    );
  });

  it('resolves the public password policy from authoritative GoTrue config', async () => {
    const routes = await import('../routes/sign-in-experience.js');
    const { resolvePublicSignInExperience } = routes;
    const cases = [
      {
        authConfig: {
          password_min_length: 8,
          password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.none,
        },
        expected: {
          min_length: 8,
          require_uppercase: false,
          require_lowercase: false,
          require_numbers: false,
          require_symbols: false,
        },
      },
      {
        authConfig: {
          password_min_length: 10,
          password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.standard,
        },
        expected: {
          min_length: 10,
          require_uppercase: true,
          require_lowercase: true,
          require_numbers: true,
          require_symbols: false,
        },
      },
      {
        authConfig: {
          password_min_length: 12,
          password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.strong,
        },
        expected: {
          min_length: 12,
          require_uppercase: true,
          require_lowercase: true,
          require_numbers: true,
          require_symbols: true,
        },
      },
    ];

    const publicDependencyStubs = {
      getEnterpriseSsoDomains: async () => [],
      getProfileFields: async () => [],
      getLegalConfig: async () => null,
      getThemeConfig: async () => ({ mode: 'light' as const }),
      getMfaPolicy: async () => null,
    };
    for (const policyCase of cases) {
      const resolved = await resolvePublicSignInExperience('app-one', {
        ...publicDependencyStubs,
        getExperience: async () => ({
          branding: { page_title: 'Test Auth' },
          password_policy: { min_length: 6 },
        }),
        getConnectors: async () => [],
        getAuthConfig: async () => policyCase.authConfig,
      });

      expect(resolved.password_policy).toEqual(policyCase.expected);
      expect(resolved.sign_up_enabled).toBe(true);
    }
  });

  it('exposes non-sensitive MFA policy metadata on the public sign-in experience', async () => {
    const routes = await import('../routes/sign-in-experience.js');
    const { resolvePublicSignInExperience } = routes;
    const baseOptions = {
      getExperience: async () => ({ sign_up_enabled: true }),
      getConnectors: async () => [],
      getEnterpriseSsoDomains: async () => [],
      getProfileFields: async () => [],
      getLegalConfig: async () => null,
      getThemeConfig: async () => ({ mode: 'light' as const }),
      getAuthConfig: async () => ({
        password_min_length: 8,
        password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.none,
        mfa_totp_enroll_enabled: true,
        mfa_totp_verify_enabled: true,
      }),
    };

    const offResolved = await resolvePublicSignInExperience(undefined, {
      ...baseOptions,
      getAuthConfig: async () => ({
        password_min_length: 8,
        password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.none,
      }),
    });
    expect(offResolved.mfa).toEqual({
      policy_mode: 'off',
      prompt_trigger: 'sign_in_only',
      prompt_cooldown_days: 7,
      totp_enroll_enabled: false,
      totp_verify_enabled: false,
      phone_enroll_enabled: false,
      phone_verify_enabled: false,
      max_enrolled_factors: 10,
    });

    const promptResolved = await resolvePublicSignInExperience(undefined, {
      ...baseOptions,
      getMfaPolicy: async () => ({ mode: 'prompt_only', updated_at: null }),
    });
    expect(promptResolved.mfa).toEqual({
      policy_mode: 'prompt_only',
      prompt_trigger: 'sign_in_only',
      prompt_cooldown_days: 7,
      totp_enroll_enabled: true,
      totp_verify_enabled: true,
      phone_enroll_enabled: false,
      phone_verify_enabled: false,
      max_enrolled_factors: 10,
    });

    const promptSettingsResolved = await resolvePublicSignInExperience(undefined, {
      ...baseOptions,
      getAuthConfig: async () => ({
        password_min_length: 8,
        password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.none,
        mfa_phone_enroll_enabled: true,
        mfa_phone_verify_enabled: true,
        mfa_max_enrolled_factors: 4,
      }),
      getMfaPolicy: async () => ({
        mode: 'prompt_only',
        prompt_trigger: 'sign_in_and_sign_up',
        prompt_cooldown_days: 0,
        updated_at: null,
      }),
    });
    expect(promptSettingsResolved.mfa).toMatchObject({
      policy_mode: 'prompt_only',
      prompt_trigger: 'sign_in_and_sign_up',
      prompt_cooldown_days: 0,
      phone_enroll_enabled: true,
      phone_verify_enabled: true,
      max_enrolled_factors: 4,
    });

    const fallbackResolved = await resolvePublicSignInExperience(undefined, {
      ...baseOptions,
      getMfaPolicy: async () => { throw new Error('policy store unavailable'); },
    });
    expect(fallbackResolved.mfa?.policy_mode).toBe('off');

    const orgResolved = await resolvePublicSignInExperience('app-one', {
      ...baseOptions,
      organizationId: 'org-one',
      getOrganizationMfaRequired: async () => true,
      getOrganizationBranding: async () => null,
      getMfaPolicy: async () => ({ mode: 'organization_required', updated_at: null }),
    });
    expect(orgResolved.organization_mfa_required).toBe(true);
    expect(orgResolved.mfa).toMatchObject({ policy_mode: 'organization_required' });
  });

  it('fails public resolve closed when GoTrue password policy is unavailable or invalid', async () => {
    const routes = await import('../routes/sign-in-experience.js');
    const { resolvePublicSignInExperience } = routes;
    const baseOptions = {
      getExperience: async () => ({ sign_up_enabled: true }),
      getConnectors: async () => [],
    };

    for (const getAuthConfig of [
      async () => ({ password_min_length: 12, password_required_characters: 'unsupported' }),
      async () => { throw new Error('https://auth.internal/config?token=secret'); },
    ]) {
      try {
        await resolvePublicSignInExperience(undefined, { ...baseOptions, getAuthConfig });
        throw new Error('Public sign-in experience unexpectedly resolved.');
      } catch (error) {
        expect(error).toMatchObject({ status: 503, code: 'password_policy_unavailable' });
        const message = strictString(strictProperty(error, 'message'));
        expect(message).not.toContain('auth.internal');
        expect(message).not.toContain('secret');
      }
    }
  });

});
