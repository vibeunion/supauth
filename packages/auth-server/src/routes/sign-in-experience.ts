// Sign-in Experience and Auth Config routes with OpenAPI annotations

import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import * as sieRepo from '../repositories/sign-in-experience.js';
import * as tenantConfigRepo from '../repositories/tenant-config.js';
import { ApiContractError } from '../utils/api-contract.js';
import { withoutSecrets } from '../utils/secrets.js';
import { configurationContract, decodeConfigurationInput, decodeConfigurationResponse } from '../utils/configuration-contract.js';
import { AuthConfigResponseSchema } from '../../../shared/src/sdk-models.js';
import { definedFields, requiredRow } from '../utils/defined-fields.js';
import { getConfig } from '../config/index.js';
import { customUiStatus, deleteCustomUiAssets } from './sign-in-experience-custom-ui.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';
import {
  assertAuthConfigReadBack,
  auditSignInExperience,
  authConfigPatch,
  buildGoTrueApiUrl,
  buildRawGoTrueApiUrl,
  caughtOAuthFailure,
  completeGoTrueConsent,
  getAuthConfigRuntimeConsistency,
  getEnabledConnector,
  getGoTrueAuthorization,
  getSupaCloudSignInSource,
  goTrueOAuthPayload,
  oauthBearerToken,
  oauthErrorPayload,
  resolveDesiredSignupEnabled,
  resolvePublicConnectors,
  resolvePublicSignInExperience,
  resolveRuntimeSignupEnabled,
  resolveSupaCloudSignInSourceRequests,
} from './sign-in-experience-helpers.js';

export {
  buildGoTrueApiUrl,
  buildRawGoTrueApiUrl,
  deleteCustomUiAssets,
  getAuthConfigRuntimeConsistency,
  resolveDesiredSignupEnabled,
  resolvePublicConnectors,
  resolvePublicSignInExperience,
  resolveRuntimeSignupEnabled,
  resolveSupaCloudSignInSourceRequests,
};

const adapter = getSupaCloudAdapter();
const config = getConfig();

export const sieRoutes = defineHttpOperations({ prefix: '/v1/sign-in-experience' }, {
  getRoot: defineHttpOperation('GET', '/', async () => {
    decodeConfigurationInput('getSignInExperience', {});
    return sieRepo.getSignInExperience();
  }, configurationContract('getSignInExperience', {
    detail: { summary: 'Get sign-in experience configuration', tags: ['Sign-in Experience'] },
  })),

  getResolve: defineHttpOperation('GET', '/resolve', async ({ query }) => {
    const { query: input } = decodeConfigurationInput('resolveSignInExperience', { query });
    const appId = input?.application_id;
    return sieRepo.resolveSignInExperience(appId, await getSupaCloudSignInSource(appId));
  }, configurationContract('resolveSignInExperience', {
    detail: { summary: 'Resolve effective sign-in experience for an application', tags: ['Sign-in Experience', 'Applications'] },
  })),

  putRoot: defineHttpOperation('PUT', '/', async ({ body }) => {
    const input = decodeConfigurationInput('updateSignInExperience', { body });
    const updated = requiredRow(await sieRepo.updateSignInExperience(definedFields({
      ...input.body,
      branding: input.body.branding ?? undefined,
      password_policy: input.body.password_policy ?? undefined,
    })));
    await auditSignInExperience('sign_in_experience.update', 'sign_in_experience', updated.id);
    return sieRepo.getSignInExperience();
  }, configurationContract('updateSignInExperience', {
    detail: { summary: 'Update sign-in experience configuration', tags: ['Sign-in Experience'] },
  })),

  // ─── Custom UI Assets management ────────────────────────────────────
  getCustomUiAssets: defineHttpOperation('GET', '/custom-ui-assets', () => {
    decodeConfigurationInput('getCustomUiStatus', {});
    return customUiStatus();
  }, configurationContract('getCustomUiStatus', {
    detail: { summary: 'Get safe Custom UI lifecycle status', tags: ['Sign-in Experience', 'Custom UI Assets'] },
  })),

  postCustomUiAssets: defineHttpOperation('POST', '/custom-ui-assets', () => {
    decodeConfigurationInput('uploadCustomUiAssets', {});
    throw new ApiContractError(
      501,
      'capability_unavailable',
      'Custom UI upload requires a dedicated isolated origin.',
      {
        capability: 'custom_ui_assets',
        reason_code: 'custom_ui_isolated_origin_required',
      },
    );
  }, configurationContract('uploadCustomUiAssets', {
    detail: { summary: 'Custom UI upload availability', tags: ['Sign-in Experience', 'Custom UI Assets'] },
  })),

  deleteCustomUiAssets: defineHttpOperation('DELETE', '/custom-ui-assets', async ({ set }) => {
    decodeConfigurationInput('deleteCustomUiAssets', {});
    const deletionResult = await deleteCustomUiAssets();
    if ('audit_pending' in deletionResult && deletionResult.audit_pending) set.status = 202;
    return deletionResult;
  }, configurationContract('deleteCustomUiAssets', {
    detail: { summary: 'Delete custom UI assets, revert to default sign-in page', tags: ['Sign-in Experience', 'Custom UI Assets'] },
  })),
});

export const publicSignInExperienceRoutes = defineHttpOperations({ prefix: '/v1/public/sign-in-experience' }, {
  getResolve: defineHttpOperation('GET', '/resolve', async ({ query }) => {
    const { query: q } = decodeConfigurationInput('resolvePublicSignInExperience', { query });
    const applicationId = q?.application_id;
    const experience = await resolvePublicSignInExperience(applicationId);
    return typeof q?.authorization_id === 'string'
      ? { ...experience, authorization_pending_authentication: true }
      : experience;
  }, configurationContract('resolvePublicSignInExperience', {
    detail: { summary: 'Resolve public effective sign-in experience for hosted login pages', tags: ['Sign-in Experience', 'Public'] },
  })),
});

export const publicConnectorRoutes = defineHttpOperations({ prefix: '/v1/public/connectors' }, {
  getByConnectorIdAuthorize: defineHttpOperation('GET', '/:connectorId/authorize', async ({ params, query, set }) => {
    const connector = await getEnabledConnector(params.connectorId);
    if (!connector) {
      set.status = 404;
      return { error: 'connector_not_enabled' };
    }

    const { query: q } = decodeConfigurationInput('authorizePublicConnector', { params, query });
    const redirectUri = q.redirect_uri || '';
    const authorizationId = q.authorization_id || '';
    const state = q.state || '';

    const isSaml = connector.runtime_kind === 'saml';
    let redirectTarget = redirectUri || config.publicBaseUrl;
    if (authorizationId) {
      const authorizationReturnUrl = new URL('/oauth/authorize', config.publicBaseUrl);
      authorizationReturnUrl.searchParams.set('authorization_id', authorizationId);
      redirectTarget = authorizationReturnUrl.toString();
    }
    if (isSaml) {
      const authorizationUrl = await adapter.startSamlProviderAuthorization(params.connectorId, redirectTarget);
      set.status = 302;
      set.headers['location'] = authorizationUrl;
      return { redirect: authorizationUrl };
    }

    const goTrueUrl = new URL(buildGoTrueApiUrl(config.oauthRuntimeUrl, '/authorize'));
    goTrueUrl.searchParams.set('provider', params.connectorId);
    goTrueUrl.searchParams.set('redirect_to', redirectTarget);
    if (state) goTrueUrl.searchParams.set('state', state);

    const forwardedParams = ['client_id', 'redirect_uri', 'response_type', 'scope', 'code_challenge', 'code_challenge_method', 'nonce', 'resource'] as const;
    for (const parameterName of forwardedParams) {
      const parameterValue = q[parameterName];
      if (typeof parameterValue === 'string') goTrueUrl.searchParams.set(parameterName, parameterValue);
    }

    set.status = 302;
    set.headers['location'] = goTrueUrl.toString();
    return { redirect: goTrueUrl.toString() };
  }, configurationContract('authorizePublicConnector', {
    detail: { summary: 'Redirect to social/SSO connector authorization', tags: ['Public', 'Connectors'] },
  })),
});

export const publicPhrasesRoutes = defineHttpOperations({ prefix: '/v1/public/phrases' }, {
  getByLanguageTag: defineHttpOperation('GET', '/:languageTag', async ({ params }) => {
    decodeConfigurationInput('getPublicPhrases', { params });
    const phrase = await tenantConfigRepo.getTenantConfig('phrase', params.languageTag);
    if (!phrase || !phrase.enabled) {
      // Return empty object so the login page can fall back to defaults
      return { language_tag: params.languageTag, phrases: {} };
    }
    return { language_tag: params.languageTag, phrases: phrase.value || {} };
  }, configurationContract('getPublicPhrases', {
    detail: { summary: 'Get custom phrases for a language tag', tags: ['Public', 'Tenant Config'] },
  })),
});

export const publicCustomUiRoutes = defineHttpOperations({ prefix: '/v1/public/custom-ui' }, {
  getWildcard: defineHttpOperation('GET', '/*', ({ params }) => {
    decodeConfigurationInput('getPublicCustomUi', { params });
    return Response.json({ error: 'not_found' }, {
      status: 404,
      headers: { 'cache-control': 'no-store' },
    });
  }, configurationContract('getPublicCustomUi', {
    detail: { hide: true },
  })),
});

export const publicOAuthRoutes = defineHttpOperations({ prefix: '/v1/public/oauth' }, {
  getAuthorizationsByAuthorizationId: defineHttpOperation('GET', '/authorizations/:authorizationId', async ({ headers, params, set }) => {
    const accessToken = oauthBearerToken(headers);
    if (!accessToken) {
      set.status = 401;
      return { error: 'missing_bearer_token' };
    }
    decodeConfigurationInput('getOAuthAuthorization', { params, headers });
    try {
      return goTrueOAuthPayload(
        await getGoTrueAuthorization(params.authorizationId, accessToken),
        set,
        {
          code: 'gotrue_authorization_lookup_failed',
          message: 'GoTrue authorization lookup failed.',
        },
      );
    } catch (error) {
      const failure = caughtOAuthFailure(error);
      set.status = failure.status;
      return oauthErrorPayload(failure);
    }
  }, configurationContract('getOAuthAuthorization', {
    detail: { summary: 'Get authoritative GoTrue OAuth authorization details', tags: ['Public', 'Consent'] },
  })),
  postAuthorizationsByAuthorizationIdConsent: defineHttpOperation('POST', '/authorizations/:authorizationId/consent', async ({ headers, params, body, set }) => {
    const accessToken = oauthBearerToken(headers);
    if (!accessToken) {
      set.status = 401;
      return { error: 'missing_bearer_token' };
    }
    const action = body && typeof body === 'object' && 'action' in body ? body.action : undefined;
    if (action !== 'approve' && action !== 'deny') {
      set.status = 400;
      return { error: 'validation_failed', message: "action must be 'approve' or 'deny'" };
    }
    const input = decodeConfigurationInput('submitOAuthConsent', { params, headers, body });
    try {
      return goTrueOAuthPayload(
        await completeGoTrueConsent(params.authorizationId, accessToken, input.body.action),
        set,
        {
          code: 'gotrue_consent_failed',
          message: 'GoTrue consent approval failed.',
        },
      );
    } catch (error) {
      const failure = caughtOAuthFailure(error);
      set.status = failure.status;
      return oauthErrorPayload(failure);
    }
  }, configurationContract('submitOAuthConsent', {
    detail: { summary: 'Submit an authoritative GoTrue OAuth consent decision', tags: ['Public', 'Consent'] },
  })),
});

export const authConfigRoutes = defineHttpOperations({ prefix: '/v1/auth-config' }, {
  getRoot: defineHttpOperation('GET', '/', async () => {
    decodeConfigurationInput('getAuthConfig', {});
    return withoutSecrets(await adapter.getAuthConfig());
  }, configurationContract('getAuthConfig', {
    detail: { summary: 'Get auth configuration (GoTrue)', tags: ['Auth Config'] },
  })),
  getRuntimeConsistency: defineHttpOperation('GET', '/runtime-consistency', async () => {
    decodeConfigurationInput('getAuthConfigRuntimeConsistency', {});
    return getAuthConfigRuntimeConsistency();
  }, configurationContract('getAuthConfigRuntimeConsistency', {
    detail: { summary: 'Compare desired auth config with GoTrue runtime settings', tags: ['Auth Config'] },
  })),
  patchRoot: defineHttpOperation('PATCH', '/', async ({ body }) => {
    const { body: requested } = decodeConfigurationInput('updateAuthConfig', { body: authConfigPatch(body) });
    await adapter.updateAuthConfig(requested);
    const updated = await adapter.getAuthConfig();
    assertAuthConfigReadBack(requested, updated);
    const result = decodeConfigurationResponse(AuthConfigResponseSchema, withoutSecrets(updated));
    await auditSignInExperience('auth_config.update', 'auth_config', config.projectRef);
    return result;
  }, configurationContract('updateAuthConfig', {
    detail: { summary: 'Update auth configuration (GoTrue)', tags: ['Auth Config'] },
  })),
});
