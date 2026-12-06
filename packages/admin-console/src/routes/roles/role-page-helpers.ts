import type { PermissionView, RoleView } from "#lib/management-view-types.js";
import { t } from "#lib/i18n.js";
import {
  PERMISSION_CATALOG,
  PERMISSION_GROUPS,
  permissionDescription,
  permissionMeta,
} from "#lib/permission-catalog.js";
import {
  customPermissions,
  normalizeText,
  permissionNames,
  permissionsOf,
  roleRisk,
} from "#lib/roles-view-helpers.js";

export interface RoleTotalsSummary {
  roles: number;
  permissions: number;
  highRisk: number;
  customCount: number;
}

export interface AssignmentTargetDraft {
  targetType: string;
  targetId: string;
  applicationId: string;
  organizationId: string;
}

export type PermissionDraft = Pick<PermissionView, "name" | "description">;
export type CatalogPermission = (typeof PERMISSION_CATALOG)[number];

export function summarizeRoleTotals(roles: RoleView[]): RoleTotalsSummary {
  const uniquePermissions = new Set(
    roles.flatMap((role) =>
      permissionsOf(role).map((permission) => permission.name),
    ),
  );
  const highRisk = roles.filter(
    (role) => roleRisk(role).level === "high",
  ).length;
  const customCount = roles.reduce(
    (sum, role) => sum + customPermissions(role).length,
    0,
  );
  return {
    roles: roles.length,
    permissions: uniquePermissions.size,
    highRisk,
    customCount,
  };
}

export function buildCatalogByGroup() {
  return PERMISSION_GROUPS.map((group) => ({
    group,
    label: t(`perm.group.${group}`),
    items: PERMISSION_CATALOG.filter(
      (permission) => permission.group === group,
    ),
  })).filter((entry) => entry.items.length > 0);
}

export function filterVisibleCatalogGroups(
  groups: ReturnType<typeof buildCatalogByGroup>,
  selectedGroup: string,
  permissionQuery: string,
) {
  const term = normalizeText(permissionQuery);
  return groups
    .filter((entry) => selectedGroup === "all" || entry.group === selectedGroup)
    .map((entry) => ({
      ...entry,
      items: entry.items.filter((item) => {
        if (!term) return true;
        return [item.name, t(item.labelKey), t(item.descKey)]
          .map(normalizeText)
          .join(" ")
          .includes(term);
      }),
    }))
    .filter((entry) => entry.items.length > 0);
}

export function buildClonedPermissionPayloads(role: RoleView) {
  return permissionsOf(role).map((permission) => ({
    name: permission.name,
    description:
      permission.description || permissionDescription(permission, t),
  }));
}

export function buildPermissionCreatePayload(permission: PermissionDraft) {
  const meta = permissionMeta(permission.name);
  return {
    name: permission.name,
    description:
      permission.description || (meta?.descKey ? t(meta.descKey) : ""),
  };
}

export function buildPermissionGroupTargets(
  role: RoleView,
  group: string,
  action: string,
): CatalogPermission[] {
  const owned = permissionNames(role);
  return PERMISSION_CATALOG.filter(
    (permission) =>
      permission.group === group &&
      (action === "grant"
        ? !owned.has(permission.name)
        : owned.has(permission.name)),
  );
}

export function buildRoleAssignmentPayload(
  assignmentForm: AssignmentTargetDraft,
  targetId: string,
) {
  const applicationId = assignmentForm.applicationId.trim();
  const organizationId = assignmentForm.organizationId.trim();
  const target =
    assignmentForm.targetType === "user"
      ? {
          user_id: targetId,
          ...(applicationId ? { application_id: applicationId } : {}),
        }
      : { application_id: targetId };
  return {
    ...target,
    ...(organizationId ? { organization_id: organizationId } : {}),
  };
}
