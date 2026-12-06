import type {
  ApplicationView,
  AssignmentView,
  OrganizationView,
  RoleView,
  TextValues,
  UserView,
} from "#lib/management-view-types.js";
import { t } from "#lib/i18n.js";
import { PERMISSION_CATALOG, permissionMeta } from "#lib/permission-catalog.js";
import { resolve } from "#lib/sveltekit-paths.js";
import { confirm } from "#lib/confirm-dialog.svelte.js";

export const riskPatterns = [
  { pattern: /^security\.manage$/, weight: 4 },
  { pattern: /^tenant_config\.manage$/, weight: 4 },
  { pattern: /^operations\.manage$/, weight: 4 },
  { pattern: /^organization\.manage$/, weight: 3 },
  { pattern: /\.manage$/, weight: 2 },
  { pattern: /\.write$/, weight: 1 },
  { pattern: /admin/i, weight: 3 },
];

export function permissionsOf(role: RoleView | null) {
  return Array.isArray(role?.permissions) ? role.permissions : [];
}

export function permissionNames(role: RoleView | null) {
  return new Set(permissionsOf(role).map((p) => p.name));
}

export function findPermission(role: RoleView, name: string) {
  return permissionsOf(role).find((p) => p.name === name);
}

export function normalizeText(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

export function formatCount(template: string, count: number) {
  return t(template).replace("{count}", String(count));
}

export function formatText(template: string, values: TextValues) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, String(value)),
    t(template),
  );
}

export function riskScore(role: RoleView | null) {
  return permissionsOf(role).reduce((score, permission) => {
    const name = permission.name || "";
    const matched = riskPatterns.find((rule) => rule.pattern.test(name));
    const customPenalty = permissionMeta(name)?.labelKey ? 0 : 1;
    return score + (matched?.weight || 0) + customPenalty;
  }, 0);
}

export function roleRisk(role: RoleView | null) {
  const score = riskScore(role);
  return riskBadge(score >= 8 ? "high" : score >= 3 ? "medium" : "low");
}

export function riskBadge(level: string) {
  if (level === "high")
    return {
      level: "high",
      label: t("roles.riskHigh"),
      tone: "bg-red-50 text-red-700 border-red-200",
    };
  if (level === "medium")
    return {
      level: "medium",
      label: t("roles.riskMedium"),
      tone: "bg-amber-50 text-amber-700 border-amber-200",
    };
  return {
    level: "low",
    label: t("roles.riskLow"),
    tone: "bg-emerald-50 text-emerald-700 border-emerald-200",
  };
}

export function riskyPermissionNames(names: string[]) {
  return names.filter((name) => {
    if (!name) return false;
    if (!permissionMeta(name)?.labelKey) return true;
    return riskPatterns.some(
      (rule) => rule.weight >= 3 && rule.pattern.test(name),
    );
  });
}

export async function confirmPermissionChange(action: string, names: string[]) {
  const risky = riskyPermissionNames(names);
  if (names.length <= 1 && risky.length === 0) return true;
  const message =
    risky.length > 0
      ? formatText("roles.confirmRiskyChange", {
          action,
          count: names.length,
          permissions: risky.join(", "),
        })
      : formatText("roles.confirmBulkChange", {
          action,
          count: names.length,
        });
  return confirm(message);
}

export function groupCoverage(role: RoleView | null, group: string) {
  const owned = permissionNames(role);
  const items = PERMISSION_CATALOG.filter(
    (permission) => permission.group === group,
  );
  const ownedCount = items.filter((permission) =>
    owned.has(permission.name),
  ).length;
  return { group, items, ownedCount, total: items.length };
}

export function customPermissions(role: RoleView | null) {
  return permissionsOf(role).filter(
    (permission) => !permissionMeta(permission.name)?.labelKey,
  );
}

export function userId(user: UserView) {
  return user?.id || user?.user_id || user?.userId || "";
}

export function userLabel(user: UserView) {
  const id = userId(user);
  const name =
    user?.name ||
    user?.full_name ||
    user?.user_metadata?.["name"] ||
    user?.raw_user_meta_data?.["name"];
  const email = user?.email || user?.phone || id;
  return [name, email].filter(Boolean).join(" · ");
}

export function applicationId(application: ApplicationView) {
  return (
    application?.client_id ||
    application?.clientId ||
    application?.application_id ||
    application?.id ||
    ""
  );
}

export function applicationLabel(application: ApplicationView) {
  const id = applicationId(application);
  return [
    application?.name || application?.client_name || application?.clientName,
    id,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function organizationId(organization: OrganizationView) {
  return (
    organization?.id ||
    organization?.organization_id ||
    organization?.organizationId ||
    ""
  );
}

export function organizationLabel(organization: OrganizationView) {
  const id = organizationId(organization);
  return [organization?.name || organization?.slug, id]
    .filter(Boolean)
    .join(" · ");
}

export function assignmentIdOf(assignment: AssignmentView) {
  return assignment?.id || assignment?.assignment_id || "";
}

export function assignmentKey(assignment: AssignmentView) {
  const target = assignmentTarget(assignment);
  return (
    assignmentIdOf(assignment) ||
    `${target.type}:${target.id}:${assignmentApplication(assignment)}:${assignmentOrganization(assignment)}`
  );
}

export function assignmentTarget(assignment: AssignmentView) {
  const assignedUserId = assignment?.user_id || assignment?.userId;
  const assignedApplicationId =
    assignment?.application_id || assignment?.applicationId;
  if (assignedUserId) return { type: t("roles.targetUser"), id: assignedUserId };
  if (assignedApplicationId)
    return { type: t("roles.targetApplication"), id: assignedApplicationId };
  return { type: t("roles.targetUnknown"), id: t("common.notAvailable") };
}

export function assignmentOrganization(assignment: AssignmentView) {
  return assignment?.organization_id || assignment?.organizationId || "-";
}

export function assignmentApplication(assignment: AssignmentView) {
  return (
    assignment?.application_id ||
    assignment?.applicationId ||
    t("roles.projectWide")
  );
}

export function assignmentCreatedAt(assignment: AssignmentView) {
  const value = assignment?.created_at || assignment?.createdAt;
  return value ? new Date(value).toLocaleString() : "-";
}

export function assignmentAuditHref(roleId: string) {
  const params = new URLSearchParams({
    resource_type: "role",
    resource_id: roleId,
  });
  return `${resolve("/audit-logs")}?${params.toString()}`;
}
