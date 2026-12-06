import type { CollectionPayload, UserView } from "#lib/management-view-types.js";
import { collectionPage } from "#lib/resource-page.js";
import { isUnknownRecord } from "#lib/unknown-value.js";

export const USER_MUTATION_ACTIONS = new Set([
  "create",
  "delete",
  "reset-factor",
  "restore",
  "suspend",
]);

export const USER_MUTATION_LOCK_FIELDS = new Set([
  "action",
  "ownerId",
  "recordedAt",
  "resourceId",
]);

export type UserMutationContext = { action: string; resourceId: string; ownerId: string };
export type UserMutationLock = UserMutationContext & { recordedAt: number };
export type UserResponse = UserView | { user: UserView } | null;

export function userMutationKey(action: string, resourceId: string): string {
  return `${action}:${resourceId}`;
}

export function userMutationOwnerMatches(lock: UserMutationContext): boolean {
  if (lock.action === "create") {
    return lock.ownerId === "new" && lock.resourceId === "new";
  }
  if (lock.action === "reset-factor") {
    const factorPrefix = `${lock.ownerId}:`;
    return (
      lock.resourceId.startsWith(factorPrefix) &&
      lock.resourceId.length > factorPrefix.length
    );
  }
  return lock.resourceId === lock.ownerId;
}

export function validUserMutationLock(mutationKey: string, lock: unknown): lock is UserMutationLock {
  if (!lock || typeof lock !== "object" || Array.isArray(lock)) return false;
  if (!("action" in lock && "resourceId" in lock && "ownerId" in lock && "recordedAt" in lock)) return false;
  const lockFields = Object.keys(lock);
  return (
    lockFields.length === USER_MUTATION_LOCK_FIELDS.size &&
    lockFields.every((field) => USER_MUTATION_LOCK_FIELDS.has(field)) &&
    typeof lock.action === "string" &&
    USER_MUTATION_ACTIONS.has(lock.action) &&
    typeof lock.resourceId === "string" &&
    Boolean(lock.resourceId) &&
    typeof lock.ownerId === "string" &&
    Boolean(lock.ownerId) &&
    typeof lock.recordedAt === "number" &&
    Number.isSafeInteger(lock.recordedAt) &&
    lock.recordedAt > 0 &&
    userMutationOwnerMatches({ action: lock.action, ownerId: lock.ownerId, resourceId: lock.resourceId }) &&
    mutationKey === userMutationKey(lock.action, lock.resourceId)
  );
}

export function parseUserMutationLocks(serializedLocks: string | null): Record<string, UserMutationLock> | null {
  if (serializedLocks === null) return {};
  let storedLocks: unknown;
  try {
    storedLocks = JSON.parse(serializedLocks);
  } catch (parseError) {
    if (parseError instanceof SyntaxError) return null;
    throw parseError;
  }
  if (!isUnknownRecord(storedLocks)) {
    return null;
  }
  const validated: Record<string, UserMutationLock> = {};
  for (const [key, lock] of Object.entries(storedLocks)) {
    if (!validUserMutationLock(key, lock)) return null;
    validated[key] = lock;
  }
  return validated;
}

export function userIdentity(payload: UserResponse): string {
  const candidate = payload && "user" in payload ? payload.user : payload;
  return typeof candidate?.id === "string" ? candidate.id : "";
}

export function validatedUser(payload: UserResponse, expectedId: string): UserView {
  const candidate = payload && "user" in payload ? payload.user : payload;
  if (
    !candidate ||
    typeof candidate !== "object" ||
    Array.isArray(candidate) ||
    userIdentity(candidate) !== expectedId
  ) {
    throw new Error("Management API returned an invalid user read-back");
  }
  return candidate;
}

export function completeUserSearch(response: CollectionPayload<UserView>): UserView[] {
  const page = collectionPage(response);
  if (!page.complete || !page.items.every((user) => userIdentity(user))) {
    throw new Error("Management API returned an incomplete user search");
  }
  return page.items;
}

export function normalizedEmail(user: UserView): string {
  return typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
}

export function createdUserFromReadBack(
  usersReadBack: UserView[],
  beforeUserIds: Set<string>,
  response: UserResponse,
  email: string,
): UserView | null {
  const expectedEmail = email.toLowerCase();
  const responseId = userIdentity(response);
  const newMatches = usersReadBack.filter(
    (user) =>
      !beforeUserIds.has(userIdentity(user)) &&
      normalizedEmail(user) === expectedEmail,
  );
  if (responseId) {
    return newMatches.find((user) => userIdentity(user) === responseId) || null;
  }
  return newMatches.length === 1 ? (newMatches[0] ?? null) : null;
}

export function factorStillPresent(user: UserView, factorId: string): boolean {
  if (!Array.isArray(user.factors)) {
    throw new Error("Management API returned an invalid MFA factor read-back");
  }
  return user.factors.some((factor) => factor?.id === factorId);
}

export function userNotFound(requestError: unknown): boolean {
  return (
    typeof requestError === "object" && requestError !== null &&
    (("statusCode" in requestError && Number(requestError.statusCode) === 404) ||
      ("code" in requestError && requestError.code === "not_found"))
  );
}

export function isSuspended(user: UserView | null): boolean {
  const until = user?.banned_until;
  return Boolean(until && until !== "none");
}

export function nextRowMenuFocusIndex(key: string, activeIndex: number, total: number): number | null {
  if (total <= 0) return null;
  if (key === "ArrowDown") return (activeIndex + 1) % total;
  if (key === "ArrowUp") return (activeIndex - 1 + total) % total;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  return null;
}

export async function executeBatchUserMutation<T>(
  targets: readonly T[],
  getId: (item: T) => string,
  runItem: (item: T) => Promise<unknown>,
): Promise<{ succeeded: number; failed: number; succeededIds: Set<string> }> {
  let succeeded = 0;
  let failed = 0;
  const succeededIds = new Set<string>();
  for (const target of targets) {
    try {
      await runItem(target);
      succeeded += 1;
      succeededIds.add(getId(target));
    } catch {
      failed += 1;
    }
  }
  return { succeeded, failed, succeededIds };
}
