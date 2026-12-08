import { describe, expect, test } from 'bun:test';
import {
  applyDeclarativeConfig,
  DECLARATIVE_CONFIG_VERSION,
  diffDeclarativeConfig,
  exportDeclarativeConfig,
  redactConfigSecrets,
  type SupaOAuthConfigClient,
  type SupaOAuthDeclarativeConfig,
} from './supaoauth-config-core.js';

function createMockConfigClient(): {
  client: SupaOAuthConfigClient;
  writes: string[];
} {
  const writes: string[] = [];
  const client: SupaOAuthConfigClient = {
    async getSignInExperience() {
      return {
        sign_in_methods: ['email'],
        sign_up_enabled: true,
        password_policy: {
          min_length: 8,
          require_uppercase: false,
          require_lowercase: false,
          require_numbers: false,
          require_symbols: false,
        },
        branding: { page_title: 'SupaOAuth' },
      };
    },
    async updateSignInExperience(data) {
      writes.push('updateSignInExperience');
      return {
        sign_in_methods: data.sign_in_methods ?? ['email'],
        sign_up_enabled: data.sign_up_enabled ?? true,
        password_policy: {
          min_length: 8,
          require_uppercase: false,
          require_lowercase: false,
          require_numbers: false,
          require_symbols: false,
        },
        branding: data.branding || {},
      };
    },
    async getSignInExperienceLegal() {
      return {
        terms_of_use_url: 'https://example.com/terms',
        privacy_policy_url: null,
        require_agreement: false,
      };
    },
    async updateSignInExperienceLegal(data) {
      writes.push('updateSignInExperienceLegal');
      return data;
    },
    async getCustomAccessTokenPolicy() {
      return {
        version: 1,
        enabled: false,
        max_bytes: 4096,
        include_organizations: true,
        include_roles: true,
        include_permissions: true,
        rules: [],
        updated_at: '2026-01-01T00:00:00.000Z',
        history: [],
      };
    },
    async updateCustomAccessTokenPolicy(data) {
      writes.push('updateCustomAccessTokenPolicy');
      return {
        version: 2,
        enabled: data.enabled,
        max_bytes: data.max_bytes ?? 4096,
        include_organizations: data.include_organizations,
        include_roles: data.include_roles,
        include_permissions: data.include_permissions,
        rules: data.rules,
        updated_at: '2026-01-02T00:00:00.000Z',
        history: [],
      };
    },
    async listRoles() {
      return { items: [{ id: 'r1', name: 'viewer', permissions: [] }], total: 1 };
    },
    async createRole(data) {
      writes.push(`createRole:${data.name}`);
      return { id: 'r-new', name: data.name, permissions: [] };
    },
    async updateRole(roleId, data) {
      writes.push(`updateRole:${roleId}`);
      return { id: roleId, name: data.name || 'role', permissions: [] };
    },
    async listResources() {
      return { items: [], total: 0 };
    },
    async createResource(data) {
      writes.push(`createResource:${data.indicator}`);
      return {
        id: 'res-1',
        name: data.name,
        indicator: data.indicator,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        scopes: [],
      };
    },
    async listWebhooks() {
      return { items: [], total: 0 };
    },
    async createWebhook(data) {
      writes.push(`createWebhook:${data.url}`);
      return {
        id: 'wh-1',
        url: data.url,
        events: data.events,
        enabled: data.enabled ?? true,
        has_secret: false,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      };
    },
    async updateWebhook(webhookId, data) {
      writes.push(`updateWebhook:${webhookId}`);
      return {
        id: webhookId,
        url: data.url || '',
        events: data.events || [],
        enabled: data.enabled ?? true,
        has_secret: false,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      };
    },
    async listEnterpriseSSOConfigs() {
      return { items: [], total: 0 };
    },
    async createEnterpriseSSOConfig(data) {
      writes.push(`createEnterpriseSSO:${data.connector_id}`);
      return {
        id: 'sso-1',
        connector_id: data.connector_id,
        domains: data.domains,
      };
    },
    async listTenantConfigs() {
      return {
        items: [
          {
            id: 'tc-1',
            config_type: 'captcha',
            key: 'default',
            enabled: true,
            value: { provider: 'turnstile', secret: 'keep-me-out', site_key: 'pk_123' },
          },
          {
            id: 'tc-2',
            config_type: 'i18n',
            key: 'zh-CN',
            enabled: true,
            value: { signInTitle: '登录' },
          },
        ],
        total: 2,
      };
    },
    async upsertTenantConfig(type, key, data) {
      writes.push(`upsertTenantConfig:${type}:${key}`);
      return {
        id: 'tc-new',
        config_type: 'i18n',
        key,
        enabled: data.enabled ?? true,
        value: { signInTitle: '登录' },
      };
    },
  };
  return { client, writes };
}

describe('Declarative Config-as-Code CLI core', () => {
  test('redacts secrets during export and normalization', async () => {
    const { client } = createMockConfigClient();
    const exported = await exportDeclarativeConfig(client);
    expect(exported.schema_version).toBe(DECLARATIVE_CONFIG_VERSION);
    expect(exported.tenant_configs?.['captcha']).toBeUndefined();
    expect(exported.tenant_configs?.['i18n']?.['zh-CN']?.value).toEqual({ signInTitle: '登录' });

    const raw: unknown = {
      nested: { site_key: 'ok', secret: 'super-secret', smtp_pass: 'pw' },
    };
    const redacted = redactConfigSecrets(raw);
    expect(redacted).toEqual({ nested: { site_key: 'ok' } });
  });

  test('computes diff cleanly, supports dry-run with zero writes, and applies changes', async () => {
    const { client, writes } = createMockConfigClient();
    const current = await exportDeclarativeConfig(client);
    const desired: SupaOAuthDeclarativeConfig = {
      ...current,
      legal: { terms_of_use_url: 'https://example.com/terms', privacy_policy_url: 'https://example.com/privacy', require_agreement: true },
      roles: [...(current.roles ?? []), { name: 'billing_admin', permissions: ['billing:read'] }],
    };

    const diff = diffDeclarativeConfig(desired, current);
    expect(diff.map((d) => d.path)).toEqual(['legal', 'roles.billing_admin']);

    const dryRun = await applyDeclarativeConfig(client, desired, { dryRun: true });
    expect(dryRun.dry_run).toBe(true);
    expect(dryRun.applied_count).toBe(0);
    expect(writes).toEqual([]);

    const applied = await applyDeclarativeConfig(client, desired, { dryRun: false });
    expect(applied.applied_count).toBe(2);
    expect(writes).toEqual(['updateSignInExperienceLegal', 'createRole:billing_admin']);
  });
});
