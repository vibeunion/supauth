import type { SdkEndpointInput, SdkEndpointResult } from '@supauth/shared';

export const DECLARATIVE_CONFIG_VERSION = '2026-12-08' as const;

export const EXPORTED_TENANT_CONFIG_TYPES = [
  'account_center',
  'login_email_domain',
  'profile_field',
  'email_template',
  'sms_template',
  'i18n',
] as const;

const REDACTED_SECRET_KEYS = new Set([
  'secret',
  'secrets',
  'client_secret',
  'password',
  'smtp_pass',
  'signing_secret',
  'private_key',
]);

export interface SupaOAuthDeclarativeTenantConfigEntry {
  enabled: boolean;
  value: Record<string, unknown>;
}

export interface SupaOAuthDeclarativeConfig {
  schema_version: typeof DECLARATIVE_CONFIG_VERSION;
  sign_in_experience?: SdkEndpointInput<'updateSignInExperience'>['body'];
  legal?: SdkEndpointInput<'updateSignInExperienceLegal'>['body'];
  jwt_claims_policy?: SdkEndpointInput<'updateCustomAccessTokenPolicy'>['body'];
  roles?: Array<SdkEndpointInput<'createRole'>['body']>;
  resources?: Array<SdkEndpointInput<'createResource'>['body']>;
  webhooks?: Array<SdkEndpointInput<'createWebhook'>['body']>;
  enterprise_sso?: Array<SdkEndpointInput<'createEnterpriseSSOConfig'>['body']>;
  tenant_configs?: Record<string, Record<string, SupaOAuthDeclarativeTenantConfigEntry>>;
}

export interface SupaOAuthConfigClient {
  getSignInExperience(): Promise<SdkEndpointResult<'getSignInExperience'>>;
  updateSignInExperience(data: SdkEndpointInput<'updateSignInExperience'>['body']): Promise<SdkEndpointResult<'updateSignInExperience'>>;
  getSignInExperienceLegal(): Promise<SdkEndpointResult<'getSignInExperienceLegal'>>;
  updateSignInExperienceLegal(data: SdkEndpointInput<'updateSignInExperienceLegal'>['body']): Promise<SdkEndpointResult<'updateSignInExperienceLegal'>>;
  getCustomAccessTokenPolicy(): Promise<SdkEndpointResult<'getCustomAccessTokenPolicy'>>;
  updateCustomAccessTokenPolicy(data: SdkEndpointInput<'updateCustomAccessTokenPolicy'>['body']): Promise<SdkEndpointResult<'updateCustomAccessTokenPolicy'>>;
  listRoles(): Promise<SdkEndpointResult<'listRoles'>>;
  createRole(data: SdkEndpointInput<'createRole'>['body']): Promise<SdkEndpointResult<'createRole'>>;
  updateRole(roleId: string, data: SdkEndpointInput<'updateRole'>['body']): Promise<SdkEndpointResult<'updateRole'>>;
  listResources(): Promise<SdkEndpointResult<'listResources'>>;
  createResource(data: SdkEndpointInput<'createResource'>['body']): Promise<SdkEndpointResult<'createResource'>>;
  listWebhooks(): Promise<SdkEndpointResult<'listWebhooks'>>;
  createWebhook(data: SdkEndpointInput<'createWebhook'>['body']): Promise<SdkEndpointResult<'createWebhook'>>;
  updateWebhook(webhookId: string, data: SdkEndpointInput<'updateWebhook'>['body']): Promise<SdkEndpointResult<'updateWebhook'>>;
  listEnterpriseSSOConfigs(): Promise<SdkEndpointResult<'listEnterpriseSSOConfigs'>>;
  createEnterpriseSSOConfig(data: SdkEndpointInput<'createEnterpriseSSOConfig'>['body']): Promise<SdkEndpointResult<'createEnterpriseSSOConfig'>>;
  listTenantConfigs(type?: string): Promise<SdkEndpointResult<'listTenantConfigs'>>;
  upsertTenantConfig(type: string, key: string, data: SdkEndpointInput<'upsertTenantConfig'>['body']): Promise<SdkEndpointResult<'upsertTenantConfig'>>;
}

export interface ConfigDiffEntry {
  path: string;
  action: 'create' | 'update';
  current: unknown;
  desired: unknown;
}

export interface ConfigApplyResult {
  dry_run: boolean;
  changes: ConfigDiffEntry[];
  applied_count: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

export function redactConfigSecrets<T>(value: T): T {
  if (isUnknownArray(value)) {
    const mapped: unknown[] = value.map((item) => redactConfigSecrets(item));
    return mapped as T;
  }
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (REDACTED_SECRET_KEYS.has(key.toLowerCase())) continue;
    out[key] = redactConfigSecrets(entry);
  }
  return out as T;
}

function stableJson(value: unknown): string {
  if (isUnknownArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function exportDeclarativeConfig(
  client: SupaOAuthConfigClient,
): Promise<SupaOAuthDeclarativeConfig> {
  const [sie, legal, jwtPolicy, rolesRes, resourcesRes, webhooksRes, ssoRes, tenantConfigsRes] =
    await Promise.all([
      client.getSignInExperience(),
      client.getSignInExperienceLegal().catch(() => ({
        terms_of_use_url: null,
        privacy_policy_url: null,
        require_agreement: false,
      })),
      client.getCustomAccessTokenPolicy().catch(() => null),
      client.listRoles(),
      client.listResources(),
      client.listWebhooks(),
      client.listEnterpriseSSOConfigs().catch(() => ({ items: [], total: 0 })),
      client.listTenantConfigs().catch(() => ({ items: [], total: 0 })),
    ]);

  const tenantConfigs: Record<string, Record<string, SupaOAuthDeclarativeTenantConfigEntry>> = {};
  const allowedTypeSet = new Set<string>(EXPORTED_TENANT_CONFIG_TYPES);
  for (const item of tenantConfigsRes.items) {
    const configType = 'config_type' in item
      ? item.config_type
      : 'configType' in item
        ? item.configType
        : undefined;
    if (!configType || !allowedTypeSet.has(configType)) continue;
    const typeBucket = tenantConfigs[configType] ?? {};
    const sanitized = redactConfigSecrets(isRecord(item.value) ? item.value : {});
    typeBucket[item.key] = {
      enabled: item.enabled,
      value: sanitized,
    };
    tenantConfigs[configType] = typeBucket;
  }

  const signInUpdate: SdkEndpointInput<'updateSignInExperience'>['body'] = {};
  if (sie.branding) signInUpdate.branding = redactConfigSecrets(sie.branding);
  if (sie.sign_in_methods) signInUpdate.sign_in_methods = sie.sign_in_methods;
  if (sie.sign_up_enabled !== undefined) signInUpdate.sign_up_enabled = sie.sign_up_enabled;

  const resources: Array<SdkEndpointInput<'createResource'>['body']> = resourcesRes.items.map((resource) => {
    const description = 'description' in resource && typeof resource.description === 'string'
      ? resource.description
      : undefined;
    return {
      name: resource.name,
      indicator: resource.indicator,
      ...(description ? { description } : {}),
    };
  });

  const enterpriseSso: Array<SdkEndpointInput<'createEnterpriseSSOConfig'>['body']> = [];
  for (const sso of ssoRes.items) {
    if (!sso.connector_id) continue;
    enterpriseSso.push({
      connector_id: sso.connector_id,
      domains: [...sso.domains],
      ...(sso.sso_protocol ? { sso_protocol: sso.sso_protocol } : {}),
      ...(sso.jit_provisioning !== undefined ? { jit_provisioning: sso.jit_provisioning } : {}),
    });
  }

  const doc: SupaOAuthDeclarativeConfig = {
    schema_version: DECLARATIVE_CONFIG_VERSION,
    sign_in_experience: signInUpdate,
    legal: {
      ...(legal.terms_of_use_url !== undefined ? { terms_of_use_url: legal.terms_of_use_url } : {}),
      ...(legal.privacy_policy_url !== undefined ? { privacy_policy_url: legal.privacy_policy_url } : {}),
      ...(legal.require_agreement !== undefined ? { require_agreement: legal.require_agreement } : {}),
    },
    ...(jwtPolicy
      ? {
          jwt_claims_policy: {
            enabled: jwtPolicy.enabled,
            max_bytes: jwtPolicy.max_bytes,
            include_organizations: jwtPolicy.include_organizations,
            include_roles: jwtPolicy.include_roles,
            include_permissions: jwtPolicy.include_permissions,
            rules: jwtPolicy.rules,
          },
        }
      : {}),
    roles: rolesRes.items.map((role) => ({
      name: role.name,
      ...(role.description !== undefined ? { description: role.description } : {}),
      ...(role.permissions.length > 0
        ? { permissions: role.permissions.map((perm) => perm.name) }
        : {}),
    })),
    resources,
    webhooks: webhooksRes.items.map((webhook) => ({
      url: webhook.url,
      events: [...webhook.events],
      enabled: webhook.enabled,
    })),
    enterprise_sso: enterpriseSso,
    tenant_configs: tenantConfigs,
  };

  return redactConfigSecrets(doc);
}

export function diffDeclarativeConfig(
  desired: SupaOAuthDeclarativeConfig,
  current: SupaOAuthDeclarativeConfig,
): ConfigDiffEntry[] {
  const changes: ConfigDiffEntry[] = [];
  const safeDesired = redactConfigSecrets(desired);
  const safeCurrent = redactConfigSecrets(current);

  if (
    safeDesired.sign_in_experience !== undefined &&
    stableJson(safeDesired.sign_in_experience) !== stableJson(safeCurrent.sign_in_experience ?? {})
  ) {
    changes.push({
      path: 'sign_in_experience',
      action: 'update',
      current: safeCurrent.sign_in_experience,
      desired: safeDesired.sign_in_experience,
    });
  }

  if (
    safeDesired.legal !== undefined &&
    stableJson(safeDesired.legal) !== stableJson(safeCurrent.legal ?? {})
  ) {
    changes.push({
      path: 'legal',
      action: 'update',
      current: safeCurrent.legal,
      desired: safeDesired.legal,
    });
  }

  if (
    safeDesired.jwt_claims_policy !== undefined &&
    stableJson(safeDesired.jwt_claims_policy) !== stableJson(safeCurrent.jwt_claims_policy ?? {})
  ) {
    changes.push({
      path: 'jwt_claims_policy',
      action: 'update',
      current: safeCurrent.jwt_claims_policy,
      desired: safeDesired.jwt_claims_policy,
    });
  }

  const currentRoles = new Map((safeCurrent.roles ?? []).map((role) => [role.name, role]));
  for (const role of safeDesired.roles ?? []) {
    const existing = currentRoles.get(role.name);
    if (!existing) {
      changes.push({ path: `roles.${role.name}`, action: 'create', current: null, desired: role });
    } else if (stableJson(role) !== stableJson(existing)) {
      changes.push({ path: `roles.${role.name}`, action: 'update', current: existing, desired: role });
    }
  }

  const currentResources = new Map((safeCurrent.resources ?? []).map((res) => [res.indicator, res]));
  for (const resource of safeDesired.resources ?? []) {
    const existing = currentResources.get(resource.indicator);
    if (!existing) {
      changes.push({
        path: `resources.${resource.indicator}`,
        action: 'create',
        current: null,
        desired: resource,
      });
    }
  }

  const currentWebhooks = new Map((safeCurrent.webhooks ?? []).map((wh) => [wh.url, wh]));
  for (const webhook of safeDesired.webhooks ?? []) {
    const existing = currentWebhooks.get(webhook.url);
    if (!existing) {
      changes.push({ path: `webhooks.${webhook.url}`, action: 'create', current: null, desired: webhook });
    } else if (stableJson(webhook) !== stableJson(existing)) {
      changes.push({ path: `webhooks.${webhook.url}`, action: 'update', current: existing, desired: webhook });
    }
  }

  const currentSso = new Map((safeCurrent.enterprise_sso ?? []).map((sso) => [sso.connector_id, sso]));
  for (const sso of safeDesired.enterprise_sso ?? []) {
    if (!currentSso.has(sso.connector_id)) {
      changes.push({
        path: `enterprise_sso.${sso.connector_id}`,
        action: 'create',
        current: null,
        desired: sso,
      });
    }
  }

  const desiredTenantConfigs = safeDesired.tenant_configs ?? {};
  const currentTenantConfigs = safeCurrent.tenant_configs ?? {};
  for (const [configType, keyMap] of Object.entries(desiredTenantConfigs)) {
    const existingTypeMap = currentTenantConfigs[configType] ?? {};
    for (const [configKey, entry] of Object.entries(keyMap)) {
      const existing = existingTypeMap[configKey];
      if (!existing) {
        changes.push({
          path: `tenant_configs.${configType}.${configKey}`,
          action: 'create',
          current: null,
          desired: entry,
        });
      } else if (stableJson(entry) !== stableJson(existing)) {
        changes.push({
          path: `tenant_configs.${configType}.${configKey}`,
          action: 'update',
          current: existing,
          desired: entry,
        });
      }
    }
  }

  return changes;
}

export async function applyDeclarativeConfig(
  client: SupaOAuthConfigClient,
  desired: SupaOAuthDeclarativeConfig,
  options: { dryRun?: boolean } = {},
): Promise<ConfigApplyResult> {
  const current = await exportDeclarativeConfig(client);
  const changes = diffDeclarativeConfig(desired, current);
  if (options.dryRun) {
    return { dry_run: true, changes, applied_count: 0 };
  }

  const safeDesired = redactConfigSecrets(desired);
  let appliedCount = 0;

  if (changes.some((change) => change.path === 'sign_in_experience') && safeDesired.sign_in_experience) {
    await client.updateSignInExperience(safeDesired.sign_in_experience);
    appliedCount += 1;
  }

  if (changes.some((change) => change.path === 'legal') && safeDesired.legal) {
    await client.updateSignInExperienceLegal(safeDesired.legal);
    appliedCount += 1;
  }

  if (changes.some((change) => change.path === 'jwt_claims_policy') && safeDesired.jwt_claims_policy) {
    await client.updateCustomAccessTokenPolicy(safeDesired.jwt_claims_policy);
    appliedCount += 1;
  }

  if ((safeDesired.roles ?? []).length > 0) {
    const existingRoles = await client.listRoles();
    const roleMap = new Map(existingRoles.items.map((role) => [role.name, role]));
    for (const role of safeDesired.roles ?? []) {
      const change = changes.find((entry) => entry.path === `roles.${role.name}`);
      if (!change) continue;
      if (change.action === 'create') {
        await client.createRole(role);
        appliedCount += 1;
      } else {
        const existing = roleMap.get(role.name);
        if (existing) {
          await client.updateRole(existing.id, {
            name: role.name,
            ...(role.description !== undefined ? { description: role.description } : {}),
          });
          appliedCount += 1;
        }
      }
    }
  }

  for (const resource of safeDesired.resources ?? []) {
    if (changes.some((entry) => entry.path === `resources.${resource.indicator}`)) {
      await client.createResource(resource);
      appliedCount += 1;
    }
  }

  if ((safeDesired.webhooks ?? []).length > 0) {
    const existingWebhooks = await client.listWebhooks();
    const webhookMap = new Map(existingWebhooks.items.map((wh) => [wh.url, wh]));
    for (const webhook of safeDesired.webhooks ?? []) {
      const change = changes.find((entry) => entry.path === `webhooks.${webhook.url}`);
      if (!change) continue;
      if (change.action === 'create') {
        await client.createWebhook(webhook);
        appliedCount += 1;
      } else {
        const existing = webhookMap.get(webhook.url);
        if (existing) {
          await client.updateWebhook(existing.id, webhook);
          appliedCount += 1;
        }
      }
    }
  }

  for (const sso of safeDesired.enterprise_sso ?? []) {
    if (changes.some((entry) => entry.path === `enterprise_sso.${sso.connector_id}`)) {
      await client.createEnterpriseSSOConfig(sso);
      appliedCount += 1;
    }
  }

  for (const [configType, keyMap] of Object.entries(safeDesired.tenant_configs ?? {})) {
    for (const [configKey, entry] of Object.entries(keyMap)) {
      if (changes.some((change) => change.path === `tenant_configs.${configType}.${configKey}`)) {
        await client.upsertTenantConfig(configType, configKey, entry);
        appliedCount += 1;
      }
    }
  }

  return { dry_run: false, changes, applied_count: appliedCount };
}
