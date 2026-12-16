import { createHash } from 'node:crypto';
import { PERMISSION_MANIFEST } from '../packages/auth-server/generated/permissions.js';
import { isRecord } from './tooling-values.js';

export const CANONICAL_PERMISSIONS: readonly string[] = Object.freeze([
  ...PERMISSION_MANIFEST.permissions,
]);

export const LEGACY_PERMISSION_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'organization.manage': 'organizations:manage',
  'organization.members.manage': 'organizations.members:manage',
  'organization.settings.manage': 'organizations.settings:manage',
  'resource.read': 'api_resources:read',
  'resource.write': 'api_resources:manage',
  'users.write': 'users:manage',
});

const COLON_PERMISSION_PATTERN = /^[a-z][a-z0-9._-]*:[a-z][a-z0-9._-]*$/;
const CANONICAL_PERMISSION_SET = new Set(CANONICAL_PERMISSIONS);

function buildLegacyPermissionMap(): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const canonical of CANONICAL_PERMISSIONS) {
    const separator = canonical.indexOf(':');
    if (separator <= 0) continue;
    map.set(`${canonical.slice(0, separator)}.${canonical.slice(separator + 1)}`, canonical);
  }
  for (const [legacy, canonical] of Object.entries(LEGACY_PERMISSION_ALIASES)) {
    map.set(legacy, canonical);
  }
  return map;
}

export const LEGACY_PERMISSION_MAP: ReadonlyMap<string, string> = buildLegacyPermissionMap();

export type MigrationIssueCode =
  | 'UNKNOWN_PERMISSION'
  | 'INVALID_PERMISSION'
  | 'CONFLICT'
  | 'INVALID_TEMPLATE'
  | 'INVALID_CATALOG';

export interface MigrationIssue {
  code: MigrationIssueCode;
  scope: string;
  permission?: string;
  message: string;
}

export interface PermissionReplacement {
  from: string;
  to: string;
}

interface TokenConversion {
  status: 'canonical' | 'migrated' | 'unknown' | 'invalid';
  token?: string;
  issue?: MigrationIssue;
}

function invalidIssue(scope: string, permission: string | undefined, message: string): MigrationIssue {
  return {
    code: 'INVALID_PERMISSION',
    scope,
    ...(permission === undefined ? {} : { permission }),
    message,
  };
}

function convertPermissionToken(value: unknown, scope: string): TokenConversion {
  if (typeof value !== 'string') {
    return {
      status: 'invalid',
      issue: invalidIssue(scope, undefined, 'Permission name must be a string.'),
    };
  }
  const token = value.trim();
  if (!token || /\s/.test(token)) {
    return {
      status: 'invalid',
      issue: invalidIssue(scope, value, `Invalid permission name: ${JSON.stringify(value)}.`),
    };
  }
  if (token.includes(':')) {
    if (!COLON_PERMISSION_PATTERN.test(token)) {
      return {
        status: 'invalid',
        issue: invalidIssue(scope, token, `Invalid colon permission name: ${token}.`),
      };
    }
    if (CANONICAL_PERMISSION_SET.has(token)) return { status: 'canonical', token };
    return {
      status: 'unknown',
      issue: {
        code: 'UNKNOWN_PERMISSION',
        scope,
        permission: token,
        message: `Unknown canonical permission name: ${token}. Add it to the catalog or use --allow-unknown to leave it unchanged.`,
      },
    };
  }
  const mapped = LEGACY_PERMISSION_MAP.get(token);
  if (mapped !== undefined) {
    return { status: mapped === token ? 'canonical' : 'migrated', token: mapped };
  }
  return {
    status: 'unknown',
    issue: {
      code: 'UNKNOWN_PERMISSION',
      scope,
      permission: token,
      message: `Unknown legacy permission name: ${token}. Add an explicit mapping before migrating.`,
    },
  };
}

export interface PermissionListMigration {
  permissions: string[];
  changed: boolean;
  replacements: PermissionReplacement[];
  issues: MigrationIssue[];
}

export function migratePermissionNames(values: readonly unknown[], scope: string): PermissionListMigration {
  const permissions: string[] = [];
  const replacements: PermissionReplacement[] = [];
  const issues: MigrationIssue[] = [];
  const firstTokenByTarget = new Map<string, string>();
  let changed = false;

  for (const value of values) {
    const converted = convertPermissionToken(value, scope);
    if (converted.issue) issues.push(converted.issue);
    if (converted.status === 'invalid') {
      changed = true;
      continue;
    }
    const token = converted.token ?? String(value);
    const existing = firstTokenByTarget.get(token);
    if (existing !== undefined) {
      if (existing !== value) {
        issues.push({
          code: 'CONFLICT',
          scope,
          permission: token,
          message: `Permission ${JSON.stringify(existing)} and ${JSON.stringify(value)} both map to ${token}; keeping one entry.`,
        });
      }
      changed = true;
      continue;
    }
    firstTokenByTarget.set(token, typeof value === 'string' ? value : token);
    permissions.push(token);
    if (converted.status === 'migrated' && typeof value === 'string') {
      replacements.push({ from: value, to: token });
      changed = true;
    } else if (typeof value === 'string' && token !== value) {
      changed = true;
    }
  }

  return { permissions, changed, replacements, issues };
}

export interface RolePermissionInput {
  id: string;
  name: string;
}

export interface RoleMigrationInput {
  id: string;
  name: string;
  permissions: readonly unknown[];
}

export interface RolePermissionDelete {
  permissionId: string;
  name: string;
  reason: 'migrated' | 'conflict';
}

export interface RoleMigrationPlan {
  roleId: string;
  roleName: string;
  creates: string[];
  deletes: RolePermissionDelete[];
  replacements: PermissionReplacement[];
  changed: boolean;
  issues: MigrationIssue[];
}

export function planRoleMigration(role: RoleMigrationInput): RoleMigrationPlan {
  const scope = `role:${role.name}(${role.id})`;
  const issues: MigrationIssue[] = [];
  const entries: Array<{ id: string; name: string; conversion: TokenConversion | null }> = [];
  const canonicalTargets = new Set<string>();

  for (const raw of role.permissions) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string' || typeof raw['name'] !== 'string') {
      issues.push(invalidIssue(scope, undefined, 'Role permission entry must contain string id and name.'));
      entries.push({ id: typeof raw === 'object' && raw !== null && 'id' in raw ? String(raw['id']) : '', name: '', conversion: null });
      continue;
    }
    const entry = { id: raw['id'], name: raw['name'] };
    const converted = convertPermissionToken(entry.name, scope);
    if (converted.issue) issues.push(converted.issue);
    if (converted.status === 'canonical' && converted.token) canonicalTargets.add(converted.token);
    entries.push({ ...entry, conversion: converted });
  }

  const creates: string[] = [];
  const deletes: RolePermissionDelete[] = [];
  const replacements: PermissionReplacement[] = [];
  const availableTargets = new Set(canonicalTargets);

  for (const entry of entries) {
    if (!entry.conversion || entry.conversion.status !== 'migrated' || !entry.conversion.token) continue;
    const target = entry.conversion.token;
    if (availableTargets.has(target)) {
      deletes.push({ permissionId: entry.id, name: entry.name, reason: 'conflict' });
      issues.push({
        code: 'CONFLICT',
        scope,
        permission: target,
        message: `Role already has ${target}; removing legacy duplicate ${entry.name}.`,
      });
      continue;
    }
    availableTargets.add(target);
    creates.push(target);
    deletes.push({ permissionId: entry.id, name: entry.name, reason: 'migrated' });
    replacements.push({ from: entry.name, to: target });
  }

  return {
    roleId: role.id,
    roleName: role.name,
    creates,
    deletes,
    replacements,
    changed: creates.length > 0 || deletes.length > 0,
    issues,
  };
}

export interface TemplateMigrationPlan {
  templateId: string;
  templateName: string;
  template_roles: unknown[];
  template_scopes: unknown[];
  rolesChanged: boolean;
  scopesChanged: boolean;
  changed: boolean;
  issues: MigrationIssue[];
}

function templateCollection(template: Record<string, unknown>, snake: string, camel: string): unknown[] {
  const value = template[snake] ?? template[camel];
  return Array.isArray(value) ? value : [];
}

export function planTemplateMigration(template: Record<string, unknown>): TemplateMigrationPlan {
  const templateId = typeof template['id'] === 'string' ? template['id'] : '';
  const templateName = typeof template['name'] === 'string' ? template['name'] : templateId;
  const sourceRoles = templateCollection(template, 'template_roles', 'templateRoles');
  const sourceScopes = templateCollection(template, 'template_scopes', 'templateScopes');
  const scope = `template:${templateName}(${templateId})`;
  const issues: MigrationIssue[] = [];
  const rewrittenRoles: unknown[] = [];
  let rolesChanged = false;

  for (const rawRole of sourceRoles) {
    if (!isRecord(rawRole) || typeof rawRole['name'] !== 'string' || !Array.isArray(rawRole['permissions'])) {
      issues.push({ code: 'INVALID_TEMPLATE', scope, message: 'Template role must contain name and permissions.' });
      rewrittenRoles.push(rawRole);
      continue;
    }
    const migrated = migratePermissionNames(
      rawRole['permissions'],
      `${scope}:role:${rawRole['name']}`,
    );
    issues.push(...migrated.issues);
    if (migrated.changed) rolesChanged = true;
    rewrittenRoles.push({ ...rawRole, permissions: migrated.permissions });
  }

  const rewrittenScopes: unknown[] = [];
  const seenScopeNames = new Map<string, string>();
  let scopesChanged = false;
  for (const rawScope of sourceScopes) {
    if (!isRecord(rawScope) || typeof rawScope['name'] !== 'string') {
      issues.push({ code: 'INVALID_TEMPLATE', scope, message: 'Template scope must contain a name.' });
      rewrittenScopes.push(rawScope);
      continue;
    }
    const originalName = rawScope['name'];
    const converted = convertPermissionToken(originalName, scope);
    if (converted.issue) issues.push(converted.issue);
    if (converted.status === 'invalid') {
      scopesChanged = true;
      rewrittenScopes.push(rawScope);
      continue;
    }
    const target = converted.token ?? originalName;
    const first = seenScopeNames.get(target);
    if (first !== undefined) {
      if (first !== originalName) {
        issues.push({
          code: 'CONFLICT',
          scope,
          permission: target,
          message: `Template scope ${JSON.stringify(first)} and ${JSON.stringify(originalName)} both map to ${target}; keeping one entry.`,
        });
      }
      scopesChanged = true;
      continue;
    }
    seenScopeNames.set(target, originalName);
    if (target !== originalName) scopesChanged = true;
    rewrittenScopes.push({ ...rawScope, name: target });
  }

  return {
    templateId,
    templateName,
    template_roles: rewrittenRoles,
    template_scopes: rewrittenScopes,
    rolesChanged,
    scopesChanged,
    changed: rolesChanged || scopesChanged,
    issues,
  };
}

export function canonicalCatalogDigest(version: string, permissions: readonly string[]): string {
  const sorted = [...new Set(permissions)].sort();
  return createHash('sha256')
    .update(JSON.stringify({ version, permissions: sorted }))
    .digest('hex');
}

export interface CatalogMigrationPlan {
  applicationId: string;
  version: string;
  permissions: string[];
  digest: string;
  previousDigest: string | null;
  changed: boolean;
  replacements: PermissionReplacement[];
  deprecated?: Record<string, string>;
  issues: MigrationIssue[];
}

export function planCatalogMigration(applicationId: string, catalog: unknown): CatalogMigrationPlan {
  const scope = `catalog:${applicationId}`;
  if (!isRecord(catalog)) {
    return {
      applicationId,
      version: '1',
      permissions: [],
      digest: canonicalCatalogDigest('1', []),
      previousDigest: null,
      changed: false,
      replacements: [],
      issues: [{ code: 'INVALID_CATALOG', scope, message: 'Permission catalog must be an object.' }],
    };
  }
  const version = typeof catalog['version'] === 'string' && catalog['version'].trim()
    ? catalog['version'].trim()
    : '1';
  const rawPermissions = Array.isArray(catalog['permissions']) ? catalog['permissions'] : [];
  const migrated = migratePermissionNames(rawPermissions, scope);
  const sorted = [...new Set(migrated.permissions)].sort();
  const previousDigest = typeof catalog['digest'] === 'string' ? catalog['digest'] : null;
  const digest = canonicalCatalogDigest(version, sorted);
  const deprecated = isRecord(catalog['deprecated'])
    ? Object.fromEntries(
      Object.entries(catalog['deprecated'])
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    )
    : undefined;
  const issues = [...migrated.issues];
  if (!Array.isArray(catalog['permissions'])) {
    issues.push({ code: 'INVALID_CATALOG', scope, message: 'Permission catalog permissions must be an array.' });
  }
  const changed = migrated.changed || previousDigest !== digest || JSON.stringify(sorted) !== JSON.stringify(rawPermissions);
  return {
    applicationId,
    version,
    permissions: sorted,
    digest,
    previousDigest,
    changed,
    replacements: migrated.replacements,
    ...(deprecated && Object.keys(deprecated).length > 0 ? { deprecated } : {}),
    issues,
  };
}

export interface CatalogRegistrationInput {
  version: string;
  digest: string;
  permissions: string[];
  deprecated?: Record<string, string>;
}

export interface MigrationTransport {
  listRoles(): Promise<RoleMigrationInput[]>;
  createRolePermission(roleId: string, name: string): Promise<void>;
  deleteRolePermission(roleId: string, permissionId: string): Promise<void>;
  listOrgTemplates?(): Promise<Record<string, unknown>[]>;
  updateOrgTemplate?(templateId: string, input: {
    template_roles: unknown[];
    template_scopes: unknown[];
  }): Promise<void>;
  getCatalog?(applicationId: string): Promise<unknown | null>;
  putCatalog?(applicationId: string, input: CatalogRegistrationInput): Promise<void>;
}

export interface MigrationOptions {
  dryRun: boolean;
  allowUnknown: boolean;
  catalogApplicationId?: string;
  skipTemplates?: boolean;
}

export interface MigrationReport {
  dry_run: boolean;
  blocked: boolean;
  applied: boolean;
  templates_skipped: boolean;
  catalog_application_id?: string;
  roles: Array<{
    role_id: string;
    role_name: string;
    creates: string[];
    deletes: RolePermissionDelete[];
    replacements: PermissionReplacement[];
    changed: boolean;
  }>;
  templates: Array<{
    template_id: string;
    template_name: string;
    roles_changed: boolean;
    scopes_changed: boolean;
    changed: boolean;
  }>;
  catalogs: Array<{
    application_id: string;
    version: string;
    previous_digest: string | null;
    digest: string;
    permissions: number;
    changed: boolean;
    replacements: PermissionReplacement[];
  }>;
  issues: MigrationIssue[];
  summary: {
    roles: number;
    roles_changed: number;
    role_permissions_created: number;
    role_permissions_deleted: number;
    templates: number;
    templates_changed: number;
    catalogs: number;
    catalogs_changed: number;
    conflicts: number;
    unknown: number;
    invalid: number;
  };
}

function blockingIssues(issues: readonly MigrationIssue[], allowUnknown: boolean): boolean {
  return issues.some((issue) => {
    if (issue.code === 'UNKNOWN_PERMISSION') return !allowUnknown;
    return issue.code === 'INVALID_PERMISSION'
      || issue.code === 'INVALID_TEMPLATE'
      || issue.code === 'INVALID_CATALOG';
  });
}

export async function migrateColonPermissions(
  transport: MigrationTransport,
  options: MigrationOptions,
): Promise<MigrationReport> {
  const rolePlans: RoleMigrationPlan[] = [];
  for (const role of await transport.listRoles()) {
    rolePlans.push(planRoleMigration(role));
  }
  const listOrgTemplates = transport.listOrgTemplates;
  const templatesSkipped = options.skipTemplates === true || !listOrgTemplates;
  const templatePlans: TemplateMigrationPlan[] = templatesSkipped || !listOrgTemplates
    ? []
    : (await listOrgTemplates()).map(planTemplateMigration);
  const catalogPlans: CatalogMigrationPlan[] = [];
  let catalogMissing = false;

  if (options.catalogApplicationId) {
    if (!transport.getCatalog || !transport.putCatalog) {
      throw new Error('Catalog migration requires SupaCloud Management API configuration.');
    }
    const catalog = await transport.getCatalog(options.catalogApplicationId);
    if (catalog === null) {
      catalogMissing = true;
    } else {
      catalogPlans.push(planCatalogMigration(options.catalogApplicationId, catalog));
    }
  }

  const issues = [
    ...rolePlans.flatMap((plan) => plan.issues),
    ...templatePlans.flatMap((plan) => plan.issues),
    ...catalogPlans.flatMap((plan) => plan.issues),
  ];
  const blocked = blockingIssues(issues, options.allowUnknown);

  if (!options.dryRun && !blocked) {
    for (const plan of rolePlans) {
      if (!plan.changed) continue;
      for (const permission of plan.creates) {
        await transport.createRolePermission(plan.roleId, permission);
      }
      for (const deletion of plan.deletes) {
        await transport.deleteRolePermission(plan.roleId, deletion.permissionId);
      }
    }
    for (const plan of templatePlans) {
      if (!plan.changed) continue;
      const updateOrgTemplate = transport.updateOrgTemplate;
      if (!updateOrgTemplate) throw new Error('Template migration requires an organization template transport.');
      await updateOrgTemplate(plan.templateId, {
        template_roles: plan.template_roles,
        template_scopes: plan.template_scopes,
      });
    }
    for (const plan of catalogPlans) {
      if (!plan.changed) continue;
      const putCatalog = transport.putCatalog;
      if (!putCatalog) throw new Error('Catalog migration requires SupaCloud Management API configuration.');
      await putCatalog(plan.applicationId, {
        version: plan.version,
        digest: plan.digest,
        permissions: plan.permissions,
        ...(plan.deprecated ? { deprecated: plan.deprecated } : {}),
      });
    }
  }

  const report: MigrationReport = {
    dry_run: options.dryRun,
    blocked,
    applied: !options.dryRun && !blocked,
    templates_skipped: templatesSkipped,
    ...(options.catalogApplicationId ? { catalog_application_id: options.catalogApplicationId } : {}),
    roles: rolePlans.map((plan) => ({
      role_id: plan.roleId,
      role_name: plan.roleName,
      creates: plan.creates,
      deletes: plan.deletes,
      replacements: plan.replacements,
      changed: plan.changed,
    })),
    templates: templatePlans.map((plan) => ({
      template_id: plan.templateId,
      template_name: plan.templateName,
      roles_changed: plan.rolesChanged,
      scopes_changed: plan.scopesChanged,
      changed: plan.changed,
    })),
    catalogs: catalogPlans.map((plan) => ({
      application_id: plan.applicationId,
      version: plan.version,
      previous_digest: plan.previousDigest,
      digest: plan.digest,
      permissions: plan.permissions.length,
      changed: plan.changed,
      replacements: plan.replacements,
    })),
    issues,
    summary: {
      roles: rolePlans.length,
      roles_changed: rolePlans.filter((plan) => plan.changed).length,
      role_permissions_created: rolePlans.reduce((total, plan) => total + plan.creates.length, 0),
      role_permissions_deleted: rolePlans.reduce((total, plan) => total + plan.deletes.length, 0),
      templates: templatePlans.length,
      templates_changed: templatePlans.filter((plan) => plan.changed).length,
      catalogs: catalogPlans.length,
      catalogs_changed: catalogPlans.filter((plan) => plan.changed).length,
      conflicts: issues.filter((issue) => issue.code === 'CONFLICT').length,
      unknown: issues.filter((issue) => issue.code === 'UNKNOWN_PERMISSION').length,
      invalid: issues.filter((issue) => issue.code !== 'CONFLICT' && issue.code !== 'UNKNOWN_PERMISSION').length,
    },
  };
  if (catalogMissing) {
    // 显式请求迁移目录但目标项目尚未注册目录时，保持幂等并让调用方在输出中看到空目录列表。
    report.catalogs = [];
  }
  return report;
}
