import { parseAdminSsoRequireAal2 } from '../../packages/auth-server/src/auth/admin-sso-aal2-policy.js';
import type { RbacDbVerification } from '../../packages/auth-server/src/compatibility/rbac-verify.js';
import { isUnknownArray, requireRecord } from '../tooling-values.js';
import { csvEntries, responseRecord, type SupacloudClient } from './client.js';
import {
  adminSsoRedirectUri,
  configuredAdminAllowlistCount,
  stripTrailingSlash,
  supacloudProjectBaseUrl,
} from './config.js';
import type {
  AdminSsoAllowlistVerifier,
  AdminSsoOAuthClientVerificationInput,
  AdminSsoOAuthClientVerifier,
  FetchImpl,
  InstallStep,
  ResolvedInstallConfig,
} from './types.js';

export function rbacMigrationVerificationErrors(result: RbacDbVerification) {
  const errors: string[] = [];
  if (!result.reachable) {
    errors.push(
      result.error
        ? `database unreachable: ${result.error}`
        : 'database unreachable',
    );
    return errors;
  }
  if (!result.authorizeExists) errors.push('supaoauth.authorize() is missing');
  if (!result.hasPermissionExists)
    errors.push('supaoauth.has_permission() is missing');
  if (!result.hasOrgPermissionExists)
    errors.push('supaoauth.has_org_permission() is missing');
  if (!result.currentProjectClaimsExists)
    errors.push('supaoauth.current_project_claims() is missing');
  if (!result.currentPermissionClaimsExists)
    errors.push('supaoauth.current_permission_claims(UUID) is missing');
  if (!result.authorizeGranted)
    errors.push(
      'authenticated lacks EXECUTE on supaoauth.authorize(TEXT, UUID)',
    );
  if (!result.hasPermissionGranted)
    errors.push(
      'authenticated lacks EXECUTE on supaoauth.has_permission(TEXT, UUID)',
    );
  if (!result.hasOrgPermissionGranted)
    errors.push(
      'authenticated lacks EXECUTE on supaoauth.has_org_permission(UUID, TEXT)',
    );
  if (!result.currentProjectClaimsGranted)
    errors.push(
      'authenticated lacks EXECUTE on supaoauth.current_project_claims()',
    );
  if (!result.currentPermissionClaimsGranted)
    errors.push(
      'authenticated lacks EXECUTE on supaoauth.current_permission_claims(UUID)',
    );
  if (!result.currentPermissionClaimsPublicRevoked)
    errors.push('PUBLIC can execute supaoauth.current_permission_claims(UUID)');
  if (!result.currentPermissionClaimsAnonRevoked)
    errors.push('anon can execute supaoauth.current_permission_claims(UUID)');
  if (!result.currentPermissionClaimsSecurityDefiner)
    errors.push(
      'supaoauth.current_permission_claims(UUID) is not SECURITY DEFINER',
    );
  if (!result.currentPermissionClaimsSearchPathHardened)
    errors.push(
      'supaoauth.current_permission_claims(UUID) search_path is not empty',
    );
  if (!result.legacyWebhookDeliveriesAbsent) {
    errors.push(
      'reason_code=legacy_webhook_table_present: supaoauth.webhook_deliveries must be retired; recreate and rotate webhooks in SupaCloud Secret Manager first',
    );
  }
  if (!result.legacyWebhooksAbsent) {
    errors.push(
      'reason_code=legacy_webhook_table_present: supaoauth.webhooks must be retired; recreate and rotate webhooks in SupaCloud Secret Manager first',
    );
  }
  const unsafePolicyCount = result.unsafePolicies?.length ?? 0;
  if (unsafePolicyCount > 0)
    errors.push(
      `${unsafePolicyCount} RLS policy/policies still use JWT role claim for business authorization`,
    );
  return errors;
}

export async function directFunctionProbe(
  runtimeUrl: string,
  fetchImpl: FetchImpl,
) {
  const url = `${supacloudProjectBaseUrl(runtimeUrl)}/functions/v1/supauth/api/v1/health`;
  const response = await fetchImpl(url, { method: 'GET' });
  return {
    url,
    status: response.status,
    ok: response.status >= 200 && response.status < 300,
  };
}

export async function adminSsoAllowlistInstallStep(
  config: ResolvedInstallConfig,
  verifier: AdminSsoAllowlistVerifier,
): Promise<InstallStep> {
  const environmentEmailCount = configuredAdminAllowlistCount(config);
  const environmentDomainCount = csvEntries(
    config.adminSsoAllowedDomains,
  ).length;
  if (environmentDomainCount > 0) {
    throw new Error(
      'Admin SSO installation forbids ADMIN_SSO_ALLOWED_DOMAINS; authorize exact administrator emails only',
    );
  }
  if (config.dryRun)
    return {
      name: 'admin-sso-allowlist-verification',
      status: 'planned',
      detail:
        'exact database/environment email count > 0 and legacy domain count = 0',
    };
  const dbAllowlist = await verifier(config.databaseUrl);
  if (dbAllowlist.domainCount > 0) {
    throw new Error(
      'Admin SSO installation forbids database domain allowlists; authorize exact administrator emails only',
    );
  }
  if (dbAllowlist.emailCount + environmentEmailCount === 0) {
    throw new Error(
      'Admin SSO installation requires at least one exact administrator email in the database or ADMIN_SSO_ALLOWED_EMAILS',
    );
  }
  return {
    name: 'admin-sso-allowlist-verification',
    status: 'done',
    detail: `database email/domain counts=${dbAllowlist.emailCount}/${dbAllowlist.domainCount}; exact environment email configured=${environmentEmailCount > 0}`,
  };
}

function hasExactStringSet(candidate: unknown, expected: string[]) {
  if (
    !isUnknownArray(candidate) ||
    !candidate.every((entry) => typeof entry === 'string')
  )
    return false;
  const actualStrings = [...candidate].sort();
  const expectedStrings = [...expected].sort();
  return (
    actualStrings.length === expectedStrings.length &&
    actualStrings.every((entry, index) => entry === expectedStrings[index])
  );
}

function assertAdminOAuthClient(
  oauthClient: Record<string, unknown>,
  input: AdminSsoOAuthClientVerificationInput,
) {
  if (oauthClient['client_id'] !== input.clientId)
    throw new Error(
      'Admin OAuth client read-back returned a different client_id',
    );
  if (oauthClient['client_type'] !== 'public')
    throw new Error('Admin OAuth client must have client_type=public');
  if (oauthClient['token_endpoint_auth_method'] !== 'none') {
    throw new Error(
      'Admin OAuth client must have token_endpoint_auth_method=none',
    );
  }
  if (!hasExactStringSet(oauthClient['redirect_uris'], [input.redirectUri])) {
    throw new Error(
      'Admin OAuth client must have exactly the configured Admin redirect URI',
    );
  }
  if (
    !hasExactStringSet(oauthClient['grant_types'], [
      'authorization_code',
      'refresh_token',
    ])
  ) {
    throw new Error(
      'Admin OAuth client grant_types must contain only authorization_code and refresh_token',
    );
  }
}

async function assertIssuerSupportsPkceS256(
  input: AdminSsoOAuthClientVerificationInput,
) {
  const issuerMetadataResponse = await input.fetchIssuerMetadata();
  if (!issuerMetadataResponse.ok) {
    throw new Error(
      `Admin SSO issuer metadata request failed with ${issuerMetadataResponse.status}`,
    );
  }
  const issuerMetadata = await responseRecord(
    issuerMetadataResponse,
    'Admin SSO issuer metadata returned an invalid response',
  );
  if (
    !isUnknownArray(issuerMetadata['code_challenge_methods_supported']) ||
    !issuerMetadata['code_challenge_methods_supported'].includes('S256')
  ) {
    throw new Error('Admin SSO issuer metadata must advertise PKCE S256');
  }
}

export async function verifyAdminSsoOAuthClient(
  input: AdminSsoOAuthClientVerificationInput,
): Promise<void> {
  const path = `/v1/projects/${encodeURIComponent(input.authorityProjectRef)}/auth/oauth-clients/${encodeURIComponent(input.clientId)}`;
  const response = await input.request(path);
  const oauthClient = await responseRecord(
    response,
    'Admin OAuth client read-back returned an invalid response',
  );
  assertAdminOAuthClient(oauthClient, input);
  await assertIssuerSupportsPkceS256(input);
}

export async function adminSsoOAuthClientInstallStep(
  config: ResolvedInstallConfig,
  client: SupacloudClient,
  fetchImpl: FetchImpl,
  verifier: AdminSsoOAuthClientVerifier,
): Promise<InstallStep> {
  const authorityProjectRef =
    config.oauthAuthorizationProjectRef || config.projectRef;
  if (config.dryRun)
    return {
      name: 'admin-sso-oauth-client-verification',
      status: 'planned',
      detail:
        'management API read-back of the dedicated public Admin OAuth client',
    };
  await verifier({
    authorityProjectRef,
    clientId: config.adminSsoClientId,
    redirectUri: adminSsoRedirectUri(config),
    request: (path) => client.request(path),
    fetchIssuerMetadata: () =>
      fetchImpl(`${config.adminSsoIssuer}/.well-known/openid-configuration`),
  });
  return {
    name: 'admin-sso-oauth-client-verification',
    status: 'done',
    detail:
      'public client, no token endpoint authentication, exact redirect, authorization_code + refresh_token',
  };
}

export function adminSsoAal2PolicyInstallStep(
  config: ResolvedInstallConfig,
): InstallStep {
  const enabled = parseAdminSsoRequireAal2(config.adminSsoRequireAal2);
  return {
    name: 'admin-sso-aal2-policy',
    status: config.dryRun ? 'planned' : 'done',
    detail: enabled
      ? 'AAL2 enforcement enabled by ADMIN_SSO_REQUIRE_AAL2=true'
      : 'AAL2 enforcement disabled; only the explicit value true enables it',
  };
}

const PLACEHOLDER_SITE_URLS = new Set(['https://your-app.com']);

function normalizedSiteUrl(siteUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(siteUrl);
  } catch {
    throw new Error(
      'SUPAUTH_SITE_URL must be an absolute HTTPS URL without credentials',
    );
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error(
      'SUPAUTH_SITE_URL must be an absolute HTTPS URL without credentials',
    );
  }
  return stripTrailingSlash(siteUrl);
}

function plannedAuthSiteUrlStep(
  config: ResolvedInstallConfig,
  desiredSiteUrl: string,
): InstallStep {
  return {
    name: 'auth-site-url-convergence',
    status: 'planned',
    detail: config.siteUrl
      ? `set explicit site_url=${desiredSiteUrl} and verify read-back`
      : `replace an empty or placeholder site_url with ${desiredSiteUrl} and verify read-back`,
  };
}

interface AuthConfigPaths {
  active: string;
  readonly legacy: string;
}

function authConfigPaths(projectRef: string): AuthConfigPaths {
  return {
    active: `/v1/projects/${projectRef}/auth/config`,
    legacy: `/v1/projects/${projectRef}/config/auth`,
  };
}

async function requestAuthConfig(
  client: SupacloudClient,
  paths: AuthConfigPaths,
  init: RequestInit = {},
): Promise<Response> {
  if (paths.active === paths.legacy) {
    return client.request(paths.legacy, init);
  }
  const response = await client.request(paths.active, {
    ...init,
    okStatuses: [404],
  });
  if (response.status !== 404) {
    return response;
  }
  // 兼容尚未切换到 /auth/config 的旧版控制面；仅在明确 404 时回退旧路径。
  await response.text().catch(() => '');
  paths.active = paths.legacy;
  return client.request(paths.legacy, init);
}

async function readAuthSiteUrl(
  client: SupacloudClient,
  paths: AuthConfigPaths,
): Promise<string> {
  const response = await requestAuthConfig(client, paths);
  const authConfig = requireRecord(
    await response.json(),
    'SupaCloud auth config',
  );
  const rawSiteUrl = authConfig['site_url'];
  if (
    rawSiteUrl !== undefined &&
    rawSiteUrl !== null &&
    typeof rawSiteUrl !== 'string'
  ) {
    throw new Error('SupaCloud auth config returned a non-string site_url');
  }
  return stripTrailingSlash(
    typeof rawSiteUrl === 'string' ? rawSiteUrl.trim() : '',
  );
}

async function writeAndVerifyAuthSiteUrl(
  client: SupacloudClient,
  paths: AuthConfigPaths,
  desiredSiteUrl: string,
): Promise<void> {
  await requestAuthConfig(client, paths, {
    method: 'PATCH',
    body: JSON.stringify({ site_url: desiredSiteUrl }),
  });
  if ((await readAuthSiteUrl(client, paths)) !== desiredSiteUrl) {
    throw new Error(
      'SupaCloud auth site_url read-back did not match the requested value',
    );
  }
}

export async function authSiteUrlInstallStep(
  config: ResolvedInstallConfig,
  client: SupacloudClient,
): Promise<InstallStep> {
  const requestedSiteUrl = config.siteUrl || config.baseUrl;
  if (!requestedSiteUrl) {
    return {
      name: 'auth-site-url-convergence',
      status: 'skipped',
      detail: 'SUPAUTH_SITE_URL and SUPAUTH_PUBLIC_URL are not set',
    };
  }
  const desiredSiteUrl = normalizedSiteUrl(requestedSiteUrl);
  if (config.dryRun) return plannedAuthSiteUrlStep(config, desiredSiteUrl);

  const paths = authConfigPaths(config.projectRef);
  const currentSiteUrl = await readAuthSiteUrl(client, paths);
  const shouldReplace =
    Boolean(config.siteUrl) ||
    !currentSiteUrl ||
    PLACEHOLDER_SITE_URLS.has(currentSiteUrl);
  if (!shouldReplace) {
    return {
      name: 'auth-site-url-convergence',
      status: 'done',
      detail: `preserved existing site_url=${currentSiteUrl}`,
    };
  }
  await writeAndVerifyAuthSiteUrl(client, paths, desiredSiteUrl);
  return {
    name: 'auth-site-url-convergence',
    status: 'done',
    detail: `site_url=${desiredSiteUrl} verified`,
  };
}
