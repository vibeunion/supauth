// General MFA configuration routes.
// GoTrue owns factor switches and credentials; SupaOAuth only stores the
// non-credential prompt policy overlay and the Account Center module link.
// Every configurable option defaults to disabled/off.

import { getConfig } from '../config/index.js';
import { runtimeEnv } from '../config/platform-env.js';
import { parseAdminSsoRequireAal2 } from '../auth/admin-sso-aal2-policy.js';
import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import * as auditRepo from '../repositories/audit.js';
import { ApiContractError } from '../utils/api-contract.js';
import { configurationContract, decodeConfigurationInput } from '../utils/configuration-contract.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';
import {
  ORG_MFA_POLICY_CONFIG_TYPE,
  readOrganizationMfaPolicy,
} from '../../../shared/src/org-mfa-policy.js';
import {
  DEFAULT_MFA_POLICY_MODE,
  MFA_POLICY_CONFIG_KEY,
  MFA_POLICY_CONFIG_TYPE,
  buildMfaAuthConfigPatch,
  buildMfaConfigResponse,
  findMfaAuthConfigReadBackMismatches,
  findUnsupportedMfaCapabilityRequest,
  readMfaPolicy,
  type MfaConfigErrorDescriptor,
  type MfaConfigResponse,
  type MfaPolicyConfig,
  type MfaPolicyMode,
  type MfaRuntimeStatus,
} from '../../../shared/src/mfa-policy.js';
import { sanitizeAccountCenterConfig } from './account-self-service-config.js';

const adapter = getSupaCloudAdapter();

function throwMfaConfigError(descriptor: MfaConfigErrorDescriptor): never {
  throw new ApiContractError(descriptor.status, descriptor.code, descriptor.message, descriptor.details);
}

function assertMfaAuthConfigReadBack(requested: Record<string, unknown>, runtime: unknown) {
  const mismatched = findMfaAuthConfigReadBackMismatches(requested, runtime);
  if (mismatched.length > 0) {
    throw new ApiContractError(
      502,
      'runtime_config_mismatch',
      'GoTrue MFA configuration read-back did not match the requested settings',
      { fields: mismatched },
    );
  }
}

function policyStorageRecord(
  mode: MfaPolicyMode,
  promptTrigger: string,
  promptCooldownDays: number,
) {
  return {
    enabled: mode !== DEFAULT_MFA_POLICY_MODE,
    value: {
      mode,
      prompt_trigger: promptTrigger,
      prompt_cooldown_days: promptCooldownDays,
    },
  };
}

function adminSsoRequireAal2Enabled(): boolean {
  try {
    return parseAdminSsoRequireAal2(runtimeEnv('ADMIN_SSO_REQUIRE_AAL2'));
  } catch {
    // Invalid runtime configuration is rejected at auth startup; keep this read-only status neutral.
    return false;
  }
}

function countOrganizationsRequiringMfa(rows: unknown[]): number {
  let count = 0;
  for (const row of rows) {
    const record = typeof row === 'object' && row !== null ? row as Record<string, unknown> : {};
    const organizationId = typeof record['key'] === 'string' ? record['key'] : '';
    if (organizationId && readOrganizationMfaPolicy(organizationId, row).require_mfa) count += 1;
  }
  return count;
}

async function readMfaConfigResponse(): Promise<MfaConfigResponse> {
  const [authConfig, policyRecord, accountCenterRecord, organizationPolicies] = await Promise.all([
    adapter.getAuthConfig(),
    tenantConfigRepo.getTenantConfig(MFA_POLICY_CONFIG_TYPE, MFA_POLICY_CONFIG_KEY),
    tenantConfigRepo.getTenantConfig('account_center', 'default'),
    tenantConfigRepo.listTenantConfigs(ORG_MFA_POLICY_CONFIG_TYPE),
  ]);
  const accountCenter = sanitizeAccountCenterConfig(accountCenterRecord || {});
  const runtimeStatus: MfaRuntimeStatus = {
    admin_sso_require_aal2: adminSsoRequireAal2Enabled(),
    organizations_requiring_mfa_count: countOrganizationsRequiringMfa(organizationPolicies),
  };
  return buildMfaConfigResponse(
    authConfig,
    policyRecord,
    accountCenter.security.mfa === true,
    runtimeStatus,
  );
}

async function applyPolicyUpdate(input: MfaPolicyConfig) {
  const existingRecord = await tenantConfigRepo.getTenantConfig(
    MFA_POLICY_CONFIG_TYPE,
    MFA_POLICY_CONFIG_KEY,
  );
  const existing = readMfaPolicy(existingRecord);
  const promptTrigger = input.prompt_trigger ?? existing.prompt_trigger;
  const promptCooldownDays = input.prompt_cooldown_days ?? existing.prompt_cooldown_days;
  await tenantConfigRepo.upsertTenantConfig(
    MFA_POLICY_CONFIG_TYPE,
    MFA_POLICY_CONFIG_KEY,
    policyStorageRecord(input.mode, promptTrigger, promptCooldownDays),
  );
  const persisted = await tenantConfigRepo.getTenantConfig(MFA_POLICY_CONFIG_TYPE, MFA_POLICY_CONFIG_KEY);
  const readBack = readMfaPolicy(persisted);
  const mismatchedFields: string[] = [];
  if (readBack.mode !== input.mode) mismatchedFields.push('policy.mode');
  if (readBack.prompt_trigger !== promptTrigger) mismatchedFields.push('policy.prompt_trigger');
  if (readBack.prompt_cooldown_days !== promptCooldownDays) mismatchedFields.push('policy.prompt_cooldown_days');
  if (mismatchedFields.length > 0) {
    throw new ApiContractError(
      502,
      'runtime_config_mismatch',
      'Stored MFA policy read-back did not match the requested settings',
      { fields: mismatchedFields },
    );
  }
}

async function applyAccountCenterMfaUpdate(mfaEnabled: boolean) {
  const existing = await tenantConfigRepo.getTenantConfig('account_center', 'default');
  const current = sanitizeAccountCenterConfig(existing || {});
  const next = {
    ...current,
    security: { ...current.security, mfa: mfaEnabled },
  };
  await tenantConfigRepo.upsertTenantConfig('account_center', 'default', {
    enabled: next.enabled,
    value: next,
  });
  const persisted = await tenantConfigRepo.getTenantConfig('account_center', 'default');
  const persistedConfig = sanitizeAccountCenterConfig(persisted || {});
  if (persistedConfig.security.mfa !== mfaEnabled) {
    throw new ApiContractError(
      502,
      'runtime_config_mismatch',
      'Account Center MFA module read-back did not match the requested state',
      { fields: ['account_center.mfa_enabled'] },
    );
  }
}

export const mfaConfigRoutes = defineHttpOperations({ prefix: '/v1/mfa-config' }, {
  getRoot: defineHttpOperation('GET', '/', async () => {
    decodeConfigurationInput('getMfaConfig', {});
    return readMfaConfigResponse();
  }, configurationContract('getMfaConfig', {
    detail: { summary: 'Get general MFA configuration and capability status', tags: ['MFA'] },
  })),
  patchRoot: defineHttpOperation('PATCH', '/', async ({ body }) => {
    const { body: requested } = decodeConfigurationInput('updateMfaConfig', { body });
    const unsupported = findUnsupportedMfaCapabilityRequest(requested);
    if (unsupported) throwMfaConfigError(unsupported);

    const changedFields: string[] = [];
    const currentAuthConfig = await adapter.getAuthConfig();
    const patchResult = buildMfaAuthConfigPatch(requested, currentAuthConfig);
    if (patchResult.error) throwMfaConfigError(patchResult.error);
    if (Object.keys(patchResult.patch).length > 0) {
      await adapter.updateAuthConfig(patchResult.patch);
      const updated = await adapter.getAuthConfig();
      assertMfaAuthConfigReadBack(patchResult.patch, updated);
      changedFields.push(...Object.keys(patchResult.patch));
    }
    if (requested.policy) {
      await applyPolicyUpdate(requested.policy);
      changedFields.push('policy.mode');
      if (requested.policy.prompt_trigger !== undefined) changedFields.push('policy.prompt_trigger');
      if (requested.policy.prompt_cooldown_days !== undefined) {
        changedFields.push('policy.prompt_cooldown_days');
      }
    }
    if (requested.account_center) {
      await applyAccountCenterMfaUpdate(requested.account_center.mfa_enabled);
      changedFields.push('account_center.mfa_enabled');
    }

    await auditRepo.logAudit({
      eventType: 'mfa_config.update',
      actorType: 'admin',
      resourceType: 'mfa_config',
      resourceId: getConfig().projectRef,
      details: { fields: changedFields },
    });
    return readMfaConfigResponse();
  }, configurationContract('updateMfaConfig', {
    detail: { summary: 'Update general MFA factor switches, policy, and Account Center linkage', tags: ['MFA'] },
  })),
});
