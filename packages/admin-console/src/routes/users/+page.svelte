<script lang="ts">
  import DataTableShell from '@svadmin/ui/components/DataTableShell.svelte';
  import DetailDrawer from '@svadmin/ui/components/DetailDrawer.svelte';
  import EmptyState from '@svadmin/ui/components/EmptyState.svelte';
  import FeedbackNotice from '@svadmin/ui/components/content/FeedbackNotice.svelte';
  import FilterToolbar from '@svadmin/ui/components/content/FilterToolbar.svelte';
  import ListPagination from '@svadmin/ui/components/ListPagination.svelte';
  import { notification } from '@svadmin/ui';
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { UserView, UserRoleView, UserPermissionView, ApplicationView, RoleView, KeyedOperation, ValueEvent } from "#lib/management-view-types.js";
  import { onMount, tick } from "svelte";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { page } from "$app/state";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import UserSummaryHeader from "#lib/components/users/UserSummaryHeader.svelte";
  import { readQueryParam, syncQueryParams } from "#lib/url-query-sync.js";
  import { t } from "#lib/i18n.js";
  import UserProfileTab from "./UserProfileTab.svelte";
  import UserRolesTab from "./UserRolesTab.svelte";
  import UserBatchBar from "./UserBatchBar.svelte";
  import UserCreateDrawer from "./UserCreateDrawer.svelte";
  import UserUnverifiedMutationsBanner from "./UserUnverifiedMutationsBanner.svelte";
  import UserRowSummaryCells from "./UserRowSummaryCells.svelte";
  import {
    displayName,
    factorTypeLabel,
    providerLabel,
    providers,
  } from "./user-helpers.js";
  import {
    completeUserSearch,
    createdUserFromReadBack,
    executeBatchUserMutation,
    factorStillPresent,
    isSuspended,
    nextRowMenuFocusIndex,
    parseUserMutationLocks,
    type UserMutationContext,
    type UserMutationLock,
    userIdentity,
    userMutationKey,
    userNotFound,
    validatedUser,
  } from "./user-mutation-helpers.js";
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
    assignRole,
    getUserRoles,
    getUserPermissions,
    listApplications,
    listRoles,
  } from "#lib/api/client.js";
  import { buildUsersCsv, buildUsersJson } from "./user-export.js";

  const USER_MUTATION_LOCKS_KEY =
    "supaoauth.admin.user-mutation-locks.v1";

  type UserOperation = KeyedOperation<string, UserMutationContext>;
  type PermissionLoadContext = { generation: number; userId: string; applicationId: string };
  const initialUserSearchQuery = readQueryParam("q") ?? "";
  const initialUserPageQuery = Number(readQueryParam("page") || "1");
  const initialUserStatusQuery = readQueryParam("status");
  let users = $state<UserView[]>([]);
  let loading = $state(true);
  let error = $state<unknown>(null);
  let search = $state(initialUserSearchQuery);
  let searchDraft = $state(initialUserSearchQuery);
  let statusFilter = $state<"all" | "active" | "suspended">(
    initialUserStatusQuery === "active" || initialUserStatusQuery === "suspended"
      ? initialUserStatusQuery
      : "all",
  );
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

  // 批量操作
  let selectedUserIds = $state<string[]>([]);
  let batchPending = $state(false);
  let batchRoleId = $state("");
  let availableRoles = $state<RoleView[]>([]);
  let rolesCatalogLoaded = $state(false);
  let batchNotice = $state<{ tone: "info" | "warning" | "danger"; message: string } | null>(null);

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

  async function readCompleteUserSearch(email: string) {
    return completeUserSearch(
      await listUsers({ page: 1, limit: 100, search: email }),
    );
  }

  async function readUserDetail(userId: string) {
    return validatedUser(await getUser(userId), userId);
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

  const filteredUsers = $derived(
    users.filter((candidate) => {
      if (statusFilter === "active") return !isSuspended(candidate);
      if (statusFilter === "suspended") return isSuspended(candidate);
      return true;
    }),
  );
  const activeUserFilterCount = $derived(statusFilter === "all" ? 0 : 1);
  const selectedUserIdSet = $derived(new Set(selectedUserIds));
  const selectedUsers = $derived(
    filteredUsers.filter((candidate) => selectedUserIdSet.has(candidate.id)),
  );
  const allVisibleSelected = $derived(
    filteredUsers.length > 0 && selectedUsers.length === filteredUsers.length,
  );
  const selectedActiveCount = $derived(
    selectedUsers.filter((candidate) => !isSuspended(candidate)).length,
  );
  const selectedSuspendedCount = $derived(
    selectedUsers.filter((candidate) => isSuspended(candidate)).length,
  );

  function toggleSelectUser(userId: string) {
    batchNotice = null;
    if (selectedUserIdSet.has(userId)) {
      selectedUserIds = selectedUserIds.filter((id) => id !== userId);
    } else {
      selectedUserIds = [...selectedUserIds, userId];
    }
  }

  function toggleSelectAllVisible() {
    batchNotice = null;
    if (allVisibleSelected) {
      selectedUserIds = [];
    } else {
      selectedUserIds = filteredUsers.map((candidate) => candidate.id);
    }
  }

  async function ensureBatchRolesLoaded() {
    if (rolesCatalogLoaded) return;
    try {
      const response = await listRoles();
      availableRoles = collectionItems<RoleView>(response);
      rolesCatalogLoaded = true;
    } catch {
      // Keep selector empty without blocking batch suspend/restore
    }
  }

  $effect(() => {
    if (selectedUserIds.length > 0 && !rolesCatalogLoaded) {
      void ensureBatchRolesLoaded();
    }
  });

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
      const visibleIds = new Set(users.map((entry) => entry.id));
      selectedUserIds = selectedUserIds.filter((id) => visibleIds.has(id));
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
      status: statusFilter !== "all" ? statusFilter : null,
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
    statusFilter = "all";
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
      notification.success(t("toast.created"));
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
      notification.success(t("toast.updated"));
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
      notification.success(t("toast.deleted"));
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
      notification.success(t("toast.updated"));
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

  function rowMenuItems(): HTMLElement[] {
    if (!menuElement) return [];
    return Array.from(menuElement.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
      (item) => !(item instanceof HTMLButtonElement && item.disabled),
    );
  }

  $effect(() => {
    if (!openMenuId || !openMenuPosition || !menuElement) return;
    const firstItem = rowMenuItems()[0];
    if (firstItem) {
      queueMicrotask(() => firstItem.focus());
    }
  });

  function handleMenuKeydown(event: KeyboardEvent) {
    if (!openMenuId) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      const triggerId = openMenuId;
      closeMenu();
      const trigger = document.querySelector<HTMLElement>(
        `[data-row-menu-trigger="${CSS.escape(triggerId)}"]`,
      );
      trigger?.focus();
      return;
    }
    const items = rowMenuItems();
    const activeIndex =
      document.activeElement instanceof HTMLElement
        ? items.indexOf(document.activeElement)
        : -1;
    const nextIndex = nextRowMenuFocusIndex(event.key, activeIndex, items.length);
    if (nextIndex !== null) {
      event.preventDefault();
      items[nextIndex]?.focus();
    }
  }

  async function handleBatchSuspend(shouldSuspend: boolean) {
    if (batchPending || !mutationStorageReady) return;
    const targets = selectedUsers.filter(
      (candidate) => isSuspended(candidate) !== shouldSuspend && !userResourceBusy(candidate.id),
    );
    if (targets.length === 0) {
      batchNotice = { tone: "warning", message: t("users.batch.noEligibleUsers") };
      return;
    }
    const confirmed = await confirm(
      t(shouldSuspend ? "users.batch.confirmSuspend" : "users.batch.confirmRestore", {
        count: targets.length,
      }),
    );
    if (!confirmed) return;

    batchPending = true;
    batchNotice = null;
    const { succeeded, failed, succeededIds } = await executeBatchUserMutation(
      targets,
      (target) => target.id,
      (target) => (shouldSuspend ? suspendUser(target.id, {}) : unsuspendUser(target.id)),
    );
    selectedUserIds = selectedUserIds.filter((id) => !succeededIds.has(id));
    await load();
    batchPending = false;
    if (failed === 0) {
      notification.success(t("users.batch.successSummary", { count: succeeded }));
    } else {
      batchNotice = {
        tone: "warning",
        message: t("users.batch.partialSummary", { succeeded, failed }),
      };
    }
  }

  async function handleBatchAssignRole() {
    if (batchPending || !batchRoleId) return;
    const targets = selectedUsers.filter((candidate) => !userResourceBusy(candidate.id));
    if (targets.length === 0) {
      batchNotice = { tone: "warning", message: t("users.batch.noEligibleUsers") };
      return;
    }
    const confirmed = await confirm(
      t("users.batch.confirmAssignRole", { count: targets.length }),
    );
    if (!confirmed) return;

    batchPending = true;
    batchNotice = null;
    const { succeeded, failed, succeededIds } = await executeBatchUserMutation(
      targets,
      (target) => target.id,
      (target) => assignRole(batchRoleId, { user_id: target.id }),
    );
    selectedUserIds = selectedUserIds.filter((id) => !succeededIds.has(id));
    batchPending = false;
    if (failed === 0) {
      notification.success(t("users.batch.successSummary", { count: succeeded }));
    } else {
      batchNotice = {
        tone: "warning",
        message: t("users.batch.partialSummary", { succeeded, failed }),
      };
    }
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
    description={!loading
      ? totalUsers === 1
        ? t("users.userCountSingular", { count: totalUsers })
        : t("users.userCount", { count: totalUsers })
      : ""}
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
      disabled={loading || users.length === 0}
      onclick={() => {
        const blob = new Blob([buildUsersCsv(users)], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "supaoauth-users.csv";
        a.click();
        URL.revokeObjectURL(url);
      }}
      class="rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50 disabled:opacity-50"
    >
      {t("users.exportCsv")}
    </button>
    <button
      type="button"
      disabled={loading || users.length === 0}
      onclick={() => {
        const blob = new Blob([buildUsersJson(users)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "supaoauth-users.json";
        a.click();
        URL.revokeObjectURL(url);
      }}
      class="rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50 disabled:opacity-50"
    >
      {t("users.exportJson")}
    </button>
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
    advancedLabel={t("common.filters")}
    activeFilterCount={activeUserFilterCount}
  >
    {#snippet filters()}
      <select
        data-users-status-filter
        aria-label={t("users.filterStatusLabel")}
        bind:value={statusFilter}
        class="h-9 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-700"
      >
        <option value="all">{t("users.filterStatusAll")}</option>
        <option value="active">{t("users.filterStatusActive")}</option>
        <option value="suspended">{t("users.filterStatusSuspended")}</option>
      </select>
    {/snippet}

    {#snippet actions()}
      <button
        type="submit"
        class="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700"
        >{t("Apply")}</button
      >
      {#if search || statusFilter !== "all"}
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
  <FeedbackNotice message={mutationStorageError} tone="danger" priority="blocking" class="mb-4" />
{/if}

{#if userUnverifiedMutations.length}
  <UserUnverifiedMutationsBanner
    locks={userUnverifiedMutations}
    {mutationStorageReady}
    isOwnerPending={(ownerId) => userResourcePending(ownerId)}
    onAcknowledge={(lock) => acknowledgeUserMutation(lock)}
  />
{/if}

{#if error}
  <FeedbackNotice message={errorMessage(error)} tone="danger" priority="blocking" class="mb-4">
    {#snippet action()}
      <button
        type="button"
        onclick={() => (error = null)}
        class="text-xs font-medium text-surface-600 underline hover:text-surface-900"
      >
        {t("Close")}
      </button>
    {/snippet}
  </FeedbackNotice>
{/if}

<UserCreateDrawer
  open={showCreate}
  bind:newUser
  onClose={() => (showCreate = false)}
>
  {#snippet submitAction()}
    <button
      disabled={!newUser.email.trim() ||
        !newUser.password ||
        !mutationStorageReady ||
        userResourceBusy("new")}
      onclick={handleCreateUser}
      class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
      >{t("Create")}</button
    >
  {/snippet}
</UserCreateDrawer>

{#if loading}
  <div class="space-y-3 rounded-xl border border-surface-200 bg-white p-6" aria-busy="true">
    <div class="h-5 w-36 animate-pulse rounded bg-surface-100"></div>
    <div class="h-12 animate-pulse rounded bg-surface-100"></div>
    <div class="h-12 animate-pulse rounded bg-surface-100"></div>
  </div>
{:else if filteredUsers.length === 0}
  <EmptyState
    title={t("No users found")}
    {...(search ? { description: t("users.searchPlaceholder") } : {})}
    class="rounded-xl border border-surface-200 bg-surface-50 p-8"
  >
    {#snippet extra()}
      {#if search || statusFilter !== "all"}
        <button
          type="button"
          onclick={clearUserSearch}
          class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 hover:bg-surface-50"
        >
          {t("audit.clearFilters")}
        </button>
      {/if}
    {/snippet}
  </EmptyState>
{:else}
  <UserBatchBar
    selectedCount={selectedUserIds.length}
    totalCount={filteredUsers.length}
    {batchPending}
    {selectedActiveCount}
    {selectedSuspendedCount}
    {mutationStorageReady}
    {availableRoles}
    bind:batchRoleId
    {batchNotice}
    onClear={() => {
      selectedUserIds = [];
      batchNotice = null;
    }}
    onBatchSuspend={(shouldSuspend) => void handleBatchSuspend(shouldSuspend)}
    onBatchAssignRole={() => void handleBatchAssignRole()}
  />
  <DataTableShell
    caption={t("users.tableCaption")}
    count={totalUsers}
    stickyActions
  >
    <table class="w-full min-w-[48rem] whitespace-nowrap text-sm">
      <thead class="border-b border-surface-200 bg-surface-50">
        <tr>
          <th class="w-10 px-4 py-3 text-left">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              aria-label={t("users.selectAll")}
              onchange={toggleSelectAllVisible}
              class="h-4 w-4 rounded border-surface-300"
            />
          </th>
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
            <td class="w-10 px-4 py-3" onclick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                checked={selectedUserIdSet.has(user.id)}
                aria-label={t("users.selectRow", { email: user.email || user.id })}
                onchange={() => toggleSelectUser(user.id)}
                class="h-4 w-4 rounded border-surface-300"
              />
            </td>
            <UserRowSummaryCells {user} {suspended} />
            <td class="relative px-4 py-3 text-right">
              <button
                type="button"
                data-row-menu-trigger={user.id}
                aria-haspopup="menu"
                aria-expanded={openMenuId === user.id}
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
                  role="menu"
                  tabindex="-1"
                  aria-label={t("users.moreActions")}
                  onkeydown={handleMenuKeydown}
                  style:top={`${openMenuPosition?.top ?? 0}px`}
                  style:left={`${openMenuPosition?.left ?? 0}px`}
                  style:visibility={openMenuPosition ? "visible" : "hidden"}
                  class="fixed z-30 w-44 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-surface-200 bg-white py-1 text-left shadow-lg"
                >
                  <a
                    role="menuitem"
                    href={resolve(
                      `/users/${encodeURIComponent(user.id)}/settings`,
                    )}
                    onclick={(e) => e.stopPropagation()}
                    class="block w-full px-3 py-2 text-left text-sm text-surface-700 hover:bg-surface-50 focus:bg-surface-50 focus:outline-none"
                  >
                    {t("users.viewDetails")}
                  </a>
                  <a
                    role="menuitem"
                    href={resolve(
                      `/audit-logs?resource_type=user&resource_id=${encodeURIComponent(user.id)}`,
                    )}
                    onclick={(e) => e.stopPropagation()}
                    class="block w-full px-3 py-2 text-left text-sm text-surface-700 hover:bg-surface-50 focus:bg-surface-50 focus:outline-none"
                  >
                    {t("users.auditLogs")}
                  </a>
                  <button
                    role="menuitem"
                    type="button"
                    disabled={!mutationStorageReady || userResourceBusy(user.id)}
                    onclick={(e) => {
                      e.stopPropagation();
                      handleToggleSuspend(user);
                    }}
                    class="w-full px-3 py-2 text-left text-sm text-surface-700 hover:bg-surface-50 focus:bg-surface-50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {suspended ? t("users.restore") : t("Suspend")}
                  </button>
                  <div class="my-1 border-t border-surface-100"></div>
                  <button
                    role="menuitem"
                    type="button"
                    disabled={!mutationStorageReady || userResourceBusy(user.id)}
                    onclick={(e) => {
                      e.stopPropagation();
                      handleDelete(user);
                    }}
                    class="w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 focus:bg-red-50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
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
      rangeStart={totalUsers === 0 || filteredUsers.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}
      rangeEnd={totalUsers === 0 || filteredUsers.length === 0 ? 0 : Math.min(totalUsers, (currentPage - 1) * pageSize + filteredUsers.length)}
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
      <UserSummaryHeader userId={detail.id} />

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
        <div class="space-y-3" aria-busy="true" aria-label={t("Loading...")}>
          <div class="h-10 animate-pulse rounded-lg bg-surface-100"></div>
          <div class="h-24 animate-pulse rounded-lg bg-surface-100"></div>
          <div class="h-16 animate-pulse rounded-lg bg-surface-100"></div>
        </div>
      {:else if activeTab === "profile" || activeTab === "connectedAccounts"}
        <UserProfileTab
          mode={activeTab}
          {detail}
          {suspended}
        />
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
      {:else if activeTab === "rolesPermissions"}
        <UserRolesTab
          {applications}
          {applicationsLoaded}
          {applicationLoadError}
          {selectedApplicationId}
          {roles}
          {permissions}
          {rolesPermissionsLoading}
          onRetryApplications={loadApplications}
          onChangeApplication={changeApplication}
        />
      {/if}
    </div>
  {/if}
</DetailDrawer>
