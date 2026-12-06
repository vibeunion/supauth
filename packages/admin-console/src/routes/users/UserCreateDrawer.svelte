<script lang="ts">
  import type { Snippet } from "svelte";
  import DetailDrawer from "@svadmin/ui/components/DetailDrawer.svelte";
  import { t } from "#lib/i18n.js";

  interface Props {
    open: boolean;
    newUser: { email: string; password: string };
    onClose: () => void;
    submitAction: Snippet;
  }

  let {
    open,
    newUser = $bindable(),
    onClose,
    submitAction,
  }: Props = $props();
</script>

<DetailDrawer
  {open}
  title={t("users.new")}
  description={t("users.createDrawerDescription")}
  width="max-w-lg w-full"
  {onClose}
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
        onclick={onClose}
        class="rounded-lg border border-surface-300 px-4 py-2 text-sm font-medium text-surface-700 hover:bg-surface-50"
        >{t("Cancel")}</button
      >
      {@render submitAction()}
    </div>
  </div>
</DetailDrawer>
