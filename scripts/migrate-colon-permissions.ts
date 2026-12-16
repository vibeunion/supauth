#!/usr/bin/env bun
import {
  migrateColonPermissions,
  type CatalogRegistrationInput,
  type MigrationTransport,
  type RoleMigrationInput,
} from './migrate-colon-permissions-core.js';
import { isRecord, parseJson } from './tooling-values.js';

const REQUEST_TIMEOUT_MS = 15_000;

export interface CatalogClientOptions {
  baseUrl: string;
  token: string;
  projectRef: string;
}

export interface HttpTransportOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
  catalog?: CatalogClientOptions;
}

function requiredOption(value: string, name: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${name} is required.`);
  return trimmed;
}

function normalizeBaseUrl(value: string, name: string): string {
  const trimmed = requiredOption(value, name).replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  const local = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) {
    throw new Error(`${name} must use HTTPS (HTTP is allowed only for localhost tests).`);
  }
  return trimmed;
}

function errorMessageFromBody(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  const message = body['message'];
  return typeof message === 'string' && message.trim() ? message.trim() : undefined;
}

async function requestJson(
  fetchImpl: typeof fetch,
  baseUrl: string,
  token: string,
  stage: string,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`${stage} failed before receiving a response: ${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await response.text();
  let body: unknown = null;
  if (text.trim()) {
    try {
      body = parseJson(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok) {
    const detail = errorMessageFromBody(body);
    throw new Error(`${stage} failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}.`);
  }
  return { status: response.status, body };
}

function listItems(body: unknown, stage: string): unknown[] {
  if (!isRecord(body) || !Array.isArray(body['items'])) {
    throw new Error(`${stage} response must contain an items array.`);
  }
  return body['items'];
}

async function rolePermissions(
  fetchImpl: typeof fetch,
  baseUrl: string,
  token: string,
  role: Record<string, unknown>,
): Promise<unknown[]> {
  if (Array.isArray(role['permissions'])) return role['permissions'];
  const roleId = role['id'];
  if (typeof roleId !== 'string' || !roleId) {
    throw new Error('Role response is missing a string id.');
  }
  const response = await requestJson(
    fetchImpl,
    baseUrl,
    token,
    `List permissions for role ${roleId}`,
    `/v1/roles/${encodeURIComponent(roleId)}/permissions`,
  );
  return listItems(response.body, `List permissions for role ${roleId}`);
}

export function createHttpMigrationTransport(options: HttpTransportOptions): MigrationTransport {
  const baseUrl = normalizeBaseUrl(options.baseUrl, 'SUPAOAUTH_BASE_URL');
  const token = requiredOption(options.token, 'SUPAOAUTH_ADMIN_TOKEN');
  const fetchImpl = options.fetchImpl ?? fetch;
  const catalog = options.catalog
    ? {
      baseUrl: normalizeBaseUrl(options.catalog.baseUrl, 'SUPACLOUD_API_URL'),
      token: requiredOption(options.catalog.token, 'SUPACLOUD_API_TOKEN'),
      projectRef: requiredOption(options.catalog.projectRef, 'SUPACLOUD_PROJECT_REF'),
    }
    : undefined;

  async function listRoles(): Promise<RoleMigrationInput[]> {
    const response = await requestJson(fetchImpl, baseUrl, token, 'List roles', '/v1/roles');
    const roles: RoleMigrationInput[] = [];
    for (const raw of listItems(response.body, 'List roles')) {
      if (!isRecord(raw) || typeof raw['id'] !== 'string' || typeof raw['name'] !== 'string') {
        throw new Error('Role response must contain string id and name.');
      }
      roles.push({
        id: raw['id'],
        name: raw['name'],
        permissions: await rolePermissions(fetchImpl, baseUrl, token, raw),
      });
    }
    return roles;
  }

  const transport: MigrationTransport = {
    listRoles,
    async createRolePermission(roleId: string, name: string) {
      await requestJson(
        fetchImpl,
        baseUrl,
        token,
        `Create permission ${name} for role ${roleId}`,
        `/v1/roles/${encodeURIComponent(roleId)}/permissions`,
        { method: 'POST', body: JSON.stringify({ name }) },
      );
    },
    async deleteRolePermission(roleId: string, permissionId: string) {
      await requestJson(
        fetchImpl,
        baseUrl,
        token,
        `Delete permission ${permissionId} for role ${roleId}`,
        `/v1/roles/${encodeURIComponent(roleId)}/permissions/${encodeURIComponent(permissionId)}`,
        { method: 'DELETE' },
      );
    },
    async listOrgTemplates() {
      const response = await requestJson(fetchImpl, baseUrl, token, 'List organization templates', '/v1/org-templates');
      const templates: Record<string, unknown>[] = [];
      for (const raw of listItems(response.body, 'List organization templates')) {
        if (!isRecord(raw)) throw new Error('Organization template response must contain objects.');
        templates.push(raw);
      }
      return templates;
    },
    async updateOrgTemplate(templateId, input) {
      await requestJson(
        fetchImpl,
        baseUrl,
        token,
        `Update organization template ${templateId}`,
        `/v1/org-templates/${encodeURIComponent(templateId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            template_roles: input.template_roles,
            template_scopes: input.template_scopes,
          }),
        },
      );
    },
  };

  if (catalog) {
    const catalogPath = (applicationId: string) =>
      `/v1/projects/${encodeURIComponent(catalog.projectRef)}/rbac/catalogs/${encodeURIComponent(applicationId)}`;
    transport.getCatalog = async (applicationId: string) => {
      let response: { status: number; body: unknown };
      try {
        response = await requestJson(
          fetchImpl,
          catalog.baseUrl,
          catalog.token,
          `Get permission catalog ${applicationId}`,
          catalogPath(applicationId),
        );
      } catch (error) {
        if (error instanceof Error && error.message.includes('HTTP 404')) return null;
        throw error;
      }
      return response.body;
    };
    transport.putCatalog = async (applicationId: string, input: CatalogRegistrationInput) => {
      await requestJson(
        fetchImpl,
        catalog.baseUrl,
        catalog.token,
        `Register permission catalog ${applicationId}`,
        catalogPath(applicationId),
        { method: 'PUT', body: JSON.stringify(input) },
      );
    };
  }

  return transport;
}

export interface SupaCloudTransportOptions {
  baseUrl: string;
  token: string;
  projectRef: string;
  fetchImpl?: typeof fetch;
}

export function createSupaCloudMigrationTransport(options: SupaCloudTransportOptions): MigrationTransport {
  const baseUrl = normalizeBaseUrl(options.baseUrl, 'SUPACLOUD_API_URL');
  const token = requiredOption(options.token, 'SUPACLOUD_API_TOKEN');
  const projectRef = requiredOption(options.projectRef, 'SUPACLOUD_PROJECT_REF');
  const fetchImpl = options.fetchImpl ?? fetch;
  const projectPath = `/v1/projects/${encodeURIComponent(projectRef)}`;

  async function rolePermissionEntries(roleId: string, role: Record<string, unknown>): Promise<unknown[]> {
    if (Array.isArray(role['permissions'])) return role['permissions'];
    const response = await requestJson(
      fetchImpl,
      baseUrl,
      token,
      `List permissions for role ${roleId}`,
      `${projectPath}/rbac/roles/${encodeURIComponent(roleId)}/permissions`,
    );
    return listItems(response.body, `List permissions for role ${roleId}`);
  }

  return {
    async listRoles() {
      const response = await requestJson(
        fetchImpl,
        baseUrl,
        token,
        'List project RBAC roles',
        `${projectPath}/rbac/roles`,
      );
      const roles: RoleMigrationInput[] = [];
      for (const raw of listItems(response.body, 'List project RBAC roles')) {
        if (!isRecord(raw) || typeof raw['id'] !== 'string' || typeof raw['name'] !== 'string') {
          throw new Error('Project RBAC role response must contain string id and name.');
        }
        roles.push({
          id: raw['id'],
          name: raw['name'],
          permissions: await rolePermissionEntries(raw['id'], raw),
        });
      }
      return roles;
    },
    async createRolePermission(roleId, name) {
      await requestJson(
        fetchImpl,
        baseUrl,
        token,
        `Create permission ${name} for role ${roleId}`,
        `${projectPath}/rbac/roles/${encodeURIComponent(roleId)}/permissions`,
        { method: 'POST', body: JSON.stringify({ name }) },
      );
    },
    async deleteRolePermission(roleId, permissionId) {
      await requestJson(
        fetchImpl,
        baseUrl,
        token,
        `Delete permission ${permissionId} for role ${roleId}`,
        `${projectPath}/rbac/roles/${encodeURIComponent(roleId)}/permissions/${encodeURIComponent(permissionId)}`,
        { method: 'DELETE' },
      );
    },
    async getCatalog(applicationId) {
      try {
        const response = await requestJson(
          fetchImpl,
          baseUrl,
          token,
          `Get permission catalog ${applicationId}`,
          `${projectPath}/rbac/catalogs/${encodeURIComponent(applicationId)}`,
        );
        return response.body;
      } catch (error) {
        if (error instanceof Error && error.message.includes('HTTP 404')) return null;
        throw error;
      }
    },
    async putCatalog(applicationId, input: CatalogRegistrationInput) {
      await requestJson(
        fetchImpl,
        baseUrl,
        token,
        `Register permission catalog ${applicationId}`,
        `${projectPath}/rbac/catalogs/${encodeURIComponent(applicationId)}`,
        { method: 'PUT', body: JSON.stringify(input) },
      );
    },
  };
}

interface ParsedArgs {
  dryRun: boolean;
  allowUnknown: boolean;
  catalogApplicationId?: string;
  source: 'supaoauth' | 'supacloud';
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const parsed: ParsedArgs = { dryRun: false, allowUnknown: false, source: 'supaoauth' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      parsed.dryRun = true;
      continue;
    }
    if (arg === '--allow-unknown') {
      parsed.allowUnknown = true;
      continue;
    }
    if (arg === '--catalog-application-id') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('Missing value for --catalog-application-id');
      parsed.catalogApplicationId = value;
      index += 1;
      continue;
    }
    if (arg === '--source') {
      const value = argv[index + 1];
      if (value !== 'supaoauth' && value !== 'supacloud') {
        throw new Error('--source must be "supaoauth" or "supacloud".');
      }
      parsed.source = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return parsed;
}

function envValue(...names: string[]): string {
  for (const name of names) {
    const value = process.env[name];
    if (value && value.trim()) return value.trim();
  }
  return '';
}

if (import.meta.main) {
  const args = parseArgs(Bun.argv.slice(2));
  const catalogBaseUrl = envValue('SUPACLOUD_API_URL', 'SUPACLOUD_INTERNAL_API_URL');
  const catalogToken = envValue('SUPACLOUD_API_TOKEN', 'SUPACLOUD_MASTER_TOKEN', 'SUPACLOUD_INTERNAL_TOKEN');
  const catalogProjectRef = envValue('SUPACLOUD_PROJECT_REF', 'PROJECT_REF');
  let transport: MigrationTransport;
  let skipTemplates = false;
  if (args.source === 'supacloud') {
    if (!catalogBaseUrl || !catalogToken || !catalogProjectRef) {
      throw new Error('SupaCloud source requires SUPACLOUD_API_URL, SUPACLOUD_API_TOKEN/MASTER_TOKEN, and SUPACLOUD_PROJECT_REF.');
    }
    transport = createSupaCloudMigrationTransport({
      baseUrl: catalogBaseUrl,
      token: catalogToken,
      projectRef: catalogProjectRef,
    });
    skipTemplates = true;
  } else {
    const baseUrl = envValue('SUPAOAUTH_BASE_URL', 'SUPAOAUTH_API_URL');
    const token = envValue('SUPAOAUTH_ADMIN_TOKEN');
    if (args.catalogApplicationId) {
      if (!catalogBaseUrl || !catalogToken || !catalogProjectRef) {
        throw new Error('Catalog migration requires SUPACLOUD_API_URL, SUPACLOUD_API_TOKEN/MASTER_TOKEN, and SUPACLOUD_PROJECT_REF.');
      }
    }
    transport = createHttpMigrationTransport({
      baseUrl,
      token,
      ...(args.catalogApplicationId
        ? {
          catalog: {
            baseUrl: catalogBaseUrl,
            token: catalogToken,
            projectRef: catalogProjectRef,
          },
        }
        : {}),
    });
  }
  const report = await migrateColonPermissions(transport, {
    dryRun: args.dryRun,
    allowUnknown: args.allowUnknown,
    ...(skipTemplates ? { skipTemplates: true } : {}),
    ...(args.catalogApplicationId ? { catalogApplicationId: args.catalogApplicationId } : {}),
  });
  console.log(JSON.stringify(report, null, 2));
  if (report.blocked && !report.dry_run) process.exitCode = 1;
}
