<script lang="ts">
  import CopyButton from "@svadmin/ui/components/CopyButton.svelte";
  import StatusPill from "@svadmin/ui/components/content/StatusPill.svelte";
  import type { UserView } from "#lib/management-view-types.js";
  import { t } from "#lib/i18n.js";
  import {
    avatarUrl,
    displayName,
    formatDate,
    formatDay,
    initials,
  } from "./user-helpers.js";

  let {
    user,
    suspended,
  }: {
    user: UserView;
    suspended: boolean;
  } = $props();
</script>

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
