<script lang="ts">
  import { t } from "#lib/i18n.js";
  import type {
    ApplicationView,
    UserPermissionView,
    UserRoleView,
    ValueEvent,
  } from "#lib/management-view-types.js";
  import {
    permissionDescription,
    permissionLabel,
  } from "#lib/permission-catalog.js";
  import {
    applicationId,
    applicationLabel,
    normalizePermission,
    permissionKey,
    roleFromAssignment,
    roleKey,
  } from "./user-helpers.js";

  interface Props {
    applications: ApplicationView[];
    applicationsLoaded: boolean;
    applicationLoadError: unknown;
    selectedApplicationId: string;
    roles: UserRoleView[];
    permissions: UserPermissionView[];
    rolesPermissionsLoading: boolean;
    onRetryApplications: () => void | Promise<void>;
    onChangeApplication: (event: ValueEvent<HTMLSelectElement>) => void | Promise<void>;
  }

  let {
    applications,
    applicationsLoaded,
    applicationLoadError,
    selectedApplicationId,
    roles,
    permissions,
    rolesPermissionsLoading,
    onRetryApplications,
    onChangeApplication,
  }: Props = $props();
</script>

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
          onclick={() => void onRetryApplications()}
          class="shrink-0 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold hover:bg-red-50"
          >{t("users.retryApplications")}</button
        >
      </div>
    {:else if !applicationsLoaded}
      <div class="h-9 animate-pulse rounded-lg bg-surface-100" aria-busy="true" aria-label={t("Loading...")}></div>
    {:else}
      <select
        id="drawer-application-context"
        value={selectedApplicationId}
        onchange={onChangeApplication}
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
      <div class="space-y-2 p-4" aria-busy="true" aria-label={t("Loading...")}>
        <div class="h-4 w-40 animate-pulse rounded bg-surface-100"></div>
        <div class="h-3 w-56 animate-pulse rounded bg-surface-100"></div>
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
      class="space-y-2 rounded-xl border border-surface-200 bg-white p-4"
      aria-busy="true"
      aria-label={t("Loading...")}
    >
      <div class="h-10 animate-pulse rounded-lg bg-surface-100"></div>
      <div class="h-10 animate-pulse rounded-lg bg-surface-100"></div>
    </div>
  {:else if permissions.length}
    <div class="grid gap-2">
      {#each permissions as perm (permissionKey(perm))}
        {@const item = normalizePermission(perm)}
        {@const label = permissionLabel(item, t)}
        {@const description = permissionDescription(item, t)}
        <div class="rounded-lg border border-surface-200 bg-white px-3 py-2">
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
