import type { RbacDbVerification } from '../../packages/auth-server/src/compatibility/rbac-verify.js';
import type { AdminSsoAllowlistVerification } from '../../packages/auth-server/src/compatibility/admin-sso-verify.js';

export type FetchImpl = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export type MigrationVerifier = (databaseUrl: string) => Promise<RbacDbVerification>;
export type AdminSsoAllowlistVerifier = (databaseUrl: string) => Promise<AdminSsoAllowlistVerification>;
export type AdminSsoOAuthClientVerifier = (input: AdminSsoOAuthClientVerificationInput) => Promise<void>;
export type SleepImpl = (ms: number) => Promise<void>;

export interface AdminSsoOAuthClientVerificationInput {
  authorityProjectRef: string;
  clientId: string;
  redirectUri: string;
  request: (path: string) => Promise<Response>;
  fetchIssuerMetadata: () => Promise<Response>;
}

export const ADMIN_SSO_ENV = {
  issuer: 'ADMIN_SSO_ISSUER',
  clientId: 'ADMIN_SSO_CLIENT_ID',
  jwksUri: 'ADMIN_SSO_JWKS_URI',
  audience: 'ADMIN_SSO_AUDIENCE',
  redirectUri: 'ADMIN_SSO_REDIRECT_URI',
  postLogoutRedirectUri: 'ADMIN_SSO_POST_LOGOUT_REDIRECT_URI',
  requireAal2: 'ADMIN_SSO_REQUIRE_AAL2',
  allowedEmails: 'ADMIN_SSO_ALLOWED_EMAILS',
  allowedDomains: 'ADMIN_SSO_ALLOWED_DOMAINS',
} as const;

export type StepStatus = 'done' | 'planned' | 'skipped';

export interface InstallStep {
  name: string;
  status: StepStatus;
  detail?: string;
}

export interface SupacloudInstallResult {
  ok: boolean;
  dryRun: boolean;
  artifactOk: boolean;
  projectRef: string;
  supacloudApiUrl: string;
  runtimeUrl: string;
  functionSlug: string;
  steps: InstallStep[];
  directFunctionProbe?: {
    url: string;
    status: number;
    ok: boolean;
  };
  warnings: string[];
}

export interface InstallSupacloudAppOptions {
  root?: string;
  artifactDir?: string;
  manifestPath?: string;
  envFile?: string;
  supacloudApiUrl?: string;
  functionApiUrl?: string;
  projectRef?: string;
  token?: string;
  bffSigningSecret?: string;
  gatewayAdminToken?: string;
  runtimeUrl?: string;
  runtimeInternalUrl?: string;
  oauthAuthorizationProjectRef?: string;
  baseUrl?: string;
  siteUrl?: string;
  apiUrl?: string;
  corsOrigins?: string | string[];
  edgeRuntimeUpstream?: string;
  databaseUrl?: string;
  functionDatabaseUrl?: string;
  runtimeMode?: string;
  adminSsoIssuer?: string;
  adminSsoClientId?: string;
  adminSsoJwksUri?: string;
  adminSsoAudience?: string;
  adminSsoRedirectUri?: string;
  adminSsoPostLogoutRedirectUri?: string;
  adminSsoRequireAal2?: string;
  adminSsoAllowedEmails?: string;
  adminSsoAllowedDomains?: string;
  dryRun?: boolean;
  skipMigration?: boolean;
  skipMigrationVerify?: boolean;
  skipSecrets?: boolean;
  skipFunctionDeploy?: boolean;
  skipDirectVerify?: boolean;
  fetchImpl?: FetchImpl;
  migrationVerifier?: MigrationVerifier;
  adminSsoAllowlistVerifier?: AdminSsoAllowlistVerifier;
  adminSsoOAuthClientVerifier?: AdminSsoOAuthClientVerifier;
}

export interface ResolvedInstallConfig {
  root: string;
  artifactDir: string;
  manifestPath?: string;
  supacloudApiUrl: string;
  functionApiUrl: string;
  projectRef: string;
  token: string;
  bffSigningSecret: string;
  gatewayAdminToken: string;
  runtimeUrl: string;
  runtimeInternalUrl: string;
  oauthAuthorizationProjectRef: string;
  baseUrl: string;
  siteUrl: string;
  apiUrl: string;
  corsOrigins: string[];
  corsOriginsExplicit: boolean;
  edgeRuntimeUpstream: string;
  databaseUrl: string;
  functionDatabaseUrl: string;
  runtimeMode: string;
  adminSsoIssuer: string;
  adminSsoClientId: string;
  adminSsoJwksUri: string;
  adminSsoAudience: string;
  adminSsoRedirectUri: string;
  adminSsoPostLogoutRedirectUri: string;
  adminSsoRequireAal2: string;
  adminSsoAllowedEmails: string;
  adminSsoAllowedDomains: string;
  dryRun: boolean;
}
