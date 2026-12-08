// Security configuration routes (P0-19) with OpenAPI annotations


import { currentAdminRequestContext } from '../auth/request-context.js';
import { runtimeEnv } from '../config/platform-env.js';
import * as secRepo from '../repositories/security-config.js';
import * as auditRepo from '../repositories/audit.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import { ApiContractError } from '../utils/api-contract.js';
import {
  SECURITY_HEADERS_POLICY_CONFIG,
  normalizeSecurityHeadersPolicy,
  readSecurityHeadersPolicy,
} from '../../../shared/src/security-headers-policy.js';
import { validatedSecurityConfigUpdate } from './security-config-input.js';
import { configurationContract, decodeConfigurationInput } from '../utils/configuration-contract.js';
import { definedFields, requiredRow } from '../utils/defined-fields.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';

async function audit(eventType: string, resourceType: string, resourceId: string, details?: Record<string, unknown>) {
  await auditRepo.logAudit({ eventType, resourceType, resourceId, actorType: 'admin', details });
}

export const securityConfigRoutes = defineHttpOperations({ prefix: '/v1/security-config' }, {
  getRoot: defineHttpOperation('GET', '/', async () => {
    decodeConfigurationInput('getSecurityConfig', {});
    const config = await secRepo.getSecurityConfig();
    if (!config) return new Response('Security config not found. Run migration first.', { status: 404 });
    return config;
  }, configurationContract('getSecurityConfig', {
    detail: { summary: 'Get security configuration', tags: ['Security'] },
  })),

  putRoot: defineHttpOperation('PUT', '/', async ({ body }) => {
    const principal = currentAdminRequestContext()?.principal;
    const update = validatedSecurityConfigUpdate(body, definedFields({
      currentAdminEmail: principal?.email,
      authorizationSource: principal?.authorization_source,
      runtimeEnvironment: runtimeEnv('NODE_ENV') || 'development',
    }));
    decodeConfigurationInput('updateSecurityConfig', { body: update });
    const updatedConfig = requiredRow(await secRepo.updateSecurityConfig(update));
    await audit('security_config.update', 'security_config', updatedConfig.id, update);
    return updatedConfig;
  }, configurationContract('updateSecurityConfig', {
    detail: { summary: 'Update security configuration', tags: ['Security'] },
  })),

  getStatus: defineHttpOperation('GET', '/status', async () => {
    decodeConfigurationInput('getSecurityStatus', {});
    const config = await secRepo.getSecurityConfig();
    const tokenAuthAllowed = secRepo.isTokenAuthAllowed(config);

    return {
      admin_auth_mode: config?.adminAuthMode || 'auto',
      token_auth_allowed: tokenAuthAllowed,
      rate_limit_rpm: config?.rateLimitRpm || 300,
      brute_force_protection: config?.bruteForceProtection ?? true,
      enforce_https: config?.enforceHttps ?? true,
      warning_codes: [
        ...(tokenAuthAllowed ? ['admin_token_enabled'] : []),
        ...(!config ? ['security_config_missing'] : []),
      ],
      warnings: [
        ...(tokenAuthAllowed ? ['ADMIN_TOKEN auth is enabled — disable in production by setting admin_auth_mode=sso'] : []),
        ...(!config ? ['Security config not initialized — run migration'] : []),
      ],
    };
  }, configurationContract('getSecurityStatus', {
    detail: { summary: 'Get security status summary', tags: ['Security'] },
  })),

  getHeadersPolicy: defineHttpOperation('GET', '/headers-policy', async () => {
    decodeConfigurationInput('getSecurityHeadersPolicy', {});
    const stored = await tenantConfigRepo.getTenantConfig(
      SECURITY_HEADERS_POLICY_CONFIG.type,
      SECURITY_HEADERS_POLICY_CONFIG.key,
    );
    return readSecurityHeadersPolicy(stored);
  }, configurationContract('getSecurityHeadersPolicy', {
    detail: { summary: 'Get hosted COOP and CSP allowlist policy', tags: ['Security'] },
  })),

  putHeadersPolicy: defineHttpOperation('PUT', '/headers-policy', async ({ body }) => {
    const { body: decoded } = decodeConfigurationInput('updateSecurityHeadersPolicy', { body });
    let normalized: ReturnType<typeof normalizeSecurityHeadersPolicy>;
    try {
      normalized = normalizeSecurityHeadersPolicy(decoded);
    } catch (err) {
      throw new ApiContractError(
        400,
        'invalid_security_headers_policy',
        err instanceof Error ? err.message : 'Invalid security headers policy',
      );
    }
    const saved = await tenantConfigRepo.upsertTenantConfig(
      SECURITY_HEADERS_POLICY_CONFIG.type,
      SECURITY_HEADERS_POLICY_CONFIG.key,
      { enabled: true, value: normalized },
    );
    await audit(
      'security_headers_policy.update',
      'tenant_config',
      `${SECURITY_HEADERS_POLICY_CONFIG.type}:${SECURITY_HEADERS_POLICY_CONFIG.key}`,
      normalized,
    );
    return readSecurityHeadersPolicy(saved);
  }, configurationContract('updateSecurityHeadersPolicy', {
    detail: { summary: 'Update hosted COOP and CSP allowlist policy', tags: ['Security'] },
  })),
});
