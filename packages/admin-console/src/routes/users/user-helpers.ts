import type {
  ApplicationView,
  UserPermissionView,
  UserRoleView,
  UserView,
} from "#lib/management-view-types.js";

export function displayName(user: UserView | null): string {
  const meta = user?.user_metadata || {};
  const fullName = typeof meta["full_name"] === "string" ? meta["full_name"] : "";
  const shortName = typeof meta["name"] === "string" ? meta["name"] : "";
  return fullName || shortName || user?.email || user?.id?.slice(0, 8) || "-";
}

export function avatarUrl(user: UserView | null): string | null {
  const meta = user?.user_metadata || {};
  if (typeof meta["avatar_url"] === "string" && meta["avatar_url"]) {
    return meta["avatar_url"];
  }
  const first = (user?.identities || [])[0];
  const identityAvatar = first?.identity_data?.["avatar_url"];
  return typeof identityAvatar === "string" ? identityAvatar || null : null;
}

export function initials(user: UserView | null): string {
  const name = displayName(user);
  const parts = String(name)
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return (parts[0] || "").slice(0, 2).toUpperCase();
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase();
}

export function providers(user: UserView | null): string[] {
  const fromMeta = user?.app_metadata?.["provider"];
  const fromList = user?.app_metadata?.["providers"];
  const set = new Set(
    [fromMeta, ...(Array.isArray(fromList) ? fromList : [])].filter(
      (value): value is string => typeof value === "string" && Boolean(value),
    ),
  );
  if (set.size === 0 && user?.identities?.length) {
    user.identities.forEach((i) => i.provider && set.add(i.provider));
  }
  return [...set];
}

export function providerLabel(p: string): string {
  const map: Record<string, string> = {
    email: "Email",
    google: "Google",
    github: "GitHub",
    azure: "Microsoft",
    apple: "Apple",
    phone: "Phone",
  };
  return map[p] || (p ? p.charAt(0).toUpperCase() + p.slice(1) : "-");
}

export function normalizePermission(permission: UserPermissionView) {
  if (typeof permission === "string") return { name: permission };
  const name =
    permission?.name || permission?.permission || permission?.id || "-";
  return { ...permission, name };
}

export function permissionKey(permission: UserPermissionView): string {
  const normalized = normalizePermission(permission);
  return normalized.id || normalized.name;
}

export function applicationId(application: ApplicationView): string {
  return (
    application?.client_id ||
    application?.clientId ||
    application?.application_id ||
    application?.id ||
    ""
  );
}

export function applicationLabel(application: ApplicationView): string {
  const id = applicationId(application);
  return [
    application?.name || application?.client_name || application?.clientName,
    id,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function roleFromAssignment(assignment: UserRoleView) {
  return assignment?.role || assignment;
}

export function roleKey(assignment: UserRoleView): string | undefined {
  const role = roleFromAssignment(assignment);
  return (
    assignment?.id || assignment?.assignment_id || role?.id || role?.role_id
  );
}

export function factorTypeLabel(type: string): string {
  const map: Record<string, string> = { totp: "Authenticator app" };
  return map[type] || type || "-";
}

export function formatDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
