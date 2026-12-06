<script lang="ts">
  import { CopyButton, DataTableShell } from "@svadmin/ui";
  import ContentPageHeader from "@svadmin/ui/components/content/ContentPageHeader.svelte";
  import type { RoleView, PermissionView, UserView, ApplicationView, OrganizationView, AssignmentView, ResourceLoadContext, Operation, KeyedOperation, CollectionPage, CollectionPayload, ValueEvent } from "#lib/management-view-types.js";
  import { onDestroy, onMount, tick } from "svelte";
  import { page } from "$app/state";
  import { resolve } from "#lib/sveltekit-paths.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import { readQueryParam, syncQueryParams } from "#lib/url-query-sync.js";
  import { t } from "#lib/i18n.js";
  import {
    applicationId,
    applicationLabel,
    assignmentApplication,
    assignmentAuditHref,
    assignmentCreatedAt,
    assignmentIdOf,
    assignmentKey,
    assignmentOrganization,
    assignmentTarget,
    confirmPermissionChange,
    customPermissions,
    findPermission,
    formatCount,
    formatText,
    groupCoverage,
    normalizeText,
    organizationId,
    organizationLabel,
    permissionNames,
    permissionsOf,
    riskBadge,
    roleRisk,
    userId,
    userLabel,
  } from "#lib/roles-view-helpers.js";
  import RequestState from "#lib/components/RequestState.svelte";
  import {
    collectionPage,
    collectionItems,
    errorMessage,
    completeCollectionItems,
    createLatestRequestTracker,
    createOperationTracker,
    isLatestResourceLoad,
    mergeCollectionPages,
    resourceOwnedItems,
  } from "#lib/resource-page.js";
  import {
    PERMISSION_CATALOG,
    PERMISSION_GROUPS,
    permissionDescription,
    permissionLabel,
    permissionMeta,
  } from "#lib/permission-catalog.js";
  import {
    listApplications,
    listOrganizations,
    listRoles,
    listUsers,
    createRole,
    updateRole,
    deleteRole,
    createRolePermission,
    deleteRolePermission,
    assignRole,
    listRoleAssignments,
    revokeRole,
  } from "#lib/api/client.js";

  type RoleListContext = ResourceLoadContext & { ownerRoleId: string | null };
  type RoleOperation = Operation<RoleListContext>;
  type TargetPageContext = { pageContext: ResourceLoadContext; page: number; search: string; mode: string };
  type TargetRequest = KeyedOperation<string, TargetPageContext>;
  type PermissionDraft = Pick<PermissionView, "name" | "description">;
  type CatalogPermission = (typeof PERMISSION_CATALOG)[number];
  type RoleTemplate = (typeof roleTemplates)[number];
  let roles = $state<RoleView[]>([]);
  let loading = $state(true);
  let saving = $state(false);
  const mutationTracker = createOperationTracker((pending) => {
    saving = pending;
  });
  let error = $state<string | null>(null);
  let showCreate = $state(false);
  let newRole = $state({ name: "", description: "" });
  const initialRoleIdQuery = readQueryParam("role");
  const initialRoleTabQuery = readQueryParam("tab");
  let selectedRoleId = $state<string | null>(initialRoleIdQuery || null);
  let activeRoleTab = $state<"permissions" | "assignments" | "advanced">(
    initialRoleTabQuery === "assignments" || initialRoleTabQuery === "advanced"
      ? initialRoleTabQuery
      : "permissions",
  );
  let search = $state("");
  let selectedGroup = $state("all");
  let permissionQuery = $state("");
  let expandedGroups = $state<Record<string, boolean>>({});

  function isCatalogGroupOpen(groupKey: string, index: number) {
    if (permissionQuery.trim().length > 0 || selectedGroup !== "all") return true;
    if (groupKey in expandedGroups) return Boolean(expandedGroups[groupKey]);
    return index === 0;
  }

  function toggleCatalogGroup(groupKey: string, index: number) {
    expandedGroups = {
      ...expandedGroups,
      [groupKey]: !isCatalogGroupOpen(groupKey, index),
    };
  }

  function expandAllCatalogGroups() {
    const next: Record<string, boolean> = {};
    for (const entry of visibleCatalogGroups) next[entry.group] = true;
    expandedGroups = { ...expandedGroups, ...next };
  }

  function collapseAllCatalogGroups() {
    const next: Record<string, boolean> = {};
    for (const entry of visibleCatalogGroups) next[entry.group] = false;
    expandedGroups = { ...expandedGroups, ...next };
  }
  let customPermission = $state({ name: "", description: "" });
  let cloneRole = $state({ name: "", description: "" });
  let showClone = $state(false);
  let assignmentForm = $state({
    targetType: "user",
    targetId: "",
    applicationId: "",
    organizationId: "",
    assignmentId: "",
  });
  let assignments = $state<AssignmentView[]>([]);
  let assignmentsLoading = $state(false);
  let assignmentMessage = $state<string | null>(null);
  let assignmentError = $state<unknown>(null);
  let users = $state<UserView[]>([]);
  let applications = $state<ApplicationView[]>([]);
  let organizations = $state<OrganizationView[]>([]);
  let targetSearch = $state("");
  let organizationSearch = $state("");
  let userTargetSearch = $state("");
  let organizationTargetSearch = $state("");
  let userTargetResultsVisible = $state(false);
  let organizationTargetResultsVisible = $state(false);
  let userTargetPage = $state(1);
  let organizationTargetPage = $state(1);
  let userTargetTotal = $state(0);
  let organizationTargetTotal = $state(0);
  let userTargetsLoading = $state(false);
  let applicationTargetsLoading = $state(false);
  let organizationTargetsLoading = $state(false);
  let userTargetError = $state<unknown>(null);
  let applicationTargetError = $state<unknown>(null);
  let organizationTargetError = $state<unknown>(null);
  let roleListElement = $state<HTMLElement | null>(null);
  const targetRequests = createLatestRequestTracker();
  const TARGET_PAGE_LIMIT = 25;
  const targetLoadError = $derived(
    (assignmentForm.targetType === "user"
      ? userTargetError
      : applicationTargetError) || organizationTargetError,
  );
  const targetsLoading = $derived(
    (assignmentForm.targetType === "user"
      ? userTargetsLoading
      : applicationTargetsLoading) || organizationTargetsLoading,
  );
  let editingRoleId = $state<string | null>(null);
  let editRole = $state({ name: "", description: "" });
  let pageLoadGeneration = 0;
  let assignmentLoadGeneration = 0;
  let assignmentsOwnerRoleId = $state<string | null>(null);

  const roleTemplates = [
    {
      id: "admin",
      name: "admin",
      titleKey: "roles.templateAdmin",
      descKey: "roles.templateAdminDesc",
      riskLevel: "high",
      permissions: PERMISSION_CATALOG.map((permission) => permission.name),
    },
    {
      id: "auditor",
      name: "auditor",
      titleKey: "roles.templateAuditor",
      descKey: "roles.templateAuditorDesc",
      riskLevel: "low",
      permissions: [
        "users.read",
        "applications.read",
        "api_resources.read",
        "webhooks.read",
        "audit.read",
        "security.read",
        "operations.read",
      ],
    },
    {
      id: "operator",
      name: "operator",
      titleKey: "roles.templateOperator",
      descKey: "roles.templateOperatorDesc",
      riskLevel: "medium",
      permissions: [
        "resource.read",
        "resource.write",
        "users.read",
        "applications.read",
        "operations.read",
      ],
    },
    {
      id: "service_account",
      name: "service_account",
      titleKey: "roles.templateServiceAccount",
      descKey: "roles.templateServiceAccountDesc",
      riskLevel: "low",
      permissions: ["resource.read", "resource.write", "api_resources.read"],
    },
  ];

  function roleMatches(role: RoleView, term: string) {
    if (!term) return true;
    const haystack = [role.name, role.description]
      .map(normalizeText)
      .join(" ");
    return haystack.includes(term);
  }

  function roleByName(name: string) {
    return roles.find(
      (role) => normalizeText(role.name) === normalizeText(name),
    );
  }

  function chooseTarget(id: string) {
    if (saving) return;
    assignmentForm = { ...assignmentForm, targetId: id };
    targetSearch = "";
    userTargetResultsVisible = false;
  }

  function clearOrganization() {
    if (saving) return;
    assignmentForm = { ...assignmentForm, organizationId: "" };
    organizationTargetResultsVisible = false;
  }

  function chooseOrganization(id: string) {
    if (saving) return;
    assignmentForm = { ...assignmentForm, organizationId: id };
    organizationSearch = "";
    organizationTargetResultsVisible = false;
  }

  function currentPageLoadContext() {
    return {
      generation: pageLoadGeneration,
      resourceId: "roles",
      tab: "list",
    };
  }

  function isCurrentPageLoad(loadContext: ResourceLoadContext) {
    return isLatestResourceLoad(loadContext, currentPageLoadContext());
  }

  function roleListMutationContext(ownerRoleId: string | null) {
    return { ...currentPageLoadContext(), ownerRoleId: ownerRoleId || null };
  }

  function operationOwnsSelectedRole(operation: RoleOperation) {
    const ownerRoleId = operation.ownerContext.ownerRoleId;
    return !ownerRoleId || ownerRoleId === selectedRoleId;
  }

  function isCurrentRoleListMutation(operation: RoleOperation) {
    return (
      mutationTracker.isCurrent(operation) &&
      isCurrentPageLoad(operation.ownerContext) &&
      operationOwnsSelectedRole(operation)
    );
  }

  function isActiveRoleListMutation(operation: Operation<unknown>) {
    return mutationTracker.isCurrent(operation);
  }

  function isActiveOwnedRoleMutation(operation: RoleOperation) {
    return (
      isActiveRoleListMutation(operation) &&
      operationOwnsSelectedRole(operation)
    );
  }

  function invalidateAssignmentLoad() {
    assignmentLoadGeneration += 1;
    assignments = [];
    assignmentsOwnerRoleId = null;
    assignmentError = null;
    assignmentsLoading = false;
  }

  function nextPageLoadContext() {
    return {
      generation: pageLoadGeneration + 1,
      resourceId: "roles",
      tab: "list",
    };
  }

  function preparePageLoad(loadContext: ResourceLoadContext) {
    pageLoadGeneration = loadContext.generation;
    invalidateAssignmentLoad();
    loading = true;
  }

  function commitRoles(rolesResponse: CollectionPayload<RoleView>) {
    roles = collectionItems(rolesResponse);
    if (!selectedRoleId || !roles.some((role) => role.id === selectedRoleId)) {
      selectedRoleId = roles[0]?.id || null;
    }
  }

  async function load() {
    mutationTracker.invalidate();
    return loadRoles();
  }

  async function loadRoles() {
    const loadContext = nextPageLoadContext();
    preparePageLoad(loadContext);
    try {
      const [rolesResponse] = await Promise.all([
        listRoles(),
        loadAssignmentTargets(loadContext),
      ]);
      if (!isCurrentPageLoad(loadContext)) return;
      commitRoles(rolesResponse);
      await loadRoleAssignments(selectedRoleId);
      if (isCurrentPageLoad(loadContext)) error = null;
    } catch (requestError) {
      if (isCurrentPageLoad(loadContext)) error = errorMessage(requestError);
    } finally {
      if (isCurrentPageLoad(loadContext)) loading = false;
    }
  }

  function targetRequestIsCurrent(request: KeyedOperation<string, { pageContext: ResourceLoadContext }>) {
    return (
      targetRequests.isCurrent(request) &&
      isCurrentPageLoad(request.ownerContext.pageContext)
    );
  }

  function targetPageQuery(request: TargetRequest) {
    return {
      page: request.ownerContext.page,
      limit: TARGET_PAGE_LIMIT,
      search: request.ownerContext.search,
    };
  }

  function mergedTargetPage<T>(currentTargets: T[], page: CollectionPage<T>, request: TargetRequest, identifyTarget: (target: T) => string) {
    return request.ownerContext.mode === "append"
      ? mergeCollectionPages(currentTargets, page.items, identifyTarget)
      : page.items;
  }

  function commitUserTargetPage(request: TargetRequest, page: CollectionPage<UserView>) {
    users = mergedTargetPage(users, page, request, userId);
    userTargetPage = page.page;
    userTargetTotal = page.total;
  }

  function commitOrganizationTargetPage(request: TargetRequest, page: CollectionPage<OrganizationView>) {
    organizations = mergedTargetPage(
      organizations,
      page,
      request,
      organizationId,
    );
    organizationTargetPage = page.page;
    organizationTargetTotal = page.total;
  }

  async function loadApplicationTargets(pageContext: ResourceLoadContext) {
    const request = targetRequests.begin("applications", { pageContext });
    applicationTargetsLoading = true;
    applicationTargetError = null;
    try {
      const response = await listApplications();
      if (!targetRequestIsCurrent(request)) return;
      applications = completeCollectionItems<ApplicationView>(response);
    } catch (requestError) {
      if (targetRequestIsCurrent(request)) applicationTargetError = requestError;
    } finally {
      if (targetRequestIsCurrent(request)) applicationTargetsLoading = false;
    }
  }

  async function loadUserTargets(pageContext: ResourceLoadContext, requestedPage = 1, mode = "replace") {
    const request = targetRequests.begin("users", {
      pageContext,
      page: requestedPage,
      search: userTargetSearch,
      mode,
    });
    userTargetsLoading = true;
    userTargetError = null;
    try {
      const page = collectionPage<UserView>(await listUsers(targetPageQuery(request)));
      if (!targetRequestIsCurrent(request)) return;
      commitUserTargetPage(request, page);
    } catch (requestError) {
      if (targetRequestIsCurrent(request)) userTargetError = requestError;
    } finally {
      if (targetRequestIsCurrent(request)) userTargetsLoading = false;
    }
  }

  async function loadOrganizationTargets(
    pageContext: ResourceLoadContext,
    requestedPage = 1,
    mode = "replace",
  ) {
    const request = targetRequests.begin("organizations", {
      pageContext,
      page: requestedPage,
      search: organizationTargetSearch,
      mode,
    });
    organizationTargetsLoading = true;
    organizationTargetError = null;
    try {
      const page = collectionPage<OrganizationView>(
        await listOrganizations(targetPageQuery(request)),
      );
      if (!targetRequestIsCurrent(request)) return;
      commitOrganizationTargetPage(request, page);
    } catch (requestError) {
      if (targetRequestIsCurrent(request)) organizationTargetError = requestError;
    } finally {
      if (targetRequestIsCurrent(request)) organizationTargetsLoading = false;
    }
  }

  function loadAssignmentTargets(pageContext: ResourceLoadContext) {
    return Promise.all([
      loadUserTargets(pageContext),
      loadApplicationTargets(pageContext),
      loadOrganizationTargets(pageContext),
    ]);
  }

  function applyUserTargetSearch(event: SubmitEvent) {
    event.preventDefault();
    userTargetSearch = targetSearch.trim();
    userTargetResultsVisible = true;
    void loadUserTargets(currentPageLoadContext());
  }

  function applyOrganizationTargetSearch(event: SubmitEvent) {
    event.preventDefault();
    organizationTargetSearch = organizationSearch.trim();
    organizationTargetResultsVisible = true;
    void loadOrganizationTargets(currentPageLoadContext());
  }

  function loadMoreUserTargets() {
    void loadUserTargets(
      currentPageLoadContext(),
      userTargetPage + 1,
      "append",
    );
  }

  function loadMoreOrganizationTargets() {
    void loadOrganizationTargets(
      currentPageLoadContext(),
      organizationTargetPage + 1,
      "append",
    );
  }

  function changeAssignmentTargetType(event: ValueEvent<HTMLSelectElement>) {
    const targetType = event.currentTarget.value;
    assignmentForm = {
      ...assignmentForm,
      targetType,
      targetId: "",
      applicationId: "",
    };
    if (targetType === "user") {
      targetSearch = userTargetSearch;
      void loadUserTargets(currentPageLoadContext());
      return;
    }
    targetSearch = "";
    targetRequests.invalidate("users");
    userTargetsLoading = false;
    userTargetError = null;
  }

  function currentAssignmentLoadContext() {
    return {
      generation: assignmentLoadGeneration,
      resourceId: selectedRoleId || "",
      tab: "assignments",
    };
  }

  function isCurrentAssignmentLoad(loadContext: ResourceLoadContext) {
    return isLatestResourceLoad(
      loadContext,
      currentAssignmentLoadContext(),
    );
  }

  function selectedRoleOwnsAssignments(role: RoleView | null) {
    return Boolean(
      role &&
        role.id === selectedRoleId &&
        role.id === assignmentsOwnerRoleId,
    );
  }

  function currentAssignmentMutationContext(role: RoleView) {
    return selectedRoleOwnsAssignments(role)
      ? currentAssignmentLoadContext()
      : null;
  }

  function isCurrentAssignmentMutation(operation: Operation<ResourceLoadContext>) {
    return (
      mutationTracker.isCurrent(operation) &&
      isCurrentAssignmentLoad(operation.ownerContext)
    );
  }

  function nextAssignmentLoadContext(roleId: string | null) {
    return {
      generation: assignmentLoadGeneration + 1,
      resourceId: roleId || "",
      tab: "assignments",
    };
  }

  function prepareAssignmentLoad(loadContext: ResourceLoadContext) {
    assignmentLoadGeneration = loadContext.generation;
    assignments = [];
    assignmentsOwnerRoleId = null;
    assignmentError = null;
    assignmentsLoading = Boolean(loadContext.resourceId);
  }

  function commitRoleAssignments(loadContext: ResourceLoadContext, assignmentResponse: CollectionPayload<AssignmentView>) {
    assignments = collectionPage(assignmentResponse).items;
    assignmentsOwnerRoleId = loadContext.resourceId;
  }

  async function loadRoleAssignments(roleId: string | null) {
    const loadContext = nextAssignmentLoadContext(roleId);
    prepareAssignmentLoad(loadContext);
    if (!loadContext.resourceId) return;
    try {
      const assignmentResponse = await listRoleAssignments(
        loadContext.resourceId,
      );
      if (!isCurrentAssignmentLoad(loadContext)) return;
      commitRoleAssignments(loadContext, assignmentResponse);
    } catch (requestError) {
      if (isCurrentAssignmentLoad(loadContext)) {
        assignmentError = requestError;
      }
    } finally {
      if (isCurrentAssignmentLoad(loadContext)) assignmentsLoading = false;
    }
  }

  async function selectRole(roleId: string) {
    mutationTracker.invalidate();
    selectedRoleId = roleId;
    showClone = false;
    assignmentForm = { ...assignmentForm, assignmentId: "" };
    assignmentMessage = null;
    assignmentError = null;
    await loadRoleAssignments(roleId);
  }

  function reloadRoleAssignments(roleId: string) {
    if (saving) return;
    mutationTracker.invalidate();
    return loadRoleAssignments(roleId);
  }

  function commitRoleCreation(createdRole: RoleView) {
    if (createdRole?.id) selectedRoleId = createdRole.id;
    showCreate = false;
    newRole = { name: "", description: "" };
  }

  async function selectCreatedRole(operation: RoleOperation, roleName: string) {
    if (!isActiveRoleListMutation(operation)) return;
    selectedRoleId =
      roles.find((role) => role.name === roleName)?.id || selectedRoleId;
    await loadRoleAssignments(selectedRoleId);
  }

  async function handleCreate() {
    const roleName = newRole.name.trim();
    if (saving || !roleName) return;
    const operation = mutationTracker.begin(roleListMutationContext(null));
    error = null;
    try {
      const createdRole = await createRole({
        name: roleName,
        description: newRole.description.trim(),
      });
      if (!isCurrentRoleListMutation(operation)) return;
      commitRoleCreation(createdRole);
      await loadRoles();
      if (!createdRole?.id) await selectCreatedRole(operation, roleName);
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  async function selectExistingTemplateRole(existingRole: RoleView) {
    mutationTracker.invalidate();
    selectedRoleId = existingRole.id;
    assignmentMessage = formatText("roles.templateAlreadyExists", {
      role: existingRole.name,
    });
    await loadRoleAssignments(existingRole.id);
    await tick();
    const roleButton = roleListElement?.querySelector<HTMLButtonElement>(
      `[data-role-id="${CSS.escape(existingRole.id)}"]`,
    );
    roleButton?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    roleButton?.focus();
  }

  async function createTemplatePermissions(operation: RoleOperation, template: RoleTemplate, roleId: string) {
    for (const permissionName of template.permissions) {
      const permission = PERMISSION_CATALOG.find(
        (candidate) => candidate.name === permissionName,
      );
      await createRolePermission(roleId, {
        name: permissionName,
        description: permission?.descKey ? t(permission.descKey) : "",
      });
      if (!isCurrentRoleListMutation(operation)) return false;
    }
    return true;
  }

  async function createdTemplateRole(operation: RoleOperation, template: RoleTemplate) {
    const createdRole = await createRole({
      name: template.name,
      description: t(template.descKey),
    });
    if (!isCurrentRoleListMutation(operation)) return null;
    if (!createdRole?.id) throw new Error(t("roles.cloneMissingRoleId"));
    const copied = await createTemplatePermissions(
      operation,
      template,
      createdRole.id,
    );
    return copied ? createdRole : null;
  }

  function commitTemplateRole(createdRole: RoleView, template: RoleTemplate) {
    selectedRoleId = createdRole.id;
    assignmentMessage = formatText("roles.templateCreated", {
      role: template.name,
    });
  }

  async function handleCreateTemplate(template: RoleTemplate) {
    if (saving) return;
    const existing = roleByName(template.name);
    if (existing) {
      await selectExistingTemplateRole(existing);
      return;
    }
    const operation = mutationTracker.begin(roleListMutationContext(null));
    error = null;
    try {
      const createdRole = await createdTemplateRole(operation, template);
      if (!createdRole) return;
      commitTemplateRole(createdRole, template);
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function startEdit(role: RoleView) {
    if (saving) return;
    editingRoleId = role.id;
    editRole = { name: role.name || "", description: role.description || "" };
  }

  function startClone(role: RoleView) {
    if (saving) return;
    showClone = true;
    cloneRole = {
      name: `${role.name || "role"}_copy`,
      description: role.description || "",
    };
  }

  async function handleUpdateRole(role: RoleView) {
    const roleName = editRole.name.trim();
    if (saving || !roleName) return;
    const operation = mutationTracker.begin(roleListMutationContext(role.id));
    const roleUpdate = {
      name: roleName,
      description: editRole.description.trim(),
    };
    error = null;
    try {
      await updateRole(operation.ownerContext.ownerRoleId || role.id, roleUpdate);
      if (!isCurrentRoleListMutation(operation)) return;
      editingRoleId = null;
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  async function handleDelete(role: RoleView) {
    if (saving) return;
    if (
      !(await confirm(
        t("Delete this role? All permissions and assignments will be removed."),
      ))
    )
      return;
    const operation = mutationTracker.begin(roleListMutationContext(role.id));
    error = null;
    try {
      await deleteRole(operation.ownerContext.ownerRoleId || role.id);
      if (!isCurrentRoleListMutation(operation)) return;
      selectedRoleId = null;
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function clonedPermissionPayloads(role: RoleView) {
    return permissionsOf(role).map((permission) => ({
      name: permission.name,
      description:
        permission.description || permissionDescription(permission, t),
    }));
  }

  function currentCloneRequest() {
    return {
      name: cloneRole.name.trim(),
      description: cloneRole.description.trim(),
    };
  }

  function commitRoleClone(createdRole: RoleView) {
    showClone = false;
    selectedRoleId = createdRole.id;
  }

  async function resolvedClonedRole(operation: RoleOperation, cloneRequest: ReturnType<typeof currentCloneRequest>) {
    const createdRole = await createRole(cloneRequest);
    if (!isCurrentRoleListMutation(operation)) return null;
    if (createdRole?.id) return createdRole;
    await loadRoles();
    if (!isActiveOwnedRoleMutation(operation)) return null;
    return roles.find((candidate) => candidate.name === cloneRequest.name);
  }

  async function copyRolePermissions(operation: RoleOperation, roleId: string, permissions: ReturnType<typeof clonedPermissionPayloads>) {
    for (const permission of permissions) {
      if (!isActiveOwnedRoleMutation(operation)) return false;
      await createRolePermission(roleId, permission);
      if (!isActiveOwnedRoleMutation(operation)) return false;
    }
    return true;
  }

  async function copyAndCommitClonedRole(operation: RoleOperation, createdRole: RoleView, permissions: ReturnType<typeof clonedPermissionPayloads>) {
    const copied = await copyRolePermissions(
      operation,
      createdRole.id,
      permissions,
    );
    if (!copied || !isActiveOwnedRoleMutation(operation)) return false;
    commitRoleClone(createdRole);
    return true;
  }

  async function handleCloneRole(role: RoleView) {
    const cloneRequest = currentCloneRequest();
    if (saving || !cloneRequest.name) return;
    const operation = mutationTracker.begin(roleListMutationContext(role.id));
    const permissions = clonedPermissionPayloads(role);
    error = null;
    try {
      const createdRole = await resolvedClonedRole(operation, cloneRequest);
      if (!isActiveOwnedRoleMutation(operation)) return;
      if (!createdRole?.id) throw new Error(t("roles.cloneMissingRoleId"));
      const committed = await copyAndCommitClonedRole(operation, createdRole, permissions);
      if (!committed) return;
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function permissionCreatePayload(permission: PermissionDraft) {
    const meta = permissionMeta(permission.name);
    return {
      name: permission.name,
      description:
        permission.description || (meta?.descKey ? t(meta.descKey) : ""),
    };
  }

  async function addPermission(operation: RoleOperation, role: RoleView, permission: PermissionDraft) {
    const owned = permissionNames(role);
    if (owned.has(permission.name)) return true;
    await createRolePermission(
      operation.ownerContext.ownerRoleId || role.id,
      permissionCreatePayload(permission),
    );
    return isCurrentRoleListMutation(operation);
  }

  async function removePermission(operation: RoleOperation, role: RoleView, permissionName: string) {
    const permission = findPermission(role, permissionName);
    if (!permission) return true;
    await deleteRolePermission(
      operation.ownerContext.ownerRoleId || role.id,
      permission.id,
    );
    return isCurrentRoleListMutation(operation);
  }

  async function toggleCatalogPermission(role: RoleView, permission: CatalogPermission) {
    if (saving) return;
    const removing = permissionNames(role).has(permission.name);
    const action = removing ? t("roles.revokeAction") : t("roles.grantAction");
    if (!(await confirmPermissionChange(action, [permission.name]))) return;
    const operation = mutationTracker.begin(roleListMutationContext(role.id));
    error = null;
    try {
      const current = removing
        ? await removePermission(operation, role, permission.name)
        : await addPermission(operation, role, permission);
      if (!current) return;
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function permissionGroupTargets(role: RoleView, group: string, action: string) {
    const owned = permissionNames(role);
    return PERMISSION_CATALOG.filter(
      (permission) =>
        permission.group === group &&
        (action === "grant"
          ? !owned.has(permission.name)
          : owned.has(permission.name)),
    );
  }

  async function confirmedPermissionGroupTargets(role: RoleView, group: string, action: string) {
    const targets = permissionGroupTargets(role, group, action);
    if (targets.length === 0) return null;
    const actionLabel =
      action === "grant" ? t("roles.grantAction") : t("roles.revokeAction");
    return (await confirmPermissionChange(
      actionLabel,
      targets.map((permission) => permission.name),
    ))
      ? targets
      : null;
  }

  async function mutatePermissionGroup(operation: RoleOperation, role: RoleView, targets: CatalogPermission[], action: string) {
    for (const permission of targets) {
      const current =
        action === "grant"
          ? await addPermission(operation, role, permission)
          : await removePermission(operation, role, permission.name);
      if (!current) return false;
    }
    return true;
  }

  async function applyGroup(role: RoleView, group: string, action: string) {
    if (saving) return;
    const targets = await confirmedPermissionGroupTargets(role, group, action);
    if (!targets) return;
    const operation = mutationTracker.begin(roleListMutationContext(role.id));
    error = null;
    try {
      const current = await mutatePermissionGroup(
        operation,
        role,
        targets,
        action,
      );
      if (!current) return;
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function customPermissionRequest() {
    const name = customPermission.name.trim();
    return name
      ? { name, description: customPermission.description.trim() }
      : null;
  }

  async function handleAddCustomPermission(role: RoleView) {
    const permission = customPermissionRequest();
    if (saving || !permission) return;
    if (permissionNames(role).has(permission.name)) {
      error = t("roles.alreadyExists");
      return;
    }
    if (!(await confirmPermissionChange(t("roles.grantAction"), [permission.name])))
      return;
    const operation = mutationTracker.begin(roleListMutationContext(role.id));
    error = null;
    try {
      const current = await addPermission(operation, role, permission);
      if (!current) return;
      customPermission = { name: "", description: "" };
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  async function handleDeletePermission(role: RoleView, permission: PermissionView) {
    if (saving) return;
    if (!(await confirmPermissionChange(t("roles.revokeAction"), [permission.name])))
      return;
    const operation = mutationTracker.begin(roleListMutationContext(role.id));
    error = null;
    try {
      const current = await removePermission(
        operation,
        role,
        permission.name,
      );
      if (!current) return;
      await loadRoles();
    } catch (requestError) {
      if (isActiveRoleListMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function roleAssignmentPayload(targetId: string) {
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

  function confirmRoleAssignment(role: RoleView, targetId: string) {
    return confirm(
      formatText("roles.confirmAssign", { role: role.name, target: targetId }),
    );
  }

  function commitRoleAssignment(assignment: AssignmentView) {
    assignmentForm = { ...assignmentForm, targetId: "", applicationId: "" };
    assignmentMessage = formatText("roles.assignmentCreated", {
      id: assignmentIdOf(assignment) || t("common.notAvailable"),
    });
    error = null;
  }

  async function handleAssignRole(role: RoleView) {
    if (saving) return;
    const mutationContext = currentAssignmentMutationContext(role);
    const targetId = assignmentForm.targetId.trim();
    if (!mutationContext || !targetId || !(await confirmRoleAssignment(role, targetId)))
      return;
    const operation = mutationTracker.begin(mutationContext);
    const ownerRoleId = operation.ownerContext.resourceId;
    try {
      const assignment = await assignRole(
        ownerRoleId,
        roleAssignmentPayload(targetId),
      );
      if (!isCurrentAssignmentMutation(operation)) return;
      commitRoleAssignment(assignment);
      await loadRoleAssignments(ownerRoleId);
    } catch (requestError) {
      if (isCurrentAssignmentMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  function handleRevokeAssignment(role: RoleView) {
    const assignmentId = assignmentForm.assignmentId.trim();
    if (saving || !assignmentId) return;
    return revokeAssignmentById(role, assignmentId);
  }

  function confirmRoleRevocation(role: RoleView, assignmentId: string) {
    return confirm(
      formatText("roles.confirmRevokeAssignment", {
        role: role.name,
        assignment: assignmentId,
      }),
    );
  }

  function commitRoleRevocation(assignmentId: string) {
    assignmentForm = {
      ...assignmentForm,
      assignmentId:
        assignmentForm.assignmentId === assignmentId
          ? ""
          : assignmentForm.assignmentId,
    };
    assignmentMessage = t("roles.assignmentRevoked");
    error = null;
  }

  async function revokeAssignmentById(role: RoleView, assignmentId: string) {
    if (saving) return;
    const mutationContext = currentAssignmentMutationContext(role);
    if (!mutationContext || !(await confirmRoleRevocation(role, assignmentId))) return;
    const operation = mutationTracker.begin(mutationContext);
    const ownerRoleId = operation.ownerContext.resourceId;
    try {
      await revokeRole(ownerRoleId, assignmentId);
      if (!isCurrentAssignmentMutation(operation)) return;
      commitRoleRevocation(assignmentId);
      await loadRoleAssignments(ownerRoleId);
    } catch (requestError) {
      if (isCurrentAssignmentMutation(operation)) error = errorMessage(requestError);
    } finally {
      mutationTracker.finish(operation);
    }
  }

  const filteredRoles = $derived.by(() => {
    const term = normalizeText(search);
    return roles.filter((role) => roleMatches(role, term));
  });

  const selectedRole = $derived(
    roles.find((role) => role.id === selectedRoleId) ||
      filteredRoles[0] ||
      null,
  );
  const selectedRoleAssignments = $derived(
    resourceOwnedItems(assignments, assignmentsOwnerRoleId, selectedRoleId),
  );

  const totals = $derived.by(() => {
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
  });

  const catalogByGroup = $derived.by(() =>
    PERMISSION_GROUPS.map((group) => ({
      group,
      label: t(`perm.group.${group}`),
      items: PERMISSION_CATALOG.filter(
        (permission) => permission.group === group,
      ),
    })).filter((entry) => entry.items.length > 0),
  );

  const visibleCatalogGroups = $derived.by(() => {
    const term = normalizeText(permissionQuery);
    return catalogByGroup
      .filter(
        (entry) => selectedGroup === "all" || entry.group === selectedGroup,
      )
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
  });

  const selectedCoverage = $derived.by(() =>
    selectedRole
      ? catalogByGroup.map((entry) => groupCoverage(selectedRole, entry.group))
      : [],
  );

  const targetOptions = $derived.by(() => {
    if (assignmentForm.targetType === "user") {
      if (!userTargetResultsVisible) return [];
      return users
        .map((user) => ({ id: userId(user), label: userLabel(user) }))
        .filter((option) => option.id);
    }
    const term = normalizeText(targetSearch);
    return applications
      .map((application) => ({
        id: applicationId(application),
        label: applicationLabel(application),
      }))
      .filter((option) => option.id)
      .filter(
        (option) =>
          !term ||
          normalizeText(`${option.label} ${option.id}`).includes(term),
      )
      .slice(0, 8);
  });

  const organizationOptions = $derived.by(() =>
    organizationTargetResultsVisible ? organizations
      .map((organization) => ({
        id: organizationId(organization),
        label: organizationLabel(organization),
      }))
      .filter((option) => option.id) : [],
  );

  let consumedCreateQuery = false;

  $effect(() => {
    if (roles.length === 0) return;
    syncQueryParams({
      role: selectedRoleId || null,
      tab: activeRoleTab === "permissions" ? null : activeRoleTab,
    });
  });

  $effect(() => {
    if (!consumedCreateQuery && page.url.searchParams.get("create") === "1") {
      consumedCreateQuery = true;
      showCreate = true;
    }
  });

  onMount(load);
  onDestroy(() => mutationTracker.invalidate());
</script>

<div class="space-y-5">
  <div
    class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"
  >
    <ContentPageHeader
      eyebrow={t("roles.consoleEyebrow")}
      title={t("Roles & Permissions")}
      description={t("roles.matureIntro")}
      headingLevel="h2"
    />
    <button
      onclick={() => (showCreate = !showCreate)}
      disabled={saving}
      class="inline-flex shrink-0 items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {showCreate ? t("Cancel") : `+ ${t("New Role")}`}
    </button>
  </div>

  {#if error}
    <div
      class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
    >
      {error}
    </div>
  {/if}

  <div class="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
    <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
      <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
        {t("roles.totalRoles")}
      </p>
      <p class="mt-1 text-2xl font-bold text-surface-950">{totals.roles}</p>
    </div>
    <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
      <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
        {t("roles.uniquePermissions")}
      </p>
      <p class="mt-1 text-2xl font-bold text-surface-950">
        {totals.permissions}
      </p>
    </div>
    <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
      <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
        {t("roles.highRiskRoles")}
      </p>
      <p class="mt-1 text-2xl font-bold text-red-600">{totals.highRisk}</p>
    </div>
    <div class="rounded-2xl border border-surface-200 bg-white px-4 py-3 shadow-sm">
      <p class="text-xs font-medium uppercase tracking-wide text-surface-400">
        {t("roles.customPermissions")}
      </p>
      <p class="mt-1 text-2xl font-bold text-surface-950">
        {totals.customCount}
      </p>
    </div>
  </div>

  <details class="group rounded-2xl border border-surface-200 bg-white p-4 shadow-sm">
    <summary class="flex cursor-pointer list-none items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2.5">
        <span class="text-sm font-semibold text-surface-950">
          {t("roles.roleTemplates")}
        </span>
        <span class="rounded-full bg-surface-100 px-2 py-0.5 text-xs font-medium text-surface-600">
          {roleTemplates.length}
        </span>
        <span class="text-xs text-surface-500">
          {t("roles.roleTemplatesHint")}
        </span>
      </div>
      <span class="text-xs font-medium text-surface-500 transition-transform group-open:rotate-180">
        ▾
      </span>
    </summary>
    <div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {#each roleTemplates as template (template.id)}
        {@const exists = Boolean(roleByName(template.name))}
        {@const templateRisk = riskBadge(template.riskLevel)}
        <div class="flex flex-col rounded-xl border border-surface-200 p-4 pb-5">
          <div class="flex flex-1 items-start justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <p class="font-semibold text-surface-950">
                  {t(template.titleKey)}
                </p>
                {#if exists}
                  <span
                    class="rounded-full bg-surface-100 px-2 py-0.5 text-[11px] font-semibold text-surface-600"
                    >{t("roles.templateStatusCreated")}</span
                  >
                {/if}
                <span
                  class="rounded-full border px-2 py-0.5 text-[11px] font-semibold {templateRisk.tone}"
                  >{templateRisk.label}</span
                >
              </div>
              <p class="mt-1 text-xs leading-5 text-surface-500">
                {t(template.descKey)}
              </p>
            </div>
            <span
              class="shrink-0 rounded-full bg-surface-100 px-2 py-0.5 text-[11px] text-surface-500"
              >{template.permissions.length}</span
            >
          </div>
          <button
            onclick={() => handleCreateTemplate(template)}
            disabled={saving}
            class="mt-4 w-full rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-wait disabled:opacity-50"
          >
            {saving
              ? t("Saving...")
              : exists
                ? t("roles.viewTemplateRole")
                : t("roles.createFromTemplate")}
          </button>
        </div>
      {/each}
    </div>
  </details>

  {#if showCreate}
    <div
      class="rounded-2xl border border-brand-100 bg-brand-50/60 p-5 shadow-sm"
    >
      <h3 class="text-lg font-semibold text-surface-900">{t("New Role")}</h3>
      <fieldset
        disabled={saving}
        class="mt-4 grid gap-3 border-0 p-0 md:grid-cols-[1fr_2fr_auto] md:items-end"
      >
        <div>
          <label
            for="new-role-name"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Name")}</label
          >
          <input
            id="new-role-name"
            bind:value={newRole.name}
            class="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
            placeholder={t("roles.placeholderName")}
          />
        </div>
        <div>
          <label
            for="new-role-description"
            class="mb-1 block text-sm font-medium text-surface-700"
            >{t("Description")}</label
          >
          <input
            id="new-role-description"
            bind:value={newRole.description}
            class="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
            placeholder={t("roles.descriptionPlaceholder")}
          />
        </div>
        <button
          onclick={handleCreate}
          disabled={!newRole.name.trim() || saving}
          class="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
          >{saving ? t("Saving...") : t("Create")}</button
        >
      </fieldset>
    </div>
  {/if}

  {#if loading}
    <div class="grid gap-4 lg:grid-cols-[20rem_1fr]" aria-busy="true">
      <div class="h-64 animate-pulse rounded-2xl border border-surface-200 bg-white"></div>
      <div class="h-64 animate-pulse rounded-2xl border border-surface-200 bg-white"></div>
    </div>
  {:else if roles.length === 0}
    <div
      class="rounded-2xl border border-dashed border-surface-300 bg-surface-50 p-10 text-center"
    >
      <p class="text-lg font-semibold text-surface-700">
        {t("No roles defined")}
      </p>
      <p class="mt-2 text-sm text-surface-500">
        {t("Create roles to control access with fine-grained permissions")}
      </p>
    </div>
  {:else}
    <div class="grid gap-5 xl:grid-cols-[360px_1fr]">
      <aside
        class="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm"
      >
        <div class="border-b border-surface-200 p-4">
          <label
            for="role-search"
            class="mb-2 block text-xs font-semibold uppercase tracking-wide text-surface-400"
            >{t("roles.searchRoles")}</label
          >
          <input
            id="role-search"
            bind:value={search}
            class="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm"
            placeholder={t("roles.searchPlaceholder")}
          />
        </div>

        <div bind:this={roleListElement} class="max-h-[68vh] space-y-2 overflow-auto p-3">
          {#each filteredRoles as role (role.id)}
            {@const risk = roleRisk(role)}
            <button
              data-role-id={role.id}
              class="w-full rounded-2xl border p-4 text-left transition {selectedRole?.id ===
              role.id
                ? 'border-brand-300 bg-brand-50 shadow-sm'
                : 'border-surface-200 bg-white hover:border-brand-200'}"
              onclick={() => selectRole(role.id)}
              disabled={saving}
            >
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <p class="truncate font-semibold text-surface-950">
                    {role.name}
                  </p>
                  <p class="mt-1 line-clamp-2 text-xs text-surface-500">
                    {role.description || t("roles.noDescription")}
                  </p>
                </div>
                <span
                  class="shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold {risk.tone}"
                  >{risk.label}</span
                >
              </div>
              <div
                class="mt-3 flex items-center gap-3 text-xs text-surface-500"
              >
                <span
                  >{formatCount(
                    "roles.permissionCount",
                    permissionsOf(role).length,
                  )}</span
                >
                <span
                  >{formatCount(
                    "roles.customCount",
                    customPermissions(role).length,
                  )}</span
                >
              </div>
            </button>
          {/each}
          {#if filteredRoles.length === 0}
            <div
              class="rounded-2xl border border-dashed border-surface-300 bg-surface-50 p-6 text-center text-sm text-surface-500"
            >
              {t("roles.noSearchResults")}
            </div>
          {/if}
        </div>
      </aside>

      {#if selectedRole}
        {@const risk = roleRisk(selectedRole)}
        {@const owned = permissionNames(selectedRole)}
        <section class="space-y-5">
          <div
            class="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm"
          >
            <div
              class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"
            >
              <div class="min-w-0 flex-1">
                {#if editingRoleId === selectedRole.id}
                  <fieldset
                    disabled={saving}
                    class="grid gap-3 border-0 p-0 md:grid-cols-[1fr_2fr]"
                  >
                    <input
                      bind:value={editRole.name}
                      class="rounded-xl border border-surface-300 px-3 py-2 text-sm font-semibold"
                      aria-label={t("Name")}
                    />
                    <input
                      bind:value={editRole.description}
                      class="rounded-xl border border-surface-300 px-3 py-2 text-sm"
                      aria-label={t("Description")}
                    />
                  </fieldset>
                  <fieldset disabled={saving} class="mt-3 flex gap-2 border-0 p-0">
                    <button
                      onclick={() => handleUpdateRole(selectedRole)}
                      disabled={!editRole.name.trim() || saving}
                      class="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
                      >{t("Save")}</button
                    >
                    <button
                      onclick={() => (editingRoleId = null)}
                      disabled={saving}
                      class="rounded-lg border border-surface-300 px-3 py-1.5 text-sm font-semibold text-surface-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >{t("Cancel")}</button
                    >
                  </fieldset>
                {:else}
                  <div class="flex flex-wrap items-center gap-3">
                    <a
                      href={resolve(
                        `/roles/${encodeURIComponent(selectedRole.id)}/general`,
                      )}
                      class="text-2xl font-bold text-surface-950 hover:text-brand-700"
                      >{selectedRole.name}</a
                    >
                    <span
                      class="rounded-full border px-2.5 py-1 text-xs font-semibold {risk.tone}"
                      >{risk.label}</span
                    >
                  </div>
                  <p class="mt-2 text-sm text-surface-500">
                    {selectedRole.description || t("roles.noDescription")}
                  </p>
                {/if}
              </div>
              <div class="flex shrink-0 gap-2">
                <button
                  onclick={() => startClone(selectedRole)}
                  disabled={saving}
                  class="rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >{t("roles.cloneRole")}</button
                >
                <button
                  onclick={() => startEdit(selectedRole)}
                  disabled={saving}
                  class="rounded-lg border border-surface-300 px-3 py-2 text-sm font-semibold text-surface-700 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >{t("Edit")}</button
                >
                <button
                  onclick={() => handleDelete(selectedRole)}
                  disabled={saving}
                  class="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >{t("Delete")}</button
                >
              </div>
            </div>

            <div class="mt-5 grid gap-3 md:grid-cols-3">
              <div class="rounded-xl bg-surface-50 p-3">
                <p class="text-xs font-medium text-surface-400">
                  {t("roles.grantedPermissions")}
                </p>
                <p class="mt-1 text-xl font-bold text-surface-950">
                  {permissionsOf(selectedRole).length}
                </p>
              </div>
              <div class="rounded-xl bg-surface-50 p-3">
                <p class="text-xs font-medium text-surface-400">
                  {t("roles.catalogCoverage")}
                </p>
                <p class="mt-1 text-xl font-bold text-surface-950">
                  {selectedCoverage.reduce(
                    (sum, entry) => sum + entry.ownedCount,
                    0,
                  )} / {PERMISSION_CATALOG.length}
                </p>
              </div>
              <div class="rounded-xl bg-surface-50 p-3">
                <p class="text-xs font-medium text-surface-400">
                  {t("roles.customPermissions")}
                </p>
                <p class="mt-1 text-xl font-bold text-surface-950">
                  {customPermissions(selectedRole).length}
                </p>
              </div>
            </div>
          </div>

          {#if showClone}
            <div
              class="rounded-2xl border border-brand-100 bg-brand-50/60 p-5 shadow-sm"
            >
              <div
                class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"
              >
                <div>
                  <h4 class="text-lg font-semibold text-surface-950">
                    {t("roles.cloneRole")}
                  </h4>
                  <p class="mt-1 text-sm text-surface-500">
                    {formatText("roles.cloneRoleHint", {
                      role: selectedRole.name,
                      count: permissionsOf(selectedRole).length,
                    })}
                  </p>
                </div>
                <button
                  onclick={() => (showClone = false)}
                  disabled={saving}
                  class="rounded-lg border border-surface-300 px-3 py-1.5 text-sm font-semibold text-surface-600 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                  >{t("Cancel")}</button
                >
              </div>

              <fieldset
                disabled={saving}
                class="mt-4 grid gap-3 border-0 p-0 md:grid-cols-[1fr_2fr_auto] md:items-end"
              >
                <div>
                  <label
                    for="clone-role-name"
                    class="mb-1 block text-sm font-medium text-surface-700"
                    >{t("roles.cloneName")}</label
                  >
                  <input
                    id="clone-role-name"
                    bind:value={cloneRole.name}
                    class="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
                    placeholder={t("roles.placeholderName")}
                  />
                </div>
                <div>
                  <label
                    for="clone-role-description"
                    class="mb-1 block text-sm font-medium text-surface-700"
                    >{t("roles.cloneDescription")}</label
                  >
                  <input
                    id="clone-role-description"
                    bind:value={cloneRole.description}
                    class="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
                    placeholder={t("roles.descriptionPlaceholder")}
                  />
                </div>
                <button
                  onclick={() => handleCloneRole(selectedRole)}
                  disabled={!cloneRole.name.trim() || saving}
                  class="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >{saving ? t("Saving...") : t("roles.createTemplate")}</button
                >
              </fieldset>
            </div>
          {/if}

          <div
            role="tablist"
            aria-label={selectedRole.name}
            class="inline-flex flex-wrap gap-1 rounded-xl border border-surface-200 bg-surface-50 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeRoleTab === "permissions"}
              onclick={() => (activeRoleTab = "permissions")}
              class="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors {activeRoleTab === 'permissions'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-surface-600 hover:text-surface-900'}"
            >
              {t("roles.tabPermissions")}
              <span class="ml-1.5 rounded-full bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600">
                {permissionsOf(selectedRole).length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeRoleTab === "assignments"}
              onclick={() => (activeRoleTab = "assignments")}
              class="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors {activeRoleTab === 'assignments'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-surface-600 hover:text-surface-900'}"
            >
              {t("roles.tabAssignments")}
              <span class="ml-1.5 rounded-full bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600">
                {selectedRoleAssignments.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeRoleTab === "advanced"}
              onclick={() => (activeRoleTab = "advanced")}
              class="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors {activeRoleTab === 'advanced'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-surface-600 hover:text-surface-900'}"
            >
              {t("roles.tabAdvanced")}
              <span class="ml-1.5 rounded-full bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600">
                {customPermissions(selectedRole).length}
              </span>
            </button>
          </div>

          {#if activeRoleTab === "permissions"}
          <div
            class="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm"
          >
            <div
              class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
            >
              <div>
                <h4 class="text-lg font-semibold text-surface-950">
                  {t("roles.coverageMap")}
                </h4>
                <p class="text-sm text-surface-500">
                  {t("roles.coverageHint")}
                </p>
              </div>
              <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
                <select
                  bind:value={selectedGroup}
                  class="rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="all">{t("roles.allGroups")}</option>
                  {#each catalogByGroup as entry (entry.group)}
                    <option value={entry.group}>{entry.label}</option>
                  {/each}
                </select>
                <input
                  bind:value={permissionQuery}
                  class="rounded-xl border border-surface-300 px-3 py-2 text-sm"
                  placeholder={t("roles.searchPermissions")}
                />
              </div>
            </div>

            <div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {#each selectedCoverage as coverage (coverage.group)}
                <div class="min-w-[180px] rounded-xl border border-surface-200 p-3">
                  <div class="flex items-center justify-between gap-3">
                    <span class="text-sm font-semibold text-surface-800"
                      >{t(`perm.group.${coverage.group}`)}</span
                    >
                    <span class="text-xs text-surface-500"
                      >{coverage.ownedCount}/{coverage.total}</span
                    >
                  </div>
                  <div
                    class="mt-2 h-2 overflow-hidden rounded-full bg-surface-100"
                  >
                    <div
                      class="h-full rounded-full bg-brand-500"
                      style:width={`${coverage.total ? Math.round((coverage.ownedCount / coverage.total) * 100) : 0}%`}
                    ></div>
                  </div>
                </div>
              {/each}
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onclick={expandAllCatalogGroups}
              class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-600 hover:bg-surface-50"
            >
              {t("roles.expandAllGroups")}
            </button>
            <button
              type="button"
              onclick={collapseAllCatalogGroups}
              class="rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-600 hover:bg-surface-50"
            >
              {t("roles.collapseAllGroups")}
            </button>
          </div>

          <div class="space-y-3">
            {#each visibleCatalogGroups as group, groupIndex (group.group)}
              {@const coverage = groupCoverage(selectedRole, group.group)}
              {@const groupOpen = isCatalogGroupOpen(group.group, groupIndex)}
              <div
                class="rounded-2xl border border-surface-200 bg-white p-4 shadow-sm"
              >
                <div
                  class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                >
                  <button
                    type="button"
                    aria-expanded={groupOpen}
                    onclick={() => toggleCatalogGroup(group.group, groupIndex)}
                    class="flex flex-1 items-center gap-3 text-left"
                  >
                    <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface-100 text-xs text-surface-600">
                      {groupOpen ? "▾" : "▸"}
                    </span>
                    <div>
                      <h4 class="text-base font-semibold text-surface-950">
                        {group.label}
                      </h4>
                      <p class="text-xs text-surface-500">
                        {coverage.ownedCount}/{coverage.total}
                        {t("roles.permissionsGranted")}
                      </p>
                    </div>
                  </button>
                  <div class="flex shrink-0 gap-2">
                    <button
                      onclick={() =>
                        applyGroup(selectedRole, group.group, "grant")}
                      disabled={coverage.ownedCount === coverage.total ||
                        saving}
                      class="rounded-lg border border-brand-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >{t("roles.grantGroup")}</button
                    >
                    <button
                      onclick={() =>
                        applyGroup(selectedRole, group.group, "revoke")}
                      disabled={coverage.ownedCount === 0 ||
                        saving}
                      class="rounded-lg border border-surface-300 px-3 py-1.5 text-xs font-semibold text-surface-600 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >{t("roles.clearGroup")}</button
                    >
                  </div>
                </div>

                {#if groupOpen}
                  <div class="mt-4 grid gap-3 lg:grid-cols-2">
                    {#each group.items as item (item.name)}
                      {@const checked = owned.has(item.name)}
                      <button
                        onclick={() =>
                          toggleCatalogPermission(selectedRole, item)}
                        disabled={saving}
                        class="rounded-xl border p-3 text-left transition {checked
                          ? 'border-brand-300 bg-brand-50'
                          : 'border-surface-200 bg-white hover:border-brand-200'} disabled:cursor-wait disabled:opacity-60"
                      >
                        <div class="flex items-start gap-3">
                          <span
                            class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border {checked
                              ? 'border-brand-600 bg-brand-600 text-white'
                              : 'border-surface-300 bg-white text-transparent'}"
                            >✓</span
                          >
                          <span class="min-w-0">
                            <span class="block font-semibold text-surface-900"
                              >{t(item.labelKey)}</span
                            >
                            <code
                              class="mt-1 inline-block rounded bg-surface-100 px-1.5 py-0.5 text-[11px] text-surface-500"
                              >{item.name}</code
                            >
                            <span
                              class="mt-2 block text-xs leading-5 text-surface-500"
                              >{t(item.descKey)}</span
                            >
                          </span>
                        </div>
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
          {:else if activeRoleTab === "assignments"}
          <div class="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
            <div
              class="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm"
            >
              <div
                class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"
              >
                <div>
                  <h4 class="text-lg font-semibold text-surface-950">
                    {t("roles.roleAssignments")}
                  </h4>
                  <p class="mt-1 text-sm text-surface-500">
                    {t("roles.assignmentHint")}
                  </p>
                </div>
                <a
                  href={assignmentAuditHref(selectedRole.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="shrink-0 whitespace-nowrap rounded-lg border border-surface-300 px-3 py-1.5 text-sm font-semibold text-surface-700 hover:bg-surface-50"
                  >{t("roles.viewAudit")}</a
                >
              </div>

              <RequestState
                error={targetLoadError}
                onRetry={() =>
                  loadAssignmentTargets(currentPageLoadContext())}
              >
                {#if targetsLoading}
                  <p class="mt-3 text-xs text-surface-500">
                    {t("Loading...")}
                  </p>
                {/if}
                <fieldset
                  disabled={saving}
                  class="mt-4 grid gap-4 border-0 p-0 md:grid-cols-2"
                >
                <div>
                  <label
                    for="assignment-target-type"
                    class="mb-1 block text-sm font-medium text-surface-700"
                    >{t("roles.targetType")}</label
                  >
                  <select
                    id="assignment-target-type"
                    bind:value={assignmentForm.targetType}
                    onchange={changeAssignmentTargetType}
                    class="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="user">{t("roles.targetUser")}</option>
                    <option value="application"
                      >{t("roles.targetApplication")}</option
                    >
                  </select>
                </div>
                {#if assignmentForm.targetType === "user"}
                  <div>
                    <label
                      for="assignment-application-id"
                      class="mb-1 block text-sm font-medium text-surface-700"
                      >{t("roles.applicationOptional")}</label
                    >
                    <select
                      id="assignment-application-id"
                      bind:value={assignmentForm.applicationId}
                      class="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">{t("roles.projectWide")}</option>
                      {#each applications as application (applicationId(application))}
                        <option value={applicationId(application)}>
                          {applicationLabel(application)}
                        </option>
                      {/each}
                    </select>
                  </div>
                {/if}
                <div>
                  <label
                    for="assignment-target-id"
                    class="mb-1 block text-sm font-medium text-surface-700"
                    >{t("roles.targetId")}</label
                  >
                  <input
                    id="assignment-target-id"
                    bind:value={assignmentForm.targetId}
                    class="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm"
                    placeholder={assignmentForm.targetType === "user"
                      ? t("roles.userIdPlaceholder")
                      : t("roles.applicationIdPlaceholder")}
                  />
                  {#if assignmentForm.targetType === "user"}
                    <form
                      onsubmit={applyUserTargetSearch}
                      class="mt-2 flex gap-2"
                    >
                      <input
                        bind:value={targetSearch}
                        class="min-w-0 flex-1 rounded-xl border border-surface-200 px-3 py-2 text-xs"
                        placeholder={t("roles.searchUsers")}
                      />
                      <button
                        type="submit"
                        disabled={saving || userTargetsLoading}
                        class="rounded-xl border border-surface-200 px-3 py-2 text-xs font-semibold text-surface-600 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >{t("Apply")}</button
                      >
                    </form>
                  {:else}
                    <input
                      bind:value={targetSearch}
                      class="mt-2 w-full rounded-xl border border-surface-200 px-3 py-2 text-xs"
                      placeholder={t("roles.searchApplications")}
                    />
                  {/if}
                  {#if targetOptions.length > 0}
                    <div
                      class="mt-2 max-h-36 overflow-auto rounded-xl border border-surface-200 bg-white"
                    >
                      {#each targetOptions as option (option.id)}
                        <button
                          onclick={() => chooseTarget(option.id)}
                          disabled={saving}
                          class="block w-full border-b border-surface-100 px-3 py-2 text-left text-xs last:border-b-0 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <span
                            class="block truncate font-medium text-surface-700"
                            >{option.label}</span
                          >
                          <code class="text-[11px] text-surface-400"
                            >{option.id}</code
                          >
                        </button>
                      {/each}
                    </div>
                  {/if}
                  {#if assignmentForm.targetType === "user"}
                    <div class="mt-2 flex items-center justify-between gap-2">
                      <span class="text-[11px] text-surface-400">
                        {t("roles.targetResultCount", {
                          loaded: users.length,
                          total: userTargetTotal,
                        })}
                      </span>
                      {#if users.length < userTargetTotal}
                        <button
                          onclick={loadMoreUserTargets}
                          disabled={saving || userTargetsLoading}
                          class="text-xs font-semibold text-brand-600 hover:text-brand-800 disabled:cursor-not-allowed disabled:text-surface-400"
                          >{t("roles.loadMoreTargets")}</button
                        >
                      {/if}
                    </div>
                  {/if}
                </div>
                <div>
                  <label
                    for="assignment-org-id"
                    class="mb-1 block text-sm font-medium text-surface-700"
                    >{t("roles.organizationOptional")}</label
                  >
                  <input
                    id="assignment-org-id"
                    bind:value={assignmentForm.organizationId}
                    class="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm"
                    placeholder={t("roles.organizationIdPlaceholder")}
                  />
                  <form
                    onsubmit={applyOrganizationTargetSearch}
                    class="mt-2 flex gap-2"
                  >
                    <input
                      bind:value={organizationSearch}
                      class="min-w-0 flex-1 rounded-xl border border-surface-200 px-3 py-2 text-xs"
                      placeholder={t("roles.searchOrganizations")}
                    />
                    <button
                      type="submit"
                      disabled={saving || organizationTargetsLoading}
                      class="rounded-xl border border-surface-200 px-3 py-2 text-xs font-semibold text-surface-600 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >{t("Apply")}</button
                    >
                    <button
                      type="button"
                      onclick={clearOrganization}
                      disabled={saving}
                      class="rounded-xl border border-surface-200 px-3 py-2 text-xs font-semibold text-surface-500 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >{t("roles.clearOrganization")}</button
                    >
                  </form>
                  {#if organizationOptions.length > 0}
                    <div
                      class="mt-2 max-h-36 overflow-auto rounded-xl border border-surface-200 bg-white"
                    >
                      {#each organizationOptions as option (option.id)}
                        <button
                          onclick={() => chooseOrganization(option.id)}
                          disabled={saving}
                          class="block w-full border-b border-surface-100 px-3 py-2 text-left text-xs last:border-b-0 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <span
                            class="block truncate font-medium text-surface-700"
                            >{option.label}</span
                          >
                          <code class="text-[11px] text-surface-400"
                            >{option.id}</code
                          >
                        </button>
                      {/each}
                    </div>
                  {/if}
                  <div class="mt-2 flex items-center justify-between gap-2">
                    <span class="text-[11px] text-surface-400">
                      {t("roles.targetResultCount", {
                        loaded: organizations.length,
                        total: organizationTargetTotal,
                      })}
                    </span>
                    {#if organizations.length < organizationTargetTotal}
                      <button
                        onclick={loadMoreOrganizationTargets}
                        disabled={saving || organizationTargetsLoading}
                        class="text-xs font-semibold text-brand-600 hover:text-brand-800 disabled:cursor-not-allowed disabled:text-surface-400"
                        >{t("roles.loadMoreTargets")}</button
                      >
                    {/if}
                  </div>
                </div>
                <div class="flex items-center justify-end md:col-span-2">
                  <button
                    onclick={() => handleAssignRole(selectedRole)}
                    disabled={!assignmentForm.targetId.trim() ||
                      saving ||
                      !selectedRoleOwnsAssignments(selectedRole)}
                    class="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >{t("roles.assignRole")}</button
                  >
                </div>
                </fieldset>
              </RequestState>

              <div
                class="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
              >
                {t("roles.auditHint")}
              </div>

              {#if assignmentMessage}
                <div
                  class="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
                >
                  {assignmentMessage}
                </div>
              {/if}
              <div class="mt-5 flex items-center justify-between gap-3">
                <h5 class="text-sm font-semibold text-surface-900">
                  {t("roles.currentAssignments")}
                </h5>
                <button
                  onclick={() => reloadRoleAssignments(selectedRole.id)}
                  disabled={assignmentsLoading || saving}
                  class="rounded-lg border border-surface-300 px-3 py-1.5 text-xs font-semibold text-surface-600 hover:bg-surface-50 disabled:cursor-wait disabled:opacity-50"
                  >{t("Refresh")}</button
                >
              </div>

              <div class="mt-3">
                <RequestState
                  loading={assignmentsLoading}
                  error={assignmentError}
                  empty={selectedRoleAssignments.length === 0}
                  emptyTitle="roles.noAssignments"
                  onRetry={() => reloadRoleAssignments(selectedRole.id)}
                >
                <DataTableShell
                  caption={t("roles.assignmentsTableCaption")}
                  count={selectedRoleAssignments.length}
                  stickyActions
                >
                  <table class="w-full text-sm">
                    <thead
                      class="bg-surface-50 text-xs font-semibold uppercase tracking-wide text-surface-500"
                    >
                      <tr>
                        <th class="px-3 py-2 text-left"
                          >{t("roles.targetType")}</th
                        >
                        <th class="px-3 py-2 text-left"
                          >{t("roles.targetId")}</th
                        >
                        <th class="px-3 py-2 text-left"
                          >{t("roles.assignmentApplication")}</th
                        >
                        <th class="px-3 py-2 text-left"
                          >{t("roles.organizationOptional")}</th
                        >
                        <th class="px-3 py-2 text-left">{t("Created")}</th>
                        <th class="px-3 py-2 text-right"
                          >{t("roles.assignmentAction")}</th
                        >
                      </tr>
                    </thead>
                    <tbody>
                      {#each selectedRoleAssignments as assignment (assignmentKey(assignment))}
                        {@const target = assignmentTarget(assignment)}
                        {@const assignmentId = assignmentIdOf(assignment)}
                        <tr class="border-t border-surface-100">
                          <td class="px-3 py-2 text-surface-700"
                            >{target.type}</td
                          >
                          <td class="px-3 py-2">
                            <div class="flex items-center gap-1.5">
                              <code
                                class="rounded bg-surface-100 px-1.5 py-0.5 text-xs text-surface-600"
                                >{target.id}</code
                              >
                              {#if target.id && target.id !== "-"}
                                <CopyButton value={target.id} description={t("roles.targetId")} />
                              {/if}
                            </div>
                          </td>
                          <td class="px-3 py-2 text-surface-500"
                            >{assignmentApplication(assignment)}</td
                          >
                          <td class="px-3 py-2 text-surface-500"
                            >{assignmentOrganization(assignment)}</td
                          >
                          <td class="px-3 py-2 text-xs text-surface-500"
                            >{assignmentCreatedAt(assignment)}</td
                          >
                          <td class="px-3 py-2 text-right">
                            <button
                              onclick={() =>
                                revokeAssignmentById(
                                  selectedRole,
                                  assignmentId,
                                )}
                              disabled={saving ||
                                !assignmentId ||
                                !selectedRoleOwnsAssignments(selectedRole)}
                              class="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >{t("Revoke")}</button
                            >
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </DataTableShell>
                </RequestState>
              </div>
            </div>

            <details
              class="group self-start rounded-2xl border border-surface-200 bg-white p-5 shadow-sm"
            >
              <summary class="flex cursor-pointer list-none items-center justify-between gap-2">
                <h4 class="text-base font-semibold text-surface-950">
                  {t("roles.revokeAssignment")}
                </h4>
                <span class="text-xs font-medium text-surface-500 transition-transform group-open:rotate-180">
                  ▾
                </span>
              </summary>
              <p class="mt-2 text-sm text-surface-500">
                {t("roles.revokeAssignmentHint")}
              </p>
              <fieldset
                disabled={saving}
                class="mt-4 space-y-3 border-0 p-0"
              >
                <div>
                  <label
                    for="assignment-id"
                    class="mb-1 block text-sm font-medium text-surface-700"
                    >{t("roles.assignmentId")}</label
                  >
                  <input
                    id="assignment-id"
                    bind:value={assignmentForm.assignmentId}
                    class="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm"
                    placeholder={t("roles.assignmentIdPlaceholder")}
                  />
                </div>
                <button
                  onclick={() => handleRevokeAssignment(selectedRole)}
                  disabled={!assignmentForm.assignmentId.trim() ||
                    saving ||
                    !selectedRoleOwnsAssignments(selectedRole)}
                  class="w-full rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >{t("roles.revokeAssignment")}</button
                >
              </fieldset>
            </details>
          </div>
          {:else}
          <details
            open
            class="group rounded-2xl border border-surface-200 bg-white p-5 shadow-sm"
          >
            <summary class="flex cursor-pointer list-none items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2.5">
                <h4 class="text-base font-semibold text-surface-950">
                  {t("roles.customPermission")}
                </h4>
                <span class="rounded-full bg-surface-100 px-2 py-0.5 text-xs font-medium text-surface-600">
                  {customPermissions(selectedRole).length}
                </span>
              </div>
              <span class="text-xs font-medium text-surface-500 transition-transform group-open:rotate-180">
                ▾
              </span>
            </summary>
            <p class="mt-2 text-sm text-surface-500">{t("roles.customHint")}</p>
            <fieldset
              disabled={saving}
              class="mt-4 grid gap-3 border-0 p-0 md:grid-cols-[1fr_2fr_auto] md:items-end"
            >
              <div>
                <label
                  for="custom-permission-name"
                  class="mb-1 block text-sm font-medium text-surface-700"
                  >{t("roles.permissionName")}</label
                >
                <input
                  id="custom-permission-name"
                  bind:value={customPermission.name}
                  class="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm"
                  placeholder="billing.read"
                />
              </div>
              <div>
                <label
                  for="custom-permission-description"
                  class="mb-1 block text-sm font-medium text-surface-700"
                  >{t("roles.permissionDescription")}</label
                >
                <input
                  id="custom-permission-description"
                  bind:value={customPermission.description}
                  class="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm"
                  placeholder={t("roles.permissionDescription")}
                />
              </div>
              <button
                onclick={() => handleAddCustomPermission(selectedRole)}
                disabled={!customPermission.name.trim() || saving}
                class="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
                >{t("Add")}</button
              >
            </fieldset>

            {#if customPermissions(selectedRole).length > 0}
              <div class="mt-4 flex flex-wrap gap-2">
                {#each customPermissions(selectedRole) as permission (permission.id)}
                  <span
                    class="inline-flex items-center gap-2 rounded-full bg-surface-100 px-3 py-1 text-sm text-surface-700"
                    title={permissionDescription(permission, t) ||
                      permission.name}
                  >
                    {permissionLabel(permission, t)}
                    <code
                      class="rounded bg-white px-1 text-[11px] text-surface-400"
                      >{permission.name}</code
                    >
                    <button
                      onclick={() =>
                        handleDeletePermission(selectedRole, permission)}
                      disabled={saving}
                      class="text-surface-400 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label={t("Delete")}>×</button
                    >
                  </span>
                {/each}
              </div>
            {/if}
          </details>
          {/if}
        </section>
      {/if}
    </div>
  {/if}
</div>
