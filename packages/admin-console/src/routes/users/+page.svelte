<script lang="ts">
  import {
    CopyButton,
    DataTableShell,
    DetailDrawer,
    FilterToolbar,
    ListPagination,
    StatusPill,
  } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { UserView, UserRoleView, UserPermissionView, ApplicationView, KeyedOperation, CollectionPayload, ValueEvent } from "#lib/management-view-types.js";
  import { onMount, tick } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { page } from "$app/state";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import { readQueryParam, syncQueryParams } from "#lib/url-query-sync.js";
  import { t } from "#lib/i18n.js";
  import {
    collectionItems,
    collectionPage,
    createKeyedSingleFlightTracker,
    createLatestRequestTracker,
    mutationOutcomeUnknown,
    errorMessage,
  } from "#lib/resource-page.js";
  import {
    listUsers,
    createUser,
    getUser,
    suspendUser,
    unsuspendUser,
    deleteUser,
    resetUserMfa,
    getUserRoles,
    getUserPermissions,
    listApplications,
  } from "#lib/api/client.js";
  import {
    permissionDescription,
    permissionLabel,
  } from "#lib/permission-catalog.js";

  const USER_MUTATION_LOCKS_KEY =
    "supaoauth.admin.user-mutation-locks.v1";
  const USER_MUTATION_ACTIONS = new Set([
    "create",
    "delete",
    "reset-factor",
    "restore",
    "suspend",
  ]);
  const USER_MUTATION_LOCK_FIELDS = new Set([
    "action",
    "ownerId",
    "recordedAt",
    "resourceId",
  ]);

  type UserMutationContext = { action: string; resourceId: string; ownerId: string };
  type UserMutationLock = UserMutationContext & { recordedAt: number };
  type UserOperation = KeyedOperation<string, UserMutationContext>;
  type UserResponse = UserView | { user: UserView } | null;
  type PermissionLoadContext = { generation: number; userId: string; applicationId: string };
  const initialUserSearchQuery = readQueryParam("q") ?? "";
  const initialUserPageQuery = Number(readQueryParam("page") || "1");
  let users = $state<UserView[]>([]);
  let loading = $state(true);
  let error = $state<unknown>(null);
  let search = $state(initialUserSearchQuery);
  let searchDraft = $state(initialUserSearchQuery);
  let currentPage = $state(
    Number.isInteger(initialUserPageQuery) && initialUserPageQuery > 0
      ? initialUserPageQuery
      : 1,
  );
  let pageSize = 25;
  let totalUsers = $state(0);
  let showCreate = $state(false);
  let newUser = $state({ email: "", password: "" });
  let userMutationLocks = $state<Record<string, UserMutationLock>>({});
  let userMutationPending = $state<Record<string, UserMutationContext & { operationGeneration: number }>>({});
  let mutationStorageReady = $state(false);
  let mutationStorageError = $state<string | null>(null);
  const userUnverifiedMutations = $derived(
    Object.entries(userMutationLocks).filter(
      ([mutationKey]) => !userMutationPending[mutationKey],
    ),
  );

  // 行内溢出菜单：记录当前展开的行
  let openMenuId = $state<string | null>(null);
  let menuElement = $state<HTMLDivElement | null>(null);
  let openMenuPosition = $state<{ top: number; left: number } | null>(null);
  let menuGeneration = 0;

  // 详情抽屉
  let selectedUser = $state<UserView | null>(null);
  let drawerLoading = $state(false);
  let activeTab = $state("profile");
  let roles = $state<UserRoleView[]>([]);
  let permissions = $state<UserPermissionView[]>([]);
  let rolesPermissionsLoaded = $state(false);
  let rolesPermissionsLoading = $state(false);
  let applications = $state<ApplicationView[]>([]);
  let applicationsLoaded = $state(false);
  let applicationLoadError = $state<unknown>(null);
  let selectedApplicationId = $state("");
  let fromMfa = $derived(page.url.searchParams.get("from") === "mfa");
  let rolesPermissionsGeneration = 0;
  const userListRequests = createLatestRequestTracker();
  const userMutationTracker = createKeyedSingleFlightTracker();

  function userMutationKey(action: string, resourceId: string) {
    return `${action}:${resourceId}`;
  }

  function validUserMutationLock(mutationKey: string, lock: unknown): lock is UserMutationLock {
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

  function userMutationOwnerMatches(lock: UserMutationContext) {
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

  function parseUserMutationLocks(serializedLocks: string | null): Record<string, UserMutationLock> | null {
    if (serializedLocks === null) return {};
    let storedLocks: unknown;
    try {
      storedLocks = JSON.parse(serializedLocks);
    } catch (parseError) {
      if (parseError instanceof SyntaxError) return null;
      throw parseError;
    }
    if (!storedLocks || typeof storedLocks !== "object" || Array.isArray(storedLocks)) {
      return null;
    }
    const validated: Record<string, UserMutationLock> = {};
    for (const [key, lock] of Object.entries(storedLocks)) {
      if (!validUserMutationLock(key, lock)) return null;
      validated[key] = lock;
    }
    return validated;
  }

  function mutationStorageFailure() {
    mutationStorageReady = false;
    mutationStorageError = t("mutation.storageUnavailable", {
      resource: t("Users"),
    });
  }

  function restoreUserMutationLocks() {
    try {
      const storedLocks = parseUserMutationLocks(
        globalThis.localStorage.getItem(USER_MUTATION_LOCKS_KEY),
      );
      if (!storedLocks) return mutationStorageFailure();
      userMutationLocks = storedLocks;
      mutationStorageReady = true;
      mutationStorageError = null;
    } catch {
      mutationStorageFailure();
    }
  }

  function persistUserMutationLocks(nextLocks: Record<string, UserMutationLock>) {
    try {
      globalThis.localStorage.setItem(
        USER_MUTATION_LOCKS_KEY,
        JSON.stringify(nextLocks),
      );
      return true;
    } catch {
      mutationStorageFailure();
      return false;
    }
  }

  function stageUserMutation(operation: UserOperation) {
    const context = operation.ownerContext;
    const nextLocks = {
      ...userMutationLocks,
      [operation.key]: { ...context, recordedAt: Date.now() },
    };
    if (!persistUserMutationLocks(nextLocks)) return false;
    userMutationLocks = nextLocks;
    return true;
  }

  function clearUserMutationLock(context: UserMutationContext) {
    const nextLocks = { ...userMutationLocks };
    delete nextLocks[userMutationKey(context.action, context.resourceId)];
    if (!persistUserMutationLocks(nextLocks)) return false;
    userMutationLocks = nextLocks;
    return true;
  }

  function userResourcePending(ownerId: string) {
    const ownedByUser = (entry: UserMutationContext) => entry.ownerId === ownerId;
    return Object.values(userMutationPending).some(ownedByUser);
  }

  function userResourceBusy(ownerId: string) {
    const ownedByUser = (entry: UserMutationContext) => entry.ownerId === ownerId;
    return (
      userResourcePending(ownerId) ||
      Object.values(userMutationLocks).some(ownedByUser)
    );
  }

  function beginUserMutation(ownerContext: UserMutationContext) {
    if (!mutationStorageReady || userResourceBusy(ownerContext.ownerId)) {
      return null;
    }
    const mutationKey = userMutationKey(
      ownerContext.action,
      ownerContext.resourceId,
    );
    const operation = userMutationTracker.begin(mutationKey, ownerContext);
    if (!operation) return null;
    userMutationPending = {
      ...userMutationPending,
      [mutationKey]: {
        ...ownerContext,
        operationGeneration: operation.generation,
      },
    };
    return operation;
  }

  function finishUserMutation(operation: UserOperation) {
    userMutationTracker.finish(operation);
    if (
      userMutationPending[operation.key]?.operationGeneration !==
      operation.generation
    )
      return;
    const nextPending = { ...userMutationPending };
    delete nextPending[operation.key];
    userMutationPending = nextPending;
  }

  async function acknowledgeUserMutation(lock: UserMutationLock) {
    if (!mutationStorageReady) return;
    if (!(await confirm(t("mutation.verifyAuthoritative", { resource: t("Users") }))))
      return;
    if (!(await confirm(t("mutation.allowRetry")))) return;
    clearUserMutationLock(lock);
  }

  function userMutationUnknown() {
    error = t("mutation.outcomeUnknown");
  }

  async function submitUserMutation<T>(operation: UserOperation, writeCommand: () => Promise<T>) {
    try {
      return await writeCommand();
    } catch (requestError) {
      if (mutationOutcomeUnknown(requestError)) {
        // 写入响应丢失时必须继续权威读回，不能把传输失败当作业务失败。
        return null;
      }
      clearUserMutationLock(operation.ownerContext);
      throw requestError;
    }
  }

  function reportUserMutationFailure(operation: UserOperation, requestError: unknown) {
    if (!userMutationTracker.isCurrent(operation)) return;
    if (userMutationLocks[operation.key]) userMutationUnknown();
    else error = requestError;
  }

  function userIdentity(payload: UserResponse) {
    const candidate = payload && "user" in payload ? payload.user : payload;
    return typeof candidate?.id === "string" ? candidate.id : "";
  }

  function validatedUser(payload: UserResponse, expectedId: string) {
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

  function completeUserSearch(response: CollectionPayload<UserView>) {
    const page = collectionPage(response);
    if (!page.complete || !page.items.every((user) => userIdentity(user))) {
      throw new Error("Management API returned an incomplete user search");
    }
    return page.items;
  }

  async function readCompleteUserSearch(email: string) {
    return completeUserSearch(
      await listUsers({ page: 1, limit: 100, search: email }),
    );
  }

  function normalizedEmail(user: UserView) {
    return typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
  }

  function createdUserFromReadBack(usersReadBack: UserView[], beforeUserIds: Set<string>, response: UserResponse, email: string) {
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
    return newMatches.length === 1 ? newMatches[0] : null;
  }

  async function readUserDetail(userId: string) {
    return validatedUser(await getUser(userId), userId);
  }

  function factorStillPresent(user: UserView, factorId: string) {
    if (!Array.isArray(user.factors)) {
      throw new Error("Management API returned an invalid MFA factor read-back");
    }
    return user.factors.some((factor) => factor?.id === factorId);
  }

  function userNotFound(requestError: unknown) {
    return (
      typeof requestError === "object" && requestError !== null &&
      (("statusCode" in requestError && Number(requestError.statusCode) === 404) ||
        ("code" in requestError && requestError.code === "not_found"))
    );
  }

  async function userDeletedFromReadBack(userId: string) {
    try {
      await readUserDetail(userId);
      return false;
    } catch (requestError) {
      if (userNotFound(requestError)) return true;
      throw requestError;
    }
  }

  function isSuspended(user: UserView | null) {
    const until = user?.banned_until;
    return Boolean(until && until !== "none");
  }

  function displayName(user: UserView | null) {
    const meta = user?.user_metadata || {};
    return (
      meta["full_name"] || meta["name"] || user?.email || user?.id?.slice(0, 8) || "-"
    );
  }

  function avatarUrl(user: UserView | null) {
    const meta = user?.user_metadata || {};
    if (typeof meta["avatar_url"] === "string" && meta["avatar_url"]) return meta["avatar_url"];
    const first = (user?.identities || [])[0];
    const identityAvatar = first?.identity_data?.["avatar_url"];
    return typeof identityAvatar === "string" ? identityAvatar || null : null;
  }

  function initials(user: UserView | null) {
    const name = displayName(user);
    const parts = String(name)
      .trim()
      .split(/[\s@._-]+/)
      .filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return (parts[0] || "").slice(0, 2).toUpperCase();
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase();
  }

  function providers(user: UserView | null) {
    const fromMeta = user?.app_metadata?.["provider"];
    const fromList = user?.app_metadata?.["providers"];
    const set = new Set(
      [fromMeta, ...(Array.isArray(fromList) ? fromList : [])]
        .filter((value): value is string => typeof value === "string" && Boolean(value)),
    );
    if (set.size === 0 && user?.identities?.length)
      user.identities.forEach((i) => i.provider && set.add(i.provider));
    return [...set];
  }

  function providerLabel(p: string) {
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

  function normalizePermission(permission: UserPermissionView) {
    if (typeof permission === "string") return { name: permission };
    const name =
      permission?.name || permission?.permission || permission?.id || "-";
    return { ...permission, name };
  }

  function permissionKey(permission: UserPermissionView) {
    const normalized = normalizePermission(permission);
    return normalized.id || normalized.name;
  }

  function applicationId(application: ApplicationView) {
    return (
      application?.client_id ||
      application?.clientId ||
      application?.application_id ||
      application?.id ||
      ""
    );
  }

  function applicationLabel(application: ApplicationView) {
    const id = applicationId(application);
    return [application?.name || application?.client_name || application?.clientName, id]
      .filter(Boolean)
      .join(" · ");
  }

  function roleFromAssignment(assignment: UserRoleView) {
    return assignment?.role || assignment;
  }

  function roleKey(assignment: UserRoleView) {
    const role = roleFromAssignment(assignment);
    return assignment?.id || assignment?.assignment_id || role?.id || role?.role_id;
  }

  function resetRolesPermissions() {
    rolesPermissionsGeneration += 1;
    rolesPermissionsLoaded = false;
    rolesPermissionsLoading = false;
    roles = [];
    permissions = [];
  }

  function isCurrentRolesPermissionsLoad(loadContext: PermissionLoadContext) {
    return (
      loadContext.generation === rolesPermissionsGeneration &&
      selectedUser?.id === loadContext.userId &&
      selectedApplicationId === loadContext.applicationId &&
      activeTab === "rolesPermissions"
    );
  }

  function factorTypeLabel(type: string) {
    const map: Record<string, string> = { totp: "Authenticator app" };
    return map[type] || type || "-";
  }

  function formatDate(value: string | null | undefined) {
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

  function formatDay(value: string | null | undefined) {
    if (!value) return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  const filteredUsers = $derived(users);

  async function load() {
    const request = userListRequests.begin("users", {
      page: currentPage,
      limit: pageSize,
      search,
    });
    loading = true;
    error = null;
    try {
      const res = await listUsers(request.ownerContext);
      if (!userListRequests.isCurrent(request)) return;
      users = collectionItems<UserView>(res);
      totalUsers = typeof res.total === "number" ? res.total : users.length;
    } catch (requestError) {
      if (userListRequests.isCurrent(request)) error = requestError;
    } finally {
      if (userListRequests.isCurrent(request)) loading = false;
    }
  }

  let consumedCreateQuery = false;

  $effect(() => {
    syncQueryParams({
      q: search.trim() || null,
      page: currentPage > 1 ? currentPage : null,
    });
  });

  $effect(() => {
    if (
      !consumedCreateQuery &&
      mutationStorageReady &&
      !userResourceBusy("new") &&
      page.url.searchParams.get("create") === "1"
    ) {
      consumedCreateQuery = true;
      showCreate = true;
    }
  });

  onMount(() => {
    restoreUserMutationLocks();
    void load();
    return observeMenuViewport();
  });

  function applySearch(event: SubmitEvent) {
    event.preventDefault();
    search = searchDraft.trim();
    currentPage = 1;
    load();
  }

  function clearUserSearch() {
    searchDraft = "";
    search = "";
    currentPage = 1;
    load();
  }

  function changePage(nextPage: number) {
    currentPage = nextPage;
    load();
  }

  async function openDrawer(user: UserView) {
    openMenuId = null;
    selectedUser = user;
    activeTab = "profile";
    resetRolesPermissions();
    selectedApplicationId = "";
    applicationsLoaded = false;
    applicationLoadError = null;
    drawerLoading = true;
    try {
      // 拉取最新详情，确保 identities / factors 为实时数据
      const detail = await getUser(user.id);
      if (detail && typeof detail === "object")
        selectedUser = { ...user, ...detail };
    } catch (e) {
      error = e;
    }
    void loadApplications();
    drawerLoading = false;
  }

  async function loadApplications() {
    applicationLoadError = null;
    applicationsLoaded = false;
    try {
      applications = collectionItems<ApplicationView>(await listApplications());
      applicationsLoaded = true;
      if (activeTab === "rolesPermissions") await ensureRolesPermissions();
    } catch (requestError) {
      applications = [];
      applicationLoadError = requestError;
    }
  }

  async function ensureRolesPermissions() {
    if (rolesPermissionsLoaded || !selectedUser || !applicationsLoaded || applicationLoadError) return;
    const loadContext = {
      generation: rolesPermissionsGeneration + 1,
      userId: selectedUser.id,
      applicationId: selectedApplicationId,
    };
    rolesPermissionsGeneration = loadContext.generation;
    rolesPermissionsLoading = true;
    error = null;
    try {
      const [roleResponse, permissionResponse] = await Promise.all([
        getUserRoles(loadContext.userId, loadContext.applicationId || undefined),
        getUserPermissions(
          loadContext.userId,
          undefined,
          loadContext.applicationId || undefined,
        ),
      ]);
      if (!isCurrentRolesPermissionsLoad(loadContext)) return;
      roles = collectionItems<UserRoleView>(roleResponse);
      permissions = permissionResponse.permissions;
      rolesPermissionsLoaded = true;
    } catch (requestError) {
      if (isCurrentRolesPermissionsLoad(loadContext)) error = requestError;
    } finally {
      if (isCurrentRolesPermissionsLoad(loadContext)) rolesPermissionsLoading = false;
    }
  }

  async function changeApplication(event: ValueEvent<HTMLSelectElement>) {
    selectedApplicationId = event.currentTarget.value;
    resetRolesPermissions();
    await ensureRolesPermissions();
  }

  function switchTab(tab: string) {
    activeTab = tab;
    if (tab === "rolesPermissions") void ensureRolesPermissions();
    else resetRolesPermissions();
  }

  async function handleCreateUser() {
    const draft = {
      email: newUser.email.trim(),
      password: newUser.password,
      email_confirm: true,
    };
    if (!draft.email || !draft.password) return;
    const operation = beginUserMutation({
      action: "create",
      resourceId: "new",
      ownerId: "new",
    });
    if (!operation) return;
    error = null;
    try {
      const beforeUsers = await readCompleteUserSearch(draft.email);
      if (!userMutationTracker.isCurrent(operation)) return;
      const beforeUserIds = new Set(beforeUsers.map(userIdentity));
      if (!stageUserMutation(operation)) return;
      const createResponse = await submitUserMutation(operation, () =>
        createUser(draft),
      );
      if (!userMutationTracker.isCurrent(operation)) return;
      const usersReadBack = await readCompleteUserSearch(draft.email);
      if (!userMutationTracker.isCurrent(operation)) return;
      const createdUser = createdUserFromReadBack(
        usersReadBack,
        beforeUserIds,
        createResponse,
        draft.email,
      );
      if (!createdUser) return userMutationUnknown();
      if (!clearUserMutationLock(operation.ownerContext)) return;
      newUser = { email: "", password: "" };
      showCreate = false;
      await load();
    } catch (requestError) {
      reportUserMutationFailure(operation, requestError);
    } finally {
      finishUserMutation(operation);
    }
  }

  async function handleToggleSuspend(user: UserView) {
    openMenuId = null;
    const wasSuspended = isSuspended(user);
    const shouldSuspend = !wasSuspended;
    const ok = await confirm(
      wasSuspended ? t("users.restoreConfirm") : t("Suspend this user?"),
    );
    if (!ok) return;
    const action = shouldSuspend ? "suspend" : "restore";
    const operation = beginUserMutation({
      action,
      resourceId: user.id,
      ownerId: user.id,
    });
    if (!operation) return;
    error = null;
    try {
      const beforeUser = await readUserDetail(user.id);
      if (!userMutationTracker.isCurrent(operation)) return;
      if (isSuspended(beforeUser) !== wasSuspended) {
        if (selectedUser?.id === user.id) selectedUser = beforeUser;
        error = t("mutation.stateChanged");
        return;
      }
      if (!stageUserMutation(operation)) return;
      await submitUserMutation(operation, () =>
        shouldSuspend
          ? suspendUser(user.id, {})
          : unsuspendUser(user.id),
      );
      if (!userMutationTracker.isCurrent(operation)) return;
      const readBackUser = await readUserDetail(user.id);
      if (!userMutationTracker.isCurrent(operation)) return;
      if (isSuspended(readBackUser) !== shouldSuspend) {
        return userMutationUnknown();
      }
      if (!clearUserMutationLock(operation.ownerContext)) return;
      if (selectedUser?.id === user.id) selectedUser = readBackUser;
      await load();
    } catch (requestError) {
      reportUserMutationFailure(operation, requestError);
    } finally {
      finishUserMutation(operation);
    }
  }

  async function handleDelete(user: UserView) {
    openMenuId = null;
    if (!(await confirm(t("users.deleteConfirm")))) return;
    const operation = beginUserMutation({
      action: "delete",
      resourceId: user.id,
      ownerId: user.id,
    });
    if (!operation) return;
    error = null;
    try {
      if (!stageUserMutation(operation)) return;
      await submitUserMutation(operation, () => deleteUser(user.id));
      if (!userMutationTracker.isCurrent(operation)) return;
      const deletionConfirmed = await userDeletedFromReadBack(user.id);
      if (!userMutationTracker.isCurrent(operation)) return;
      if (!deletionConfirmed) return userMutationUnknown();
      if (!clearUserMutationLock(operation.ownerContext)) return;
      if (selectedUser?.id === user.id) selectedUser = null;
      await load();
    } catch (requestError) {
      reportUserMutationFailure(operation, requestError);
    } finally {
      finishUserMutation(operation);
    }
  }

  async function handleResetFactor(factorId: string) {
    const userId = selectedUser?.id;
    if (!userId) return;
    if (!(await confirm(t("users.resetFactorConfirm")))) return;
    const operation = beginUserMutation({
      action: "reset-factor",
      resourceId: `${userId}:${factorId}`,
      ownerId: userId,
    });
    if (!operation) return;
    error = null;
    try {
      const beforeUser = await readUserDetail(userId);
      if (!userMutationTracker.isCurrent(operation)) return;
      if (!factorStillPresent(beforeUser, factorId)) {
        if (selectedUser?.id === userId) selectedUser = beforeUser;
        error = t("mutation.stateChanged");
        return;
      }
      if (!stageUserMutation(operation)) return;
      await submitUserMutation(operation, () =>
        resetUserMfa(userId, factorId),
      );
      if (!userMutationTracker.isCurrent(operation)) return;
      const readBackUser = await readUserDetail(userId);
      if (!userMutationTracker.isCurrent(operation)) return;
      if (factorStillPresent(readBackUser, factorId)) {
        return userMutationUnknown();
      }
      if (!clearUserMutationLock(operation.ownerContext)) return;
      if (selectedUser?.id === userId) selectedUser = readBackUser;
    } catch (requestError) {
      reportUserMutationFailure(operation, requestError);
    } finally {
      finishUserMutation(operation);
    }
  }

  function closeMenu() {
    menuGeneration += 1;
    openMenuId = null;
    openMenuPosition = null;
  }

  function observeMenuViewport() {
    // 捕获非冒泡的表格滚动，避免菜单与触发按钮的位置脱节。
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("resize", closeMenu);
    return () => {
      window.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("resize", closeMenu);
    };
  }

  function menuPosition(
    anchor: Pick<DOMRect, "top" | "right" | "bottom">,
    menu: Pick<DOMRect, "width" | "height">,
    viewport: { width: number; height: number },
  ) {
    const margin = 8;
    const below = anchor.bottom + 4;
    const top = below + menu.height <= viewport.height - margin
      ? below
      : anchor.top - menu.height - 4;
    const maxTop = Math.max(0, viewport.height - menu.height - margin);
    const maxLeft = Math.max(0, viewport.width - menu.width - margin);
    return {
      top: Math.min(Math.max(margin, top), maxTop),
      left: Math.min(Math.max(margin, anchor.right - menu.width), maxLeft),
    };
  }

  async function toggleMenu(userId: string, evt: MouseEvent) {
    evt.stopPropagation();
    const button = evt.currentTarget;
    if (!(button instanceof HTMLButtonElement) || openMenuId === userId) {
      closeMenu();
      return;
    }
    const anchor = button.getBoundingClientRect();
    const generation = ++menuGeneration;
    openMenuPosition = null;
    openMenuId = userId;
    await tick();
    if (generation !== menuGeneration || openMenuId !== userId || !menuElement) return;
    openMenuPosition = menuPosition(anchor, menuElement.getBoundingClientRect(), {
      width: window.innerWidth,
      height: window.innerHeight,
    });
  }
</script>

{#if fromMfa}
  <a
    href={resolve("/mfa")}
    class="mb-4 inline-flex items-center text-sm font-semibold text-brand-700 hover:text-brand-900"
  >
    ← {t("users.backToMfa")}
  </a>
{/if}

<div class="mb-5 flex min-w-0 flex-wrap items-start justify-between gap-4">
  <ContentPageHeader
    title={t("Users")}
    description={!loading ? t("users.userCount", { count: totalUsers }) : ""}
    headingLevel="h2"
  />
  <div class="flex flex-wrap items-center gap-2">
    <a
      href={resolve("/roles")}
      class="rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
    >
      {t("users.manageRoles")}
    </a>
    <a
      href={resolve("/audit-logs?resource_type=user")}
      class="rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
    >
      {t("users.auditLogs")}
    </a>
    <button
      type="button"
      disabled={!showCreate &&
        (!mutationStorageReady || userResourceBusy("new"))}
      onclick={() => (showCreate = !showCreate)}
      class="shrink-0 whitespace-nowrap rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
      >{showCreate ? t("Cancel") : `+ ${t("users.new")}`}</button
    >
  </div>
</div>

<form onsubmit={applySearch} class="mb-4">
  <FilterToolbar
    bind:query={searchDraft}
    placeholder={t("users.searchPlaceholder")}
    clearLabel={t("audit.clearFilters")}
  >
    {#snippet actions()}
      <button
        type="submit"
        class="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700"
        >{t("Apply")}</button
      >
      {#if search}
        <button
          type="button"
          onclick={clearUserSearch}
          class="rounded-lg bg-surface-100 px-3 py-1.5 text-sm font-medium text-surface-700 hover:bg-surface-200"
          >{t("Clear filters")}</button
        >
      {/if}
    {/snippet}
  </FilterToolbar>
</form>

{#if mutationStorageError}
  <div
    class="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
    role="alert"
  >
    {mutationStorageError}
  </div>
{/if}

{#if userUnverifiedMutations.length}
  <section class="console-card mb-4 border-amber-200 bg-amber-50 p-4">
    <h3 class="font-semibold text-amber-900">{t("mutation.reconcile")}</h3>
    <p class="mt-1 text-sm text-amber-800">{t("mutation.outcomeUnknown")}</p>
    <div class="mt-3 grid gap-2">
      {#each userUnverifiedMutations as [mutationKey, lock] (mutationKey)}
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white px-3 py-2"
        >
          <code class="break-all text-xs text-surface-700">
            {t("mutation.pending", {
              action: lock.action,
              resourceId: lock.resourceId,
            })}
          </code>
          <button
            type="button"
            disabled={!mutationStorageReady || userResourcePending(lock.ownerId)}
            onclick={() => acknowledgeUserMutation(lock)}
            class="shrink-0 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
            >{t("mutation.allowRetry")}</button
          >
        </div>
      {/each}
    </div>
  </section>
{/if}

{#if error}
  <div
    class="mb-4 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700"
  >
    <span>{errorMessage(error)}</span>
    <button
      onclick={() => (error = null)}
      class="shrink-0 text-red-400 hover:text-red-600">&times;</button
    >
  </div>
{/if}

<DetailDrawer
  open={showCreate}
  title={t("users.new")}
  description={t("users.createDrawerDescription")}
  width="max-w-lg w-full"
  onClose={() => (showCreate = false)}
>
  <div class="space-y-4">
    <div>
      <label
        for="new-user-email"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Email")}</label
      ><input
        id="new-user-email"
        type="email"
        bind:value={newUser.email}
        class="w-full"
      />
    </div>
    <div>
      <label
        for="new-user-password"
        class="mb-1 block text-sm font-medium text-surface-700"
        >{t("Password")}</label
      ><input
        id="new-user-password"
        type="password"
        bind:value={newUser.password}
        class="w-full"
      />
    </div>
    <div class="flex flex-wrap items-center justify-end gap-2 pt-2">
      <button
        type="button"
        onclick={() => (showCreate = false)}
        class="rounded-lg border border-surface-300 px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
        >{t("Cancel")}</button
      >
      <button
        disabled={!newUser.email.trim() ||
          !newUser.password ||
          !mutationStorageReady ||
          userResourceBusy("new")}
        onclick={handleCreateUser}
        class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >{t("Create")}</button
      >
    </div>
  </div>
</DetailDrawer>

{#if loading}
  <div class="space-y-3 rounded-xl border border-surface-200 bg-white p-6" aria-busy="true">
    <div class="h-5 w-36 animate-pulse rounded bg-surface-100"></div>
    <div class="h-12 animate-pulse rounded bg-surface-100"></div>
    <div class="h-12 animate-pulse rounded bg-surface-100"></div>
  </div>
{:else if filteredUsers.length === 0}
  <div
    class="rounded-xl border border-surface-200 bg-surface-50 p-8 text-center"
  >
    <p class="text-surface-500">
      {search ? t("users.searchPlaceholder") : t("No users found")}
    </p>
  </div>
{:else}
  <DataTableShell
    caption={t("users.tableCaption")}
    count={totalUsers}
    stickyActions
  >
    <table class="w-full min-w-[48rem] whitespace-nowrap text-sm">
      <thead class="border-b border-surface-200 bg-surface-50">
        <tr>
          <th class="px-4 py-3 text-left font-medium text-surface-600"
            >{t("Users")}</th
          >
          <th class="px-4 py-3 text-left font-medium text-surface-600"
            >{t("users.active")}</th
          >
          <th class="px-4 py-3 text-left font-medium text-surface-600"
            >{t("users.lastSignIn")}</th
          >
          <th class="px-4 py-3 text-left font-medium text-surface-600"
            >{t("users.createdAt")}</th
          >
          <th class="px-4 py-3 text-right font-medium text-surface-600"></th>
        </tr>
      </thead>
      <tbody>
        {#each filteredUsers as user (user.id)}
          {@const suspended = isSuspended(user)}
          <tr
            class="cursor-pointer border-b border-surface-100 transition-colors hover:bg-surface-50/60"
            onclick={() => openDrawer(user)}
          >
            <td class="px-4 py-3">
              <div class="flex items-center gap-3">
                {#if avatarUrl(user)}
                  <img
                    src={avatarUrl(user)}
                    alt=""
                    class="h-9 w-9 rounded-full bg-surface-100 object-cover"
                  />
                {:else}
                  <div
                    class="grid h-9 w-9 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700"
                  >
                    {initials(user)}
                  </div>
                {/if}
                <div class="min-w-0">
                  <div class="truncate font-medium text-surface-900">
                    {displayName(user)}
                  </div>
                  <div class="flex items-center gap-1.5 text-xs text-surface-400">
                    <span class="max-w-[16rem] truncate">{user.email || user.id}</span>
                    <!-- svelte-ignore a11y_click_events_have_key_events -->
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <span onclick={(e) => e.stopPropagation()}>
                      <CopyButton value={user.id} description={t("users.userId")} />
                    </span>
                  </div>
                </div>
              </div>
            </td>
            <td class="px-4 py-3">
              <StatusPill
                label={suspended ? t("users.suspended") : t("users.active")}
                tone={suspended ? "danger" : "success"}
              />
            </td>
            <td class="px-4 py-3 text-surface-500"
              >{formatDate(user.last_sign_in_at) || t("users.never")}</td
            >
            <td class="px-4 py-3 text-surface-500"
              >{formatDay(user.created_at) || "-"}</td
            >
            <td class="relative px-4 py-3 text-right">
              <button
                onclick={(e) => toggleMenu(user.id, e)}
                class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-surface-500 hover:bg-surface-100 hover:text-surface-700"
                aria-label={t("users.moreActions")}>⋯</button
              >
              {#if openMenuId === user.id}
                <!-- 点击遮罩关闭菜单，位于菜单之下、表格之上 -->
                <button
                  type="button"
                  tabindex="-1"
                  aria-hidden="true"
                  class="fixed inset-0 z-20 cursor-default"
                  onclick={(e) => {
                    e.stopPropagation();
                    closeMenu();
                  }}
                ></button>
                <div
                  bind:this={menuElement}
                  style:top={`${openMenuPosition?.top ?? 0}px`}
                  style:left={`${openMenuPosition?.left ?? 0}px`}
                  style:visibility={openMenuPosition ? "visible" : "hidden"}
                  class="fixed z-30 w-44 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-surface-200 bg-white py-1 text-left shadow-lg"
                >
                  <a
                    href={resolve(
                      `/users/${encodeURIComponent(user.id)}/settings`,
                    )}
                    onclick={(e) => e.stopPropagation()}
                    class="block w-full px-3 py-2 text-left text-sm text-surface-700 hover:bg-surface-50"
                  >
                    {t("users.viewDetails")}
                  </a>
                  <a
                    href={resolve(
                      `/audit-logs?resource_type=user&resource_id=${encodeURIComponent(user.id)}`,
                    )}
                    onclick={(e) => e.stopPropagation()}
                    class="block w-full px-3 py-2 text-left text-sm text-surface-700 hover:bg-surface-50"
                  >
                    {t("users.auditLogs")}
                  </a>
                  <button
                    type="button"
                    disabled={!mutationStorageReady || userResourceBusy(user.id)}
                    onclick={(e) => {
                      e.stopPropagation();
                      handleToggleSuspend(user);
                    }}
                    class="w-full px-3 py-2 text-left text-sm text-surface-700 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {suspended ? t("users.restore") : t("Suspend")}
                  </button>
                  <div class="my-1 border-t border-surface-100"></div>
                  <button
                    type="button"
                    disabled={!mutationStorageReady || userResourceBusy(user.id)}
                    onclick={(e) => {
                      e.stopPropagation();
                      handleDelete(user);
                    }}
                    class="w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("users.delete")}
                  </button>
                </div>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </DataTableShell>
  <div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <ListPagination
      page={currentPage}
      total={totalUsers}
      {pageSize}
      totalPages={Math.max(1, Math.ceil(totalUsers / pageSize))}
      label={t("Users")}
      showSummary
      disabled={loading}
      onPageChange={changePage}
      class="flex-1"
    />
    <div class="flex justify-end gap-2 sm:hidden">
      <button
        type="button"
        disabled={loading || currentPage <= 1}
        onclick={() => changePage(currentPage - 1)}
        class="rounded-lg border border-surface-300 px-3 py-1.5 text-sm text-surface-600 disabled:opacity-40"
        >{t("pagination.previous")}</button
      >
      <button
        type="button"
        disabled={loading || currentPage * pageSize >= totalUsers}
        onclick={() => changePage(currentPage + 1)}
        class="rounded-lg border border-surface-300 px-3 py-1.5 text-sm text-surface-600 disabled:opacity-40"
        >{t("pagination.next")}</button
      >
    </div>
  </div>
{/if}

<DetailDrawer
  open={Boolean(selectedUser)}
  title={selectedUser ? String(displayName(selectedUser)) : t("users.detailDrawerTitle")}
  description={selectedUser ? String(selectedUser.email || selectedUser.id) : ""}
  statusLabel={selectedUser
    ? isSuspended(selectedUser)
      ? t("users.suspended")
      : t("users.active")
    : ""}
  statusTone={selectedUser ? (isSuspended(selectedUser) ? "danger" : "success") : "neutral"}
  closeLabel={t("users.close")}
  width="max-w-xl w-full sm:max-w-2xl"
  onClose={() => (selectedUser = null)}
>
  {#if selectedUser}
    {@const detail = selectedUser}
    {@const suspended = isSuspended(detail)}
    <div class="space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-surface-200 bg-surface-50 px-4 py-3">
        <div class="flex items-center gap-2 font-mono text-xs text-surface-600">
          <span class="truncate">{detail.id}</span>
          <CopyButton value={detail.id} description={t("users.userId")} />
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <a
            href={resolve(`/users/${encodeURIComponent(detail.id)}/settings`)}
            class="rounded-lg border border-surface-300 bg-white px-2.5 py-1 text-xs font-semibold text-surface-700 hover:bg-surface-50"
            >{t("users.viewDetails")}</a
          >
          <a
            href={resolve(
              `/audit-logs?resource_type=user&resource_id=${encodeURIComponent(detail.id)}`,
            )}
            class="rounded-lg border border-surface-200 bg-white px-2.5 py-1 text-xs font-medium text-surface-600 hover:bg-surface-50"
            >{t("users.auditLogs")}</a
          >
        </div>
      </div>

      <!-- 页签 -->
      <nav class="flex gap-1 border-b border-surface-200">
        {#each [["profile", t("users.profile")], ["security", t("users.security")], ["connectedAccounts", t("users.connectedAccounts")], ["rolesPermissions", t("users.rolesPermissions")]] as [key, label] (key)}
          <button
            onclick={() => key && switchTab(key)}
            class="-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition-colors {activeTab ===
            key
              ? 'border-brand-600 text-brand-600'
              : 'border-transparent text-surface-500 hover:text-surface-700'}"
            >{label}</button
          >
        {/each}
      </nav>

      {#if drawerLoading}
        <p class="text-sm text-surface-400">{t("Loading...")}</p>
      {:else if activeTab === "profile"}
        <dl
          class="divide-y divide-surface-100 rounded-xl border border-surface-200 bg-white"
        >
          {#each [["users.userId", detail.id], ["Email", detail.email || "-"], ["Phone", detail.phone || "-"], ["users.provider", providers(detail)
                .map((p) => providerLabel(p))
                .join(" · ") || "-"], ["users.lastSignIn", formatDate(detail.last_sign_in_at) || t("users.never")], ["users.createdAt", formatDay(detail.created_at) || "-"], ["users.suspendedUntil", suspended ? formatDay(detail.banned_until) || detail.banned_until : null]] as [labelKey, value] (labelKey)}
            {#if value}
              <div class="flex items-center justify-between gap-4 px-4 py-3">
                <dt class="text-sm text-surface-500">{t(labelKey || "")}</dt>
                <dd
                  class="break-all text-right text-sm font-medium text-surface-900"
                >
                  {value}
                </dd>
              </div>
            {/if}
          {/each}
        </dl>
      {:else if activeTab === "security"}
        <!-- MFA 因子：真实列表，点击重置，无需手填 ID -->
        <section>
          <h4 class="mb-2 text-sm font-semibold text-surface-700">
            {t("users.mfaFactors")}
          </h4>
          <div
            class="divide-y divide-surface-100 rounded-xl border border-surface-200 bg-white"
          >
            {#each (detail.factors || []).filter((factor) => factor.factor_type === "totp") as factor (factor.id)}
              <div class="flex items-center justify-between gap-3 px-4 py-3">
                <div class="min-w-0">
                  <div class="text-sm font-medium text-surface-900">
                    {factorTypeLabel(factor.factor_type)}
                  </div>
                  <div class="text-xs text-surface-400">
                    {factor.friendly_name || factor.id}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!mutationStorageReady || userResourceBusy(detail.id)}
                  onclick={() => handleResetFactor(factor.id)}
                  class="shrink-0 rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >{t("Reset Factor")}</button
                >
              </div>
            {:else}
              <div class="px-4 py-6 text-center text-sm text-surface-400">
                {t("users.noMfaFactors")}
              </div>
            {/each}
          </div>
        </section>

      {:else if activeTab === "connectedAccounts"}
        <div
          class="divide-y divide-surface-100 rounded-xl border border-surface-200 bg-white"
        >
          {#each detail.identities || [] as identity (identity.id)}
            <div class="flex items-center justify-between gap-3 px-4 py-3">
              <div class="flex min-w-0 items-center gap-3">
                <span
                  class="inline-flex shrink-0 items-center rounded-md bg-surface-100 px-2 py-0.5 text-xs font-medium text-surface-700"
                  >{providerLabel(identity.provider)}</span
                >
                <div class="min-w-0">
                  <div class="truncate text-sm font-medium text-surface-900">
                    {identity.identity_data?.["email"] ||
                      identity.identity_data?.["name"] ||
                      identity.identity_id ||
                      identity.id}
                  </div>
                  <div class="text-xs text-surface-400">
                    {formatDate(identity.last_sign_in_at) ||
                      formatDate(identity.created_at) ||
                      ""}
                  </div>
                </div>
              </div>
            </div>
          {:else}
            <div class="px-4 py-6 text-center text-sm text-surface-400">
              {t("users.noIdentities")}
            </div>
          {/each}
        </div>
      {:else if activeTab === "rolesPermissions"}
        <section>
          <div class="mb-4 rounded-xl border border-surface-200 bg-white p-4">
            <label
              for="drawer-application-context"
              class="mb-1 block text-sm font-medium text-surface-700"
              >{t("users.applicationContext")}</label
            >
            {#if applicationLoadError}
              <div class="flex items-center justify-between gap-3 text-sm text-red-700">
                <span>{t("users.applicationLoadFailed")}</span>
                <button
                  onclick={loadApplications}
                  class="shrink-0 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold hover:bg-red-50"
                  >{t("users.retryApplications")}</button
                >
              </div>
            {:else if !applicationsLoaded}
              <p class="text-sm text-surface-400">{t("Loading...")}</p>
            {:else}
              <select
                id="drawer-application-context"
                value={selectedApplicationId}
                onchange={changeApplication}
                class="w-full rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">{t("users.projectWide")}</option>
                {#each applications as application (applicationId(application))}
                  <option value={applicationId(application)}>
                    {applicationLabel(application)}
                  </option>
                {/each}
              </select>
            {/if}
          </div>
          <h4 class="mb-2 text-sm font-semibold text-surface-700">
            {t("users.assignedRoles")}
          </h4>
          <div
            class="divide-y divide-surface-100 rounded-xl border border-surface-200 bg-white"
          >
            {#if rolesPermissionsLoading}
              <div class="px-4 py-6 text-center text-sm text-surface-400">
                {t("Loading...")}
              </div>
            {:else}
              {#each roles as assignment (roleKey(assignment))}
                {@const role = roleFromAssignment(assignment)}
                <div class="flex items-center justify-between gap-3 px-4 py-3">
                  <div class="min-w-0">
                    <div class="truncate text-sm font-medium text-surface-900">
                      {role.name}
                    </div>
                    {#if role.description}<div
                        class="truncate text-xs text-surface-400"
                      >
                        {role.description}
                      </div>{/if}
                  </div>
                </div>
              {:else}
                <div class="px-4 py-6 text-center text-sm text-surface-400">
                  {t("users.noRoles")}
                </div>
              {/each}
            {/if}
          </div>
        </section>
        <section>
          <h4 class="mb-2 text-sm font-semibold text-surface-700">
            {t("users.permissions")}
          </h4>
          <p class="mb-1 text-xs text-surface-400">
            {t("users.permissionsHint")}
          </p>
          <p class="mb-3 text-xs text-surface-500">
            {t("users.permissionsSource")}
          </p>
          {#if rolesPermissionsLoading}
            <div
              class="rounded-xl border border-surface-200 bg-white px-4 py-6 text-center text-sm text-surface-400"
            >
              {t("Loading...")}
            </div>
          {:else if permissions.length}
            <div class="grid gap-2">
              {#each permissions as perm (permissionKey(perm))}
                {@const item = normalizePermission(perm)}
                {@const label = permissionLabel(item, t)}
                {@const description = permissionDescription(item, t)}
                <div
                  class="rounded-lg border border-surface-200 bg-white px-3 py-2"
                >
                  <div class="flex items-center justify-between gap-3">
                    <span
                      class="truncate text-sm font-medium text-surface-900"
                      title={item.name}>{label}</span
                    >
                    <code
                      class="inline-block max-w-[12rem] shrink-0 truncate rounded border border-surface-100 bg-surface-50 px-1.5 py-0.5 text-[11px] text-surface-400"
                      >{item.name}</code
                    >
                  </div>
                  {#if description}
                    <p class="mt-1 text-xs text-surface-500">{description}</p>
                  {/if}
                </div>
              {/each}
            </div>
          {:else}
            <div
              class="rounded-xl border border-surface-200 bg-white px-4 py-6 text-center text-sm text-surface-400"
            >
              {t("users.noPermissions")}
            </div>
          {/if}
        </section>
      {/if}
    </div>
  {/if}
</DetailDrawer>
