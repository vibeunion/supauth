#!/usr/bin/env bun
/**
 * Install the SupAuth SupaCloud app artifact into an existing SupaCloud project.
 *
 * The installer is intentionally explicit about migration: SupAuth is a
 * Function-only app, but its overlay schema must exist before the Function is
 * considered installed.
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyAdminSsoAllowlist } from '../packages/auth-server/src/compatibility/admin-sso-verify.js';
import { verifyRbacAgainstDatabase } from '../packages/auth-server/src/compatibility/rbac-verify.js';
import { HOSTED_MIGRATIONS } from '../packages/auth-server/src/db/migrations/index.js';
import { definedStringOptions } from './cli-options.js';
import { allowlistRedactionSecrets, redact, SupacloudClient } from './supacloud-installer/client.js';
import {
  readManifest,
  requireConfig,
  resolveConfig,
  supauthFunctionRuntimeSecrets,
  userManagedProjectSecrets,
  validatedDeployArtifactPaths,
} from './supacloud-installer/config.js';
import {
  configureGatewayRoutes,
  deployFunction,
  functionBundleFiles,
  gatewayRouteDetail,
  runSupacloudMigration,
} from './supacloud-installer/deploy.js';
import {
  ADMIN_SSO_ENV,
  type InstallStep,
  type InstallSupacloudAppOptions,
  type SupacloudInstallResult,
} from './supacloud-installer/types.js';
import {
  adminSsoAal2PolicyInstallStep,
  adminSsoAllowlistInstallStep,
  adminSsoOAuthClientInstallStep,
  authSiteUrlInstallStep,
  directFunctionProbe,
  rbacMigrationVerificationErrors,
  verifyAdminSsoOAuthClient,
} from './supacloud-installer/verify.js';
import { verifySupacloudAppArtifact } from './verify-supacloud-app-artifact.js';

export { SupacloudClient, type InstallStep, type InstallSupacloudAppOptions, type SupacloudInstallResult };

export async function installSupacloudApp(options: InstallSupacloudAppOptions = {}): Promise<SupacloudInstallResult> {
  const config = resolveConfig(options);
  const fetchImpl = options.fetchImpl || fetch;
  const migrationVerifier = options.migrationVerifier || verifyRbacAgainstDatabase;
  const adminSsoAllowlistVerifier = options.adminSsoAllowlistVerifier || verifyAdminSsoAllowlist;
  const adminSsoOAuthClientVerifier = options.adminSsoOAuthClientVerifier || verifyAdminSsoOAuthClient;
  const steps: InstallStep[] = [];
  const warnings: string[] = [];
  const manifest = readManifest(config.root, config.artifactDir, config.manifestPath);
  const artifactPaths = validatedDeployArtifactPaths(config.root, manifest);

  const offline = verifySupacloudAppArtifact({
    root: config.root,
    artifactDir: config.artifactDir,
    ...definedStringOptions({ manifestPath: config.manifestPath }),
  });
  steps.push({ name: 'artifact-verification', status: 'done', detail: offline.ok ? 'ok' : 'failed' });
  if (!offline.ok) {
    throw new Error(`SupaCloud app artifact verification failed: ${offline.errors.join('; ')}`);
  }

  requireConfig(config);
  const bundleFiles = functionBundleFiles(
    artifactPaths.functionBundlePath,
    artifactPaths.adminStaticDirPath,
  );
  const clientSecrets = [
    config.token,
    config.bffSigningSecret,
    ...allowlistRedactionSecrets([
      config.adminSsoAllowedEmails,
      config.adminSsoAllowedDomains,
    ]),
  ];
  const client = new SupacloudClient(config.supacloudApiUrl, config.token, fetchImpl, clientSecrets);
  const gatewayClient = config.gatewayAdminToken
    ? new SupacloudClient(
      config.supacloudApiUrl,
      config.gatewayAdminToken,
      fetchImpl,
      [config.gatewayAdminToken, ...clientSecrets],
    )
    : null;

  if (options.skipMigration) {
    steps.push({ name: 'migration', status: 'skipped', detail: 'skipMigration=true' });
  } else if (config.dryRun) {
    steps.push({
      name: 'migration',
      status: 'planned',
      detail: `${HOSTED_MIGRATIONS.length} versioned supauth overlay migrations via SupaCloud Management API`,
    });
  } else {
    for (const migration of HOSTED_MIGRATIONS) {
      await runSupacloudMigration(client, config.projectRef, migration.name, migration.sql);
    }
    steps.push({
      name: 'migration',
      status: 'done',
      detail: `${HOSTED_MIGRATIONS.length} versioned overlay migrations via SupaCloud Management API`,
    });
  }

  if (options.skipMigration) {
    steps.push({ name: 'migration-verification', status: 'skipped', detail: 'skipMigration=true' });
  } else if (options.skipMigrationVerify) {
    steps.push({ name: 'migration-verification', status: 'skipped', detail: 'skipMigrationVerify=true' });
  } else if (config.dryRun) {
    steps.push({ name: 'migration-verification', status: 'planned', detail: 'RBAC helpers, grants, retired webhook tables, and unsafe RLS policies' });
  } else {
    const verification = await migrationVerifier(config.databaseUrl);
    const errors = rbacMigrationVerificationErrors(verification);
    if (errors.length > 0) {
      throw new Error(`SupaCloud overlay migration verification failed: ${errors.join('; ')}`);
    }
    steps.push({ name: 'migration-verification', status: 'done', detail: 'RBAC helpers, grants, retired webhook tables, and RLS policies passed' });
  }

  steps.push(await adminSsoAllowlistInstallStep(config, adminSsoAllowlistVerifier));
  steps.push(await adminSsoOAuthClientInstallStep(config, client, fetchImpl, adminSsoOAuthClientVerifier));
  steps.push(adminSsoAal2PolicyInstallStep(config));
  steps.push(await authSiteUrlInstallStep(config, client));

  if (options.skipSecrets) {
    steps.push({ name: 'runtime-env', status: 'skipped', detail: 'skipSecrets=true' });
  } else if (config.dryRun) {
    steps.push({ name: 'runtime-env', status: 'planned', detail: 'SupAuth Function runtime variables and project CORS' });
  } else {
    await client.request(`/v1/projects/${config.projectRef}/functions/supauth/secrets`, {
      method: 'POST',
      body: JSON.stringify(supauthFunctionRuntimeSecrets(config)),
    });
    const projectSecrets = userManagedProjectSecrets(config);
    if (projectSecrets.length > 0) {
      await client.request(`/v1/projects/${config.projectRef}/secrets`, {
        method: 'POST',
        body: JSON.stringify(projectSecrets),
      });
    }
    steps.push({ name: 'runtime-env', status: 'done', detail: 'SupAuth Function runtime variables and project CORS' });
  }

  if (options.skipFunctionDeploy) {
    steps.push({ name: 'function-deploy', status: 'skipped', detail: 'skipFunctionDeploy=true' });
  } else if (config.dryRun) {
    steps.push({ name: 'function-deploy', status: 'planned', detail: 'supauth verify_jwt=false' });
  } else {
    await deployFunction({ client, projectRef: config.projectRef, files: bundleFiles });
    steps.push({ name: 'function-deploy', status: 'done', detail: 'supauth multi-file bundle verify_jwt=false' });
  }

  if (!config.baseUrl) {
    steps.push({ name: 'gateway-routes', status: 'skipped', detail: 'SUPAUTH_PUBLIC_URL is not set' });
    warnings.push('Gateway hosted routes were not configured because SUPAUTH_PUBLIC_URL or SUPAUTH_INSTALLED_BASE_URL is missing.');
  } else if (!gatewayClient) {
    steps.push({ name: 'gateway-routes', status: 'skipped', detail: 'SUPACLOUD_GATEWAY_ADMIN_TOKEN is not set' });
    warnings.push('Gateway hosted routes were not configured because an admin-scoped SupaCloud token is required.');
  } else if (config.dryRun) {
    steps.push({ name: 'gateway-routes', status: 'planned', detail: gatewayRouteDetail(config) });
  } else {
    await configureGatewayRoutes({
      client: gatewayClient,
      projectRef: config.projectRef,
      baseUrl: config.baseUrl,
      runtimeUrl: config.runtimeUrl,
      apiUrl: config.apiUrl,
      corsOrigins: config.corsOrigins,
      inheritExistingCors: !config.corsOriginsExplicit,
      edgeRuntimeUpstream: config.edgeRuntimeUpstream,
    });
    steps.push({ name: 'gateway-routes', status: 'done', detail: gatewayRouteDetail(config) });
  }

  let probe: SupacloudInstallResult['directFunctionProbe'];
  if (options.skipDirectVerify) {
    steps.push({ name: 'direct-function-probe', status: 'skipped', detail: 'skipDirectVerify=true' });
  } else if (config.dryRun) {
    steps.push({ name: 'direct-function-probe', status: 'planned', detail: '/functions/v1/supauth/api/v1/health' });
  } else {
    probe = await directFunctionProbe(config.runtimeUrl, fetchImpl);
    steps.push({
      name: 'direct-function-probe',
      status: probe.ok ? 'done' : 'skipped',
      detail: `status=${probe.status}`,
    });
    if (!probe.ok) warnings.push(`Direct SupaCloud Function probe did not pass: status=${probe.status}`);
  }

  if (!config.baseUrl || !gatewayClient) {
    warnings.push('Gateway hosted routes (/api/*, /oauth/*, /account*, /claim*) still require SupaCloud route binding before installed-app verifier can pass.');
  }
  return {
    ok: !probe || probe.ok,
    dryRun: config.dryRun,
    artifactOk: true,
    projectRef: config.projectRef,
    supacloudApiUrl: config.supacloudApiUrl,
    runtimeUrl: config.runtimeUrl,
    functionSlug: 'supauth',
    steps,
    ...(probe === undefined ? {} : { directFunctionProbe: probe }),
    warnings,
  };
}

function option(name: string) {
  const index = Bun.argv.indexOf(`--${name}`);
  return index >= 0 ? Bun.argv[index + 1] : undefined;
}

function hasFlag(name: string) {
  return Bun.argv.includes(`--${name}`);
}

if (import.meta.main) {
  try {
    const output = option('output');
    const result = await installSupacloudApp({
      ...definedStringOptions({
        artifactDir: option('artifact-dir'),
        manifestPath: option('manifest'),
        envFile: option('env-file'),
        supacloudApiUrl: option('supacloud-api-url'),
        functionApiUrl: option('function-api-url'),
        projectRef: option('project-ref'),
        token: option('token'),
        bffSigningSecret: option('bff-signing-secret'),
        gatewayAdminToken: option('gateway-admin-token'),
        runtimeUrl: option('runtime-url'),
        runtimeInternalUrl: option('runtime-internal-url'),
        oauthAuthorizationProjectRef: option('oauth-authorization-project-ref'),
        baseUrl: option('base-url'),
        siteUrl: option('site-url'),
        apiUrl: option('api-url'),
        corsOrigins: option('cors-origins'),
        edgeRuntimeUpstream: option('edge-runtime-upstream'),
        databaseUrl: option('database-url'),
        functionDatabaseUrl: option('function-database-url'),
        adminSsoIssuer: option('admin-sso-issuer'),
        adminSsoClientId: option('admin-sso-client-id'),
        adminSsoJwksUri: option('admin-sso-jwks-uri'),
        adminSsoAudience: option('admin-sso-audience'),
        adminSsoRedirectUri: option('admin-sso-redirect-uri'),
        adminSsoPostLogoutRedirectUri: option('admin-sso-post-logout-redirect-uri'),
        adminSsoRequireAal2: option('admin-sso-require-aal2'),
        adminSsoAllowedEmails: option('admin-sso-allowed-emails'),
        adminSsoAllowedDomains: option('admin-sso-allowed-domains'),
      }),
      dryRun: hasFlag('dry-run'),
      skipMigration: hasFlag('skip-migration'),
      skipMigrationVerify: hasFlag('skip-migration-verify'),
      skipSecrets: hasFlag('skip-secrets'),
      skipFunctionDeploy: hasFlag('skip-function-deploy'),
      skipDirectVerify: hasFlag('skip-direct-verify'),
    });

    const json = `${JSON.stringify(result, null, 2)}\n`;
    if (output) {
      const path = resolve(output);
      writeFileSync(path, json);
      console.log(`SupAuth SupaCloud install summary written to ${path}`);
    } else {
      console.log(json);
    }

    if (!result.ok) process.exit(1);
  } catch (error) {
    const allowlistSecrets = allowlistRedactionSecrets([
      option('admin-sso-allowed-emails'),
      option('admin-sso-allowed-domains'),
      process.env[ADMIN_SSO_ENV.allowedEmails],
      process.env[ADMIN_SSO_ENV.allowedDomains],
    ]);
    const secrets = [
      option('token'),
      option('bff-signing-secret'),
      option('database-url'),
      option('function-database-url'),
      ...allowlistSecrets,
      process.env["SUPACLOUD_API_TOKEN"],
      process.env["SUPACLOUD_MASTER_TOKEN"],
      process.env["SUPACLOUD_INTERNAL_TOKEN"],
      process.env["SUPAOAUTH_BFF_SIGNING_SECRET"],
      process.env["SUPACLOUD_GATEWAY_ADMIN_TOKEN"],
      process.env["SUPACLOUD_ADMIN_TOKEN"],
      process.env["SUPABASE_SERVICE_ROLE_KEY"],
      process.env["SUPACLOUD_DATABASE_URL"],
      process.env["DATABASE_URL"],
    ].filter((value): value is string => Boolean(value));
    const message = error instanceof Error ? error.message : String(error);
    console.error(redact(message, secrets));
    process.exit(1);
  }
}
