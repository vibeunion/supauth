<script lang="ts">
  import { t } from "#lib/i18n.js";
  import type { CatalogPermission } from "./role-page-helpers.js";

  let {
    item,
    checked,
  }: {
    item: CatalogPermission;
    checked: boolean;
  } = $props();
</script>

<div class="flex items-start gap-3">
  <span
    class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border {checked
      ? 'border-brand-600 bg-brand-600 text-white'
      : 'border-surface-300 bg-white text-transparent'}"
    >✓</span
  >
  <span class="min-w-0">
    <span class="block font-semibold text-surface-900">{t(item.labelKey)}</span>
    <code
      class="mt-1 inline-block rounded bg-surface-100 px-1.5 py-0.5 text-[11px] text-surface-500"
      >{item.name}</code
    >
    <span class="mt-2 block text-xs leading-5 text-surface-500"
      >{t(item.descKey)}</span
    >
  </span>
</div>
