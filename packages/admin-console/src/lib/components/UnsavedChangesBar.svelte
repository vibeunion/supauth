<script lang="ts">
  import { beforeNavigate, goto } from "$app/navigation";
  import { Button } from "@svadmin/ui/components/ui/button/index.js";
  import { confirm } from "#lib/confirm-dialog.svelte.js";
  import { t } from "#lib/i18n.js";

  interface Props {
    dirty: boolean;
    saving?: boolean;
    disabled?: boolean;
    onSave: () => void | Promise<void>;
    onDiscard?: () => void;
    saveLabel?: string;
    discardLabel?: string;
    message?: string;
  }

  let {
    dirty,
    saving = false,
    disabled = false,
    onSave,
    onDiscard,
    saveLabel,
    discardLabel,
    message,
  }: Props = $props();

  let bypassNavigationGuard = false;
  let promptPending = false;

  beforeNavigate((navigation) => {
    if (bypassNavigationGuard) {
      bypassNavigationGuard = false;
      return;
    }
    if (!dirty || saving || !navigation.to?.url) return;
    const targetUrl = navigation.to.url;
    navigation.cancel();
    if (promptPending) return;
    promptPending = true;
    void confirm({
      title: t("unsaved.leaveTitle"),
      message: t("unsaved.leaveMessage"),
      confirmText: t("unsaved.leaveConfirm"),
      cancelText: t("unsaved.stay"),
      variant: "warning",
    })
      .then((accepted) => {
        promptPending = false;
        if (!accepted) return;
        bypassNavigationGuard = true;
        void goto(targetUrl);
      })
      .catch(() => {
        promptPending = false;
      });
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    if (!dirty || saving || disabled) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void onSave();
      }
    };
    window.addEventListener("keydown", handleKeydown);
    return () => {
      window.removeEventListener("keydown", handleKeydown);
    };
  });
</script>

{#if dirty}
  <div
    data-unsaved-changes-bar
    role="region"
    aria-label={message || t("unsaved.bannerMessage")}
    class="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur"
  >
    <div class="flex items-center gap-2 text-sm font-medium text-surface-800">
      <span class="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true"></span>
      <span>{message || t("unsaved.bannerMessage")}</span>
    </div>
    <div class="flex items-center gap-2">
      {#if onDiscard}
        <Button
          type="button"
          variant="outline"
          data-unsaved-discard
          disabled={saving}
          onclick={onDiscard}
        >
          {discardLabel || t("unsaved.discard")}
        </Button>
      {/if}
      <Button
        type="button"
        data-unsaved-save
        disabled={saving || disabled}
        onclick={() => void onSave()}
      >
        <span>{saving ? t("Saving...") : saveLabel || t("unsaved.save")}</span>
        <kbd class="ml-2 hidden rounded border border-white/30 px-1.5 py-0.5 font-mono text-[10px] sm:inline-block">⌘S</kbd>
      </Button>
    </div>
  </div>
{/if}
