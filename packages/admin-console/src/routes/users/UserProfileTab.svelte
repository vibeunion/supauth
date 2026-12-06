<script lang="ts">
  import { t } from "#lib/i18n.js";
  import type { UserView } from "#lib/management-view-types.js";
  import {
    formatDate,
    formatDay,
    providerLabel,
    providers,
  } from "./user-helpers.js";

  interface Props {
    mode: "profile" | "connectedAccounts";
    detail: UserView;
    suspended: boolean;
  }

  let { mode, detail, suspended }: Props = $props();
</script>

{#if mode === "profile"}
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
{:else}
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
{/if}
