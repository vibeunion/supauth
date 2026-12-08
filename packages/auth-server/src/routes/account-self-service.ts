// Public JWT-authenticated account center routes.
// These routes trust only the user's GoTrue access token and never accept
// browser-supplied user ids or service-role credentials.


import { accountContract, accountOutput, readAccountInput, readAccountNormalization } from '../utils/account-contract.js';
import { dispatchEventBestEffort } from '../repositories/webhook-delivery.js';
import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import { capabilityUnavailable } from '../utils/api-contract.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';
import {
  accessTokenApplication,
  bearerToken,
  challengeIdFrom,
  forbidden,
  isFailure,
  isRecord,
  mfaFactorsFromUser,
  mfaSessionFromVerification,
  normalizeEmail,
  normalizeLogoutScope,
  normalizePhone,
  normalizeProfileData,
  normalizeProviderLinkRequest,
  normalizeTotpCode,
  normalizeTotpEnrollment,
  publicMfaEnrollmentPayload,
  publicMfaVerificationPayload,
  readAccountCenterConfig,
  readProviderLinkingCapability,
  resolveProviderLinkingCapability,
  sanitizeAccountCenterConfig,
  userIdFromUser,
  type AccountCenterConfig,
  type AccountResult,
  type ListOperationResult,
  type LogoutScope,
  type MfaOperationResult,
  type ProviderLinkRequest,
  type ProviderLinkingCapability,
} from './account-self-service-config.js';
import {
  auditAccountEvent,
  authorizeIdentityLinkWithGoTrue,
  deleteCurrentUserAccount,
  enrollTotpMfaWithGoTrue,
  getAccountWithGoTrue,
  listOAuthGrantsWithGoTrue,
  logoutWithGoTrue,
  revokeOAuthGrantWithGoTrue,
  unenrollMfaFactorWithGoTrue,
  unlinkIdentityWithGoTrue,
  updateAccountContactWithGoTrue,
  updateAccountProfileWithGoTrue,
  verifyTotpMfaWithGoTrue,
} from './account-self-service-gotrue.js';

export {
  authorizeIdentityLinkWithGoTrue,
  enrollTotpMfaWithGoTrue,
  getAccountWithGoTrue,
  listOAuthGrantsWithGoTrue,
  logoutWithGoTrue,
  readAccountCenterConfig,
  resolveProviderLinkingCapability,
  revokeOAuthGrantWithGoTrue,
  sanitizeAccountCenterConfig,
  unenrollMfaFactorWithGoTrue,
  unlinkIdentityWithGoTrue,
  updateAccountContactWithGoTrue,
  updateAccountProfileWithGoTrue,
  verifyTotpMfaWithGoTrue,
  type AccountCenterConfig,
  type ProviderLinkingCapability,
};

export function createPublicAccountRoutes(options?: {
  getAccount?: (accessToken: string) => Promise<AccountResult>;
  updateProfile?: (accessToken: string, data: Record<string, unknown>) => Promise<AccountResult>;
  updateContact?: (accessToken: string, data: { email?: string; phone?: string }) => Promise<AccountResult>;
  getConfig?: () => Promise<AccountCenterConfig>;
  getProviderLinkingCapability?: () => Promise<ProviderLinkingCapability>;
  listGrants?: (accessToken: string) => Promise<ListOperationResult>;
  revokeGrant?: (accessToken: string, clientId: string) => Promise<MfaOperationResult>;
  authorizeIdentityLink?: (accessToken: string, request: ProviderLinkRequest) => Promise<MfaOperationResult>;
  unlinkIdentity?: (accessToken: string, identityId: string) => Promise<MfaOperationResult>;
  logout?: (accessToken: string, scope: LogoutScope) => Promise<MfaOperationResult>;
  enrollTotpMfa?: (accessToken: string, input: { friendly_name: string; issuer?: string }) => Promise<MfaOperationResult>;
  verifyTotpMfa?: (accessToken: string, factorId: string, input: { code: string; challengeId?: string | null }) => Promise<MfaOperationResult>;
  unenrollMfa?: (accessToken: string, factorId: string) => Promise<MfaOperationResult>;
  resolvePermissions?: (userId: string, orgId?: string, applicationId?: string) => Promise<unknown>;
  deleteAccount?: (userId: string) => Promise<unknown>;
  auditEvent?: (eventType: string, userId: string, details?: Record<string, unknown>) => Promise<void>;
  }) {
  const getAccount = options?.getAccount || getAccountWithGoTrue;
  const updateProfile = options?.updateProfile || updateAccountProfileWithGoTrue;
  const updateContact = options?.updateContact || updateAccountContactWithGoTrue;
  const getPublicConfig = options?.getConfig || readAccountCenterConfig;
  const getProviderLinking = options?.getProviderLinkingCapability || readProviderLinkingCapability;
  const listGrants = options?.listGrants || listOAuthGrantsWithGoTrue;
  const revokeGrant = options?.revokeGrant || revokeOAuthGrantWithGoTrue;
  const authorizeIdentityLink = options?.authorizeIdentityLink || authorizeIdentityLinkWithGoTrue;
  const unlinkIdentity = options?.unlinkIdentity || unlinkIdentityWithGoTrue;
  const logout = options?.logout || logoutWithGoTrue;
  const enrollTotpMfa = options?.enrollTotpMfa || enrollTotpMfaWithGoTrue;
  const verifyTotpMfa = options?.verifyTotpMfa || verifyTotpMfaWithGoTrue;
  const unenrollMfa = options?.unenrollMfa || unenrollMfaFactorWithGoTrue;
  const resolvePermissions = options?.resolvePermissions || ((userId: string, orgId?: string, applicationId?: string) =>
    getSupaCloudAdapter().resolveUserPermissions(userId, orgId, applicationId));
  const deleteAccount = options?.deleteAccount || deleteCurrentUserAccount;
  const auditEvent = options?.auditEvent || auditAccountEvent;

  async function requireAccount(headers: Record<string, string | undefined>, set: { status?: unknown }) {
    const token = bearerToken(headers);
    if (!token) {
      set.status = 401;
      return { ok: false as const, response: { success: false, error: { code: 'missing_token', message: 'Bearer access token is required.' } } };
    }

    const account = await getAccount(token);
    if (!account.ok) {
      set.status = account.status;
      return { ok: false as const, response: { success: false, error: { code: account.code, message: account.message } } };
    }

    const userId = userIdFromUser(account.user);
    if (!userId) {
      set.status = 401;
      return { ok: false as const, response: { success: false, error: { code: 'invalid_token', message: 'The account access token has no user id.' } } };
    }

    return { ok: true as const, token, user: account.user, userId };
  }

  async function requireFeature(
    set: { status?: unknown },
    predicate: (config: AccountCenterConfig) => boolean,
    code: string,
    message: string,
  ) {
    const config = await getPublicConfig();
    const failure = !config.enabled
      ? forbidden('account_center_disabled', 'Account center is disabled.')
      : !predicate(config)
        ? forbidden(code, message)
        : null;
    if (failure) {
      set.status = failure.status;
      return { ok: false as const, response: { success: false, error: { code: failure.code, message: failure.message } } };
    }
    return { ok: true as const, config };
  }

  return defineHttpOperations({ prefix: '/v1/public/account' }, {
    getConfig: defineHttpOperation('GET', '/config', async () => {
      const [config, providerLinking] = await Promise.all([getPublicConfig(), getProviderLinking()]);
      return accountOutput('config', {
        success: true,
        config,
        capabilities: { provider_linking: providerLinking },
      });
    }, accountContract('config', {
      detail: { summary: 'Get public account center configuration', tags: ['Public', 'Account Center'] },
    })),
    getMe: defineHttpOperation('GET', '/me', async ({ headers, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(set, () => true, 'account_center_disabled', 'Account center is disabled.');
      if (!feature.ok) return feature.response;
      readAccountInput('me', request, { headers });
      return accountOutput('me', { success: true, user: account.user });
    }, accountContract('me', {
      detail: { summary: 'Get current account profile with user access token', tags: ['Public', 'Account Center'] },
    })),
    getPermissions: defineHttpOperation('GET', '/permissions', async ({ headers, query, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const applicationId = typeof query["application_id"] === 'string' ? query["application_id"].trim() : '';
      const orgId = typeof query["org_id"] === 'string' ? query["org_id"].trim() : undefined;
      if (!applicationId || applicationId.length > 255) {
        set.status = 400;
        return {
          success: false,
          error: { code: 'application_id_required', message: 'A valid application_id is required.' },
        };
      }
      if (orgId && orgId.length > 255) {
        set.status = 400;
        return {
          success: false,
          error: { code: 'invalid_org_id', message: 'The org_id is too long.' },
        };
      }
      // Cases: ordinary session, matching OAuth client, malformed JWT payload, and cross-client query.
      const tokenApplication = accessTokenApplication(account.token);
      if (!tokenApplication.ok) {
        set.status = tokenApplication.status;
        return { success: false, error: { code: tokenApplication.code, message: tokenApplication.message } };
      }
      if (tokenApplication.clientId && tokenApplication.clientId !== applicationId) {
        set.status = 403;
        return {
          success: false,
          error: {
            code: 'application_context_mismatch',
            message: 'The access token is bound to a different application.',
          },
        };
      }
      const input = readAccountInput('permissions', request, { headers, query });
      const resolved = await resolvePermissions(account.userId, input.query.org_id?.trim() || undefined, input.query.application_id.trim());
      return accountOutput('permissions', {
        ...(isRecord(resolved) ? resolved : { data: resolved }),
        success: true,
        application_id: applicationId,
      });
    }, accountContract('permissions', {
      detail: { summary: 'Resolve current user permissions for one application', tags: ['Public', 'Account Center', 'RBAC'] },
    })),
    patchProfile: defineHttpOperation('PATCH', '/profile', async ({ headers, body, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.profile.edit_mode === 'editable',
        'profile_edit_disabled',
        'Profile editing is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;

      const data = normalizeProfileData(body);
      if (isFailure(data)) {
        set.status = data.status;
        return { success: false, error: { code: data.code, message: data.message } };
      }

      readAccountInput('profile', request, { headers, body });
      const result = await updateProfile(account.token, readAccountNormalization('profile', request, data));
      if (!result.ok) {
        set.status = result.status;
        return { success: false, error: { code: result.code, message: result.message } };
      }
      return accountOutput('profile', { success: true, user: result.user });
    }, accountContract('profile', {
      detail: { summary: 'Update current account profile metadata with user access token', tags: ['Public', 'Account Center'] },
    })),
    patchEmail: defineHttpOperation('PATCH', '/email', async ({ headers, body, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.security.email_change,
        'email_change_disabled',
        'Email change is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      const email = normalizeEmail(body);
      if (isFailure(email)) {
        const failure = email;
        set.status = failure.status;
        return { success: false, error: { code: failure.code, message: failure.message } };
      }
      readAccountInput('email', request, { headers, body });
      const result = await updateContact(account.token, { email });
      if (!result.ok) {
        set.status = result.status;
        return { success: false, error: { code: result.code, message: result.message } };
      }
      await auditEvent('my_account.email.change_requested', account.userId);
      return accountOutput('email', { success: true, user: result.user, status: 'verification_required' });
    }, accountContract('email', {
      detail: { summary: 'Request current account email change with user access token', tags: ['Public', 'Account Center'] },
    })),
    patchPhone: defineHttpOperation('PATCH', '/phone', async ({ headers, body, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.security.phone_change,
        'phone_change_disabled',
        'Phone change is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      const phone = normalizePhone(body);
      if (isFailure(phone)) {
        const failure = phone;
        set.status = failure.status;
        return { success: false, error: { code: failure.code, message: failure.message } };
      }
      readAccountInput('phone', request, { headers, body });
      const result = await updateContact(account.token, { phone });
      if (!result.ok) {
        set.status = result.status;
        return { success: false, error: { code: result.code, message: result.message } };
      }
      await auditEvent('my_account.phone.change_requested', account.userId);
      return accountOutput('phone', { success: true, user: result.user, status: 'verification_required' });
    }, accountContract('phone', {
      detail: { summary: 'Request current account phone change with user access token', tags: ['Public', 'Account Center'] },
    })),
    getSessions: defineHttpOperation('GET', '/sessions', async () => {
      throw capabilityUnavailable('gotrue_user_session_listing');
    }, accountContract('sessions', {
      detail: { hide: true },
    })),
    postSessionsBySessionIdRevoke: defineHttpOperation('POST', '/sessions/:sessionId/revoke', async () => {
      throw capabilityUnavailable('gotrue_user_session_revoke_by_id');
    }, accountContract('revokeSession', {
      detail: { hide: true },
    })),
    getGrants: defineHttpOperation('GET', '/grants', async ({ headers, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.grants.enabled,
        'grants_disabled',
        'Application grants management is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      readAccountInput('grants', request, { headers });
      const grantList = await listGrants(account.token);
      if (!grantList.ok) {
        set.status = grantList.status;
        return { success: false, error: { code: grantList.code, message: grantList.message } };
      }
      return accountOutput('grants', { success: true, items: grantList.items, total: grantList.total });
    }, accountContract('grants', {
      detail: { summary: 'List current account application grants with user access token', tags: ['Public', 'Account Center'] },
    })),
    deleteGrantsByClientId: defineHttpOperation('DELETE', '/grants/:clientId', async ({ headers, params, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.grants.enabled,
        'grants_disabled',
        'Application grants management is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      const input = readAccountInput('revokeGrant', request, { headers, params });
      const grantRevocation = await revokeGrant(account.token, input.params.clientId);
      if (!grantRevocation.ok) {
        set.status = grantRevocation.status;
        return { success: false, error: { code: grantRevocation.code, message: grantRevocation.message } };
      }
      await auditEvent('my_account.grant.revoked', account.userId, { client_id: params.clientId });
      await dispatchEventBestEffort('user.consent_revoked', {
        user_id: account.userId,
        client_id: params.clientId,
      });
      return accountOutput('revokeGrant', { success: true, result: grantRevocation.data });
    }, accountContract('revokeGrant', {
      detail: { summary: 'Revoke current account application grant with user access token', tags: ['Public', 'Account Center'] },
    })),
    getIdentities: defineHttpOperation('GET', '/identities', async ({ headers, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.identities.enabled,
        'identities_disabled',
        'Identity management is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      readAccountInput('identities', request, { headers });
      const items = Array.isArray(account.user["identities"]) ? account.user["identities"] : [];
      return accountOutput('identities', { success: true, items, total: items.length });
    }, accountContract('identities', {
      detail: { summary: 'List current account identities with user access token', tags: ['Public', 'Account Center'] },
    })),
    postIdentitiesAuthorize: defineHttpOperation('POST', '/identities/authorize', async ({ headers, body, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.identities.enabled,
        'identities_disabled',
        'Identity management is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;

      const capability = await getProviderLinking();
      if (!capability.available) {
        set.status = 501;
        return {
          success: false,
          error: {
            code: 'capability_unavailable',
            message: 'Manual provider linking is not enabled in GoTrue.',
            reason_code: capability.reason_code,
          },
        };
      }

      const linkRequest = normalizeProviderLinkRequest(body, capability);
      if (isFailure(linkRequest)) {
        set.status = linkRequest.status;
        return { success: false, error: { code: linkRequest.code, message: linkRequest.message } };
      }

      readAccountInput('authorizeIdentity', request, { headers, body });
      const authorization = await authorizeIdentityLink(account.token, linkRequest);
      if (!authorization.ok) {
        set.status = authorization.status;
        return { success: false, error: { code: authorization.code, message: authorization.message } };
      }
      return accountOutput('authorizeIdentity', { success: true, authorization: authorization.data });
    }, accountContract('authorizeIdentity', {
      detail: { summary: 'Start current account manual identity linking with GoTrue', tags: ['Public', 'Account Center'] },
    })),
    deleteIdentitiesByIdentityId: defineHttpOperation('DELETE', '/identities/:identityId', async ({ headers, params, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.identities.enabled,
        'identities_disabled',
        'Identity management is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      const input = readAccountInput('unlinkIdentity', request, { headers, params });
      const identityUnlink = await unlinkIdentity(account.token, input.params.identityId);
      if (!identityUnlink.ok) {
        set.status = identityUnlink.status;
        return { success: false, error: { code: identityUnlink.code, message: identityUnlink.message } };
      }
      await auditEvent('my_account.identity.unlinked', account.userId, { identity_id: params.identityId });
      return accountOutput('unlinkIdentity', { success: true, result: identityUnlink.data });
    }, accountContract('unlinkIdentity', {
      detail: { summary: 'Unlink current account identity with user access token', tags: ['Public', 'Account Center'] },
    })),
    postLogout: defineHttpOperation('POST', '/logout', async ({ headers, query, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const scope = normalizeLogoutScope(query["scope"]);
      if (typeof scope !== 'string') {
        set.status = scope.status;
        return { success: false, error: { code: scope.code, message: scope.message } };
      }
      readAccountInput('logout', request, { headers, query });
      const logoutOperation = await logout(account.token, scope);
      if (!logoutOperation.ok) {
        set.status = logoutOperation.status;
        return { success: false, error: { code: logoutOperation.code, message: logoutOperation.message } };
      }
      await auditEvent('my_account.logged_out', account.userId, { scope });
      return accountOutput('logout', { success: true, result: logoutOperation.data });
    }, accountContract('logout', {
      detail: { summary: 'Log out the current GoTrue account by scope', tags: ['Public', 'Account Center'] },
    })),
    getPasskeys: defineHttpOperation('GET', '/passkeys', async () => {
      throw capabilityUnavailable('gotrue_passkey_ceremony');
    }, accountContract('passkeys', {
      detail: { hide: true },
    })),
    putPasskeysByPasskeyIdRename: defineHttpOperation('PUT', '/passkeys/:passkeyId/rename', async () => {
      throw capabilityUnavailable('gotrue_passkey_ceremony');
    }, accountContract('renamePasskey', {
      detail: { hide: true },
    })),
    deletePasskeysByPasskeyId: defineHttpOperation('DELETE', '/passkeys/:passkeyId', async () => {
      throw capabilityUnavailable('gotrue_passkey_ceremony');
    }, accountContract('deletePasskey', {
      detail: { hide: true },
    })),
      getMfa: defineHttpOperation('GET', '/mfa', async ({ headers, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.security.mfa,
        'mfa_disabled',
        'MFA management is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      readAccountInput('mfa', request, { headers });
      const items = mfaFactorsFromUser(account.user);
      return accountOutput('mfa', { success: true, items, total: items.length });
      }, accountContract('mfa', {
        detail: { summary: 'List current account MFA factors with user access token', tags: ['Public', 'Account Center'] },
      })),
      postMfaTotpEnroll: defineHttpOperation('POST', '/mfa/totp/enroll', async ({ headers, body, set, request }) => {
        const account = await requireAccount(headers, set);
        if (!account.ok) return account.response;
        const feature = await requireFeature(
          set,
          (config) => config.security.mfa,
          'mfa_disabled',
          'MFA management is disabled for this account center.',
        );
        if (!feature.ok) return feature.response;
        const input = readAccountNormalization('enrollment', request, normalizeTotpEnrollment(body));
        const result = await enrollTotpMfa(account.token, input);
        if (!result.ok) {
          set.status = result.status;
          return { success: false, error: { code: result.code, message: result.message } };
        }
        const enrollment = publicMfaEnrollmentPayload(result.data);
        await auditEvent('my_account.mfa.totp.enrolled', account.userId, { factor_id: enrollment.factor_id || null });
        return accountOutput('enroll', { success: true, enrollment });
      }, accountContract('enroll', {
        detail: { summary: 'Enroll current account TOTP MFA factor with user access token', tags: ['Public', 'Account Center'] },
      })),
      postMfaByFactorIdVerify: defineHttpOperation('POST', '/mfa/:factorId/verify', async ({ headers, params, body, set, request }) => {
        const account = await requireAccount(headers, set);
        if (!account.ok) return account.response;
        const feature = await requireFeature(
          set,
          (config) => config.security.mfa,
          'mfa_disabled',
          'MFA management is disabled for this account center.',
        );
        if (!feature.ok) return feature.response;
        const code = normalizeTotpCode(body);
        if (isFailure(code)) {
          const failure = code;
          set.status = failure.status;
          return { success: false, error: { code: failure.code, message: failure.message } };
        }
        const input = readAccountInput('verify', request, { headers, params, body });
        const result = await verifyTotpMfa(account.token, input.params.factorId, {
          code,
          challengeId: challengeIdFrom(body),
        });
        if (!result.ok) {
          set.status = result.status;
          return { success: false, error: { code: result.code, message: result.message } };
        }
        const upgradedSession = mfaSessionFromVerification(result.data);
        if (!upgradedSession) {
          set.status = 502;
          return {
            success: false,
            error: {
              code: 'mfa_session_invalid',
              message: 'Authentication runtime did not return an upgraded MFA session.',
            },
          };
        }
        await auditEvent('my_account.mfa.totp.verified', account.userId, { factor_id: params.factorId });
        return accountOutput('verify', {
          success: true,
          result: publicMfaVerificationPayload(result.data),
          session: upgradedSession,
          status: 'verified',
        });
      }, accountContract('verify', {
        detail: { summary: 'Verify current account TOTP MFA factor with user access token', tags: ['Public', 'Account Center'] },
      })),
    deleteMfaByFactorId: defineHttpOperation('DELETE', '/mfa/:factorId', async ({ headers, params, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.security.mfa,
        'mfa_disabled',
        'MFA management is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      const input = readAccountInput('unenroll', request, { headers, params });
      const result = await unenrollMfa(account.token, input.params.factorId);
      if (!result.ok) {
        set.status = result.status;
        return { success: false, error: { code: result.code, message: result.message } };
      }
      await auditEvent('my_account.mfa.unenrolled', account.userId, { factor_id: params.factorId });
      return accountOutput('unenroll', { success: true, result: result.data, status: 'unenrolled' });
    }, accountContract('unenroll', {
      detail: { summary: 'Unenroll current account MFA factor with user access token', tags: ['Public', 'Account Center'] },
    })),
    deleteRoot: defineHttpOperation('DELETE', '/', async ({ headers, body, set, request }) => {
      const account = await requireAccount(headers, set);
      if (!account.ok) return account.response;
      const feature = await requireFeature(
        set,
        (config) => config.delete_account.enabled,
        'delete_account_disabled',
        'Account deletion is disabled for this account center.',
      );
      if (!feature.ok) return feature.response;
      const input = isRecord(body) ? body : {};
      if (input["confirmation"] !== 'DELETE') {
        set.status = 400;
        return {
          success: false,
          error: {
            code: 'delete_confirmation_required',
            message: 'Type DELETE to confirm account deletion.',
          },
        };
      }
      readAccountInput('delete', request, { headers, body });
      return accountOutput('delete', { success: true, result: await deleteAccount(account.userId), status: 'deleted' });
    }, accountContract('delete', {
      detail: { summary: 'Delete current account with user access token', tags: ['Public', 'Account Center'] },
    })),
  });
}

export const publicAccountRoutes = createPublicAccountRoutes();
